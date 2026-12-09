import { fetchWithRetry } from '../cache-fetch';
import type { Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

const DEEZER_API_BASE = 'https://api.deezer.com';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;
// Usar el endpoint completo de la variable de entorno, o construir base + /stream
const YOUTUBE_DOWNLOADER_URL = process.env.RAPIDAPI_VIDEO_ENDPOINT || 'https://youtube-video-downloader-and-stream-api.p.rapidapi.com/stream';
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const RAPIDAPI_HOST = process.env.RAPIDAPI_VIDEO_HOST || new URL(YOUTUBE_DOWNLOADER_URL).host;

// Instancias Piped/Invidious para búsqueda sin API key (fallback)
// Más instancias = mayor probabilidad de éxito (algunas caen o bloquean por región)
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://piped-api.nohost.me',
  'https://piped.mha.fi',
  'https://piped.projectsegfau.lt',
  'https://piped.rishimo.rocks',
  'https://piped.kavin.rocks',
  'https://piped-api.vercel.app',
  'https://piped.bloat.cat',
  'https://piped.privacydev.net',
];

const INVIDIOUS_INSTANCES = [
  'https://yewtu.be',
  'https://inv.nadeko.net',
  'https://invidious.snopyta.org',
  'https://invidious.nerdvpn.de',
  'https://invidious.incogni.to',
  'https://invidious.privacydev.net',
  'https://y.com.sb',
  'https://invidious.lunar.icu',
  'https://invidious.nerdvpn.de',
];

// Todas las instancias para fallback de streams
const ALL_STREAM_INSTANCES = [...PIPED_INSTANCES, ...INVIDIOUS_INSTANCES];

// Endpoint de búsqueda de YouTube en RapidAPI (mismo host que downloader)
const YOUTUBE_SEARCH_RAPIDAPI_URL = process.env.RAPIDAPI_SEARCH_ENDPOINT || 'https://youtube-search-and-download.p.rapidapi.com/search';

// Caché en memoria para mapeo track -> videoId (TTL 24 horas)
interface VideoIdCacheEntry {
  videoId: string;
  title: string;
  duration: number;
  timestamp: number;
}

const VIDEO_ID_CACHE = new Map<string, VideoIdCacheEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

function getCacheKey(title: string, artist: string, duration: number): string {
  return `${title}|${artist}|${duration}`.toLowerCase().trim();
}

function getCachedVideoId(title: string, artist: string, duration: number): VideoIdCacheEntry | null {
  const key = getCacheKey(title, artist, duration);
  const entry = VIDEO_ID_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    VIDEO_ID_CACHE.delete(key);
    return null;
  }
  return entry;
}

function setCachedVideoId(title: string, artist: string, duration: number, entry: VideoIdCacheEntry): void {
  const key = getCacheKey(title, artist, duration);
  VIDEO_ID_CACHE.set(key, { ...entry, timestamp: Date.now() });
}

/**
 * Limpia y normaliza una cadena para búsqueda: quita acentos, paréntesis, feat., etc.
 */
