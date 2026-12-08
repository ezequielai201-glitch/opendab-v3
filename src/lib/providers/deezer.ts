import { fetchWithRetry } from '../cache-fetch';
import type { Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

const DEEZER_API_BASE = 'https://api.deezer.com';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;
// Usar el endpoint completo de la variable de entorno, o construir base + /stream
const YOUTUBE_DOWNLOADER_URL = process.env.RAPIDAPI_VIDEO_ENDPOINT || 'https://youtube-downloader-api.p.rapidapi.com/stream';
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const RAPIDAPI_HOST = process.env.RAPIDAPI_VIDEO_HOST || new URL(YOUTUBE_DOWNLOADER_URL).host;

interface DeezerSearchResponse {
  data: Array<{
    id: number;
    title: string;
    artist: { name: string };
    album: { title: string; cover_medium: string; cover_big: string };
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
  artist: { name: string };
  album: { title: string; cover_medium: string; cover_big: string };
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
    album: item.album.title,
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

function isValidDuration(seconds: number): boolean {
  return seconds >= 30 && seconds <= 7200;
}

async function searchYouTubeForTrack(title: string, artist: string, duration: number): Promise<{ videoId: string; title: string; duration: number } | null> {
  if (!YOUTUBE_API_KEY) return null;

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
        return {
          videoId: item.id,
          title: item.snippet.title,
          duration: ytDuration,
        };
      }
    }

    const firstValid = detailsResponse.items.find(item => isValidDuration(parseDuration(item.contentDetails.duration)));
    if (firstValid) {
      return {
        videoId: firstValid.id,
        title: firstValid.snippet.title,
        duration: parseDuration(firstValid.contentDetails.duration),
      };
    }

    return null;
  } catch {
    return null;
  }
}

interface YouTubeAudioResult {
  streamUrl: string | null;
  quality?: string;
  error?: string;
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
  if (!RAPIDAPI_KEY) return { streamUrl: null, error: 'RAPIDAPI_KEY no configurada' };

  const baseHeaders = {
    'X-RapidAPI-Key': RAPIDAPI_KEY,
    'X-RapidAPI-Host': RAPIDAPI_HOST,
  };

  const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const attempts: Array<{ name: string; url: string; init: RequestInit }> = [
    // Endpoint /stream (original)
    {
      name: 'GET /stream con videoId',
      url: (() => {
        const u = new URL(YOUTUBE_DOWNLOADER_URL);
        u.searchParams.set('id', videoId);
        u.searchParams.set('quality', 'highestaudio');
        return u.toString();
      })(),
      init: { method: 'GET', headers: baseHeaders },
    },
    {
      name: 'GET /stream con URL completa',
      url: (() => {
        const u = new URL(YOUTUBE_DOWNLOADER_URL);
        u.searchParams.set('url', youtubeUrl);
        u.searchParams.set('quality', 'highestaudio');
        return u.toString();
      })(),
      init: { method: 'GET', headers: baseHeaders },
    },
    {
      name: 'POST /stream JSON con videoId',
      url: YOUTUBE_DOWNLOADER_URL,
      init: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: videoId, quality: 'highestaudio' }),
      },
    },
    {
      name: 'POST /stream JSON con URL completa',
      url: YOUTUBE_DOWNLOADER_URL,
      init: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl, quality: 'highestaudio' }),
      },
    },
    // Endpoint /streamMedia (nuevo - youtube-video-downloader-and-stream-api)
    {
      name: 'GET /streamMedia con videoId',
      url: (() => {
        const u = new URL(YOUTUBE_DOWNLOADER_URL.replace('/stream', '/streamMedia'));
        u.searchParams.set('id', videoId);
        u.searchParams.set('quality', 'highestaudio');
        return u.toString();
      })(),
      init: { method: 'GET', headers: baseHeaders },
    },
    {
      name: 'GET /streamMedia con URL completa',
      url: (() => {
        const u = new URL(YOUTUBE_DOWNLOADER_URL.replace('/stream', '/streamMedia'));
        u.searchParams.set('url', youtubeUrl);
        u.searchParams.set('quality', 'highestaudio');
        return u.toString();
      })(),
      init: { method: 'GET', headers: baseHeaders },
    },
    {
      name: 'POST /streamMedia JSON con videoId',
      url: YOUTUBE_DOWNLOADER_URL.replace('/stream', '/streamMedia'),
      init: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: videoId, quality: 'highestaudio' }),
      },
    },
    {
      name: 'POST /streamMedia JSON con URL completa',
      url: YOUTUBE_DOWNLOADER_URL.replace('/stream', '/streamMedia'),
      init: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl, quality: 'highestaudio' }),
      },
    },
  ];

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
        const errorDetail = responseData
          ? ` | API response: ${JSON.stringify(responseData).slice(0, 500)}`
          : ` | Raw body: ${responseText.slice(0, 500)}`;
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
      continue;
    }
  }

  return { streamUrl: null, error: 'Todos los formatos de petición fallaron (probados: GET videoId, GET url, POST videoId, POST url). Verificar endpoint y parámetros.' };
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
    code: 'YOUTUBE_DOWNLOADER_FAILED',
  };
}

export async function searchDeezer(query: string, limit = 20): Promise<SearchResponse> {
  const warnings: string[] = [];

  try {
    const searchUrl = new URL(`${DEEZER_API_BASE}/search`);
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('limit', String(Math.min(limit, 100)));
    searchUrl.searchParams.set('output', 'json');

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

export async function resolveDeezerTrackHybrid(sourceId: string): Promise<ResolveAudioResponse> {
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

    if (YOUTUBE_API_KEY && RAPIDAPI_KEY) {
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
        warnings.push('No se encontró video de YouTube coincidente');
      }
    } else {
      if (!YOUTUBE_API_KEY) warnings.push('YOUTUBE_API_KEY no configurada');
      if (!RAPIDAPI_KEY) warnings.push('RAPIDAPI_KEY no configurada (necesaria para YouTube downloader)');
    }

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