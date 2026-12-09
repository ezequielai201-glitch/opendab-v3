import { NextRequest, NextResponse } from 'next/server';
import { resolveAudio } from '@/lib/providers';
import type { ResolveAudioResponse } from '@/types/media';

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

  const parsed = parseTrackId(trackId);

  if (!parsed) {
    return NextResponse.json(
      { ok: false, error: 'Formato de trackId inválido. Use "youtube:ID", "deezer:ID" o "spotify:ID"', code: 'INVALID_TRACK_ID' },
      { status: 400 }
    );
  }

  const result = await resolveAudio(parsed.source, parsed.sourceId, forDownload);

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}