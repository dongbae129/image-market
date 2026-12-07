'use client';
import BoardPostCard from './BoardPostCard';
import { useQuery } from '@tanstack/react-query';
import {
  boardCoverPollInterval,
  getBoardsServer
} from '@app/board/_lib/getBoardsServer';
import BoardNotice from '@app/board/_component/BoardNotice';
import { useSearchParams } from 'next/navigation';
import { Pagination } from '@app/board/_component/Pagination';

export default function BoardPostList() {
  const searchParams = useSearchParams();
  const pageParam = Number(searchParams.get('page'));
  const currentPage =
    Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;

  const { data, isError, refetch } = useQuery({
    queryKey: ['boards', { page: currentPage }],
    queryFn: () => getBoardsServer(currentPage),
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
      <BoardNotice />

      {data.boards.map((board) => (
        <BoardPostCard key={board.id} post={board} />
      ))}

      <Pagination currentPage={page} totalPages={totalPages} />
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