function cleanSearchString(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita acentos
    .replace(/[\(\[].*?[\)\]]/g, '') // quita contenido entre paréntesis/corchetes
    .replace(/\b(feat|ft|featuring|vs|vs\.|prod|produced by|official|audio|video|lyrics|lyric|hd|hq|4k)\b/gi, '') // palabras comunes
    .replace(/[^\w\s-]/g, ' ') // solo alfanuméricos, espacios, guiones
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Genera múltiples variaciones de consulta para maximizar coincidencias
 */
function buildSearchQueries(title: string, artist: string): string[] {
  const cleanTitle = cleanSearchString(title);
  const cleanArtist = cleanSearchString(artist);

  const queries = new Set<string>();

  // Variaciones principales
  if (cleanTitle && cleanArtist) {
    queries.add(`${cleanTitle} ${cleanArtist}`);
    queries.add(`${cleanArtist} ${cleanTitle}`);
    queries.add(`${cleanTitle} ${cleanArtist} official audio`);
    queries.add(`${cleanArtist} ${cleanTitle} official audio`);
    queries.add(`${cleanTitle} ${cleanArtist} lyrics`);
    queries.add(`${cleanArtist} - ${cleanTitle}`);
  }
  if (cleanTitle) {
    queries.add(cleanTitle);
    queries.add(`${cleanTitle} official audio`);
  }
  if (cleanArtist) {
    queries.add(`${cleanArtist} ${cleanTitle}`);
  }

  return Array.from(queries).slice(0, 8); // límite razonable
}

/**
 * Log de servidor para diagnóstico (sin claves sensibles)
 */
function logSearch(stage: string, info: Record<string, unknown>): void {
  const timestamp = new Date().toISOString();
  console.log(`[YouTubeSearch] ${timestamp} ${stage}`, JSON.stringify(info));
}

// Códigos de error estandarizados (basados en mp3-downloader-v2)
type DownloaderErrorCode =
  | 'INVALID_URL'
  | 'PRIVATE_VIDEO'
  | 'NO_AUDIO'
  | 'RATE_LIMIT'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR'
  | 'MISSING_API_KEY'
  | 'UNKNOWN_ERROR'
  | 'ALL_FAILED'
  | 'RAPIDAPI_ALL_FAILED'
  | `HTTP_${number}`
  | 'PIPED_STREAM_FAILED'
  | 'INTERNAL_ERROR';

interface DownloaderError {
  code: DownloaderErrorCode;
  message: string;
}

/**
 * Clasifica errores del downloader de YouTube (RapidAPI)
 * Basado en mp3-downloader-v2-main/app/api/convert/route.ts
 */
function classifyDownloaderError(status: number, data: unknown): DownloaderError {
  const msg = (data as Record<string, unknown>)?.message as string | undefined;
  const err = (data as Record<string, unknown>)?.error as string | undefined;
  const text = (msg || err || '').toLowerCase();

  if (status === 429 || text.includes('rate limit') || text.includes('too many requests') || text.includes('quota exceeded')) {
    return { code: 'RATE_LIMIT', message: 'Límite de consultas excedido. Intenta en unos minutos.' };
  }
  if (status === 403 || text.includes('private') || text.includes('unavailable') || text.includes('restricted') || text.includes('age-restricted') || text.includes('copyright')) {
    return { code: 'PRIVATE_VIDEO', message: 'Video privado, restringido por edad o con copyright. No se puede descargar.' };
  }
  if (status === 404 || text.includes('not found') || text.includes('does not exist')) {
    return { code: 'PRIVATE_VIDEO', message: 'Video no encontrado o eliminado.' };
  }
  if (text.includes('no audio') || text.includes('audio not available') || text.includes('only video') || (text.includes('format') && text.includes('audio'))) {
    return { code: 'NO_AUDIO', message: 'Este video no tiene pista de audio disponible para el formato seleccionado.' };
  }
  if (status >= 500 || text.includes('internal') || text.includes('server error')) {
    return { code: 'SERVER_ERROR', message: 'Error en el servicio de conversión. Intenta más tarde.' };
  }
  if (status === 0 || text.includes('network') || text.includes('fetch') || text.includes('econnrefused') || text.includes('etimedout')) {
    return { code: 'NETWORK_ERROR', message: 'Error de red al contactar el servicio. Verifica tu conexión.' };
  }

  const errorData = data as Record<string, unknown> | null;
  return { code: 'UNKNOWN_ERROR', message: (errorData?.message as string) || (errorData?.error as string) || 'Error desconocido al procesar el video.' };
}

interface DeezerSearchResponse {
  data: Array<{
    id: number;
    title: string;
    artist: { id: number; name: string };
    album: { id: number; title: string; cover_medium: string; cover_big: string };
    duration: number;
    preview: string;
  }>;
  total: number;
  next?: string;
  error?: { message: string; code: number };
}

interface DeezerTrackResponse {
  id: number;
  title: string;
  artist: { id: number; name: string };
  album: { id: number; title: string; cover_medium: string; cover_big: string };
  duration: number;
  preview: string;
  error?: { message: string; code: number };
}

interface YouTubeSearchResponse {
  items: Array<{
    id: { videoId: string };
    snippet: {
      title: string;
      channelTitle: string;
      thumbnails: { default: { url: string }; medium: { url: string }; high: { url: string } };
    };
    contentDetails: { duration: string };
  }>;
  pageInfo: { totalResults: number };
  error?: { code: number; message: string; errors: Array<{ reason: string }> };
}

interface YouTubeVideoResponse {
  items: Array<{
    id: string;
    contentDetails: { duration: string };
    snippet: { title: string; channelTitle: string; thumbnails: { default: { url: string }; medium: { url: string }; high: { url: string } } };
  }>;
}

interface YouTubeDownloaderResponse {
  // Campos posibles según la API de RapidAPI youtube-video-downloader-and-stream-api
  download_url?: string;
  url?: string;
  stream_url?: string;
  direct_link?: string;
  error?: string;
  message?: string;
  quality?: string;
  format?: string;
  [key: string]: unknown;
}

function mapToTrack(item: DeezerSearchResponse['data'][0]): Track {
  return {
    id: `deezer:${item.id}`,
    title: item.title,
    artist: item.artist.name,
    artistId: item.artist.id,
    album: item.album.title,
    albumId: item.album.id,
    duration: item.duration,
    artworkUrl: item.album.cover_big || item.album.cover_medium,
    source: 'deezer',
    sourceId: String(item.id),
  };
}

function parseDuration(isoDuration: string): number {
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseInt(match[3] || '0', 10);
  return hours * 3600 + minutes * 60 + seconds;
}

function parseYtSearchDuration(duration: { seconds: number; timestamp: string } | string): number {
  // yt-search devuelve duración como objeto { seconds, timestamp } o string "4:23"
  if (typeof duration === 'string') {
    const parts = duration.split(':').map(Number);
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }
  // Objeto { seconds, timestamp }
  return duration.seconds || 0;
}

function isValidDuration(seconds: number): boolean {
  return seconds >= 15 && seconds <= 7200; // Mínimo 15s para tracks muy cortos
}

/**
 * Calcula tolerancia de duración dinámica basada en la duración objetivo
 * Tracks más cortos tienen tolerancia proporcionalmente mayor
 */
function getDurationTolerance(targetDuration: number): { good: number; acceptable: number } {
  if (targetDuration <= 60) return { good: 15, acceptable: 30 };      // <= 1 min: ±15s / ±30s
  if (targetDuration <= 180) return { good: 20, acceptable: 45 };     // 1-3 min: ±20s / ±45s
  if (targetDuration <= 600) return { good: 30, acceptable: 60 };     // 3-10 min: ±30s / ±60s
  return { good: 45, acceptable: 90 };                                 // > 10 min: ±45s / ±90s
}

/**
 * Busca videoId en YouTube usando yt-search (sin API key) como método principal.
 * Prueba múltiples variaciones de consulta y selecciona el mejor candidato por duración (±20s).
 */
async function searchYouTubeForTrackNoApiKey(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  // Verificar caché primero
  const cached = getCachedVideoId(title, artist, duration);
  if (cached) {
    logSearch('cache-hit', { title, artist, duration, videoId: cached.videoId, source: 'yt-search' });
    return { videoId: cached.videoId, title: cached.title, duration: cached.duration };
  }

  try {
    // Importación dinámica para evitar problemas de ESM/CommonJS
    const { default: ytSearch } = await import('yt-search');

    const queries = buildSearchQueries(title, artist);
    const tolerance = getDurationTolerance(duration);
    logSearch('yt-search-start', { title, artist, duration, queriesCount: queries.length, queries: queries.slice(0, 3), tolerance });

    let bestMatch: { videoId: string; title: string; duration: number; diff: number; query: string } | null = null;

    for (const query of queries) {
      try {
        const results = await ytSearch({ query, maxResults: 12 });

        if (!results?.videos?.length) {
          logSearch('yt-search-empty', { query });
          continue;
        }

        logSearch('yt-search-results', { query, count: results.videos.length });

        for (const video of results.videos) {
          if (!video.videoId || !video.duration) continue;

          const ytDuration = parseYtSearchDuration(video.duration);
          if (!isValidDuration(ytDuration)) continue;

          const durationDiff = Math.abs(ytDuration - duration);
          const isGoodMatch = durationDiff <= tolerance.good;
          const isAcceptable = durationDiff <= tolerance.acceptable;

          if ((isGoodMatch || isAcceptable) && (!bestMatch || durationDiff < bestMatch.diff)) {
            bestMatch = {
              videoId: video.videoId,
              title: video.title,
              duration: ytDuration,
              diff: durationDiff,
              query,
            };
          }
        }

        // Si encontramos coincidencia buena, podemos parar
        if (bestMatch && bestMatch.diff <= tolerance.good) {
          break;
        }
      } catch (queryError) {
        logSearch('yt-search-query-error', { query, error: queryError instanceof Error ? queryError.message : 'unknown' });
        continue;
      }
    }

    if (bestMatch) {
      logSearch('yt-search-best', {
        videoId: bestMatch.videoId,
        title: bestMatch.title,
        duration: bestMatch.duration,
        targetDuration: duration,
        diff: bestMatch.diff,
        query: bestMatch.query,
        tolerance,
      });

      // Guardar en caché
      setCachedVideoId(title, artist, duration, {
        videoId: bestMatch.videoId,
        title: bestMatch.title,
        duration: bestMatch.duration,
        timestamp: Date.now(),
      });

      return { videoId: bestMatch.videoId, title: bestMatch.title, duration: bestMatch.duration };
    }

    logSearch('yt-search-no-match', { title, artist, duration, queriesTried: queries.length, tolerance });
    return null;
  } catch (error) {
    logSearch('yt-search-error', { title, artist, duration, error: error instanceof Error ? error.message : 'unknown' });
    return null;
  }
}

/**
 * Busca videoId en YouTube usando YouTube Data API (requiere YOUTUBE_API_KEY).
 * Método fallback cuando yt-search falla. Prueba múltiples queries y detecta quotaExceeded.
 */
async function searchYouTubeForTrackWithApiKey(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number; quotaExceeded?: boolean; error?: string } | null> {
  if (!YOUTUBE_API_KEY) {
    logSearch('youtube-api-skipped', { reason: 'no-api-key' });
    return null;
  }

  // Verificar caché primero
  const cached = getCachedVideoId(title, artist, duration);
  if (cached) {
    logSearch('cache-hit', { title, artist, duration, videoId: cached.videoId, source: 'youtube-api' });
    return { videoId: cached.videoId, title: cached.title, duration: cached.duration };
  }

  const queries = buildSearchQueries(title, artist);
  const tolerance = getDurationTolerance(duration);
  logSearch('youtube-api-start', { title, artist, duration, queriesCount: queries.length, tolerance });

  for (const query of queries.slice(0, 4)) { // limitar a 4 queries para no gastar mucha cuota
    try {
      const searchUrl = new URL(`${YOUTUBE_API_BASE}/search`);
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('q', query);
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoCategoryId', '10');
      searchUrl.searchParams.set('maxResults', '10');
      searchUrl.searchParams.set('key', YOUTUBE_API_KEY);

      const searchResponse = await fetchWithRetry<YouTubeSearchResponse>(searchUrl.toString(), {
        ttlMs: 300_000,
        timeoutMs: 8000,
      });

      if (searchResponse.error) {
        const reason = searchResponse.error.errors?.[0]?.reason;
        const code = searchResponse.error.code;
        logSearch('youtube-api-search-error', { query, code, reason, message: searchResponse.error.message });

        if (reason === 'quotaExceeded' || code === 403) {
          return { videoId: '', title: '', duration: 0, quotaExceeded: true, error: `quotaExceeded (HTTP ${code})` };
        }
        continue;
      }

      if (!searchResponse.items?.length) {
        logSearch('youtube-api-empty', { query });
        continue;
      }

      logSearch('youtube-api-search-results', { query, count: searchResponse.items.length });

      const videoIds = searchResponse.items.map((item) => item.id.videoId).join(',');
      const detailsUrl = new URL(`${YOUTUBE_API_BASE}/videos`);
      detailsUrl.searchParams.set('part', 'contentDetails,snippet');
      detailsUrl.searchParams.set('id', videoIds);
      detailsUrl.searchParams.set('key', YOUTUBE_API_KEY);

      const detailsResponse = await fetchWithRetry<YouTubeVideoResponse>(detailsUrl.toString(), {
        ttlMs: 300_000,
        timeoutMs: 8000,
      });

      let bestMatch: { videoId: string; title: string; duration: number; diff: number } | null = null;

      for (const item of detailsResponse.items) {
        const ytDuration = parseDuration(item.contentDetails.duration);
        if (!isValidDuration(ytDuration)) continue;

        const durationDiff = Math.abs(ytDuration - duration);
        const isGoodMatch = durationDiff <= tolerance.good;
        const isAcceptable = durationDiff <= tolerance.acceptable;

        if ((isGoodMatch || isAcceptable) && (!bestMatch || durationDiff < bestMatch.diff)) {
          bestMatch = {
            videoId: item.id,
            title: item.snippet.title,
            duration: ytDuration,
            diff: durationDiff,
          };
        }
      }

      if (bestMatch) {
        logSearch('youtube-api-best', {
          videoId: bestMatch.videoId,
          title: bestMatch.title,
          duration: bestMatch.duration,
          targetDuration: duration,
          diff: bestMatch.diff,
          query,
          tolerance,
        });

        setCachedVideoId(title, artist, duration, {
          videoId: bestMatch.videoId,
          title: bestMatch.title,
          duration: bestMatch.duration,
          timestamp: Date.now(),
        });

        return { videoId: bestMatch.videoId, title: bestMatch.title, duration: bestMatch.duration };
      }

      logSearch('youtube-api-no-match', { query, targetDuration: duration, tolerance });
    } catch (error) {
      logSearch('youtube-api-query-error', { query, error: error instanceof Error ? error.message : 'unknown' });
      continue;
    }
  }

  logSearch('youtube-api-no-match-all', { title, artist, duration, tolerance });
  return { videoId: '', title: '', duration: 0, error: 'no_match', quotaExceeded: false };
}

/**
 * Busca videoId en Piped/Invidious (instancias públicas, sin API key).
 * Fallback adicional cuando yt-search y YouTube Data API fallan.
 */
async function searchYouTubeViaPiped(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  const queries = buildSearchQueries(title, artist).slice(0, 4);
  const tolerance = getDurationTolerance(duration);
  logSearch('piped-start', { title, artist, duration, queriesCount: queries.length, tolerance });

  const allInstances = [...PIPED_INSTANCES, ...INVIDIOUS_INSTANCES];

  for (const instance of allInstances) {
    for (const query of queries) {
      try {
        const searchUrl = new URL(`${instance}/api/v1/search`);
        searchUrl.searchParams.set('q', query);
        searchUrl.searchParams.set('filter', 'songs');

        const response = await fetch(searchUrl.toString(), {
          signal: AbortSignal.timeout(10000),
          headers: {
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
            'Referer': instance,
            'Origin': instance,
          },
        });

        if (!response.ok) {
          logSearch('piped-http-error', { instance, query, status: response.status });
          continue;
        }

        const data = await response.json();
        const items = data?.items || data?.results || [];

        if (!items.length) {
          logSearch('piped-empty', { instance, query });
          continue;
        }

        logSearch('piped-results', { instance, query, count: items.length });

        let bestMatch: { videoId: string; title: string; duration: number; diff: number } | null = null;

        for (const item of items.slice(0, 12)) {
          const videoId = item.url?.split('v=')[1]?.split('&')[0] || item.id || item.videoId;
          const itemTitle = item.title || item.name;
          const itemDuration = item.duration || item.lengthSeconds;

          if (!videoId || !itemTitle || !itemDuration) continue;

          const ytDuration = typeof itemDuration === 'number' ? itemDuration : parseYtSearchDuration(String(itemDuration));
          if (!isValidDuration(ytDuration)) continue;

          const durationDiff = Math.abs(ytDuration - duration);
          const isGoodMatch = durationDiff <= tolerance.good;
          const isAcceptable = durationDiff <= tolerance.acceptable;

          if ((isGoodMatch || isAcceptable) && (!bestMatch || durationDiff < bestMatch.diff)) {
            bestMatch = {
              videoId,
              title: itemTitle,
              duration: ytDuration,
              diff: durationDiff,
            };
          }
        }

        if (bestMatch) {
          logSearch('piped-best', {
            instance,
            videoId: bestMatch.videoId,
            title: bestMatch.title,
            duration: bestMatch.duration,
            targetDuration: duration,
            diff: bestMatch.diff,
            query,
            tolerance,
          });

          setCachedVideoId(title, artist, duration, {
            videoId: bestMatch.videoId,
            title: bestMatch.title,
            duration: bestMatch.duration,
            timestamp: Date.now(),
          });

          return { videoId: bestMatch.videoId, title: bestMatch.title, duration: bestMatch.duration };
        }

        logSearch('piped-no-match', { instance, query, targetDuration: duration, tolerance });
      } catch (error) {
        logSearch('piped-error', { instance, query, error: error instanceof Error ? error.message : 'unknown' });
        continue;
      }
    }
  }

  logSearch('piped-all-failed', { title, artist, duration, tolerance });
  return null;
}

/**
 * Busca videoId usando RapidAPI YouTube Search (si hay RAPIDAPI_KEY configurada).
 * Endpoint alternativo cuando YouTube Data API falla.
 */
async function searchYouTubeViaRapidAPI(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  if (!RAPIDAPI_KEY) {
    logSearch('rapidapi-search-skipped', { reason: 'no-api-key' });
    return null;
  }

  const queries = buildSearchQueries(title, artist).slice(0, 3);
  const tolerance = getDurationTolerance(duration);
  logSearch('rapidapi-search-start', { title, artist, duration, queriesCount: queries.length, tolerance });

  const rapidApiHost = process.env.RAPIDAPI_SEARCH_HOST || new URL(YOUTUBE_SEARCH_RAPIDAPI_URL).host;

  for (const query of queries) {
    try {
      const searchUrl = new URL(YOUTUBE_SEARCH_RAPIDAPI_URL);
      searchUrl.searchParams.set('q', query);
      searchUrl.searchParams.set('type', 'video');

      const response = await fetch(searchUrl.toString(), {
        method: 'GET',
        headers: {
          'X-RapidAPI-Key': RAPIDAPI_KEY,
          'X-RapidAPI-Host': rapidApiHost,
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        const status = response.status;
        logSearch('rapidapi-search-http-error', { query, status });
        if (status === 403 || status === 429) {
          // Rate limit o quota exceeded - no seguir intentando
          logSearch('rapidapi-search-rate-limited', { query, status });
          break;
        }
        continue;
      }

      const data = await response.json();
      const items = data?.results || data?.items || data?.videos || [];

      if (!items.length) {
        logSearch('rapidapi-search-empty', { query });
        continue;
      }

      logSearch('rapidapi-search-results', { query, count: items.length });

      let bestMatch: { videoId: string; title: string; duration: number; diff: number } | null = null;

      for (const item of items.slice(0, 10)) {
        const videoId = item.id || item.videoId || item.url?.split('v=')[1]?.split('&')[0];
        const itemTitle = item.title || item.name;
        const itemDuration = item.duration || item.lengthSeconds;

        if (!videoId || !itemTitle || !itemDuration) continue;

        const ytDuration = typeof itemDuration === 'number' ? itemDuration : parseYtSearchDuration(String(itemDuration));
        if (!isValidDuration(ytDuration)) continue;

        const durationDiff = Math.abs(ytDuration - duration);
        const isGoodMatch = durationDiff <= tolerance.good;
        const isAcceptable = durationDiff <= tolerance.acceptable;

        if ((isGoodMatch || isAcceptable) && (!bestMatch || durationDiff < bestMatch.diff)) {
          bestMatch = {
            videoId,
            title: itemTitle,
            duration: ytDuration,
            diff: durationDiff,
          };
        }
      }

      if (bestMatch) {
        logSearch('rapidapi-search-best', {
          videoId: bestMatch.videoId,
          title: bestMatch.title,
          duration: bestMatch.duration,
          targetDuration: duration,
          diff: bestMatch.diff,
          query,
          tolerance,
        });

        setCachedVideoId(title, artist, duration, {
          videoId: bestMatch.videoId,
          title: bestMatch.title,
          duration: bestMatch.duration,
          timestamp: Date.now(),
        });

        return { videoId: bestMatch.videoId, title: bestMatch.title, duration: bestMatch.duration };
      }

      logSearch('rapidapi-search-no-match', { query, targetDuration: duration, tolerance });
    } catch (error) {
      logSearch('rapidapi-search-error', { query, error: error instanceof Error ? error.message : 'unknown' });
      continue;
    }
  }

  logSearch('rapidapi-search-all-failed', { title, artist, duration, tolerance });
  return null;
}

/**
 * Busca videoId combinando múltiples métodos en cascada:
 * 1. yt-search (sin API key, múltiples queries, tolerancia dinámica)
 * 2. YouTube Data API (con API key, detecta quotaExceeded y otros errores)
 * 3. RapidAPI Search (si RAPIDAPI_KEY configurada, endpoint alternativo)
 * 4. Piped/Invidious (instancias públicas, sin API key)
 */
async function searchYouTubeForTrack(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  logSearch('combined-start', { title, artist, duration });

  try {
    // 1. yt-search (método principal)
    const ytSearchResult = await searchYouTubeForTrackNoApiKey(title, artist, duration);
    if (ytSearchResult) {
      logSearch('combined-success', { method: 'yt-search', videoId: ytSearchResult.videoId });
      return ytSearchResult;
    }

    // 2. YouTube Data API (fallback)
    const apiResult = await searchYouTubeForTrackWithApiKey(title, artist, duration);
    if (apiResult?.videoId) {
      logSearch('combined-success', { method: 'youtube-api', videoId: apiResult.videoId });
      return { videoId: apiResult.videoId, title: apiResult.title, duration: apiResult.duration };
    }

    // Log del error de YouTube API para diagnóstico
    const apiError = apiResult?.error || 'unknown';
    const apiQuotaExceeded = apiResult?.quotaExceeded || false;
    logSearch('youtube-api-failed', { title, artist, duration, error: apiError, quotaExceeded: apiQuotaExceeded });

    // 3. RapidAPI Search (si disponible) - ANTES de Piped/Invidious
    const rapidApiResult = await searchYouTubeViaRapidAPI(title, artist, duration);
    if (rapidApiResult) {
      logSearch('combined-success', { method: 'rapidapi-search', videoId: rapidApiResult.videoId });
      return rapidApiResult;
    }

    // 4. Piped/Invidious (siempre se intenta si las anteriores fallan, no solo en quotaExceeded)
    logSearch('combined-fallback-piped', { title, artist, duration, reason: apiQuotaExceeded ? 'quota_exceeded' : apiError });
    const pipedResult = await searchYouTubeViaPiped(title, artist, duration);
    if (pipedResult) {
      logSearch('combined-success', { method: 'piped', videoId: pipedResult.videoId });
      return pipedResult;
    }

    logSearch('combined-all-failed', { title, artist, duration, lastApiError: apiError, quotaExceeded: apiQuotaExceeded });
    return null;
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[searchYouTubeForTrack] Error inesperado:', { title, artist, duration, error: msg, stack: error instanceof Error ? error.stack : undefined });
    return null;
  }
}

interface YouTubeAudioResult {
  streamUrl: string | null;
  quality?: string;
  error?: string;
  errorCode?: DownloaderErrorCode;
  warning?: string;
}

/**
 * Busca recursivamente una URL de audio válida en la respuesta JSON.
 * Prioriza: HTTPS, campos de audio/stream, calidad alta.
 */
function extractStreamUrl(data: unknown): { url: string | null; quality?: string; debugKeys: string } {
  if (!data || typeof data !== 'object') return { url: null, debugKeys: '' };

  const obj = data as Record<string, unknown>;
  const visited = new WeakSet<object>();

  // Campos directos conocidos (orden de prioridad)
  const directFields = [
    'str',  // streamMedia de youtube-video-downloader-and-stream-api
    'download_url', 'url', 'stream_url', 'direct_link',
    'audio_url', 'stream', 'link', 'media_url',
    'downloadUrl', 'streamUrl', 'directLink',
    'play_url', 'playUrl', 'file', 'source', 'src',
  ];

  // Objetos contenedores comunes
  const containerFields = ['data', 'result', 'audio', 'stream', 'response', 'video', 'track', 'media', 'download'];

  // Arrays que pueden contener formatos/streams
  const arrayFields = ['formats', 'streams', 'links', 'items', 'sources', 'qualities', 'files', 'tracks', 'audios'];

  function isValidUrl(value: unknown): value is string {
    return typeof value === 'string' && value.startsWith('https://') && value.length > 10;
  }

  function getKeysPreview(o: object, max = 30): string {
    return Object.keys(o).slice(0, max).join(', ');
  }

  function searchInObject(o: object, depth = 0): { url: string | null; quality?: string; from: string } {
    if (depth > 3 || visited.has(o)) return { url: null, from: '' };
    visited.add(o);

    const record = o as Record<string, unknown>;

    // 1. Buscar en campos directos
    for (const field of directFields) {
      const val = record[field];
      if (isValidUrl(val)) {
        return { url: val, quality: record.quality as string | undefined, from: field };
      }
      // Si es objeto, buscar dentro (ej: { download_url: { url: "..." } })
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const nested = searchInObject(val as object, depth + 1);
        if (nested.url) return { ...nested, from: `${field}.${nested.from}` };
      }
    }

    // 2. Buscar en contenedores anidados
    for (const field of containerFields) {
      const val = record[field];
      if (val && typeof val === 'object') {
        if (Array.isArray(val)) {
          for (const item of val) {
            if (item && typeof item === 'object') {
              const nested = searchInObject(item as object, depth + 1);
              if (nested.url) return { ...nested, from: `${field}[].${nested.from}` };
            }
          }
        } else {
          const nested = searchInObject(val as object, depth + 1);
          if (nested.url) return { ...nested, from: `${field}.${nested.from}` };
        }
      }
    }

    // 3. Buscar en arrays de formatos
    for (const field of arrayFields) {
      const val = record[field];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === 'object') {
            // Priorizar items que parezcan audio
            const itemRecord = item as Record<string, unknown>;
            const isAudio = itemRecord.mime_type?.toString().includes('audio') ||
                           itemRecord.type?.toString().includes('audio') ||
                           itemRecord.container?.toString().includes('mp4') ||
                           itemRecord.ext?.toString() === 'm4a' ||
                           itemRecord.format_note?.toString().includes('audio');

            const nested = searchInObject(itemRecord, depth + 1);
            if (nested.url && isAudio) return { ...nested, from: `${field}[audio].${nested.from}` };
            if (nested.url && depth === 0) return { ...nested, from: `${field}[].${nested.from}` };
          }
        }
      }
    }

    return { url: null, from: '' };
  }

  const result = searchInObject(obj);
  const debugInfo = `top-keys: [${getKeysPreview(obj)}]`;
  return { url: result.url, quality: result.quality, debugKeys: debugInfo };
}

