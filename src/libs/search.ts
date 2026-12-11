export const maxSearchLength = 100;
export const maxSearchTerms = 10;
export const maxBoardPage = 1_000_000;

export const boardCategories = {
  feedback: {
    value: '작품피드백',
    label: '🎨 작품 피드백',
    color: 'bg-rose-50 text-rose-600'
  },
  tips: {
    value: '노하우팁',
    label: '💡 노하우 & 팁',
    color: 'bg-emerald-50 text-emerald-600'
  },
  chat: {
    value: '자유수다',
    label: '💬 자유수다',
    color: 'bg-indigo-50 text-indigo-600'
  },
  collaboration: {
    value: '협업구인',
    label: '🤝 협업/구인',
    color: 'bg-amber-50 text-amber-600'
  },
  notice: {
    value: '공지사항',
    label: '📢 공지사항',
    color: 'bg-slate-50 text-slate-600'
  }
} as const;

export type BoardCategory = keyof typeof boardCategories;
export type BoardFilters = {
  search: string;
  category: BoardCategory | null;
  page: number;
};
type Param = string | string[] | null | undefined;

export function parseSearch(value: Param) {
  if (Array.isArray(value)) return null;
  const query = (value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (query.length > maxSearchLength || /[\u0000-\u001f\u007f]/.test(query))
    return null;
  if (!query) return '';
  const terms = query.split(' ');
  return terms.length <= maxSearchTerms && terms.every((term) => term !== '#')
    ? query
    : null;
}

export function parseBoardCategory(value: Param): BoardCategory | null {
  return typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(boardCategories, value)
    ? (value as BoardCategory)
    : null;
}

export function parseBoardPage(value: Param) {
  if (value == null) return 1;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const page = Number(value);
  return page >= 1 && page <= maxBoardPage ? page : null;
}

export function readBoardFilters(params: {
  search?: Param;
  category?: Param;
  page?: Param;
}) {
  const search = parseSearch(params.search);
  const category = parseBoardCategory(params.category);
  const page = parseBoardPage(params.page);
  return {
    filters: { search: search ?? '', category, page: page ?? 1 },
    invalid:
      search === null ||
      page === null ||
      (params.category != null && category === null)
  };
}

export function boardParams({ search, category, page }: BoardFilters) {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (category) params.set('category', category);
  if (page !== 1) params.set('page', String(page));
  return params;
}

export function boardHref(filters: BoardFilters) {
  const params = boardParams(filters).toString();
  return params ? `/board?${params}` : '/board';
}
