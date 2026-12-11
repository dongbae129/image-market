'use client';

import { useSearchParams } from 'next/navigation';
import { readBoardFilters } from '@libs/search';
import BoardHero from './BoardHero';
import BoardCategoryNav from './BoardCategoryNav';
import BoardPostList from './BoardPostList';
import BoardSidebar from './BoardSidebar';
import type { BestPost } from './boardTypes';

function readParam(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length > 1 ? values : values[0];
}

export default function BoardBrowse({
  initial,
  bestPosts,
  keywords,
  totalPostCount
}: {
  initial: ReturnType<typeof readBoardFilters>;
  bestPosts: BestPost[];
  keywords: string[];
  totalPostCount?: number;
}) {
  const params = useSearchParams();
  const { filters, invalid } = params
    ? readBoardFilters({
        search: readParam(params, 'search'),
        category: readParam(params, 'category'),
        page: readParam(params, 'page')
      })
    : initial;
  const filtered = Boolean(filters.search || filters.category);
  const showCount =
    !filtered && !initial.filters.search && !initial.filters.category;

  return (
    <>
      <BoardHero totalPostCount={showCount ? totalPostCount : undefined} />
      <BoardCategoryNav filters={filters} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div
          className={`w-full ${filtered ? 'lg:col-span-12' : 'lg:col-span-8'}`}
        >
          {invalid ? (
            <p role="alert" className="py-6 text-sm text-rose-700">
              검색 조건을 확인하거나 카테고리를 다시 선택해 주세요.
            </p>
          ) : (
            <BoardPostList filters={filters} />
          )}
        </div>
        {!filtered && (
          <div className="w-full lg:col-span-4">
            <BoardSidebar bestPosts={bestPosts} keywords={keywords} />
          </div>
        )}
      </div>
    </>
  );
}
