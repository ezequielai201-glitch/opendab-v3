import { searchDeezer, resolveDeezerTrack, resolveDeezerTrackHybrid } from './deezer';
import type { Source, Track, SearchResponse, ResolveAudioResponse } from '../../types/media';

export async function searchAll(query: string, limit = 20): Promise<SearchResponse> {
  const result = await searchDeezer(query, limit);
  return {
    tracks: result.tracks.slice(0, limit),
    warnings: result.warnings,
  };
}

export async function resolveAudio(source: Source, sourceId: string, forDownload?: boolean): Promise<ResolveAudioResponse> {
  switch (source) {
    case 'deezer':
      return resolveDeezerTrackHybrid(sourceId, forDownload);
    default:
      return { ok: false, error: `Fuente no soportada: ${source}`, code: 'INVALID_SOURCE' };
  }
}

export { searchDeezer, resolveDeezerTrack, resolveDeezerTrackHybrid } from './deezer';