'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import type { Track } from '@/types/media';

type SortField = 'title' | 'artist' | 'album' | 'duration' | 'releaseDate';
type SortDirection = 'asc' | 'desc';
type GroupField = 'none' | 'artist' | 'album';

interface ResultsToolbarProps {
  tracks: Track[];
  onTracksChange: (tracks: Track[]) => void;
}

function getGroupKey(track: Track, field: GroupField): string {
  switch (field) {
    case 'artist':
      return track.artist || 'Desconocido';
    case 'album':
      return track.album || 'Sin álbum';
    default:
      return '';
  }
}

function compareTracks(a: Track, b: Track, field: SortField, direction: SortDirection): number {
  let aVal: string | number = '';
  let bVal: string | number = '';

  switch (field) {
    case 'title':
      aVal = a.title.toLowerCase();
      bVal = b.title.toLowerCase();
      break;
    case 'artist':
      aVal = a.artist.toLowerCase();
      bVal = b.artist.toLowerCase();
      break;
    case 'album':
      aVal = (a.album || '').toLowerCase();
      bVal = (b.album || '').toLowerCase();
      break;
    case 'duration':
      aVal = a.duration || 0;
      bVal = b.duration || 0;
      break;
    case 'releaseDate':
      // Track type doesn't have releaseDate by default; fall back to title if not present
      const aDate = (a as Track & { releaseDate?: string }).releaseDate;
      const bDate = (b as Track & { releaseDate?: string }).releaseDate;
      if (aDate && bDate) {
        aVal = new Date(aDate).getTime();
        bVal = new Date(bDate).getTime();
      } else {
        // Fallback: ordenar por título si no hay fecha
        aVal = a.title.toLowerCase();
        bVal = b.title.toLowerCase();
      }
      break;
  }

  let result = 0;
  if (aVal < bVal) result = -1;
  else if (aVal > bVal) result = 1;

  return direction === 'asc' ? result : -result;
}

export function ResultsToolbar({ tracks, onTracksChange }: ResultsToolbarProps) {
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [groupField, setGroupField] = useState<GroupField>('none');
  const [searchFilter, setSearchFilter] = useState('');

  const sortedTracks = useMemo(() => {
    let result = [...tracks];

    // Filtro de búsqueda local
    if (searchFilter.trim()) {
      const filter = searchFilter.toLowerCase().trim();
      result = result.filter(
        (t) =>
          t.title.toLowerCase().includes(filter) ||
          t.artist.toLowerCase().includes(filter) ||
          (t.album || '').toLowerCase().includes(filter)
      );
    }

    // Ordenamiento
    result.sort((a, b) => compareTracks(a, b, sortField, sortDirection));

    return result;
  }, [tracks, sortField, sortDirection, searchFilter]);

  const groupedTracks = useMemo(() => {
    if (groupField === 'none') return [{ key: 'all', tracks: sortedTracks }];

    const groups = new Map<string, Track[]>();
    for (const track of sortedTracks) {
      const key = getGroupKey(track, groupField);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(track);
    }

    // Ordenar grupos alfabéticamente
    return Array.from(groups.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, tracks]) => ({ key, tracks }));
  }, [sortedTracks, groupField]);

  const flatTracks = useMemo(() => groupedTracks.flatMap((g) => g.tracks), [groupedTracks]);

  // Notificar al padre solo cuando flatTracks cambie realmente (evita bucles durante render)
  useEffect(() => {
    const hasChanged = flatTracks.length !== tracks.length ||
      flatTracks.some((t, i) => t.id !== tracks[i]?.id);
    if (hasChanged) {
      onTracksChange(flatTracks);
    }
  }, [flatTracks, tracks, onTracksChange]);

  const handleSort = useCallback((field: SortField) => {
    setSortDirection((prev) => (prev === 'asc' && sortField === field ? 'desc' : 'asc'));
    setSortField(field);
  }, [sortField]);

  return (
    <div className="flex flex-col sm:flex-row gap-3 mb-4 p-3 bg-card border border-card-border rounded-xl">
      {/* Filtro de búsqueda local */}
      <div className="relative flex-1 min-w-0">
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground/50"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        <input
          type="search"
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          placeholder="Filtrar resultados (título, artista, álbum)..."
          className="w-full pl-10 pr-4 py-2 bg-input border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
          aria-label="Filtrar resultados por título, artista o álbum"
        />
      </div>

      {/* Controles de ordenamiento y agrupación */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Ordenar por */}
        <div className="flex items-center gap-1">
          <label htmlFor="sort-field" className="text-xs text-muted-foreground">
            Ordenar:
          </label>
          <select
            id="sort-field"
            value={sortField}
            onChange={(e) => handleSort(e.target.value as SortField)}
            className="px-3 py-1.5 text-sm bg-input border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent cursor-pointer"
            aria-label="Campo para ordenar"
          >
            <option value="title">Tema (A-Z)</option>
            <option value="artist">Artista (A-Z)</option>
            <option value="album">Álbum (A-Z)</option>
            <option value="duration">Duración</option>
            <option value="releaseDate">Fecha lanzamiento (nuevos primero)</option>
          </select>
        </div>

        {/* Dirección */}
        <button
          onClick={() => setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
          className="px-3 py-1.5 text-sm bg-input border border-border rounded-lg text-foreground hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
          aria-label={sortDirection === 'asc' ? 'Orden ascendente (A-Z), clic para descendente' : 'Orden descendente (Z-A), clic para ascendente'}
          aria-pressed={sortDirection === 'desc'}
        >
          <svg
            className={`w-5 h-5 ${sortDirection === 'desc' ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4h13M3 8h9M3 12h5" />
          </svg>
          <span className="sr-only">{sortDirection === 'asc' ? 'Ascendente' : 'Descendente'}</span>
        </button>

        {/* Agrupar por */}
        <div className="flex items-center gap-1 ml-auto">
          <label htmlFor="group-field" className="text-xs text-muted-foreground">
            Agrupar:
          </label>
          <select
            id="group-field"
            value={groupField}
            onChange={(e) => setGroupField(e.target.value as GroupField)}
            className="px-3 py-1.5 text-sm bg-input border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent cursor-pointer"
            aria-label="Campo para agrupar resultados"
          >
            <option value="none">Sin agrupar</option>
            <option value="artist">Por Artista</option>
            <option value="album">Por Álbum</option>
          </select>
        </div>

        {/* Contador */}
        <span className="text-xs text-muted-foreground px-2">
          {tracks.length} track{tracks.length !== 1 ? 's' : ''}
          {searchFilter && ` • ${flatTracks.length} coinciden`}
        </span>
      </div>
    </div>
  );
}