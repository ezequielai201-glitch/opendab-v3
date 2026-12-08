'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect, useCallback, useRef } from 'react';
import { TrackCard } from './TrackCard';
import { ResultsToolbar } from './ResultsToolbar';
import type { Track } from '@/types/media';
import { type Album } from './ArtistView';
import { extractApiErrorMessage } from '@/lib/error-utils';

interface AlbumViewProps {
  album: Album;
  onBack: () => void;
  onPlay: (track: Track, queue: Track[], startIndex: number) => void;
  onDownload: (track: Track) => void;
  currentTrackId: string | null;
  playing: boolean;
  playerLoading: boolean;
  downloadStates?: Map<string, { loading: boolean; error?: string }>;
}

export function AlbumView({
  album,
  onBack,
  onPlay,
  onDownload,
  currentTrackId,
  playing,
  playerLoading,
  downloadStates = new Map(),
}: AlbumViewProps) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [displayTracks, setDisplayTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const prevTracksRef = useRef<Track[]>([]);

  // Extraer albumId del formato "deezer:album:123"
  const rawAlbumId = album.id.replace('deezer:album:', '');
  const numericAlbumId = parseInt(rawAlbumId, 10);
  const isValidAlbumId = !isNaN(numericAlbumId) && numericAlbumId > 0;
  const albumId = isValidAlbumId ? String(numericAlbumId) : rawAlbumId;

  // Datos de fallback del álbum padre
  const fallbackAlbumTitle = album.title ?? 'Álbum sin título';
  const fallbackArtistName = album.artistName ?? 'Artista desconocido';
  const fallbackArtworkUrl = album.artworkUrl;
  const fallbackReleaseDate = album.releaseDate ?? '';
  const fallbackTrackCount = album.trackCount ?? 0;
  const fallbackType = album.type ?? 'album';

  const fetchTracks = useCallback(async () => {
    // Validar albumId antes de hacer la petición
    if (!isValidAlbumId) {
      setError('ID de álbum inválido');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const url = new URL(`/api/deezer/album/${albumId}/tracks`, window.location.origin);
      url.searchParams.set('limit', '200');

      const response = await fetch(url);

      if (!response.ok) {
        const contentType = response.headers.get('content-type') || '';
        let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
        if (contentType.includes('application/json')) {
          try {
            const errorData = await response.json();
            const extracted = extractApiErrorMessage(errorData);
            if (extracted) errorMessage = extracted;
          } catch {
            // Ignore JSON parse error, use status text
          }
        }
        throw new Error(errorMessage);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await response.text();
        throw new Error(`Respuesta no-JSON (${contentType || 'sin content-type'}): ${text.slice(0, 200)}`);
      }

      const data = await response.json();

      if (!data.ok) {
        throw new Error(data.error || 'Error al cargar temas');
      }

      setTracks(data.tracks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar temas');
    } finally {
      setLoading(false);
    }
  }, [albumId, isValidAlbumId]);

  useEffect(() => {
    fetchTracks();
  }, [fetchTracks]);

  useEffect(() => {
    const prevTracks = prevTracksRef.current;
    const hasChanged = prevTracks.length !== tracks.length ||
      prevTracks.some((t, i) => t.id !== tracks[i]?.id);
    if (hasChanged) {
      prevTracksRef.current = tracks;
      setDisplayTracks(tracks);
    }
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  }, [tracks]);

  const handleTracksChange = useCallback((newTracks: Track[]) => {
    setDisplayTracks(newTracks);
  }, []);

  const formatDate = (dateStr: string): string => {
    try {
      const year = dateStr.split('-')[0];
      return year || dateStr;
    } catch {
      return dateStr;
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-2 rounded-lg bg-secondary hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Volver al artista"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <p className="text-sm text-muted-foreground">Cargando...</p>
            <h1 className="text-2xl font-bold truncate">{fallbackAlbumTitle}</h1>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Cargando temas">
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
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-2 rounded-lg bg-secondary hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Volver al artista"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <p className="text-sm text-muted-foreground">{fallbackArtistName}</p>
            <h1 className="text-2xl font-bold truncate">{fallbackAlbumTitle}</h1>
          </div>
        </div>
        <div className="p-4 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive" role="alert">
          <p className="font-medium">Error al cargar temas</p>
          <p className="text-sm mt-1">{error}</p>
          <button
            onClick={fetchTracks}
            className="mt-2 px-3 py-1.5 text-sm bg-destructive text-white rounded-lg hover:bg-destructive/90"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (tracks.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-2 rounded-lg bg-secondary hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Volver al artista"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex items-center gap-4">
            {fallbackArtworkUrl && (
              <img
                src={fallbackArtworkUrl}
                alt=""
                className="w-20 h-20 rounded-xl object-cover"
                loading="lazy"
              />
            )}
            <div>
              <p className="text-sm text-muted-foreground">{fallbackArtistName}</p>
              <h1 className="text-2xl font-bold truncate">{fallbackAlbumTitle}</h1>
            </div>
          </div>
        </div>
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
          <p className="text-muted-foreground text-lg">Este álbum no tiene temas</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header con botón volver */}
      <div className="flex items-start gap-4">
        <button
          onClick={onBack}
          className="p-2 rounded-lg bg-secondary hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring mt-1"
          aria-label="Volver al artista"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex items-center gap-4 flex-1 min-w-0">
          {fallbackArtworkUrl && (
            <img
              src={fallbackArtworkUrl}
              alt=""
              className="w-24 h-24 rounded-xl object-cover flex-shrink-0"
              loading="lazy"
            />
          )}
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">{fallbackArtistName}</p>
            <h1 className="text-2xl font-bold truncate">{fallbackAlbumTitle}</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {formatDate(fallbackReleaseDate)} • {fallbackTrackCount} tema{fallbackTrackCount !== 1 ? 's' : ''} • {fallbackType === 'album' ? 'Álbum' : fallbackType === 'ep' ? 'EP' : fallbackType === 'single' ? 'Single' : fallbackType}
            </p>
          </div>
        </div>
      </div>

      {/* Toolbar + Grid */}
      <div className="space-y-4">
        <ResultsToolbar tracks={displayTracks} onTracksChange={handleTracksChange} />
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          role="list"
          aria-label={`Temas de ${fallbackAlbumTitle} (${displayTracks.length} tracks)`}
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
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}