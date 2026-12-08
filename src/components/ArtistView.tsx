'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect, useCallback, useRef } from 'react';
import { AlbumCard } from './AlbumCard';
import { extractApiErrorMessage } from '@/lib/error-utils';

export interface Artist {
  id: number;
  name: string;
  picture_big?: string;
  picture_xl?: string;
  nb_fan?: number;
}

export interface Album {
  id: string;
  title: string;
  artworkUrl?: string;
  releaseDate: string;
  trackCount: number;
  type: string;
  artistId: number;
  artistName: string;
}

interface ArtistViewProps {
  artist: Artist;
  onBack: () => void;
  onAlbumClick: (album: Album) => void;
}

export function ArtistView({ artist, onBack, onAlbumClick }: ArtistViewProps) {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const indexRef = useRef(0);
  const albumsLengthRef = useRef(0);

  const fetchAlbums = useCallback(async (reset = false) => {
    if (reset) {
      indexRef.current = 0;
      setAlbums([]);
      albumsLengthRef.current = 0;
    }
    setLoading(true);
    setError(null);

    try {
      const url = new URL(`/api/deezer/artist/${artist.id}/albums`, window.location.origin);
      url.searchParams.set('limit', '50');
      url.searchParams.set('index', String(indexRef.current));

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
        throw new Error(data.error || 'Error al cargar álbumes');
      }

      if (reset || indexRef.current === 0) {
        setAlbums(data.albums);
        albumsLengthRef.current = data.albums.length;
      } else {
        setAlbums((prev) => [...prev, ...data.albums]);
        albumsLengthRef.current += data.albums.length;
      }
      setTotal(data.total);
      setHasMore(data.albums.length === 50 && albumsLengthRef.current + data.albums.length < data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar álbumes');
    } finally {
      setLoading(false);
    }
  }, [artist.id]);

  useEffect(() => {
    fetchAlbums(true);
  }, [artist.id, fetchAlbums]);

  const handleLoadMore = useCallback(() => {
    indexRef.current += 50;
    fetchAlbums(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  }, [fetchAlbums]);

  const formatDate = (dateStr: string): string => {
    try {
      const year = dateStr.split('-')[0];
      return year || dateStr;
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="space-y-6" role="region" aria-label={`Álbumes de ${artist.name}`}>
      {/* Header con botón volver */}
      <div className="flex items-center gap-4">
        <button
          onClick={onBack}
          className="p-2 rounded-lg bg-secondary hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Volver a resultados"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1 min-w-0">
          {artist.picture_big && (
            <img
              src={artist.picture_big}
              alt=""
              className="w-20 h-20 rounded-xl object-cover"
              loading="lazy"
            />
          )}
          <div>
            <h1 className="text-2xl font-bold truncate">{artist.name}</h1>
            {artist.nb_fan && (
              <p className="text-sm text-muted-foreground">{artist.nb_fan.toLocaleString()} fans</p>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive" role="alert">
          <p className="font-medium">Error al cargar álbumes</p>
          <p className="text-sm mt-1">{error}</p>
          <button
            onClick={() => fetchAlbums(true)}
            className="mt-2 px-3 py-1.5 text-sm bg-destructive text-white rounded-lg hover:bg-destructive/90"
          >
            Reintentar
          </button>
        </div>
      )}

      {loading && albums.length === 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Cargando álbumes">
          {[...Array(8)].map((_, i) => (
            <article key={i} className="bg-card border border-card-border rounded-2xl overflow-hidden animate-pulse">
              <div className="aspect-square bg-muted" />
              <div className="p-4 space-y-3">
                <div className="h-5 bg-muted rounded w-3/4" />
                <div className="h-4 bg-muted rounded w-1/2" />
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && albums.length === 0 && !error && (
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
          <p className="text-muted-foreground text-lg">Este artista no tiene álbumes</p>
        </div>
      )}

      {albums.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" role="list" aria-label={`Álbumes (${albums.length} de ${total})`}>
            {albums.map((album) => (
              <AlbumCard
                key={album.id}
                album={album}
                onClick={() => onAlbumClick(album)}
                fallbackArtistName={artist.name}
              />
            ))}
          </div>

          {hasMore && (
            <div className="text-center">
              <button
                onClick={handleLoadMore}
                disabled={loading}
                className="px-6 py-2.5 bg-secondary text-foreground border border-border rounded-xl hover:bg-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'Cargando...' : 'Cargar más álbumes'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}