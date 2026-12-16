'use client';

import { isAxiosError } from 'axios';
import { Flag } from 'lucide-react';
import { useId, useState } from 'react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import {
  commentReportCategories,
  isCommentReport,
  type CommentReportCategory,
  type ModerationTarget
} from '@libs/moderationTypes';

type Props = {
  targetType: ModerationTarget;
  targetId: number;
  targetVersion?: number;
  label?: string;
  popover?: boolean;
  className?: string;
  buttonClassName?: string;
};

export default function ReportButton({
  targetType,
  targetId,
  targetVersion,
  label = '신고',
  popover = false,
  className = 'inline-block',
  buttonClassName = 'inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-indigo-600'
}: Props) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState<CommentReportCategory | ''>('');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  const content = reason.trim();
  const comment = isCommentReport(targetType);
  const invalid =
    (comment && !category) ||
    ((content.length > 0 || category === 'OTHER') && content.length < 3);

  if (result)
    return (
      <span role="status" className="inline-block text-xs text-slate-600">
        {result}
      </span>
    );

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        aria-controls={open ? formId : undefined}
        aria-expanded={open}
        className={buttonClassName}
        onClick={() => {
          setOpen((previous) => !previous);
          setError('');
        }}
        disabled={pending}
      >
        <Flag size={13} aria-hidden="true" />
        {label}
      </button>
      {open && (
        <form
          id={formId}
          className={`mt-2 w-52 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-left text-xs text-slate-700 shadow-sm ${popover ? 'absolute right-0 top-full z-30' : 'max-w-full'}`}
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending || invalid) return;
            setError('');
            setPending(true);
            try {
              await privateApi.post('/api/moderation/reports', {
                targetType,
                targetId,
                ...(comment && { targetVersion, category }),
                ...(content && { reason: content })
              });
              setResult('신고가 접수되었습니다.');
            } catch (requestError) {
              const code = isAxiosError<{ error?: string }>(requestError)
                ? requestError.response?.data?.error
                : undefined;
              if (code === 'ALREADY_REPORTED') {
                setResult('이미 신고한 항목입니다.');
              } else if (code === 'REPORT_RATE_LIMIT') {
                setError(
                  '신고 접수 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
                );
              } else if (
                code === 'COMMENT_CHANGED' ||
                code === 'TARGET_NOT_FOUND'
              ) {
                setError(
                  '댓글이 변경됐거나 공개 상태가 아닙니다. 목록을 다시 확인해 주세요.'
                );
              } else {
                setError('신고를 접수하지 못했습니다. 다시 시도해 주세요.');
              }
            } finally {
              setPending(false);
            }
          }}
        >
          {comment && (
            <label className="block font-medium">
              신고 유형
              <select
                className="mt-1 w-full rounded border border-slate-300 p-2"
                required
                disabled={pending}
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as CommentReportCategory | '')
                }
              >
                <option value="">선택해 주세요</option>
                {Object.entries(commentReportCategories).map(
                  ([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  )
                )}
              </select>
            </label>
          )}
          <label htmlFor={`${formId}-reason`} className="block font-medium">
            {category === 'OTHER' ? '상세 사유 (필수)' : '신고 사유 (선택)'}
          </label>
          <textarea
            id={`${formId}-reason`}
            maxLength={500}
            rows={3}
            placeholder="사유를 적는다면 3자 이상 입력해 주세요."
            disabled={pending}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="w-full rounded border border-slate-300 p-2 focus-visible:outline focus-visible:outline-indigo-600"
          />
          {error && (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-white disabled:opacity-50"
            disabled={pending || invalid}
          >
            {pending ? '접수 중…' : '신고 제출'}
          </button>
        </form>
      )}
    </div>
  );
}
