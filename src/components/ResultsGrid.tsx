'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { TrackCard } from './TrackCard';
import { ResultsToolbar } from './ResultsToolbar';
import type { Track } from '@/types/media';

interface ResultsGridProps {
  tracks: Track[];
  loading: boolean;
  currentTrackId: string | null;
  playing: boolean;
  playerLoading: boolean;
  onPlay: (track: Track, queue: Track[], startIndex: number) => void;
  onDownload: (track: Track) => void;
  downloadStates?: Map<string, { loading: boolean; error?: string }>;
  onArtistClick?: (artist: string, artistId?: number) => void | Promise<void>;
  onAlbumClick?: (album: string, albumId?: number) => void | Promise<void>;
}

export function ResultsGrid({
  tracks,
  loading,
  currentTrackId,
  playing,
  playerLoading,
  onPlay,
  onDownload,
  downloadStates = new Map(),
  onArtistClick,
  onAlbumClick,
}: ResultsGridProps) {
  const [displayTracks, setDisplayTracks] = useState<Track[]>(tracks);
  const prevTracksRef = useRef<Track[]>(tracks);

  // Sincronizar displayTracks cuando cambien los tracks originales (nueva búsqueda)
  useEffect(() => {
    const prevTracks = prevTracksRef.current;
    const hasChanged = prevTracks.length !== tracks.length ||
      prevTracks.some((t, i) => t.id !== tracks[i].id);
    if (hasChanged) {
      prevTracksRef.current = tracks;
      setDisplayTracks(tracks);
    }
  }, [tracks]);

  const handleTracksChange = useCallback((newTracks: Track[]) => {
    setDisplayTracks(newTracks);
  }, []);

  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Cargando resultados">
        {[...Array(8)].map((_, i) => (
          <article key={i} className="bg-card border border-card-border rounded-2xl overflow-hidden animate-pulse">
            <div className="aspect-square bg-muted" />
            <div className="p-4 space-y-3">
              <div className="h-5 bg-muted rounded w-3/4" />
              <div className="h-4 bg-muted rounded w-1/2" />
              <div className="h-4 bg-muted rounded w-1/3" />
              <div className="h-10 bg-muted rounded flex items-center justify-center gap-2 pt-2">
                <div className="h-8 bg-muted rounded w-1/2" />
                <div className="h-8 bg-muted rounded w-1/3" />
              </div>
            </div>
          </article>
        ))}
      </div>
    );
  }

  if (displayTracks.length === 0) {
    return (
      <div className="text-center py-16" role="status">
        <svg
          className="w-16 h-16 mx-auto text-muted-foreground/50 mb-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <p className="text-muted-foreground text-lg">No se encontraron resultados</p>
        <p className="text-sm text-muted-foreground/70 mt-1">Intenta con otros términos de búsqueda</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ResultsToolbar tracks={displayTracks} onTracksChange={handleTracksChange} />
      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        role="list"
        aria-label={`Resultados de búsqueda (${displayTracks.length} tracks)`}
      >
        {displayTracks.map((track, idx) => {
          const isPlayingTrack = currentTrackId === track.id && playing;
          const isLoadingTrack = currentTrackId === track.id && playerLoading;
          const downloadState = downloadStates.get(track.id);

          return (
            <TrackCard
              key={track.id}
              track={track}
              isPlaying={isPlayingTrack}
              isLoading={isLoadingTrack}
              onPlay={(t) => onPlay(t, displayTracks, idx)}
              onDownload={onDownload}
              downloadLoading={downloadState?.loading ?? false}
              downloadError={downloadState?.error}
              onArtistClick={onArtistClick}
              onAlbumClick={onAlbumClick}
            />
          );
        })}
      </div>
    </div>
  );
}