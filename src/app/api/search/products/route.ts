import { NextRequest, NextResponse } from 'next/server';
import { parseSearch } from '@libs/search';
import { decodeProductCursor, searchProducts } from '@libs/server/search';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const search = params.getAll('search');
  const query = search.length === 1 ? parseSearch(search[0]) : null;
  const cursors = params.getAll('cursor');
  if (!query || cursors.length > 1)
    return NextResponse.json({ error: 'INVALID_SEARCH' }, { status: 400 });
  const cursor = cursors.length ? decodeProductCursor(cursors[0], query) : null;
  if (cursors.length && !cursor)
    return NextResponse.json({ error: 'INVALID_CURSOR' }, { status: 400 });

  try {
    return NextResponse.json(await searchProducts(query, cursor));
  } catch (error) {
    console.error('Failed to search products', error);
    return NextResponse.json({ error: 'SEARCH_FAILED' }, { status: 500 });
  }
}
