import { NextRequest, NextResponse } from 'next/server';
import { fetchWithRetry } from '@/lib/cache-fetch';

const DEEZER_API_BASE = 'https://api.deezer.com';

interface DeezerArtist {
  id: number;
  name: string;
  picture: string;
  picture_small: string;
  picture_medium: string;
  picture_big: string;
  picture_xl: string;
  nb_fan: number;
  radio: boolean;
  tracklist: string;
  type: string;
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
    const url = new URL(`${DEEZER_API_BASE}/artist/${artistId}`);
    url.searchParams.set('output', 'json');

    const response = await fetchWithRetry<DeezerArtist>(url.toString(), {
      ttlMs: 300_000,
      timeoutMs: 5000,
    });

    if (response.error) {
      return NextResponse.json(
        { ok: false, error: response.error.message, code: 'ARTIST_NOT_FOUND' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { ok: true, artist: response },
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