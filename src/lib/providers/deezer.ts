import { fetchWithRetry } from '../cache-fetch';
import type { Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

const DEEZER_API_BASE = 'https://api.deezer.com';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;
// Usar el endpoint completo de la variable de entorno, o construir base + /stream
const YOUTUBE_DOWNLOADER_URL = process.env.RAPIDAPI_VIDEO_ENDPOINT || 'https://youtube-video-downloader-and-stream-api.p.rapidapi.com/stream';
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const RAPIDAPI_HOST = process.env.RAPIDAPI_VIDEO_HOST || new URL(YOUTUBE_DOWNLOADER_URL).host;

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

// Códigos de error estandarizados (basados en mp3-downloader-v2)
type DownloaderErrorCode =
  | 'INVALID_URL'
  | 'PRIVATE_VIDEO'
  | 'NO_AUDIO'
  | 'RATE_LIMIT'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR'
  | 'MISSING_API_KEY'
  | 'UNKNOWN_ERROR';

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
  return seconds >= 30 && seconds <= 7200;
}

/**
 * Busca videoId en YouTube usando yt-search (sin API key) como método principal.
 * Devuelve el video que mejor coincida por título, artista y duración.
 */
async function searchYouTubeForTrackNoApiKey(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  // Verificar caché primero
  const cached = getCachedVideoId(title, artist, duration);
  if (cached) {
    return { videoId: cached.videoId, title: cached.title, duration: cached.duration };
  }

  try {
    // Importación dinámica para evitar problemas de ESM/CommonJS
    const { default: ytSearch } = await import('yt-search');

    const query = `${title} ${artist} official audio`;
    const results = await ytSearch({ query, maxResults: 10 });

    if (!results?.videos?.length) return null;

    // Buscar la mejor coincidencia por duración (diferencia <= 30s)
    let bestMatch: { videoId: string; title: string; duration: number } | null = null;
    let bestDiff = Infinity;

    for (const video of results.videos) {
      if (!video.videoId || !video.duration) continue;

      const ytDuration = parseYtSearchDuration(video.duration);
      if (!isValidDuration(ytDuration)) continue;

      const durationDiff = Math.abs(ytDuration - duration);
      if (durationDiff <= 30 && durationDiff < bestDiff) {
        bestDiff = durationDiff;
        bestMatch = {
          videoId: video.videoId,
          title: video.title,
          duration: ytDuration,
        };
      }
    }

    // Si no hay coincidencia por duración, tomar el primer resultado válido
    if (!bestMatch) {
      for (const video of results.videos) {
        if (!video.videoId || !video.duration) continue;
        const ytDuration = parseYtSearchDuration(video.duration);
        if (isValidDuration(ytDuration)) {
          bestMatch = {
            videoId: video.videoId,
            title: video.title,
            duration: ytDuration,
          };
          break;
        }
      }
    }

    if (bestMatch) {
      // Guardar en caché
      setCachedVideoId(title, artist, duration, {
        videoId: bestMatch.videoId,
        title: bestMatch.title,
        duration: bestMatch.duration,
        timestamp: Date.now(),
      });
    }

    return bestMatch;
  } catch (error) {
    // Silenciar errores, se usará fallback
    return null;
  }
}

/**
 * Busca videoId en YouTube usando YouTube Data API (requiere YOUTUBE_API_KEY).
 * Método fallback cuando yt-search falla.
 */