async function resolveYouTubeAudio(videoId: string): Promise<YouTubeAudioResult> {
  try {
    // === INTENTO 1: RapidAPI (youtube-video-downloader-and-stream-api) ===
    if (RAPIDAPI_KEY) {
      const rapidApiResult = await resolveYouTubeAudioViaRapidAPI(videoId);
      if (rapidApiResult.streamUrl) {
        return rapidApiResult;
      }
      // Si RapidAPI falla, guardar el error para incluirlo en el mensaje final
      const rapidApiError = rapidApiResult.error;
      const rapidApiStatus = rapidApiResult.errorCode;

      logSearch('rapidapi-failed', { videoId, error: rapidApiError, errorCode: rapidApiStatus });

      // === INTENTO 2: Piped/Invidious fallback (streams directos) ===
      const pipedResult = await resolveYouTubeAudioViaPiped(videoId);
      if (pipedResult.streamUrl) {
        logSearch('piped-stream-success', { videoId, method: 'piped-stream' });
        return { ...pipedResult, warning: `RapidAPI falló (${rapidApiStatus || 'error'}), usando stream de Piped/Invidious` };
      }

      // Si ambos fallan, devolver error combinado con código HTTP de RapidAPI
      const combinedError = rapidApiError
        ? `RapidAPI: ${rapidApiError}${rapidApiStatus ? ` (HTTP ${rapidApiStatus})` : ''}. Piped/Invidious: no se pudo obtener stream directo.`
        : 'RAPIDAPI_KEY no configurada y Piped/Invidious falló';
      return { streamUrl: null, error: combinedError, errorCode: rapidApiStatus || 'ALL_FAILED' };
    } else {
      // Sin RAPIDAPI_KEY: ir directo a Piped/Invidious
      logSearch('rapidapi-skipped', { videoId, reason: 'no-api-key' });
      const pipedResult = await resolveYouTubeAudioViaPiped(videoId);
      if (pipedResult.streamUrl) {
        return pipedResult;
      }
      return { streamUrl: null, error: 'RAPIDAPI_KEY no configurada y Piped/Invidious no devolvió stream válido', errorCode: 'MISSING_API_KEY' };
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[resolveYouTubeAudio] Error inesperado:', { videoId, error: msg, stack: error instanceof Error ? error.stack : undefined });
    return { streamUrl: null, error: `Error interno: ${msg}`, errorCode: 'INTERNAL_ERROR' };
  }
}

/**
 * Intenta obtener stream via RapidAPI (youtube-video-downloader-and-stream-api)
 * Basado en mp3-downloader-v2-main/app/api/convert/route.ts
 */
async function resolveYouTubeAudioViaRapidAPI(videoId: string): Promise<YouTubeAudioResult> {
  if (!RAPIDAPI_KEY) return { streamUrl: null, error: 'RAPIDAPI_KEY no configurada', errorCode: 'MISSING_API_KEY' };

  const baseHeaders = {
    'X-RapidAPI-Key': RAPIDAPI_KEY,
    'X-RapidAPI-Host': RAPIDAPI_HOST,
  };

  // Parámetros exactos según mp3-downloader-v2-main
  const buildStreamUrl = (endpoint: string, params: Record<string, string>) => {
    const u = new URL(endpoint);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  };

  // Formatos de audio a probar - ordenados por calidad
  const audioFormats = [
    { format: 'mp3', audio_quality: '320k', quality: 'audio', quality_mode: 'audio' },
    { format: 'mp3', audio_quality: '256k', quality: 'audio', quality_mode: 'audio' },
    { format: 'mp3', audio_quality: '128k', quality: 'audio', quality_mode: 'audio' },
    { format: 'm4a', audio_quality: '256k', quality: 'audio', quality_mode: 'audio' },
    { format: 'm4a', audio_quality: '128k', quality: 'audio', quality_mode: 'audio' },
  ];

  const attempts: Array<{ name: string; url: string; init: RequestInit }> = [];

  // Endpoint principal /stream (como en mp3-downloader-v2-main)
  for (const fmt of audioFormats) {
    attempts.push({
      name: `RapidAPI /stream ${fmt.format} ${fmt.audio_quality}`,
      url: buildStreamUrl(YOUTUBE_DOWNLOADER_URL, {
        video_id: videoId,
        file_format: fmt.format,
        audio_quality: fmt.audio_quality,
        quality: fmt.quality,
        quality_mode: fmt.quality_mode,
      }),
      init: { method: 'GET', headers: baseHeaders },
    });
  }

  // Endpoint /streamMedia (versión nueva de la API)
  const streamMediaUrl = YOUTUBE_DOWNLOADER_URL.replace('/stream', '/streamMedia');
  for (const fmt of audioFormats) {
    attempts.push({
      name: `RapidAPI /streamMedia ${fmt.format} ${fmt.audio_quality}`,
      url: buildStreamUrl(streamMediaUrl, {
        video_id: videoId,
        file_format: fmt.format,
        audio_quality: fmt.audio_quality,
        quality: fmt.quality,
        quality_mode: fmt.quality_mode,
      }),
      init: { method: 'GET', headers: baseHeaders },
    });
  }

  let lastError: { status: number; message: string } | null = null;

  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.url, {
        ...attempt.init,
        signal: AbortSignal.timeout(25000),
      });

      const responseText = await response.text();
      let responseData: YouTubeDownloaderResponse | null = null;

      try {
        responseData = responseText ? JSON.parse(responseText) : null;
      } catch {
        // No es JSON válido
      }

      if (!response.ok) {
        // Guardar error con status HTTP exacto
        const classified = classifyDownloaderError(response.status, responseData);
        lastError = { status: response.status, message: classified.message };
        logSearch('rapidapi-attempt-failed', {
          attempt: attempt.name,
          status: response.status,
          error: classified.message,
        });
        continue;
      }

      // Éxito HTTP 200: buscar URL en toda la estructura
      const errorMsg = responseData?.error || responseData?.message;
      if (errorMsg) {
        lastError = { status: 200, message: errorMsg };
        logSearch('rapidapi-error-in-200', { attempt: attempt.name, error: errorMsg });
        continue;
      }

      const { url: streamUrl, quality, debugKeys } = extractStreamUrl(responseData);

      if (!streamUrl) {
        const sampleKeys = responseData && typeof responseData === 'object'
          ? Object.keys(responseData as object).slice(0, 30).join(', ')
          : 'respuesta no-JSON o vacía';
        lastError = { status: 200, message: `Sin URL de stream. ${debugKeys}. Claves: ${sampleKeys}` };
        continue;
      }

      logSearch('rapidapi-success', { attempt: attempt.name, videoId, quality });
      return { streamUrl, quality };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error de red/timeout';
      lastError = { status: 0, message: msg };
      logSearch('rapidapi-attempt-exception', { attempt: attempt.name, error: msg });
      continue;
    }
  }

  // Todos los intentos fallaron - devolver error con status HTTP exacto
  const errorMsg = lastError
    ? `RapidAPI falló: ${lastError.message} (HTTP ${lastError.status})`
    : 'Todos los formatos de petición RapidAPI fallaron. Verificar endpoint, parámetros y suscripción.';
  return { streamUrl: null, error: errorMsg, errorCode: lastError ? `HTTP_${lastError.status}` : 'RAPIDAPI_ALL_FAILED' };
}

