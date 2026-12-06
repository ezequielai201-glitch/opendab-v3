'use client';

import { useState, useCallback, useMemo } from 'react';
import { useSearch } from '@/hooks/useSearch';
import { usePlayer } from '@/hooks/usePlayer';
import type { Track, SearchSource } from '@/types/media';

const SOURCES: { value: SearchSource; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'deezer', label: 'Deezer' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'spotify', label: 'Spotify' },
];

export default function Home() {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SearchSource>('all');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const { tracks, warnings, loading, error, search, clear } = useSearch();
  const { playing, currentTrackId, progress, duration, volume, loading: playerLoading, error: playerError, play, pause, stop, seek, setVolume, download } = usePlayer();

  const handleSearch = useCallback((value: string) => {
    setQuery(value);
    const timer = setTimeout(() => {
      setDebouncedQuery(value.trim());
      search(value.trim(), source);
    }, 300);
    return () => clearTimeout(timer);
  }, [source, search]);

  const handleSourceChange = useCallback((newSource: SearchSource) => {
    setSource(newSource);
    if (debouncedQuery) {
      search(debouncedQuery, newSource);
    }
  }, [debouncedQuery, search]);

  const handlePlay = useCallback((track: Track) => {
    if (currentTrackId === track.id && playing) {
      pause();
    } else if (currentTrackId === track.id && !playing) {
      // Resume not directly supported, would need to store src
      // For simplicity, re-play
      if (track.source === 'deezer' || track.source === 'spotify') {
        // Would need to resolve first - simplified for demo
      }
    } else {
      // Need to resolve audio first for non-deezer
      // This is a simplified version - in real app, call /api/resolve-audio
    }
  }, [currentTrackId, playing, pause]);

  const handleDownload = useCallback(async (track: Track) => {
    // In real app, resolve audio first via /api/resolve-audio
    // For demo, using placeholder
    const filename = `${track.artist} - ${track.title}.mp3`.replace(/[/\\?%*:|"<>]/g, '_');
    // await download(track.id, resolvedUrl, filename);
  }, [download]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const isPlayingTrack = (trackId: string) => currentTrackId === trackId && playing;

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 transition-colors">
      <div className="max-w-4xl mx-auto px-4 py-8">
        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">OpenDAB v3</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">Buscador y reproductor multi-fuente</p>
        </header>

        <section className="mb-6">
          <div className="relative max-w-xl">
            <input
              type="search"
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Buscar artista, canción, álbum..."
              className="w-full px-4 py-3 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              autoComplete="off"
            />
            {loading && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-blue-500" aria-label="Cargando" />
            )}
          </div>

          <div className="flex gap-2 mt-4 flex-wrap" role="tablist" aria-label="Fuentes">
            {SOURCES.map((s) => (
              <button
                key={s.value}
                role="tab"
                aria-selected={source === s.value}
                onClick={() => handleSourceChange(s.value)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  source === s.value
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {warnings && warnings.length > 0 && (
            <div className="mt-3 p-3 bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-300 dark:border-yellow-700 rounded-lg text-sm text-yellow-800 dark:text-yellow-200">
              <strong>Avisos:</strong>
              <ul className="list-disc list-inside mt-1 space-y-1">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <div className="mt-3 p-3 bg-red-100 dark:bg-red-900/30 border border-red-300 dark:border-red-700 rounded-lg text-sm text-red-800 dark:text-red-200">
              {error}
            </div>
          )}
        </section>

        <section className="mb-8" aria-label="Resultados">
          {tracks.length === 0 && !loading && debouncedQuery && (
            <div className="text-center py-12 text-gray-500 dark:text-gray-400">
              No se encontraron resultados para "{debouncedQuery}"
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tracks.map((track) => (
              <article
                key={track.id}
                className="group bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm hover:shadow-md transition-shadow"
              >
                <div className="relative aspect-square bg-gray-100 dark:bg-gray-700">
                  {track.artworkUrl && (
                    <img
                      src={track.artworkUrl}
                      alt=""
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      loading="lazy"
                    />
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => handlePlay(track)}
                      disabled={isPlayingTrack(track.id) ? false : !track.artworkUrl}
                      className={`p-3 rounded-full text-white transition-transform hover:scale-110 ${
                        isPlayingTrack(track.id) ? 'bg-green-500' : 'bg-blue-600'
                      }`}
                      aria-label={isPlayingTrack(track.id) ? 'Pausar' : 'Reproducir'}
                    >
                      {isPlayingTrack(track.id) ? (
                        <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" /></svg>
                      ) : (
                        <svg className="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                      )}
                    </button>
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-medium truncate text-gray-900 dark:text-gray-100">{track.title}</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 truncate mt-1">{track.artist}</p>
                  {track.album && (
                    <p className="text-xs text-gray-400 dark:text-gray-500 truncate mt-0.5">{track.album}</p>
                  )}
                  <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                    <span className="text-xs text-gray-400 dark:text-gray-500 capitalize">{track.source}</span>
                    <button
                      onClick={() => handleDownload(track)}
                      className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                      aria-label={`Descargar ${track.title}`}
                    >
                      Descargar
                    </button>
                  </div>
                  {track.duration && (
                    <div className="text-xs text-gray-400 dark:text-gray-500 mt-2">
                      {formatTime(track.duration)}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        {currentTrackId && (
          <section className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 p-4 shadow-lg z-50" aria-label="Reproductor">
            <div className="max-w-4xl mx-auto flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-sm text-gray-500 dark:text-gray-400 mb-1">
                  <span>Reproduciendo</span>
                  <button onClick={stop} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="Detener">✕</button>
                </div>
                <div className="flex gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">Título de la canción</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 truncate">Artista</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={pause} className="p-2" aria-label="Pausar">
                      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" /></svg>
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={duration || 100}
                      value={progress}
                      onChange={(e) => seek(Number(e.target.value))}
                      className="flex-1 max-w-xs h-2 accent-blue-600"
                      aria-label="Progreso"
                    />
                    <span className="text-xs text-gray-500 dark:text-gray-400 w-16 text-right">
                      {formatTime(progress)} / {formatTime(duration)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <svg className="w-5 h-5 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" /></svg>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      className="w-24 h-2 accent-blue-600"
                      aria-label="Volumen"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}