async function searchYouTubeForTrackWithApiKey(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  if (!YOUTUBE_API_KEY) return null;

  // Verificar caché primero
  const cached = getCachedVideoId(title, artist, duration);
  if (cached) {
    return { videoId: cached.videoId, title: cached.title, duration: cached.duration };
  }

  try {
    const query = `${title} ${artist} official audio`;
    const searchUrl = new URL(`${YOUTUBE_API_BASE}/search`);
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('type', 'video');
    searchUrl.searchParams.set('videoCategoryId', '10');
    searchUrl.searchParams.set('maxResults', '5');
    searchUrl.searchParams.set('key', YOUTUBE_API_KEY);

    const searchResponse = await fetchWithRetry<YouTubeSearchResponse>(searchUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 8000,
    });

    if (searchResponse.error || !searchResponse.items?.length) return null;

    const videoIds = searchResponse.items.map((item) => item.id.videoId).join(',');
    const detailsUrl = new URL(`${YOUTUBE_API_BASE}/videos`);
    detailsUrl.searchParams.set('part', 'contentDetails,snippet');
    detailsUrl.searchParams.set('id', videoIds);
    detailsUrl.searchParams.set('key', YOUTUBE_API_KEY);

    const detailsResponse = await fetchWithRetry<YouTubeVideoResponse>(detailsUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 8000,
    });

    for (const item of detailsResponse.items) {
      const ytDuration = parseDuration(item.contentDetails.duration);
      if (!isValidDuration(ytDuration)) continue;

      const durationDiff = Math.abs(ytDuration - duration);
      if (durationDiff <= 30) {
        const result = {
          videoId: item.id,
          title: item.snippet.title,
          duration: ytDuration,
        };
        // Guardar en caché
        setCachedVideoId(title, artist, duration, {
          videoId: result.videoId,
          title: result.title,
          duration: result.duration,
          timestamp: Date.now(),
        });
        return result;
      }
    }

    const firstValid = detailsResponse.items.find(item => isValidDuration(parseDuration(item.contentDetails.duration)));
    if (firstValid) {
      const result = {
        videoId: firstValid.id,
        title: firstValid.snippet.title,
        duration: parseDuration(firstValid.contentDetails.duration),
      };
      // Guardar en caché
      setCachedVideoId(title, artist, duration, {
        videoId: result.videoId,
        title: result.title,
        duration: result.duration,
        timestamp: Date.now(),
      });
      return result;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Busca videoId combinando ambos métodos: primero yt-search (sin API key),
 * luego YouTube Data API como fallback.
 */
async function searchYouTubeForTrack(
  title: string,
  artist: string,
  duration: number
): Promise<{ videoId: string; title: string; duration: number } | null> {
  // Primero intentar sin API key (método principal)
  const result = await searchYouTubeForTrackNoApiKey(title, artist, duration);
  if (result) return result;

  // Fallback: YouTube Data API
  return searchYouTubeForTrackWithApiKey(title, artist, duration);
}

interface YouTubeAudioResult {
  streamUrl: string | null;
  quality?: string;
  error?: string;
  errorCode?: DownloaderErrorCode;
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
  if (!RAPIDAPI_KEY) return { streamUrl: null, error: 'RAPIDAPI_KEY no configurada', errorCode: 'MISSING_API_KEY' };

  const baseHeaders = {
    'X-RapidAPI-Key': RAPIDAPI_KEY,
    'X-RapidAPI-Host': RAPIDAPI_HOST,
  };

  // Parámetros correctos según mp3-downloader-v2-main y la API de youtube-video-downloader-and-stream-api
  const buildStreamUrl = (endpoint: string, params: Record<string, string>) => {
    const u = new URL(endpoint);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  };

  // Formatos de audio a probar (mp3, m4a) con calidades
  const audioFormats = [
    { format: 'mp3', audio_quality: '256k', quality: 'audio', quality_mode: 'audio' },
    { format: 'mp3', audio_quality: '128k', quality: 'audio', quality_mode: 'audio' },
    { format: 'm4a', audio_quality: '256k', quality: 'audio', quality_mode: 'audio' },
  ];

  const attempts: Array<{ name: string; url: string; init: RequestInit }> = [];

  // Endpoint /stream con parámetros correctos
  for (const fmt of audioFormats) {
    attempts.push({
      name: `GET /stream ${fmt.format} ${fmt.audio_quality}`,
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

  // Endpoint /streamMedia con parámetros correctos
  const streamMediaUrl = YOUTUBE_DOWNLOADER_URL.replace('/stream', '/streamMedia');
  for (const fmt of audioFormats) {
    attempts.push({
      name: `GET /streamMedia ${fmt.format} ${fmt.audio_quality}`,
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

  // Fallback: intentos legacy (id/url + quality=highestaudio) por compatibilidad
  const legacyParams = [
    { param: 'id', value: videoId },
    { param: 'url', value: `https://www.youtube.com/watch?v=${videoId}` },
  ];
  for (const legacy of legacyParams) {
    attempts.push({
      name: `GET /stream legacy ${legacy.param}`,
      url: buildStreamUrl(YOUTUBE_DOWNLOADER_URL, { [legacy.param]: legacy.value, quality: 'highestaudio' }),
      init: { method: 'GET', headers: baseHeaders },
    });
    attempts.push({
      name: `GET /streamMedia legacy ${legacy.param}`,
      url: buildStreamUrl(streamMediaUrl, { [legacy.param]: legacy.value, quality: 'highestaudio' }),
      init: { method: 'GET', headers: baseHeaders },
    });
  }

  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.url, {
        ...attempt.init,
        signal: AbortSignal.timeout(20000),
      });

      const responseText = await response.text();
      let responseData: YouTubeDownloaderResponse | null = null;

      try {
        responseData = responseText ? JSON.parse(responseText) : null;
      } catch {
        // No es JSON válido
      }

      if (!response.ok) {
        // Clasificar error para diagnóstico
        const classified = classifyDownloaderError(response.status, responseData);
        // Continuar al siguiente intento, pero loggear para diagnóstico final
        continue;
      }

      // Éxito HTTP 200: buscar URL en toda la estructura
      const errorMsg = responseData?.error || responseData?.message;
      if (errorMsg) {
        return { streamUrl: null, quality: responseData?.quality as string | undefined, error: errorMsg };
      }

      const { url: streamUrl, quality, debugKeys } = extractStreamUrl(responseData);

      if (!streamUrl) {
        // No se encontró URL: devolver diagnóstico con claves encontradas
        const sampleKeys = responseData && typeof responseData === 'object'
          ? Object.keys(responseData as object).slice(0, 30).join(', ')
          : 'respuesta no-JSON o vacía';
        return {
          streamUrl: null,
          quality: responseData?.quality as string | undefined,
          error: `Respuesta 200 sin URL de stream válida. ${debugKeys}. Primeras claves: ${sampleKeys}`,
        };
      }

      return { streamUrl, quality };
    } catch (error) {
      // Error de red/timeout: probar siguiente formato
      continue;
    }
  }

  // Si todos fallaron, intentar clasificar el último error conocido
  return { streamUrl: null, error: 'Todos los formatos de petición fallaron. Verificar endpoint, parámetros y RAPIDAPI_KEY.', errorCode: 'UNKNOWN_ERROR' };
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

    const { title, artist, duration, preview } = trackResponse;

    if (!preview) {
      return { ok: false, error: 'Preview no disponible', code: 'NO_PREVIEW' };
    }

    // Intentar obtener audio completo via YouTube (requiere RAPIDAPI_KEY para el downloader)
    if (RAPIDAPI_KEY) {
      // Usar búsqueda híbrida: yt-search (sin API key) como principal, YouTube API como fallback
      const ytMatch = await searchYouTubeForTrack(title, artist.name, duration);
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
    return { ok: false, error: error instanceof Error ? error.message : 'Error desconocido', code: 'RESOLVE_ERROR' };
  }
}