/**
 * Fallback: Obtiene stream de audio directo via Piped/Invidious
 * Estas instancias públicas devuelven URLs de stream directas (googlevideo.com)
 * que pueden ser proxyeadas via /api/proxy
 */
async function resolveYouTubeAudioViaPiped(videoId: string): Promise<YouTubeAudioResult> {
  logSearch('piped-stream-start', { videoId, instancesCount: ALL_STREAM_INSTANCES.length });

  for (const instance of ALL_STREAM_INSTANCES) {
    try {
      // Piped API: /api/v1/streams/:videoId
      const streamsUrl = new URL(`${instance}/api/v1/streams/${videoId}`);
      const response = await fetch(streamsUrl.toString(), {
        signal: AbortSignal.timeout(15000),
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': instance,
          'Origin': instance,
        },
      });

      if (!response.ok) {
        logSearch('piped-stream-http-error', { instance, videoId, status: response.status });
        continue;
      }

      const data = await response.json();

      // Estructura típica de Piped: { audio: [{ url, quality, mimeType, ... }], video: [...] }
      // Invidious: { adaptiveFormats: [{ url, quality, mimeType, ... }] }
      let audioFormats: Array<{ url: string; quality?: string; mimeType?: string; bitrate?: number }> = [];

      if (data.audio && Array.isArray(data.audio)) {
        audioFormats = data.audio;
      } else if (data.adaptiveFormats && Array.isArray(data.adaptiveFormats)) {
        audioFormats = data.adaptiveFormats.filter((f: any) => f.mimeType?.includes('audio'));
      } else if (data.formats && Array.isArray(data.formats)) {
        audioFormats = data.formats.filter((f: any) => f.mimeType?.includes('audio'));
      }

      if (!audioFormats.length) {
        logSearch('piped-stream-no-audio', { instance, videoId, keys: Object.keys(data) });
        continue;
      }

      // Ordenar por bitrate/calidad descendente
      audioFormats.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      // Buscar el mejor formato de audio (preferir m4a/mp4 audio, luego opus/webm)
      let bestFormat = audioFormats[0];
      for (const fmt of audioFormats) {
        const mime = fmt.mimeType || '';
        // Preferir m4a (audio/mp4) > mp3 > opus > webm
        if (mime.includes('mp4') && mime.includes('audio')) { bestFormat = fmt; break; }
        if (mime.includes('mpeg')) { bestFormat = fmt; break; }
      }

      if (!bestFormat?.url) {
        logSearch('piped-stream-no-url', { instance, videoId });
        continue;
      }

      // Verificar que la URL sea válida y de dominio permitido (googlevideo.com)
      try {
        const streamUrlObj = new URL(bestFormat.url);
        const hostname = streamUrlObj.hostname.toLowerCase();
        if (!hostname.includes('googlevideo.com') && !hostname.includes('google.com')) {
          logSearch('piped-stream-domain-rejected', { instance, videoId, domain: hostname });
          continue;
        }
      } catch {
        logSearch('piped-stream-invalid-url', { instance, videoId, url: bestFormat.url });
        continue;
      }

      logSearch('piped-stream-success', {
        instance,
        videoId,
        quality: bestFormat.quality,
        mimeType: bestFormat.mimeType,
        bitrate: bestFormat.bitrate,
      });

      return {
        streamUrl: bestFormat.url,
        quality: bestFormat.quality || bestFormat.mimeType,
      };
    } catch (error) {
      logSearch('piped-stream-exception', { instance, videoId, error: error instanceof Error ? error.message : 'unknown' });
      continue;
    }
  }

  logSearch('piped-stream-all-failed', { videoId });
  return { streamUrl: null, error: 'Piped/Invidious: ninguna instancia devolvió stream de audio válido', errorCode: 'PIPED_STREAM_FAILED' };
}

