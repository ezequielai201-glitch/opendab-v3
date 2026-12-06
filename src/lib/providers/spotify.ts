import { fetchWithRetry } from '../cache-fetch';
import type { Source, Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

const SPOTIFY_DOWNLOADER_BASE = 'https://spotify-downloader9.p.rapidapi.com';
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;

interface SpotifyTrackResponse {
  id: string;
  name: string;
  artists: Array<{ name: string }>;
  album: { name: string; images: Array<{ url: string }> };
  duration_ms: number;
  preview_url: string | null;
  external_urls: { spotify: string };
  error?: string;
}

interface SpotifySearchResponse {
  tracks: { items: SpotifyTrackResponse[]; total: number };
  error?: { message: string; status: number };
}

function mapToTrack(item: SpotifyTrackResponse): Track {
  return {
    id: `spotify:${item.id}`,
    title: item.name,
    artist: item.artists.map((a) => a.name).join(', '),
    album: item.album.name,
    duration: Math.floor(item.duration_ms / 1000),
    artworkUrl: item.album.images[0]?.url,
    source: 'spotify',
    sourceId: item.id,
  };
}

export async function searchSpotify(query: string, limit = 20): Promise<SearchResponse> {
  const warnings: string[] = [];

  if (!RAPIDAPI_KEY) {
    warnings.push('Spotify: Búsqueda textual no disponible sin RAPIDAPI_KEY (spotify-downloader9)');
    return { tracks: [], warnings };
  }

  try {
    const searchUrl = new URL(`${SPOTIFY_DOWNLOADER_BASE}/search`);
    searchUrl.searchParams.set('query', query);
    searchUrl.searchParams.set('type', 'track');
    searchUrl.searchParams.set('limit', String(Math.min(limit, 50)));

    const response = await fetchWithRetry<SpotifySearchResponse>(searchUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 8000,
      headers: {
        'X-RapidAPI-Key': RAPIDAPI_KEY,
        'X-RapidAPI-Host': 'spotify-downloader9.p.rapidapi.com',
      },
    });

    if (response.error) {
      warnings.push(`Spotify: ${response.error.message}`);
      return { tracks: [], warnings };
    }

    const tracks = response.tracks.items
      .filter((item) => item.duration_ms > 0)
      .slice(0, limit)
      .map(mapToTrack);

    return { tracks, warnings };
  } catch (error) {
    warnings.push(`Spotify: ${error instanceof Error ? error.message : 'Error desconocido'}`);
    return { tracks: [], warnings };
  }
}

export async function resolveSpotifyTrack(sourceId: string): Promise<ResolveAudioResponse> {
  if (!RAPIDAPI_KEY) {
    return { ok: false, error: 'RAPIDAPI_KEY no configurada', code: 'NO_API_KEY' };
  }

  try {
    const trackUrl = new URL(`${SPOTIFY_DOWNLOADER_BASE}/download`);
    trackUrl.searchParams.set('id', sourceId);

    const response = await fetchWithRetry<{ download_url?: string; error?: string }>(trackUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 15000,
      headers: {
        'X-RapidAPI-Key': RAPIDAPI_KEY,
        'X-RapidAPI-Host': 'spotify-downloader9.p.rapidapi.com',
      },
    });

    if (response.error || !response.download_url) {
      return { ok: false, error: response.error || 'No se obtuvo URL de descarga', code: 'NO_DOWNLOAD_URL' };
    }

    return { ok: true, streamUrl: response.download_url };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Error desconocido', code: 'RESOLVE_ERROR' };
  }
}