import type { BoardCardPost } from '@app/board/_component/BoardPostCard';
import type { PaginationMeta } from '@app/board/types/board';
import { boardParams, type BoardFilters } from '@libs/search';

type BoardsResponse = { boards: BoardCardPost[]; meta: PaginationMeta };

export const boardCoverPollInterval = (data?: {
  boards: { images: { status: string }[] }[];
}) =>
  data?.boards.some((board) => board.images[0]?.status === 'PROCESSING')
    ? 5_000
    : false;

export const getBoardsServer = async (
  page: number,
  userId?: string,
  filters?: Pick<BoardFilters, 'search' | 'category'>,
  signal?: AbortSignal
): Promise<BoardsResponse> => {
  const params = filters
    ? boardParams({ ...filters, page })
    : new URLSearchParams({ page: String(page) });
  if (userId) params.set('userId', userId);
  const route = filters?.search ? '/api/search/boards' : '/api/board';
  const baseUrl =
    typeof window === 'undefined' ? process.env.NEXT_PUBLIC_API_URL || '' : '';
  const res = await fetch(`${baseUrl}${route}?${params}`, {
    next: {
      tags: ['boards']
    },
    cache: 'no-store',
    signal
  });

  if (!res.ok) throw new Error('board server fail');
  return res.json();
};

export const boardListKey = (filters: BoardFilters) =>
  ['boards', filters] as const;

export const profileBoardsKey = (userId: string, page: number) =>
  ['boards', { userId, page }] as const;

// import { QueryFunction } from "@tanstack/query-core";
// import { Post } from "@/model/Post";
// import { cookies } from "next/headers";

// export const getUserPostsServer: QueryFunction<
//   Post[],
//   [_1: string, _2: string, string]
// > = async ({ queryKey }) => {
//   const [_1, _2, username] = queryKey;
//   const res = await fetch(
//     `${process.env.NEXT_PUBLIC_BASE_URL}/api/users/${username}/posts?cursor=0`,
//     {
//       next: {
//         tags: ["posts", "users", username],
//       },
//       credentials: "include",
//       headers: { Cookie: cookies().toString() },
//       cache: "no-store",
//     }
//   );
//   // The return value is *not* serialized
//   // You can return Date, Map, Set, etc.

//   if (!res.ok) {
//     // This will activate the closest `error.js` Error Boundary
//     throw new Error("Failed to fetch data");
//   }

//   return res.json();
// };
