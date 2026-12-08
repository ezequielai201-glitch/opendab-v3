'use client';

import { type Album } from './ArtistView';

interface AlbumCardProps {
  album: Album;
  onClick: () => void;
  fallbackArtistName?: string;
}

export function AlbumCard({ album, onClick, fallbackArtistName }: AlbumCardProps) {
  const formatDate = (dateStr: string): string => {
    try {
      const year = dateStr.split('-')[0];
      return year || dateStr;
    } catch {
      return dateStr;
    }
  };

  // Usar artistName del álbum, con fallback al artista padre de ArtistView
  const displayArtistName = album.artistName?.trim() ? album.artistName : (fallbackArtistName ?? 'Artista desconocido');

  // Solo mostrar badge de trackCount si es > 0
  const showTrackCount = album.trackCount && album.trackCount > 0;

  return (
    <article
      className="group bg-card border border-card-border rounded-2xl overflow-hidden transition-all duration-300 hover:shadow-xl hover:border-primary/30 hover:-translate-y-1 cursor-pointer"
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Ver álbum ${album.title}${showTrackCount ? `, ${album.trackCount} temas` : ''}, ${formatDate(album.releaseDate)}`}
    >
      <div className="relative aspect-square bg-muted overflow-hidden">
        {album.artworkUrl ? (
          <img
            src={album.artworkUrl}
            alt=""
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-secondary">
            <svg
              className="w-16 h-16 text-muted-foreground/50"
              fill="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
            </svg>
          </div>
        )}
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
          <svg className="w-10 h-10 text-white" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </div>
        {showTrackCount && (
          <div className="absolute bottom-3 right-3 px-2 py-1 text-xs font-medium text-white bg-black/70 rounded">
            {album.trackCount} tema{album.trackCount !== 1 ? 's' : ''}
          </div>
        )}
      </div>
      <div className="p-4 space-y-1">
        <h3 className="font-semibold text-foreground truncate group-hover:text-primary transition-colors" title={album.title}>
          {album.title}
        </h3>
        <p className="text-sm text-muted-foreground truncate" title={displayArtistName}>
          {displayArtistName}
        </p>
        <p className="text-xs text-muted-foreground/70">
          {formatDate(album.releaseDate)} • {album.type === 'album' ? 'Álbum' : album.type === 'ep' ? 'EP' : album.type === 'single' ? 'Single' : album.type}
        </p>
      </div>
    </article>
  );
}