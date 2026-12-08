import { NextRequest, NextResponse } from 'next/server';
import { fetchWithRetry } from '@/lib/cache-fetch';

const DEEZER_API_BASE = 'https://api.deezer.com';

interface DeezerTrack {
  id: number;
  title: string;
  artist?: { id: number; name: string };
  album?: { id: number; title: string; cover_medium?: string; cover_big?: string; cover_xl?: string };
  duration?: number;
  preview?: string;
  rank?: number;
}

interface DeezerArtistTopResponse {
  data: DeezerTrack[];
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

  const numericArtistId = parseInt(artistId, 10);
  if (isNaN(numericArtistId) || numericArtistId <= 0) {
    return NextResponse.json(
      { ok: false, error: 'ID de artista inválido', code: 'INVALID_ARTIST_ID' },
      { status: 400 }
    );
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 50);

    const url = new URL(`${DEEZER_API_BASE}/artist/${numericArtistId}/top`);
    url.searchParams.set('output', 'json');
    url.searchParams.set('limit', String(limit));

    const response = await fetchWithRetry<DeezerArtistTopResponse>(url.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    if (response.error) {
      return NextResponse.json(
        { ok: false, error: response.error.message, code: 'ARTIST_TOP_ERROR' },
        { status: 502 }
      );
    }

    // Ordenar por rank (popularidad) descendente
    const sortedTracks = [...response.data].sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));

    const tracks = sortedTracks.map((track) => ({
      id: `deezer:${track.id}`,
      title: track.title ?? 'Tema sin título',
      artist: track.artist?.name ?? 'Artista desconocido',
      artistId: track.artist?.id ?? numericArtistId,
      album: track.album?.title ?? 'Álbum desconocido',
      albumId: track.album?.id ?? 0,
      duration: track.duration ?? 0,
      artworkUrl: track.album?.cover_big ?? track.album?.cover_medium ?? track.album?.cover_xl,
      source: 'deezer' as const,
      sourceId: String(track.id),
      trackPosition: 0,
    }));

    return NextResponse.json(
      { ok: true, tracks },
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