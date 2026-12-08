import { NextRequest, NextResponse } from 'next/server';
import { fetchWithRetry } from '@/lib/cache-fetch';

const DEEZER_API_BASE = 'https://api.deezer.com';

interface DeezerAlbum {
  id: number;
  title: string;
  cover_medium: string;
  cover_big: string;
  cover_xl: string;
  release_date: string;
  nb_tracks: number;
  type: string;
  artist: { id: number; name: string };
}

interface DeezerArtistAlbumsResponse {
  data: DeezerAlbum[];
  total: number;
  next?: string;
  error?: { message: string; code: number };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Record<string, string>> }
): Promise<NextResponse> {
  const resolvedParams = await params;
  const artistId = resolvedParams.id;

  if (!artistId) {
    return NextResponse.json(
      { ok: false, error: 'ID de artista requerido', code: 'MISSING_ARTIST_ID' },
      { status: 400 }
    );
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 100);
    const index = parseInt(searchParams.get('index') || '0', 10);

    const url = new URL(`${DEEZER_API_BASE}/artist/${artistId}/albums`);
    url.searchParams.set('output', 'json');
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('index', String(index));

    const response = await fetchWithRetry<DeezerArtistAlbumsResponse>(url.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    if (response.error) {
      return NextResponse.json(
        { ok: false, error: response.error.message, code: 'ARTIST_ALBUMS_ERROR' },
        { status: 502 }
      );
    }

    // Ordenar álbumes por fecha de lanzamiento (más recientes primero)
    const sortedAlbums = [...response.data].sort((a, b) => {
      const dateA = new Date(a.release_date).getTime();
      const dateB = new Date(b.release_date).getTime();
      // Desempate estable por ID si las fechas son iguales
      if (dateA === dateB) return a.id - b.id;
      return dateB - dateA; // Descendente: más reciente primero
    });

    const albums = sortedAlbums.map((album) => ({
      id: `deezer:album:${album.id}`,
      title: album.title,
      artworkUrl: album.cover_big || album.cover_medium || album.cover_xl,
      releaseDate: album.release_date,
      trackCount: album.nb_tracks,
      type: album.type,
      artistId: album.artist.id,
      artistName: album.artist.name,
    }));

    return NextResponse.json(
      { ok: true, albums, total: response.total },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600, stale-while-revalidate=7200',
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Error desconocido', code: 'FETCH_ERROR' },
      { status: 502 }
    );
  }
}