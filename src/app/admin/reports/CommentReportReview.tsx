'use client';

import { useState } from 'react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import {
  commentReportCategories,
  isCommentReport,
  type CommentReportCategory,
  type ModerationAction,
  type ModerationReportView
} from '@libs/moderationTypes';

export type ReviewRequest = {
  action: ModerationAction;
  reason?: string;
  sanction?: 'WARNING' | 'COMMENT_RESTRICTION';
  restrictionDays?: number;
};

type Evidence = {
  title?: string | null;
  snapshot: string | null;
  current: string | null;
  currentVersion: number | null;
  appeal: string | null;
  reports: Array<{
    id: number;
    category: CommentReportCategory | null;
    reason: string | null;
  }>;
  audit: Array<{
    id: number;
    action: string;
    reason: string;
    createdAt: string;
  }>;
};

const field = 'w-full rounded border border-slate-300 p-2';
const button =
  'rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50';

export default function CommentReportReview({
  report,
  actions,
  disabled,
  submit
}: {
  report: ModerationReportView;
  actions: ModerationAction[];
  disabled: boolean;
  submit: (input: ReviewRequest) => void;
}) {
  const [evidence, setEvidence] = useState<Evidence>();
  const [evidenceReason, setEvidenceReason] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const [sanction, setSanction] = useState<
    'NONE' | 'WARNING' | 'COMMENT_RESTRICTION'
  >('NONE');
  const [restrictionDays, setRestrictionDays] = useState(7);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  async function loadEvidence(disclosure: boolean) {
    const reason = evidenceReason.trim();
    if (loading || (disclosure && reason.length < 3)) return;
    setLoading(true);
    setMessage('');
    setEvidence(undefined);
    try {
      const response = await privateApi.post<Evidence>(
        `/api/moderation/reports/${report.id}/evidence`,
        { reason: disclosure ? reason : '관리자 신고 검토', disclosure }
      );
      setEvidence(response.data);
      if (disclosure) setMessage('자료 제공 기록을 저장했습니다.');
    } catch {
      setMessage('원문을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }

  const comment = isCommentReport(report.targetType);
  const labels = {
    DISMISS: report.target.state === 'AUTO_HIDDEN' ? '공개 복구' : '위반 없음',
    HIDE: report.appealPending ? '이의제기 기각' : '숨김 확정',
    VIOLATION: '위반 확인',
    RESTORE: '공개 복구'
  };
  return (
    <div className="space-y-2 text-sm">
      {!evidence ? (
        <button
          type="button"
          className={button}
          disabled={loading}
          onClick={() => void loadEvidence(false)}
        >
          {loading ? '불러오는 중…' : '신고 원문·처리 이력 열람'}
        </button>
      ) : (
        <div className="space-y-2 rounded bg-slate-50 p-3">
          <button
            type="button"
            className={button}
            onClick={() => setEvidence(undefined)}
          >
            원문 닫기
          </button>
          {evidence.title && <strong>{evidence.title}</strong>}
          <p className="whitespace-pre-wrap break-words">
            신고 당시 본문 · {evidence.snapshot ?? '보관된 본문 없음'}
          </p>
          {evidence.currentVersion !== null &&
            evidence.currentVersion !== report.targetVersion && (
              <p className="whitespace-pre-wrap break-words">
                현재 본문 · {evidence.current}
              </p>
            )}
          {evidence.appeal && (
            <p className="whitespace-pre-wrap break-words">
              이의제기 · {evidence.appeal}
            </p>
          )}
          {comment && (
            <ul className="space-y-1">
              {evidence.reports.map((entry) => (
                <li key={entry.id} className="whitespace-pre-wrap break-words">
                  {entry.category
                    ? commentReportCategories[entry.category]
                    : '유형 미지정'}
                  {entry.reason && ` · ${entry.reason}`}
                </li>
              ))}
            </ul>
          )}
          <ul className="space-y-1 text-xs">
            {evidence.audit.map((entry) => (
              <li key={entry.id} className="whitespace-pre-wrap break-words">
                {new Date(entry.createdAt).toLocaleString('ko-KR')} ·{' '}
                {entry.action} · {entry.reason}
              </li>
            ))}
          </ul>
          <label className="block">
            자료 제공의 요청 근거와 범위
            <input
              className={field}
              maxLength={500}
              value={evidenceReason}
              onChange={(event) => setEvidenceReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className={button}
            disabled={loading || evidenceReason.trim().length < 3}
            onClick={() => void loadEvidence(true)}
          >
            자료 제공 기록
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {actions.length > 0 && (
        <>
          <label className="block">
            {comment ? '작성자에게 표시할 검토 사유' : '검토 사유'} (3자 이상)
            <textarea
              className={field}
              rows={2}
              maxLength={500}
              value={reviewReason}
              onChange={(event) => setReviewReason(event.target.value)}
            />
          </label>
          {comment &&
            (actions.includes('HIDE') || actions.includes('VIOLATION')) &&
            !report.appealPending && (
              <div className="flex flex-wrap items-center gap-2">
                <label>
                  숨김 확정 시 계정 조치{' '}
                  <select
                    value={sanction}
                    onChange={(event) =>
                      setSanction(event.target.value as typeof sanction)
                    }
                  >
                    <option value="NONE">없음</option>
                    <option value="WARNING">경고</option>
                    <option value="COMMENT_RESTRICTION">댓글 작성 제한</option>
                  </select>
                </label>
                {sanction === 'COMMENT_RESTRICTION' && (
                  <label>
                    제한 기간{' '}
                    <select
                      value={restrictionDays}
                      onChange={(event) =>
                        setRestrictionDays(Number(event.target.value))
                      }
                    >
                      {[1, 7, 30].map((days) => (
                        <option key={days} value={days}>
                          {days}일
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <button
                key={action}
                type="button"
                className={button}
                disabled={disabled || reviewReason.trim().length < 3}
                onClick={() => {
                  if (
                    !comment &&
                    action === 'DISMISS' &&
                    !window.confirm('검토를 완료하고 보관한 원문을 삭제할까요?')
                  )
                    return;
                  submit({
                    action,
                    reason: reviewReason.trim(),
                    ...((action === 'HIDE' || action === 'VIOLATION') &&
                      !report.appealPending &&
                      sanction !== 'NONE' && {
                        sanction,
                        ...(sanction === 'COMMENT_RESTRICTION' && {
                          restrictionDays
                        })
                      })
                  });
                }}
              >
                {labels[action]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
