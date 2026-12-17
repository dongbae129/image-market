import axios from 'axios';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient
} from '@tanstack/react-query';
import { privateApi, type SessionRequestConfig } from './axiosIntercepotr';

export type CommentParent = 'product' | 'board';
export type PublicComment = {
  id: number;
  userId: number | null;
  description: string;
  moderationVersion?: number;
  createdAt: string;
  user: { name: string | null; image: string | null };
};
export type CommentPage = {
  ok: boolean;
  comments: PublicComment[];
  nextCursor: string | null;
};
type CommentChange = { type: 'edit'; description: string } | { type: 'delete' };
type CommentResult = { ok: boolean; commentCount?: number };
type BoardCache = {
  board?: {
    boardChat?: Array<{ id: number; description?: string }>;
    commentCount: number;
    visibleCommentCount?: number;
  };
};
type ProductCache = { product?: { commentsCount: number } };

export const commentQueryKey = (parent: CommentParent, parentId: string) =>
  parent === 'product'
    ? (['getChats', Number(parentId)] as const)
    : (['board-comments', parentId] as const);

export function commentListPath(
  parent: CommentParent,
  parentId: string,
  pageParam: number | string,
  previewFirstPage = false
) {
  const preview = previewFirstPage && pageParam === 0 ? '&preview=1' : '';
  return `/api/chat/${parent}/${encodeURIComponent(parentId)}?comment=${encodeURIComponent(pageParam)}${preview}`;
}

export function useComments(
  parent: CommentParent,
  parentId: string,
  previewFirstPage = false
) {
  return useInfiniteQuery({
    queryKey: commentQueryKey(parent, parentId),
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await axios.get<CommentPage>(
        commentListPath(parent, parentId, pageParam, previewFirstPage),
        { signal }
      );
      if (!data.ok) throw new Error('댓글을 불러오지 못했습니다.');
      return data;
    },
    initialPageParam: 0 as number | string,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: Boolean(parentId),
    ...((parent === 'board' || previewFirstPage) && { refetchOnMount: false })
  });
}

export async function updateBoardCommentCache(
  client: QueryClient,
  parentId: string,
  count?: number,
  change?: CommentChange & { id: number }
) {
  const queryKey = ['board-detail', parentId];
  await client.cancelQueries({ queryKey, exact: true });
  client.setQueryData<BoardCache>(queryKey, (current) => {
    if (!current?.board) return current;
    const { board } = current;
    const boardChat =
      change && board.boardChat
        ? updateComments(board.boardChat, change.id, change)
        : board.boardChat;
    const visibleCount =
      count ??
      (change?.type === 'delete'
        ? Math.max(
            0,
            (board.visibleCommentCount ??
              board.boardChat?.length ??
              board.commentCount) - 1
          )
        : board.visibleCommentCount);
    return {
      ...current,
      board: {
        ...board,
        boardChat,
        commentCount: visibleCount ?? board.commentCount,
        visibleCommentCount: visibleCount
      }
    };
  });
  // The detail GET records a view. Keep it stale for navigation or normal polling.
  await client.invalidateQueries({
    queryKey,
    exact: true,
    refetchType: 'none'
  });
}

export async function updateProductCommentCount(
  client: QueryClient,
  parentId: string,
  count: number | undefined,
  delta: number
) {
  await Promise.all(
    [parentId, Number(parentId)].map(async (id) => {
      const queryKey = ['product', id];
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<ProductCache>(queryKey, (current) =>
        current?.product
          ? {
              ...current,
              product: {
                ...current.product,
                commentsCount:
                  count ??
                  Math.max(0, (current.product.commentsCount ?? 0) + delta)
              }
            }
          : current
      );
      await client.invalidateQueries({
        queryKey,
        exact: true,
        refetchType: 'none'
      });
    })
  );
}

function updateComments<T extends { id: number }>(
  comments: T[],
  commentId: number,
  change: CommentChange
) {
  if (change.type === 'delete')
    return comments.filter(({ id }) => id !== commentId);
  return comments.map((comment) =>
    comment.id === commentId
      ? { ...comment, description: change.description }
      : comment
  );
}

const mutationConfig: SessionRequestConfig = { redirectOnAuthFailure: false };

export async function createProductComment(
  productId: string,
  description: string
) {
  const { data } = await privateApi.post<
    CommentResult & { chat?: PublicComment }
  >(`/api/chat/product/${productId}`, { description }, mutationConfig);
  if (!data.ok) throw new Error('댓글을 작성하지 못했습니다.');
  return data;
}

export function getProductCommentError(error: unknown) {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return '로그인이 필요합니다.';
    if (error.response?.status === 403) return '댓글 작성이 제한된 계정입니다.';
  }
  return '댓글을 작성하지 못했습니다.';
}

export function useCommentMutation(
  parent: CommentParent,
  parentId: string,
  commentId: number
) {
  const client = useQueryClient();
  const queryKey = commentQueryKey(parent, parentId);
  const url = `/api/chat/${parent}/${parentId}/${commentId}`;

  return useMutation({
    mutationFn: async (change: CommentChange) => {
      const { data } =
        change.type === 'edit'
          ? await privateApi.patch<CommentResult>(
              url,
              { description: change.description },
              mutationConfig
            )
          : await privateApi.delete<CommentResult>(url, mutationConfig);
      if (!data.ok) throw new Error('댓글을 변경하지 못했습니다.');
      return data;
    },
    onSuccess: async ({ commentCount }, change) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<InfiniteData<CommentPage>>(
        queryKey,
        (current) =>
          current && {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              comments: updateComments(page.comments, commentId, change)
            }))
          }
      );
      if (parent === 'board') {
        await updateBoardCommentCache(client, parentId, commentCount, {
          ...change,
          id: commentId
        });
      } else if (change.type === 'delete') {
        await updateProductCommentCount(client, parentId, commentCount, -1);
      }
      void client.invalidateQueries({ queryKey, exact: true });
    }
  });
}
