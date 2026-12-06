import { fetchWithRetry } from '../cache-fetch';
import type { Source, Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

const DEEZER_API_BASE = 'https://api.deezer.com';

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

    return { ok: true, streamUrl: response.preview };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Error desconocido', code: 'RESOLVE_ERROR' };
  }
}