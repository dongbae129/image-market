'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import BoardPostCard from '@app/board/_component/BoardPostCard';
import { Pagination } from '@app/board/_component/Pagination';
import {
  boardCoverPollInterval,
  getBoardsServer,
  profileBoardsKey
} from '@app/board/_lib/getBoardsServer';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';

export default function ProfileBoards({
  userId,
  page
}: {
  userId: string;
  page: number;
}) {
  const { data: profile } = useProfileUser(userId);
  const isOwner = Boolean(profile?.ok && profile.user.email !== undefined);
  const { data, dataUpdatedAt, isError, refetch } = useQuery({
    queryKey: profileBoardsKey(userId, page),
    queryFn: () => getBoardsServer(page, userId),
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

  if (data.meta.page > data.meta.totalPages) {
    return (
      <div className="py-6 text-sm text-slate-600">
        <p>이 페이지에 표시할 게시글이 없습니다.</p>
        <Link
          href={`?tab=boards&page=${data.meta.totalPages}`}
          className="mt-2 inline-block underline"
        >
          마지막 페이지로 이동
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3">
      {data.boards.length ? (
        data.boards.map((post) => (
          <BoardPostCard
            key={post.id}
            post={post}
            canEdit={isOwner}
            referenceTime={dataUpdatedAt}
          />
        ))
      ) : (
        <p className="py-6 text-sm text-slate-600">표시할 게시글이 없습니다.</p>
      )}
      {data.meta.totalPages > 1 && (
        <Pagination
          currentPage={data.meta.page}
          totalPages={data.meta.totalPages}
          pageHref={(page) => `?tab=boards&page=${page}`}
        />
      )}
    </div>
  );
}
