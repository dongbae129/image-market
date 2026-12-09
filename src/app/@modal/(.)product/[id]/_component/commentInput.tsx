'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';
import {
  useMutation,
  useQueryClient,
  type InfiniteData
} from '@tanstack/react-query';
import {
  commentQueryKey,
  createProductComment,
  getProductCommentError,
  updateProductCommentCount,
  type CommentPage,
  type PublicComment
} from '@libs/client/comments';

type Props = {
  productId: string;
  viewer?: { name: string | null; image: string | null };
};

export default function CommentInput({ productId, viewer }: Props) {
  const [comment, setComment] = useState('');
  const queryClient = useQueryClient();
  const queryKey = commentQueryKey('product', productId);

  const { mutate, isPending, error } = useMutation({
    mutationFn: (description: string) =>
      createProductComment(productId, description),
    onMutate: async (description) => {
      if (!viewer) return;
      await queryClient.cancelQueries({ queryKey, exact: true });
      const optimisticComment: PublicComment = {
        id: -Date.now(),
        userId: null,
        description,
        createdAt: new Date().toISOString(),
        user: viewer
      };
      queryClient.setQueryData<InfiniteData<CommentPage>>(
        queryKey,
        (current) =>
          current && {
            ...current,
            pages: current.pages.map((page, index) =>
              index === 0
                ? { ...page, comments: [optimisticComment, ...page.comments] }
                : page
            )
          }
      );
      return { id: optimisticComment.id };
    },
    onSuccess: async ({ commentCount }) => {
      setComment('');
      await updateProductCommentCount(queryClient, productId, commentCount, 1);
    },
    onSettled: async (data, _error, _draft, optimistic) => {
      if (optimistic) {
        await queryClient.cancelQueries({ queryKey, exact: true });
        const savedComment = data?.chat;
        queryClient.setQueryData<InfiniteData<CommentPage>>(
          queryKey,
          (current) =>
            current && {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                comments: page.comments.flatMap((item) =>
                  item.id === optimistic.id
                    ? savedComment
                      ? [savedComment]
                      : []
                    : [item]
                )
              }))
            }
        );
      }
      await queryClient.invalidateQueries({ queryKey, exact: true });
    }
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (viewer && comment.trim() && !isPending) mutate(comment.trim());
      }}
    >
      <div className="relative flex w-full items-center">
        <input
          type="text"
          aria-label="댓글 입력"
          maxLength={2000}
          value={comment}
          disabled={!viewer || isPending}
          onChange={(event) => setComment(event.target.value)}
          placeholder={
            viewer ? '댓글 추가...' : '로그인 후 댓글을 남길 수 있어요.'
          }
          className="w-full rounded-full border border-gray-300 bg-gray-50 px-4 py-2 pr-10 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
        />
        <button
          type="submit"
          aria-label="댓글 작성"
          disabled={!viewer || !comment.trim() || isPending}
          className="absolute right-2 p-1 text-blue-500 hover:text-blue-600 disabled:text-gray-300 transition-colors"
        >
          <Send size={18} />
        </button>
      </div>
      {error && (
        <p className="mt-1 text-xs text-red-700" role="alert">
          {getProductCommentError(error)}
        </p>
      )}
    </form>
  );
}
