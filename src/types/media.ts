export type Source = 'deezer' | 'youtube' | 'spotify';
export type SearchSource = Source | 'all';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  artworkUrl?: string;
  source: Source;
  sourceId: string;
}

export interface SearchResponse {
  tracks: Track[];
  warnings?: string[];
}

export interface ResolveAudioResponse {
  ok: boolean;
  streamUrl?: string;
  error?: string;
  code?: string;
}