'use client';

import { useRef, useCallback, useState } from 'react';
import type { Track } from '@/types/media';

interface PlayerBarProps {
  currentTrack: Track | null;
  playing: boolean;
  progress: number;
  duration: number;
  volume: number;
  loading: boolean;
  error: string | null;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (volume: number) => void;
  // Queue controls
  onPrev?: () => void;
  onNext?: () => void;
  queue?: Array<{ id: string; title: string; artist: string }>;
  currentIndex?: number;
  hasQueue?: boolean;
}

const formatTime = (seconds: number): string => {
  if (!isFinite(seconds) || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export function PlayerBar({
  currentTrack,
  playing,
  progress,
  duration,
  volume,
  loading,
  error,
  onPlay,
  onPause,
  onStop,
  onSeek,
  onVolumeChange,
  onPrev,
  onNext,
  queue,
  currentIndex,
  hasQueue,
}: PlayerBarProps) {
  const progressRef = useRef<HTMLInputElement>(null);
  const volumeRef = useRef<HTMLInputElement>(null);
  const [showQueue, setShowQueue] = useState(false);

  const handleProgressChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(e.target.value);
    onSeek(value);
  }, [onSeek]);

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(e.target.value);
    onVolumeChange(value);
  }, [onVolumeChange]);

  const handleProgressKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, progress - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(duration, progress + 5));
    }
  }, [progress, duration, onSeek]);

  const handleVolumeKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      onVolumeChange(Math.min(1, volume + 0.1));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onVolumeChange(Math.max(0, volume - 0.1));
    }
  }, [volume, onVolumeChange]);

  // Render if there's a track playing OR if there's an error to display
  if (!currentTrack && !error) {
    return null;
  }

  return (
    <aside
      className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-xl border-t border-border"
      role="region"
      aria-label="Reproductor de música"
    >
      {error && (
        <div
          className="px-4 py-2 bg-destructive/10 border-b border-destructive/30"
          role="alert"
          aria-live="polite"
        >
          <div className="max-w-7xl mx-auto flex items-center gap-3 text-sm">
            <svg className="w-4 h-4 text-destructive flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span className="text-destructive-foreground">{error}</span>
            <button
              onClick={onStop}
              className="ml-auto px-3 py-1 text-xs font-medium text-destructive-foreground bg-destructive/20 hover:bg-destructive/30 rounded-lg transition-colors"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 py-3">
        <div className="grid grid-cols-[auto_1fr_auto] gap-4 items-center">
          {currentTrack && (
            <div className="flex items-center gap-4 min-w-0">
              <div
                className="relative w-14 h-14 flex-shrink-0 rounded-lg overflow-hidden bg-muted"
                aria-hidden="true"
              >
                {currentTrack.artworkUrl ? (
                  <img
                    src={currentTrack.artworkUrl}
                    alt=""
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <svg className="w-full h-full text-muted-foreground/50" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                  </svg>
                )}
                {loading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                    <svg className="w-6 h-6 text-white animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="font-medium text-foreground truncate" title={currentTrack.title}>
                  {currentTrack.title}
                </p>
                <p className="text-sm text-muted-foreground truncate" title={currentTrack.artist}>
                  {currentTrack.artist}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-primary/20 text-primary border border-primary/30">
                    {currentTrack.source === 'deezer' ? 'Deezer' : currentTrack.source === 'youtube' ? 'YouTube' : 'Spotify'}
                  </span>
                  {currentTrack.duration && (
                    <span className="text-xs text-muted-foreground/70">
                      {formatTime(currentTrack.duration)}
                    </span>
                  )}
                  {hasQueue && queue && queue.length > 1 && (
                    <button
                      onClick={() => setShowQueue(!showQueue)}
                      className="px-2 py-0.5 text-xs font-medium rounded-full bg-muted text-muted-foreground hover:bg-accent transition-colors"
                      aria-label={showQueue ? 'Ocultar cola' : 'Ver cola'}
                      aria-expanded={showQueue}
                    >
                      {currentIndex !== undefined ? `${currentIndex + 1}/${queue.length}` : `♪ ${queue.length}`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {!currentTrack && error && (
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-14 h-14 flex-shrink-0 rounded-lg bg-muted" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium text-foreground truncate">Error de reproducción</p>
                <p className="text-sm text-muted-foreground truncate">No se pudo iniciar la pista</p>
              </div>
            </div>
          )}

          <div className="flex flex-col items-center gap-2 min-w-0">
            <div className="flex items-center gap-2">
              {onPrev && (
                <button
                  onClick={onPrev}
                  className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 disabled:cursor-not-allowed"
                  aria-label="Anterior"
                  disabled={!hasQueue || !onPrev}
                >
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                  </svg>
                </button>
              )}

              <button
                onClick={playing ? onPause : onPlay}
                disabled={loading || !currentTrack}
                className={`p-3 rounded-full transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                  currentTrack ? 'bg-primary text-primary-foreground hover:opacity-90' : 'bg-secondary text-muted-foreground cursor-not-allowed'
                }`}
                aria-label={playing ? 'Pausar' : 'Reproducir'}
                aria-pressed={playing}
                aria-disabled={!currentTrack}
              >
                {loading ? (
                  <svg className="w-6 h-6 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                ) : playing ? (
                  <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>

              {onNext && (
                <button
                  onClick={onNext}
                  className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 disabled:cursor-not-allowed"
                  aria-label="Siguiente"
                  disabled={!hasQueue || !onNext}
                >
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 18l8.5-6L6 6v12zM16 6h2v12h-2z" />
                  </svg>
                </button>
              )}
            </div>

            <div className="w-full max-w-md flex items-center gap-3">
              <span className="text-xs font-mono text-muted-foreground w-10 text-right">
                {formatTime(progress)}
              </span>
              <input
                ref={progressRef}
                type="range"
                min={0}
                max={duration || 100}
                value={progress}
                onChange={handleProgressChange}
                onKeyDown={handleProgressKeyDown}
                className="flex-1 h-2 accent-primary"
                aria-label="Progreso de reproducción"
                aria-valuemin={0}
                aria-valuemax={duration || 100}
                aria-valuenow={progress}
                disabled={!currentTrack || !isFinite(duration) || duration === 0}
              />
              <span className="text-xs font-mono text-muted-foreground w-10">
                {formatTime(duration)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 justify-end">
            <div className="flex items-center gap-2">
              <button
                onClick={() => onVolumeChange(volume > 0 ? 0 : 1)}
                className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={volume > 0 ? 'Silenciar' : 'Activar sonido'}
              >
                {volume > 0.5 ? (
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" />
                  </svg>
                ) : volume > 0 ? (
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3z" />
                  </svg>
                )}
              </button>
              <input
                ref={volumeRef}
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={handleVolumeChange}
                onKeyDown={handleVolumeKeyDown}
                className="w-24 h-2 accent-primary"
                aria-label="Volumen"
                aria-valuemin={0}
                aria-valuemax={1}
                aria-valuenow={volume}
              />
            </div>

            {showQueue && queue && queue.length > 1 && (
              <div className="fixed bottom-20 right-4 w-80 max-h-60 bg-card border border-border rounded-xl shadow-xl overflow-hidden z-40 animate-slide-in">
                <div className="p-3 border-b border-border flex items-center justify-between">
                  <h4 className="font-medium text-sm">Próximas pistas</h4>
                  <button
                    onClick={() => setShowQueue(false)}
                    className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                    aria-label="Cerrar cola"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  {queue.map((track, idx) => (
                    <div
                      key={track.id}
                      className={`px-3 py-2 flex items-center gap-3 text-sm transition-colors ${
                        idx === currentIndex ? 'bg-primary/10 text-primary' : 'hover:bg-accent/50'
                      }`}
                    >
                      <span className="w-6 text-center text-xs text-muted-foreground">
                        {idx + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="truncate font-medium">{track.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}