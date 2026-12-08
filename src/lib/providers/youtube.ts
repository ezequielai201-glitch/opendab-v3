import { fetchWithRetry } from '../cache-fetch';
import type { Source, Track, SearchResponse } from '../../types/media';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;
const VIDEO_CATEGORY_ID_MUSIC = '10';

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

function mapToTrack(item: YouTubeSearchResponse['items'][0]): Track | null {
  const duration = parseDuration(item.contentDetails.duration);
  if (!isValidDuration(duration)) return null;

  return {
    id: `youtube:${item.id.videoId}`,
    title: item.snippet.title,
    artist: item.snippet.channelTitle,
    duration,
    artworkUrl: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.medium?.url || item.snippet.thumbnails.default?.url,
    source: 'youtube',
    sourceId: item.id.videoId,
  };
}

export async function searchYouTube(query: string, limit = 20): Promise<SearchResponse> {
  const warnings: string[] = [];

  // TypeScript narrows YOUTUBE_API_KEY after this check, but not in nested functions
  const apiKey: string = YOUTUBE_API_KEY!;
  if (!apiKey) {
    warnings.push('YouTube: API key no configurada (YOUTUBE_API_KEY)');
    return { tracks: [], warnings };
  }

  /**
   * Ejecuta la búsqueda con o sin filtro de categoría.
   * Primero intenta con categoría 'Music' (10), y si no hay resultados, reintenta sin filtro.
   */
  async function doSearch(useCategoryFilter: boolean): Promise<{ tracks: Track[]; warnings: string[] }> {
    const searchUrl = new URL(`${YOUTUBE_API_BASE}/search`);
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('type', 'video');
    if (useCategoryFilter) {
      searchUrl.searchParams.set('videoCategoryId', VIDEO_CATEGORY_ID_MUSIC);
    }
    searchUrl.searchParams.set('maxResults', String(Math.min(limit, 50)));
    searchUrl.searchParams.set('key', apiKey);

    const searchResponse = await fetchWithRetry<YouTubeSearchResponse>(searchUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 8000,
    });

    if (searchResponse.error) {
      const reason = searchResponse.error.errors?.[0]?.reason;
      const code = searchResponse.error.code;
      const message = searchResponse.error.message ?? 'Error desconocido de YouTube API';

      // Manejo específico de errores conocidos de YouTube API
      if (reason === 'quotaExceeded' || code === 403) {
        throw new Error('YouTube: Cuota de API excedida (quotaExceeded)');
      }
      if (code === 429) {
        throw new Error('YouTube: Demasiadas solicitudes (rate limit)');
      }
      if (code === 400) {
        throw new Error(`YouTube: Parámetros inválidos - ${message}`);
      }
      // Error genérico con el mensaje de la API
      throw new Error(`YouTube: ${message}`);
    }

    const videoIds = searchResponse.items.map((item) => item.id.videoId).join(',');
    if (!videoIds) return { tracks: [], warnings: [] };

    const detailsUrl = new URL(`${YOUTUBE_API_BASE}/videos`);
    detailsUrl.searchParams.set('part', 'contentDetails,snippet');
    detailsUrl.searchParams.set('id', videoIds);
    detailsUrl.searchParams.set('key', apiKey);

    const detailsResponse = await fetchWithRetry<YouTubeVideoResponse>(detailsUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 8000,
    });

    const tracks: Track[] = [];
    for (const item of detailsResponse.items) {
      const track = mapToTrack({
        id: { videoId: item.id },
        snippet: item.snippet,
        contentDetails: item.contentDetails,
      });
      if (track) tracks.push(track);
    }

    return { tracks: tracks.slice(0, limit), warnings: [] };
  }

  try {
    // Primer intento: con filtro de categoría Music
    let result = await doSearch(true);

    // Si no hay resultados, reintentar sin filtro de categoría
    // (algunos videos de música no están categorizados como 'Music' en YouTube)
    if (result.tracks.length === 0) {
      result = await doSearch(false);
    }

    return { tracks: result.tracks, warnings: [...warnings, ...result.warnings] };
  } catch (error) {
    // El error ya viene formateado como string legible desde doSearch
    warnings.push(error instanceof Error ? error.message : 'Error desconocido');
    return { tracks: [], warnings };
  }
}