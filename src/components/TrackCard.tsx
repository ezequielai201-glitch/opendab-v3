'use client';

import { useState } from 'react';
import type { Track } from '@/types/media';

interface TrackCardProps {
  track: Track;
  isPlaying: boolean;
  isLoading: boolean;
  onPlay: (track: Track) => void;
  onDownload: (track: Track) => void;
  downloadLoading?: boolean;
  downloadError?: string;
  onArtistClick?: (artist: string, artistId?: number) => void | Promise<void>;
  onAlbumClick?: (album: string, albumId?: number) => void | Promise<void>;
}

const SOURCE_LABELS: Record<string, string> = {
  deezer: 'Deezer',
  youtube: 'YouTube',
};

const SOURCE_COLORS: Record<string, string> = {
  deezer: 'bg-pink-500/20 text-pink-400 border-pink-500/30',
  youtube: 'bg-red-500/20 text-red-400 border-red-500/30',
};

export function TrackCard({
  track,
  isPlaying,
  isLoading,
  onPlay,
  onDownload,
  downloadLoading = false,
  downloadError,
  onArtistClick,
  onAlbumClick,
}: TrackCardProps) {
  const [imageError, setImageError] = useState(false);
  const [showOverlay, setShowOverlay] = useState(false);

  const formatDuration = (seconds?: number): string => {
    if (!seconds || !isFinite(seconds)) return '--:--';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Safe access to track properties with fallbacks
  const trackTitle = track.title ?? 'Tema sin título';
  const trackArtist = track.artist ?? 'Artista desconocido';
  const trackArtistId = track.artistId;
  const trackAlbum = track.album;
  const trackAlbumId = track.albumId;
  const trackArtworkUrl = track.artworkUrl;
  const trackDuration = track.duration;

  const sourceLabel = SOURCE_LABELS[track.source] || track.source;
  const sourceColor = SOURCE_COLORS[track.source] || 'bg-muted text-muted-foreground border-border';

  return (
    <article
      className="group bg-card border border-card-border rounded-2xl transition-all duration-300 hover:shadow-xl hover:border-primary/30 hover:-translate-y-1"
      onMouseEnter={() => setShowOverlay(true)}
      onMouseLeave={() => setShowOverlay(false)}
    >
      <div className="relative aspect-square bg-muted overflow-hidden rounded-t-2xl">
        {!imageError && trackArtworkUrl ? (
          <img
            src={trackArtworkUrl}
            alt=""
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading="lazy"
            onError={() => setImageError(true)}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-secondary">
            <svg
              className="w-16 h-16 text-muted-foreground/50"
              fill="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4-4 4-1.79 4-4V7h4V3h-6z" />
            </svg>
          </div>
        )}

        <div
          className="track-overlay absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-sm"
          style={{ opacity: showOverlay ? 1 : 0 }}
        >
          <button
            onClick={() => onPlay(track)}
            disabled={isLoading || isPlaying}
            className={`p-4 rounded-full text-primary-foreground text-white transition-all duration-200 ${
              isPlaying
                ? 'bg-green-500 scale-100'
                : 'bg-primary scale-100 hover:scale-110'
            } disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-black/50`}
            aria-label={isPlaying ? `Pausar ${trackTitle}` : `Reproducir ${trackTitle}`}
            aria-pressed={isPlaying}
          >
            {isLoading ? (
              <svg className="w-6 h-6 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
            ) : isPlaying ? (
              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            ) : (
              <svg className="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>
        </div>

        {trackDuration && (
          <div className="absolute bottom-3 right-3 px-2 py-1 text-xs font-medium text-white bg-black/70 rounded">
            {formatDuration(trackDuration)}
          </div>
        )}
      </div>

      <div className="p-4 space-y-2">
        <div className="flex items-center justify-between">
          <span
            className={`px-2 py-1 text-xs font-medium rounded-full border ${sourceColor}`}
            aria-label={`Fuente: ${sourceLabel}`}
          >
            {sourceLabel}
          </span>
        </div>
        <h3 className="font-semibold text-foreground truncate" title={trackTitle}>
          {trackTitle}
        </h3>
        {onArtistClick && trackArtistId ? (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onArtistClick(trackArtist, trackArtistId);
            }}
            className="text-sm text-muted-foreground hover:text-primary transition-colors truncate focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
            title={trackArtist}
            aria-label={`Ver artista ${trackArtist}`}
          >
            {trackArtist}
          </button>
        ) : (
          <p className="text-sm text-muted-foreground truncate" title={trackArtist}>
            {trackArtist}
          </p>
        )}
        {trackAlbum && onAlbumClick && trackAlbumId ? (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onAlbumClick(trackAlbum, trackAlbumId);
            }}
            className="text-xs text-muted-foreground/70 hover:text-primary transition-colors truncate focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
            title={trackAlbum}
            aria-label={`Ver álbum ${trackAlbum}`}
          >
            {trackAlbum}
          </button>
        ) : trackAlbum ? (
          <p className="text-xs text-muted-foreground/70 truncate" title={trackAlbum}>
            {trackAlbum}
          </p>
        ) : null}

        <div className="flex items-center justify-between pt-2 border-t border-border">
          <div className="flex items-center gap-2">
            <button
              onClick={() => onPlay(track)}
              disabled={isLoading || isPlaying}
              className={`flex items-center gap-2 px-3 py-1.5 text-sm font-medium rounded-lg transition-all duration-200 ${
                isPlaying
                  ? 'bg-green-500 text-white hover:bg-green-600'
                  : 'bg-secondary text-foreground hover:bg-accent'
              } disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
              aria-label={isPlaying ? `Pausar ${trackTitle}` : `Reproducir ${trackTitle}`}
            >
              {isLoading ? (
                <>
                  <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  <span>Cargando...</span>
                </>
              ) : isPlaying ? (
                <>
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                  </svg>
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span>Reproducir</span>
                </>
              )}
            </button>
          </div>

          <button
            onClick={() => onDownload(track)}
            disabled={downloadLoading}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border transition-all duration-200 ${
              downloadLoading
                ? 'bg-secondary text-muted-foreground border-border cursor-wait'
                : downloadError
                ? 'bg-destructive/10 text-destructive border-destructive/30 hover:bg-destructive/20'
                : 'bg-secondary text-foreground border-border hover:bg-accent hover:border-primary/50'
            } disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
            aria-label={downloadLoading ? `Descargando ${trackTitle}` : downloadError ? `Error al descargar ${trackTitle}` : `Descargar ${trackTitle}`}
          >
            {downloadLoading ? (
              <>
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                <span>Descargando...</span>
              </>
            ) : downloadError ? (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                <span>Error</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                <span>Descargar</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}