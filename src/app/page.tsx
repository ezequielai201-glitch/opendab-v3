'use client';

import { useState, useCallback, useMemo, useRef } from 'react';
import { useSearch } from '@/hooks/useSearch';
import { usePlayer } from '@/hooks/usePlayer';
import type { Track, SearchSource, ResolveAudioResponse } from '@/types/media';
import {
  Header,
  SearchSection,
  ResultsGrid,
  PlayerBar,
} from '@/components';

export default function Home() {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SearchSource>('all');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [downloadStates, setDownloadStates] = useState<Map<string, { loading: boolean; error?: string }>>(new Map());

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
  } = usePlayer();

  const debounceRef = useRef<NodeJS.Timeout | null>(null);

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const trimmed = value.trim();
      setDebouncedQuery(trimmed);
      if (trimmed) {
        search(trimmed, source);
      } else {
        clearSearch();
      }
    }, 300);
  }, [source, search, clearSearch]);

  const handleSearchSubmit = useCallback((value: string) => {
    const trimmed = value.trim();
    if (trimmed) {
      setDebouncedQuery(trimmed);
      search(trimmed, source);
    }
  }, [source, search]);

  const handleSourceChange = useCallback((newSource: SearchSource) => {
    setSource(newSource);
    if (debouncedQuery) {
      search(debouncedQuery, newSource);
    }
  }, [debouncedQuery, search]);

  const handleErrorDismiss = useCallback(() => {
    // Error will be cleared on next search or manually
  }, []);

  const handlePlay = useCallback(async (track: Track) => {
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
        setPlayerError(errorMsg);
        return;
      }

      await play(track.id, data.streamUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al reproducir';
      setPlayerError(message);
    }
  }, [currentTrackId, currentSrc, playing, pause, play, setPlayerError]);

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
        body: JSON.stringify({ trackId }),
      });

      const data: ResolveAudioResponse = await response.json();

      if (!data.ok || !data.streamUrl) {
        const errorMsg = data.error || 'No se pudo obtener la URL para descargar';
        setDownloadStates(prev => {
          const next = new Map(prev);
          next.set(trackId, { loading: false, error: errorMsg });
          return next;
        });
        setPlayerError(errorMsg);
        return;
      }

      const filename = `${track.artist} - ${track.title}.mp3`.replace(/[/\\?%*:|"<>]/g, '_');
      const success = await downloadTrack(trackId, data.streamUrl, filename);

      setDownloadStates(prev => {
        const next = new Map(prev);
        next.set(trackId, { loading: false, error: success ? undefined : 'Error al descargar' });
        return next;
      });

      if (!success) {
        setTimeout(() => {
          setDownloadStates(prev => {
            const next = new Map(prev);
            next.delete(trackId);
            return next;
          });
        }, 3000);
      } else {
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
      setPlayerError(message);
      setTimeout(() => {
        setDownloadStates(prev => {
          const next = new Map(prev);
          next.delete(trackId);
          return next;
        });
      }, 5000);
    }
  }, [downloadTrack, setPlayerError]);

  const handleStop = useCallback(() => {
    stop();
  }, [stop]);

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
          source={source}
          onSourceChange={handleSourceChange}
          warnings={warnings}
          error={searchError}
          loading={searchLoading}
          onErrorDismiss={handleErrorDismiss}
        />

        <ResultsGrid
          tracks={tracks}
          loading={searchLoading}
          currentTrackId={currentTrackId}
          playing={playing}
          playerLoading={playerLoading}
          onPlay={handlePlay}
          onDownload={handleDownload}
          downloadStates={downloadStates}
        />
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
      />
    </div>
  );
}