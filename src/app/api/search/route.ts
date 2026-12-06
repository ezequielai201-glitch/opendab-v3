import { NextRequest, NextResponse } from 'next/server';
import { searchAll, searchDeezer, searchYouTube, searchSpotify } from '@/lib/providers';
import type { SearchResponse } from '@/types/media';

export async function GET(request: NextRequest): Promise<NextResponse<SearchResponse>> {
  const searchParams = request.nextUrl.searchParams;
  const query = searchParams.get('q')?.trim();
  const source = searchParams.get('source') || 'all';
  const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 50);

  if (!query) {
    return NextResponse.json({ tracks: [], warnings: ['Parámetro "q" requerido'] }, { status: 400 });
  }

  let result: SearchResponse;

  switch (source) {
    case 'deezer':
      result = await searchDeezer(query, limit);
      break;
    case 'youtube':
      result = await searchYouTube(query, limit);
      break;
    case 'spotify':
      result = await searchSpotify(query, limit);
      break;
    case 'all':
    default:
      result = await searchAll(query, limit);
      break;
  }

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
    },
  });
}