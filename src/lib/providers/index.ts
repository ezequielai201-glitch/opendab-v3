import { searchYouTube } from './youtube';
import { searchDeezer, resolveDeezerTrack, resolveDeezerTrackHybrid } from './deezer';
import { searchSpotify, resolveSpotifyTrack } from './spotify';
import type { Source, Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

export async function searchAll(query: string, limit = 20): Promise<SearchResponse> {
  const results = await Promise.allSettled([
    searchYouTube(query, limit),
    searchDeezer(query, limit),
    searchSpotify(query, limit),
  ]);

  const allTracks: Track[] = [];
  const allWarnings: string[] = [];

  for (const result of results) {
    if (result.status === 'fulfilled') {
      allTracks.push(...result.value.tracks);
      if (result.value.warnings) allWarnings.push(...result.value.warnings);
    } else {
      allWarnings.push(`Provider error: ${result.reason instanceof Error ? result.reason.message : 'Unknown error'}`);
    }
  }

  const seen = new Set<string>();
  const deduplicated = allTracks.filter((track) => {
    const key = `${track.source}:${track.sourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    tracks: deduplicated.slice(0, limit),
    warnings: allWarnings.length > 0 ? allWarnings : undefined,
  };
}

export async function resolveAudio(source: Source, sourceId: string): Promise<ResolveAudioResponse> {
  switch (source) {
    case 'deezer':
      return resolveDeezerTrackHybrid(sourceId);
    case 'spotify':
      return resolveSpotifyTrack(sourceId);
    case 'youtube':
      return { ok: false, error: 'YouTube no soporta resolución directa de audio', code: 'NOT_SUPPORTED' };
    default:
      return { ok: false, error: `Fuente no soportada: ${source}`, code: 'INVALID_SOURCE' };
  }
}

export { searchYouTube } from './youtube';
export { searchDeezer, resolveDeezerTrack, resolveDeezerTrackHybrid } from './deezer';
export { searchSpotify, resolveSpotifyTrack } from './spotify';