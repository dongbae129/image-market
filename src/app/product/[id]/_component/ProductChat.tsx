'use client';
import { useEffect, useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { RiArrowDownSLine } from 'react-icons/ri';
import { ProductDetailType } from './ProductInfo';
import { timeForToday } from '@libs/client/timeForToday';
import { useComments } from '@libs/client/comments';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import CommentContent from '@components/CommentContent';
import Spinner from '@components/ProductCommentSpinner';

type ProductChatProps = {
  data: ProductDetailType | undefined;
  totalCount?: number;
};
function ProductChat({ data, totalCount }: ProductChatProps) {
  const [expanded, setExpanded] = useState(false);
  const productId = data?.product?.id.toString() ?? '';
  const { data: currentUser } = useCurrentUser();
  const viewerId = currentUser?.ok ? currentUser.user?.id : undefined;
  const { ref: inViewRef, inView } = useInView({
    threshold: 0.5,
    skip: !expanded
  });
  const {
    data: chats,
    dataUpdatedAt,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    status
  } = useComments('product', productId, true);
  const comments = chats?.pages.flatMap((page) => page.comments) ?? [];
  const visibleComments = expanded ? comments : comments.slice(0, 1);
  const canExpand =
    expanded ||
    hasNextPage ||
    (chats ? comments.length : (totalCount ?? 0)) > 1;
  const onlyFirstPage = chats?.pages.length === 1;

  useEffect(() => {
    if (
      (inView || onlyFirstPage) &&
      expanded &&
      hasNextPage &&
      !isFetching &&
      status !== 'error'
    ) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [
    inView,
    onlyFirstPage,
    expanded,
    fetchNextPage,
    hasNextPage,
    isFetching,
    status
  ]);

  return (
    <section className="product-chat">
      <div className="product-comments-heading">
        <h2>
          작품 이야기{' '}
          <span>{(totalCount ?? comments.length).toLocaleString('ko-KR')}</span>
        </h2>
        {canExpand && (
          <button
            className="comments-toggle"
            type="button"
            aria-label={expanded ? '댓글 접기' : '댓글 더 보기'}
            aria-expanded={expanded}
            aria-controls="product-comments-list"
            onClick={() => setExpanded((current) => !current)}
          >
            <span className="comments-toggle-label">
              {expanded ? '접기' : '더보기'}
            </span>
            <RiArrowDownSLine aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="product-comments-list"
        id="product-comments-list"
        aria-live="polite"
      >
        {status === 'pending' ? (
          <div
            className="product-comments-initial-loading"
            role="status"
            aria-label="댓글을 불러오는 중"
          >
            <Spinner />
          </div>
        ) : (
          <>
            {visibleComments.map((comment) => (
              <article
                className="product-comment"
                data-testid="chat"
                key={comment.id}
              >
                <span className="product-comment-avatar" aria-hidden="true">
                  {comment.user?.image ? (
                    <img src={comment.user.image} alt="" />
                  ) : (
                    comment.user?.name?.slice(0, 1) || '🙂'
                  )}
                </span>
                <div className="product-comment-copy">
                  <div className="product-comment-author">
                    {comment.user?.name ?? '익명'}
                  </div>
                  <CommentContent
                    parent="product"
                    parentId={productId}
                    comment={comment}
                    viewerId={viewerId}
                  >
                    <p>{comment.description}</p>
                  </CommentContent>
                  <small>
                    {timeForToday(new Date(comment.createdAt), dataUpdatedAt)}
                  </small>
                </div>
              </article>
            ))}
            {comments.length === 0 && (
              <p className="product-comments-empty">첫 댓글을 남겨보세요.</p>
            )}
          </>
        )}

        {expanded && (
          <div
            ref={inViewRef}
            className={`product-comments-sentinel${isFetchingNextPage ? ' is-loading' : ''}`}
            role={isFetchingNextPage ? 'status' : undefined}
            aria-label={isFetchingNextPage ? '댓글을 불러오는 중' : undefined}
          >
            {isFetchingNextPage && <Spinner />}
          </div>
        )}
      </div>
    </section>
  );
}

export default ProductChat;
