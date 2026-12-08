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

  try {
    const searchParams = request.nextUrl.searchParams;
    const limit = Math.min(parseInt(searchParams.get('limit') || '100', 10), 200);
    const index = parseInt(searchParams.get('index') || '0', 10);

    const url = new URL(`${DEEZER_API_BASE}/album/${albumId}/tracks`);
    url.searchParams.set('output', 'json');
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('index', String(index));

    const response = await fetchWithRetry<DeezerAlbumTracksResponse>(url.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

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