export type Source = 'deezer' | 'youtube';
export type SearchSource = Source | 'all';

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId?: number;
  album?: string;
  albumId?: number;
  duration?: number;
  artworkUrl?: string;
  source: Source;
  sourceId: string;
  trackPosition?: number;
}

export interface SearchResponse {
  tracks: Track[];
  warnings?: string[];
}

export type AudioSourceType = 'full' | 'preview' | 'fallback';

export interface ResolveAudioResponse {
  ok: boolean;
  streamUrl?: string;
  error?: string;
  code?: string;
  audioSource?: AudioSourceType;       // 'full' = audio completo, 'preview' = preview 30s, 'fallback' = fallback usado
  resolvedFrom?: string;                // 'deezer', 'youtube', 'spotify', 'youtube-downloader', etc.
  originalSource?: string;              // fuente original de la pista (deezer, spotify, youtube)
  warning?: string;                     // mensaje de advertencia si se usó fallback
}