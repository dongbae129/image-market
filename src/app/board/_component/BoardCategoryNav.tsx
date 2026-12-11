import Link from 'next/link';
import {
  boardCategories,
  boardHref,
  type BoardCategory,
  type BoardFilters
} from '@libs/search';

export default function BoardCategoryNav({
  filters
}: {
  filters: BoardFilters;
}) {
  const links = [
    { key: null, label: '전체글' },
    ...Object.entries(boardCategories).map(([key, { label }]) => ({
      key: key as BoardCategory,
      label
    }))
  ];
  return (
    <nav
      aria-label="게시판 카테고리"
      className="flex items-center gap-2 overflow-x-auto border-b border-slate-200/80 pb-4"
    >
      {links.map(({ key, label }) => {
        const selected = filters.category === key;
        return (
          <Link
            key={key ?? 'all'}
            href={boardHref({ ...filters, category: key, page: 1 })}
            aria-current={selected ? 'page' : undefined}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
              selected
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
