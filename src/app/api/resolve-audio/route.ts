import { NextRequest, NextResponse } from 'next/server';
import { resolveAudio } from '@/lib/providers';
import type { ResolveAudioResponse } from '@/types/media';
import { serializeError } from '@/lib/error-utils';

interface ResolveRequest {
  trackId: string;
  forDownload?: boolean;
}

function parseTrackId(trackId: string): { source: 'youtube' | 'deezer'; sourceId: string } | null {
  const [source, ...rest] = trackId.split(':');
  const sourceId = rest.join(':');

  if (!source || !sourceId) return null;
  if (!['youtube', 'deezer'].includes(source)) return null;

  return { source: source as 'youtube' | 'deezer', sourceId };
}

export async function POST(request: NextRequest): Promise<NextResponse<ResolveAudioResponse>> {
  let body: ResolveRequest;
  let parsed: ReturnType<typeof parseTrackId> = null;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Body JSON inválido', code: 'INVALID_JSON' },
      { status: 400 }
    );
  }

  const { trackId, forDownload } = body;

  if (!trackId || typeof trackId !== 'string') {
    return NextResponse.json(
      { ok: false, error: 'Campo "trackId" requerido (formato: "source:id")', code: 'MISSING_TRACK_ID' },
      { status: 400 }
    );
  }

  parsed = parseTrackId(trackId);

  if (!parsed) {
    return NextResponse.json(
      { ok: false, error: 'Formato de trackId inválido. Use "youtube:ID", "deezer:ID" o "spotify:ID"', code: 'INVALID_TRACK_ID' },
      { status: 400 }
    );
  }

  try {
    const result = await resolveAudio(parsed.source, parsed.sourceId, forDownload);
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    // Log detallado en servidor para diagnóstico
    const errorDetails = serializeError(error);
    console.error('[resolve-audio] Unhandled error:', {
      trackId,
      forDownload,
      parsed,
      error: errorDetails,
    });

    return NextResponse.json(
      {
        ok: false,
        error: 'Error interno del servidor al resolver audio',
        code: 'INTERNAL_ERROR',
        details: process.env.NODE_ENV === 'development' ? errorDetails : undefined,
      },
      { status: 500 }
    );
  }
}