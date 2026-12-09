'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  useCommentMutation,
  type CommentParent,
  type PublicComment
} from '@libs/client/comments';
import ReportButton from '@components/ReportButton';

type Props = {
  parent: CommentParent;
  parentId: string;
  comment: PublicComment;
  viewerId?: number;
  children: ReactNode;
};

const actionClass =
  'rounded px-1.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50';

export default function CommentContent({ viewerId, ...props }: Props) {
  const { comment, parent, children } = props;
  if (viewerId != null && viewerId === comment.userId) {
    return <OwnCommentContent {...props} />;
  }

  return (
    <>
      {children}
      {viewerId != null && comment.id > 0 && (
        <ReportButton
          key={comment.moderationVersion ?? 0}
          targetType={
            parent === 'product' ? 'PRODUCT_COMMENT' : 'BOARD_COMMENT'
          }
          targetId={comment.id}
          targetVersion={comment.moderationVersion ?? 0}
          label="댓글 신고"
        />
      )}
    </>
  );
}

function OwnCommentContent({
  parent,
  parentId,
  comment,
  children
}: Omit<Props, 'viewerId'>) {
  const [mode, setMode] = useState<'read' | 'edit' | 'delete'>('read');
  const [draft, setDraft] = useState('');
  const inputId = useId();
  const editor = useRef<HTMLTextAreaElement>(null);
  const deleteCancel = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<'edit' | 'delete'>();
  const { mutate, isPending, isError, reset } = useCommentMutation(
    parent,
    parentId,
    comment.id
  );

  useEffect(() => {
    if (mode === 'edit') editor.current?.focus();
    if (mode === 'delete') deleteCancel.current?.focus();
    if (mode === 'read' && restoreFocus.current) {
      (restoreFocus.current === 'edit'
        ? editButton
        : deleteButton
      ).current?.focus();
      restoreFocus.current = undefined;
    }
  }, [mode]);

  const close = () => {
    restoreFocus.current = mode === 'edit' ? 'edit' : 'delete';
    reset();
    setMode('read');
  };

  if (mode === 'edit') {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const description = draft.trim();
          if (description && !isPending) {
            mutate({ type: 'edit', description }, { onSuccess: close });
          }
        }}
      >
        <label className="sr-only" htmlFor={inputId}>
          댓글 수정 내용
        </label>
        <textarea
          ref={editor}
          id={inputId}
          rows={3}
          maxLength={2000}
          value={draft}
          disabled={isPending}
          onChange={(event) => setDraft(event.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-800 focus:border-indigo-600 focus:outline-none"
        />
        <div className="flex flex-wrap gap-1">
          <button
            type="submit"
            className={actionClass}
            disabled={!draft.trim() || isPending}
          >
            {isPending ? '저장 중' : '수정 저장'}
          </button>
          <button
            type="button"
            className={actionClass}
            disabled={isPending}
            onClick={close}
          >
            수정 취소
          </button>
        </div>
        {isError && (
          <div role="alert" className="mt-1 text-xs text-red-700">
            댓글을 수정하지 못했습니다. 다시 시도해 주세요.
          </div>
        )}
      </form>
    );
  }

  return (
    <>
      {children}
      {mode === 'delete' ? (
        <div role="group" aria-label="댓글 삭제 확인" className="mt-1 text-xs">
          <div>이 댓글을 삭제할까요?</div>
          <button
            type="button"
            className={`${actionClass} text-red-700`}
            onClick={() => mutate({ type: 'delete' })}
            disabled={isPending}
          >
            {isPending ? '삭제 중' : '삭제 확인'}
          </button>
          <button
            ref={deleteCancel}
            type="button"
            className={actionClass}
            disabled={isPending}
            onClick={close}
          >
            삭제 취소
          </button>
          {isError && (
            <div role="alert" className="mt-1 text-red-700">
              댓글을 삭제하지 못했습니다. 다시 시도해 주세요.
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          <button
            ref={editButton}
            type="button"
            className={actionClass}
            onClick={() => {
              setDraft(comment.description);
              setMode('edit');
            }}
          >
            댓글 수정
          </button>
          <button
            ref={deleteButton}
            type="button"
            className={actionClass}
            onClick={() => setMode('delete')}
          >
            댓글 삭제
          </button>
        </div>
      )}
    </>
  );
}
