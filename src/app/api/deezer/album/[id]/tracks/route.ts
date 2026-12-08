import { NextRequest, NextResponse } from 'next/server';
import { fetchWithRetry } from '@/lib/cache-fetch';

const DEEZER_API_BASE = 'https://api.deezer.com';

interface DeezerTrack {
  id: number;
  title: string;
  artist: { id: number; name: string };
  album: { id: number; title: string; cover_medium: string; cover_big: string; cover_xl: string };
  duration: number;
  preview: string;
  track_position: number;
}

interface DeezerAlbumTracksResponse {
  data: DeezerTrack[];
  total: number;
  next?: string;
  error?: { message: string; code: number };
}

interface DeezerAlbumResponse {
  id: number;
  title: string;
  cover_medium: string;
  cover_big: string;
  cover_xl: string;
  release_date: string;
  nb_tracks: number;
  type: string;
  artist: { id: number; name: string };
  error?: { message: string; code: number };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<Record<string, string>> }
): Promise<NextResponse> {
  const resolvedParams = await params;
  const albumId = resolvedParams.id;

  if (!albumId) {
    return NextResponse.json(
      { ok: false, error: 'ID de álbum requerido', code: 'MISSING_ALBUM_ID' },
      { status: 400 }
    );
  }

  // Validar que albumId sea numérico
  const numericAlbumId = parseInt(albumId, 10);
  if (isNaN(numericAlbumId) || numericAlbumId <= 0) {
    return NextResponse.json(
      { ok: false, error: 'ID de álbum inválido', code: 'INVALID_ALBUM_ID' },
      { status: 400 }
    );
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = Math.min(parseInt(searchParams.get('limit') || '100', 10), 200);
    const index = parseInt(searchParams.get('index') || '0', 10);

    // Intentar primero /album/{id}/tracks
    const tracksUrl = new URL(`${DEEZER_API_BASE}/album/${numericAlbumId}/tracks`);
    tracksUrl.searchParams.set('output', 'json');
    tracksUrl.searchParams.set('limit', String(limit));
    tracksUrl.searchParams.set('index', String(index));

    let response = await fetchWithRetry<DeezerAlbumTracksResponse>(tracksUrl.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    // Si /album/{id}/tracks devuelve 404 o error, intentar obtener info del álbum con /album/{id}
    // para validar que existe y manejar el caso limpiamente
    if (response.error && response.error.code === 404) {
      const albumUrl = new URL(`${DEEZER_API_BASE}/album/${numericAlbumId}`);
      albumUrl.searchParams.set('output', 'json');

      const albumResponse = await fetchWithRetry<DeezerAlbumResponse>(albumUrl.toString(), {
        ttlMs: 300_000,
        timeoutMs: 5000,
      });

      if (albumResponse.error) {
        return NextResponse.json(
          { ok: false, error: `Álbum no encontrado: ${albumResponse.error.message}`, code: 'ALBUM_NOT_FOUND' },
          { status: 404 }
        );
      }

      // Álbum existe pero no tiene tracks (o endpoint tracks falla)
      // Devolver array vacío en lugar de error
      return NextResponse.json(
        { ok: true, tracks: [], total: 0 },
        {
          headers: {
            'Cache-Control': 'public, max-age=3600, stale-while-revalidate=7200',
          },
        }
      );
    }

    if (response.error) {
      return NextResponse.json(
        { ok: false, error: response.error.message, code: 'ALBUM_TRACKS_ERROR' },
        { status: 502 }
      );
    }

    const tracks = response.data.map((track) => ({
      id: `deezer:${track.id}`,
      title: track.title,
      artist: track.artist.name,
      artistId: track.artist.id,
      album: track.album.title,
      albumId: track.album.id,
      duration: track.duration,
      artworkUrl: track.album.cover_big || track.album.cover_medium || track.album.cover_xl,
      source: 'deezer' as const,
      sourceId: String(track.id),
      trackPosition: track.track_position,
    }));

    // Ordenar por posición en el álbum
    tracks.sort((a, b) => a.trackPosition - b.trackPosition);

    return NextResponse.json(
      { ok: true, tracks, total: response.total },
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