'use client';
import BoardPostCard from './BoardPostCard';
import { useQuery } from '@tanstack/react-query';
import {
  boardCoverPollInterval,
  boardListKey,
  getBoardsServer
} from '@app/board/_lib/getBoardsServer';
import BoardNotice from '@app/board/_component/BoardNotice';
import Link from 'next/link';
import { boardHref, type BoardFilters } from '@libs/search';
import { Pagination } from '@app/board/_component/Pagination';

export default function BoardPostList({ filters }: { filters: BoardFilters }) {
  const filtered = Boolean(filters.search || filters.category);
  const { data, isError, refetch } = useQuery({
    queryKey: boardListKey(filters),
    queryFn: ({ signal }) =>
      getBoardsServer(filters.page, undefined, filters, signal),
    staleTime: 5_000,
    refetchInterval: (query) => boardCoverPollInterval(query.state.data)
  });

  if (!data)
    return isError ? (
      <div className="py-6">
        <p role="alert">게시글을 불러오지 못했습니다.</p>
        <button
          type="button"
          className="mt-2 text-sm underline"
          onClick={() => void refetch()}
        >
          다시 불러오기
        </button>
      </div>
    ) : (
      <p role="status" className="py-6 text-sm text-slate-600">
        게시글을 불러오는 중입니다.
      </p>
    );

  const { page, totalPages } = data.meta;
  return (
    <div className="w-full space-y-3">
      {!filtered && <BoardNotice />}
      {filtered && (
        <p role="status" className="text-sm text-slate-600">
          {filters.search ? `“${filters.search}” 검색 결과` : '카테고리 게시글'}{' '}
          {data.meta.totalItems.toLocaleString()}개
        </p>
      )}

      {data.boards.map((board) => (
        <BoardPostCard key={board.id} post={board} />
      ))}

      {!data.boards.length && (
        <p className="py-6 text-sm text-slate-600">
          {filtered
            ? '조건에 맞는 게시글이 없습니다.'
            : '표시할 게시글이 없습니다.'}
          {page > totalPages && (
            <Link
              className="ml-2 underline"
              href={boardHref({ ...filters, page: totalPages })}
            >
              마지막 페이지로 이동
            </Link>
          )}
        </p>
      )}
      {page <= totalPages && totalPages > 1 && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          pageHref={(page) => boardHref({ ...filters, page })}
        />
      )}
      {/* <div className="flex items-center justify-center gap-1.5 pt-6">
        <button className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-400 text-xs font-bold transition">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button className="w-9 h-9 rounded-xl bg-slate-900 text-white font-extrabold text-xs shadow-xs">
          1
        </button>
        <button className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition">
          2
        </button>
        <button className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition">
          3
        </button>
        <button className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 text-xs font-bold transition">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div> */}
    </div>
  );
}
