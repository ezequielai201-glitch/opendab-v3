import { NextRequest, NextResponse } from 'next/server';
import { searchAll } from '@/lib/providers';
import type { SearchResponse } from '@/types/media';

export async function GET(request: NextRequest): Promise<NextResponse<SearchResponse>> {
  const searchParams = request.nextUrl.searchParams;
  const query = searchParams.get('q')?.trim();
  const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 50);

  if (!query) {
    return NextResponse.json({ tracks: [], warnings: ['Parámetro "q" requerido'] }, { status: 400 });
  }

  const result = await searchAll(query, limit);

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
    },
  });
}