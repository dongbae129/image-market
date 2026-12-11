import { NextRequest, NextResponse } from 'next/server';
import { parseBoardCategory, parseBoardPage, parseSearch } from '@libs/search';
import { searchBoards } from '@libs/server/search';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const search = parseSearch(params.get('search'));
  const rawCategory = params.get('category');
  const category = parseBoardCategory(rawCategory);
  const page = parseBoardPage(params.get('page'));
  if (
    !search ||
    page === null ||
    (rawCategory !== null && category === null) ||
    ['search', 'category', 'page'].some((key) => params.getAll(key).length > 1)
  )
    return NextResponse.json({ error: 'INVALID_SEARCH' }, { status: 400 });

  try {
    return NextResponse.json(await searchBoards({ search, category, page }));
  } catch (error) {
    console.error('Failed to search boards', error);
    return NextResponse.json({ error: 'SEARCH_FAILED' }, { status: 500 });
  }
}