export async function resolveYouTubeTrack(sourceId: string): Promise<ResolveAudioResponse> {
  if (!RAPIDAPI_KEY) {
    return {
      ok: false,
      error: 'Audio completo de YouTube no disponible: RAPIDAPI_KEY no configurada (necesaria para YouTube downloader)',
      code: 'MISSING_RAPIDAPI_KEY',
    };
  }

  const ytAudio = await resolveYouTubeAudio(sourceId);
  if (ytAudio?.streamUrl) {
    return {
      ok: true,
      streamUrl: ytAudio.streamUrl,
      audioSource: 'full',
      resolvedFrom: 'youtube-downloader',
      originalSource: 'youtube',
      warning: undefined,
    };
  }

  return {
    ok: false,
    error: ytAudio?.error || 'No se pudo obtener audio completo desde YouTube downloader',
    code: ytAudio?.errorCode || 'YOUTUBE_DOWNLOADER_FAILED',
  };
}

export async function searchDeezer(query: string, limit = 20): Promise<SearchResponse> {
  const warnings: string[] = [];

  try {
    const searchUrl = new URL(`${DEEZER_API_BASE}/search`);
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('limit', String(Math.min(limit, 100)));
    searchUrl.searchParams.set('output', 'json');
    // Ordenar por fecha de lanzamiento (más recientes primero) si la API lo soporta
    searchUrl.searchParams.set('order', 'release_date');

    const response = await fetchWithRetry<DeezerSearchResponse>(searchUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    if (response.error) {
      warnings.push(`Deezer: ${response.error.message}`);
      return { tracks: [], warnings };
    }

    const tracks = response.data
      .filter((item) => item.duration > 0)
      .slice(0, limit)
      .map(mapToTrack);

    return { tracks, warnings };
  } catch (error) {
    warnings.push(`Deezer: ${error instanceof Error ? error.message : 'Error desconocido'}`);
    return { tracks: [], warnings };
  }
}

export async function resolveDeezerTrack(sourceId: string): Promise<ResolveAudioResponse> {
  try {
    const trackUrl = new URL(`${DEEZER_API_BASE}/track/${sourceId}`);
    trackUrl.searchParams.set('output', 'json');

    const response = await fetchWithRetry<DeezerTrackResponse>(trackUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    if (response.error) {
      return { ok: false, error: response.error.message, code: 'TRACK_NOT_FOUND' };
    }

    if (!response.preview) {
      return { ok: false, error: 'Preview no disponible', code: 'NO_PREVIEW' };
    }

    return {
      ok: true,
      streamUrl: response.preview,
      audioSource: 'preview',
      resolvedFrom: 'deezer',
      originalSource: 'deezer',
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Error desconocido', code: 'RESOLVE_ERROR' };
  }
}

export async function resolveDeezerTrackHybrid(sourceId: string, forDownload?: boolean): Promise<ResolveAudioResponse> {
  const warnings: string[] = [];

  try {
    const trackUrl = new URL(`${DEEZER_API_BASE}/track/${sourceId}`);
    trackUrl.searchParams.set('output', 'json');

    const trackResponse = await fetchWithRetry<DeezerTrackResponse>(trackUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    if (trackResponse.error) {
      return { ok: false, error: trackResponse.error.message, code: 'TRACK_NOT_FOUND' };
    }

    // Validar estructura de respuesta Deezer
    const title = trackResponse?.title;
    const artist = trackResponse?.artist;
    const duration = trackResponse?.duration;
    const preview = trackResponse?.preview;

    if (!title || !artist || typeof duration !== 'number') {
      console.error('[resolveDeezerTrackHybrid] Respuesta Deezer inválida:', { trackResponse });
      return { ok: false, error: 'Respuesta de Deezer incompleta', code: 'INVALID_DEEZER_RESPONSE' };
    }

    const artistName = artist?.name;
    if (!artistName) {
      console.error('[resolveDeezerTrackHybrid] Artista sin nombre:', { artist });
      return { ok: false, error: 'Datos de artista incompletos', code: 'INVALID_ARTIST_DATA' };
    }

    if (!preview) {
      return { ok: false, error: 'Preview no disponible', code: 'NO_PREVIEW' };
    }

    // Intentar obtener audio completo via YouTube (requiere RAPIDAPI_KEY para el downloader)
    if (RAPIDAPI_KEY) {
      try {
        // Usar búsqueda híbrida: yt-search (sin API key) como principal, YouTube API como fallback
        const ytMatch = await searchYouTubeForTrack(title, artistName, duration);
        if (ytMatch) {
          const ytAudio = await resolveYouTubeAudio(ytMatch.videoId);
          if (ytAudio?.streamUrl) {
            return {
              ok: true,
              streamUrl: ytAudio.streamUrl,
              audioSource: 'full',
              resolvedFrom: 'youtube-downloader',
              originalSource: 'deezer',
              warning: undefined,
            };
          }
          const downloaderError = ytAudio?.error || 'Error desconocido del downloader';
          warnings.push(`YouTube video encontrado pero no se pudo obtener audio completo: ${downloaderError}`);
        } else {
          warnings.push('No se encontró video de YouTube coincidente (ni con yt-search ni con YouTube API)');
        }
      } catch (searchError) {
        // No romper el flujo si la búsqueda falla - usar preview como fallback
        const msg = searchError instanceof Error ? searchError.message : 'Error en búsqueda YouTube';
        warnings.push(`Error en búsqueda YouTube: ${msg}`);
        console.warn('[resolveDeezerTrackHybrid] Búsqueda YouTube falló:', { title, artistName, error: msg });
      }
    } else {
      warnings.push('RAPIDAPI_KEY no configurada (necesaria para YouTube downloader)');
    }

    // Si estamos en modo descarga, NO usar preview - devolver error claro
    if (forDownload) {
      const errorMsg = warnings.length > 0
        ? `No se puede descargar: audio completo no disponible. ${warnings.join(' ')}`
        : 'No se puede descargar: audio completo no disponible y RAPIDAPI_KEY no configurada';
      return {
        ok: false,
        error: errorMsg,
        code: 'FULL_AUDIO_UNAVAILABLE',
      };
    }

    // Para reproducción: usar preview como fallback
    return {
      ok: true,
      streamUrl: preview,
      audioSource: 'preview',
      resolvedFrom: 'deezer',
      originalSource: 'deezer',
      warning: 'Se reproduce el preview de 30s de Deezer porque no se pudo obtener el audio completo desde la fuente alternativa.',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[resolveDeezerTrackHybrid] Error inesperado:', { sourceId, error: msg, stack: error instanceof Error ? error.stack : undefined });
    return { ok: false, error: msg, code: 'RESOLVE_ERROR' };
  }
}