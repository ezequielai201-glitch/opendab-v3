'use client';

import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { useSearch } from '@/hooks/useSearch';
import { usePlayer } from '@/hooks/usePlayer';
import { useDiagnostic } from '@/components';
import type { Track, ResolveAudioResponse } from '@/types/media';
import {
  Header,
  SearchSection,
  ResultsGrid,
  PlayerBar,
  ArtistView,
  AlbumView,
} from '@/components';

interface DeezerArtist {
  id: number;
  name: string;
  picture_big?: string;
  picture_xl?: string;
  nb_fan?: number;
}

interface Album {
  id: string;
  title: string;
  artworkUrl?: string;
  releaseDate: string;
  trackCount: number;
  type: string;
  artistId: number;
  artistName: string;
}

export default function Home() {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [downloadStates, setDownloadStates] = useState<Map<string, { loading: boolean; error?: string }>>(new Map());

  // Drill-down navigation state
  const [viewMode, setViewMode] = useState<'search' | 'artist' | 'album'>('search');
  const [selectedArtist, setSelectedArtist] = useState<DeezerArtist | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);

  const {
    tracks,
    warnings,
    loading: searchLoading,
    error: searchError,
    search,
    clear: clearSearch,
  } = useSearch();

  const {
    playing,
    currentTrackId,
    currentSrc,
    progress,
    duration,
    volume,
    loading: playerLoading,
    error: playerError,
    play,
    pause,
    stop,
    seek,
    setVolume,
    download: downloadTrack,
    setError: setPlayerError,
    setOnDiagnostic,
    playNext,
    playPrev,
    queue,
    currentIndex,
  } = usePlayer();

  const { addToast } = useDiagnostic();

  // Connect usePlayer diagnostics to toast system
  useEffect(() => {
    setOnDiagnostic((event) => {
      addToast({
        level: event.level,
        action: event.action,
        trackTitle: event.trackTitle,
        source: event.source,
        message: event.message,
        details: [
          event.details,
          event.trackId ? `Track ID: ${event.trackId}` : null,
          `Paso: ${event.step}`,
          `Timestamp: ${new Date().toISOString()}`,
        ].filter(Boolean).join('\n'),
        dismissible: true,
      });
    });
  }, [setOnDiagnostic, addToast]);

  const debounceRef = useRef<NodeJS.Timeout | null>(null);

  // Show search warnings as diagnostic toasts
  useEffect(() => {
    if (warnings && warnings.length > 0) {
      warnings.forEach((w, i) => {
        addToast({
          level: 'warning',
          action: 'Buscar',
          source: 'deezer',
          message: w,
          details: `Fuente: deezer\nConsulta: "${debouncedQuery}"\nTimestamp: ${new Date().toISOString()}`,
          dismissible: true,
        });
      });
    }
  }, [warnings, debouncedQuery, addToast]);

  // Show search errors as diagnostic toasts
  useEffect(() => {
    if (searchError) {
      addToast({
        level: 'error',
        action: 'Buscar',
        source: 'deezer',
        message: searchError,
        details: `Fuente: deezer\nConsulta: "${debouncedQuery}"\nTimestamp: ${new Date().toISOString()}`,
        dismissible: true,
      });
    }
  }, [searchError, debouncedQuery, addToast]);

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const trimmed = value.trim();
      setDebouncedQuery(trimmed);
      if (trimmed) {
        search(trimmed);
      } else {
        clearSearch();
      }
    }, 300);
  }, [search, clearSearch]);

  const handleSearchSubmit = useCallback((value: string) => {
    const trimmed = value.trim();
    if (trimmed) {
      setDebouncedQuery(trimmed);
      search(trimmed);
    }
  }, [search]);

  const handleErrorDismiss = useCallback(() => {
    // Error will be cleared on next search or manually
  }, []);

  const handlePlay = useCallback(async (track: Track, queue?: Track[], startIndex?: number) => {
    if (currentTrackId === track.id) {
      if (playing) {
        pause();
      } else {
        if (currentSrc) {
          play(track.id, currentSrc);
        }
      }
      return;
    }

    try {
      const response = await fetch('/api/resolve-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId: track.id }),
      });

      const data: ResolveAudioResponse = await response.json();

      if (!data.ok || !data.streamUrl) {
        const errorMsg = data.error || 'No se pudo obtener la URL de reproducción';
        addToast({
          level: 'error',
          action: 'Reproducir',
          trackTitle: track.title,
          source: track.source,
          message: errorMsg,
          details: [
            `Pista: ${track.title} - ${track.artist}`,
            `ID: ${track.id}`,
            `Fuente: ${track.source}`,
            `Código: ${data.code || 'N/A'}`,
            `streamUrl: ${data.streamUrl ? 'presente' : 'ausente'}`,
            `Status HTTP: ${response.status}`,
            `Timestamp: ${new Date().toISOString()}`,
          ].join('\n'),
          dismissible: true,
        });
        setPlayerError(errorMsg);
        return;
      }

      await play(track.id, data.streamUrl, queue, startIndex);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al reproducir';
      addToast({
        level: 'error',
        action: 'Reproducir',
        trackTitle: track.title,
        source: track.source,
        message,
        details: [
          `Pista: ${track.title} - ${track.artist}`,
          `ID: ${track.id}`,
          `Fuente: ${track.source}`,
          `Error: ${message}`,
          `Timestamp: ${new Date().toISOString()}`,
        ].join('\n'),
        dismissible: true,
      });
      setPlayerError(message);
    }
  }, [currentTrackId, currentSrc, playing, pause, play, setPlayerError, addToast]);

  const handleDownload = useCallback(async (track: Track) => {
    const trackId = track.id;
    setDownloadStates(prev => {
      const next = new Map(prev);
      next.set(trackId, { loading: true, error: undefined });
      return next;
    });

    try {
      const response = await fetch('/api/resolve-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId, forDownload: true }),
      });

      const data: ResolveAudioResponse = await response.json();

      if (!data.ok || !data.streamUrl) {
        const errorMsg = data.error || 'No se pudo obtener la URL para descargar';
        setDownloadStates(prev => {
          const next = new Map(prev);
          next.set(trackId, { loading: false, error: errorMsg });
          return next;
        });
        addToast({
          level: 'error',
          action: 'Descargar',
          trackTitle: track.title,
          source: track.source,
          message: errorMsg,
          details: [
            `Pista: ${track.title} - ${track.artist}`,
            `ID: ${track.id}`,
            `Fuente: ${track.source}`,
            `Código: ${data.code || 'N/A'}`,
            `streamUrl: ${data.streamUrl ? 'presente' : 'ausente'}`,
            `Status HTTP: ${response.status}`,
            `Timestamp: ${new Date().toISOString()}`,
          ].join('\n'),
          dismissible: true,
        });
        setPlayerError(errorMsg);
        return;
      }

      // Verificar que no sea una URL de preview (cdnt-preview.dzcdn.net)
      try {
        const url = new URL(data.streamUrl);
        if (url.hostname.includes('cdnt-preview.dzcdn.net') || url.hostname.includes('preview.deezer.com')) {
          const errorMsg = 'No se puede descargar: la URL resuelta es un preview de 30s, no el audio completo';
          setDownloadStates(prev => {
            const next = new Map(prev);
            next.set(trackId, { loading: false, error: errorMsg });
            return next;
          });
          addToast({
            level: 'error',
            action: 'Descargar',
            trackTitle: track.title,
            source: track.source,
            message: errorMsg,
            details: [
              `Pista: ${track.title} - ${track.artist}`,
              `ID: ${track.id}`,
              `Fuente: ${track.source}`,
              `URL detectada como preview: ${data.streamUrl}`,
              `Timestamp: ${new Date().toISOString()}`,
            ].join('\n'),
            dismissible: true,
          });
          setPlayerError(errorMsg);
          return;
        }
      } catch {
        // URL parsing failed, continue anyway
      }

      const filename = `${track.artist} - ${track.title}.mp3`.replace(/[/\\?%*:|"<>]/g, '_');
      const success = await downloadTrack(trackId, data.streamUrl, filename, {
        title: track.title,
        artist: track.artist,
        album: track.album,
        artworkUrl: track.artworkUrl,
        trackPosition: track.trackPosition,
      });

      setDownloadStates(prev => {
        const next = new Map(prev);
        next.set(trackId, { loading: false, error: success ? undefined : 'Error al descargar' });
        return next;
      });

      if (!success) {
        addToast({
          level: 'error',
          action: 'Descargar',
          trackTitle: track.title,
          source: track.source,
          message: 'La descarga falló después de obtener la URL',
          details: [
            `Pista: ${track.title} - ${track.artist}`,
            `ID: ${track.id}`,
            `Fuente: ${track.source}`,
            `Archivo: ${filename}`,
            `URL proxy: /api/proxy?url=...&download=1`,
            `Timestamp: ${new Date().toISOString()}`,
          ].join('\n'),
          dismissible: true,
        });
        setTimeout(() => {
          setDownloadStates(prev => {
            const next = new Map(prev);
            next.delete(trackId);
            return next;
          });
        }, 3000);
      } else {
        addToast({
          level: 'info',
          action: 'Descargar',
          trackTitle: track.title,
          source: track.source,
          message: 'Descarga iniciada correctamente',
          details: [
            `Pista: ${track.title} - ${track.artist}`,
            `Archivo: ${filename}`,
            `Timestamp: ${new Date().toISOString()}`,
          ].join('\n'),
          dismissible: true,
        });
        setDownloadStates(prev => {
          const next = new Map(prev);
          next.delete(trackId);
          return next;
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error en descarga';
      setDownloadStates(prev => {
        const next = new Map(prev);
        next.set(trackId, { loading: false, error: message });
        return next;
      });
      addToast({
        level: 'error',
        action: 'Descargar',
        trackTitle: track.title,
        source: track.source,
        message,
        details: [
          `Pista: ${track.title} - ${track.artist}`,
          `ID: ${track.id}`,
          `Fuente: ${track.source}`,
          `Error: ${message}`,
          `Timestamp: ${new Date().toISOString()}`,
        ].join('\n'),
        dismissible: true,
      });
      setPlayerError(message);
      setTimeout(() => {
        setDownloadStates(prev => {
          const next = new Map(prev);
          next.delete(trackId);
          return next;
        });
      }, 5000);
    }
  }, [downloadTrack, setPlayerError, addToast]);

  const handleStop = useCallback(() => {
    stop();
  }, [stop]);

  // Drill-down handlers
  const handleArtistClick = useCallback(async (artistName: string, artistId?: number) => {
    if (!artistId) return;
    try {
      const response = await fetch(`/api/deezer/artist/${artistId}`);
      const data = await response.json();

      if (!data.ok) {
        throw new Error(data.error || 'Error al cargar artista');
      }

      setSelectedArtist(data.artist);
      setViewMode('artist');
      setSelectedAlbum(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al cargar artista';
      addToast({
        level: 'error',
        action: 'Navegar',
        trackTitle: artistName,
        source: 'deezer',
        message: 'No se pudo cargar el artista',
        details: message,
        dismissible: true,
      });
    }
  }, [addToast]);

  const handleAlbumClick = useCallback((album: Album) => {
    setSelectedAlbum(album);
    setViewMode('album');
  }, []);

  const handleBackToSearch = useCallback(() => {
    setViewMode('search');
    setSelectedArtist(null);
    setSelectedAlbum(null);
  }, []);

  const handleBackToArtist = useCallback(() => {
    setViewMode('artist');
    setSelectedAlbum(null);
  }, []);

  const currentTrack = useMemo(() => {
    if (!currentTrackId) return null;
    return tracks.find(t => t.id === currentTrackId) || null;
  }, [currentTrackId, tracks]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <main className="flex-1 flex flex-col max-w-7xl mx-auto w-full px-4 py-8">
        <Header />

        <SearchSection
          query={query}
          onQueryChange={handleQueryChange}
          onSearch={handleSearchSubmit}
          warnings={warnings}
          error={searchError}
          loading={searchLoading}
          onErrorDismiss={handleErrorDismiss}
        />

        {viewMode === 'search' && (
          <ResultsGrid
            tracks={tracks}
            loading={searchLoading}
            currentTrackId={currentTrackId}
            playing={playing}
            playerLoading={playerLoading}
            onPlay={handlePlay}
            onDownload={handleDownload}
            downloadStates={downloadStates}
            onArtistClick={handleArtistClick}
            onAlbumClick={(albumTitle, albumId) => {
              // Para navegar desde el álbum en la vista de búsqueda, necesitamos buscar el álbum en Deezer
              const track = tracks.find(t => t.album === albumTitle && t.albumId === albumId);
              if (track) {
                handleAlbumClick({
                  id: `deezer:album:${albumId}`,
                  title: albumTitle,
                  artworkUrl: track.artworkUrl,
                  releaseDate: '', // Se obtendrá en AlbumView
                  trackCount: 0,
                  type: 'album',
                  artistId: track.artistId || 0,
                  artistName: track.artist,
                });
              }
            }}
          />
        )}

        {viewMode === 'artist' && selectedArtist && (
          <ArtistView
            artist={selectedArtist}
            onBack={handleBackToSearch}
            onAlbumClick={handleAlbumClick}
          />
        )}

        {viewMode === 'album' && selectedAlbum && (
          <AlbumView
            album={selectedAlbum}
            onBack={handleBackToArtist}
            onPlay={handlePlay}
            onDownload={handleDownload}
            currentTrackId={currentTrackId}
            playing={playing}
            playerLoading={playerLoading}
            downloadStates={downloadStates}
          />
        )}
      </main>

      <PlayerBar
        currentTrack={currentTrack}
        playing={playing}
        progress={progress}
        duration={duration}
        volume={volume}
        loading={playerLoading}
        error={playerError}
        onPlay={() => currentTrack && handlePlay(currentTrack)}
        onPause={pause}
        onStop={handleStop}
        onSeek={seek}
        onVolumeChange={setVolume}
        onPrev={playPrev}
        onNext={playNext}
        queue={queue}
        currentIndex={currentIndex}
        hasQueue={queue.length > 0}
      />
    </div>
  );
}