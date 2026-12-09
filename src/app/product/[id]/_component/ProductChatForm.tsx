'use client';
import {
  commentQueryKey,
  createProductComment,
  getProductCommentError,
  updateProductCommentCount
} from '@libs/client/comments';
import React from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ProductDetailType } from './ProductInfo';

interface ChatFormValues {
  chat: string;
  chatErrors?: string;
}
type ProductChatFormProps = { data: ProductDetailType | undefined };

function ProductChatForm({ data }: ProductChatFormProps) {
  const productId = data?.product.id.toString() ?? '';
  const {
    handleSubmit,
    register,
    setError,
    reset,
    formState: { errors }
  } = useForm<ChatFormValues>();
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: ({ chat }: ChatFormValues) =>
      createProductComment(productId, chat),
    onSuccess: async ({ commentCount }) => {
      reset({ chat: '' });
      await updateProductCommentCount(queryClient, productId, commentCount, 1);
      await queryClient.invalidateQueries({
        queryKey: commentQueryKey('product', productId)
      });
    },
    onError: (error) => {
      setError('chatErrors', { message: getProductCommentError(error) });
    }
  });
  const onValid = ({ chat }: ChatFormValues) => {
    if (isPending) return;
    if (!chat.trim())
      return setError('chatErrors', { message: '댓글 내용을 입력해 주세요.' });
    mutate({ chat: chat.trim() });
  };

  return (
    <div className="chatregister">
      <form onSubmit={handleSubmit(onValid)}>
        <input
          aria-label="댓글 입력"
          maxLength={2000}
          placeholder="따뜻한 댓글을 남겨보세요"
          {...register('chat')}
        />
        <button type="submit" disabled={isPending}>
          {isPending ? '등록 중' : '등록'}
        </button>
        {errors.chatErrors?.message && (
          <p className="comment-error" role="alert">
            {errors.chatErrors.message}
          </p>
        )}
      </form>
    </div>
  );
}

export default ProductChatForm;
