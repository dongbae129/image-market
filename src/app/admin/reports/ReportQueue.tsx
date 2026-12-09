'use client';

import {
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueryClient
} from '@tanstack/react-query';
import axios from 'axios';
import { useState } from 'react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import {
  commentReportCategories,
  isCommentReport,
  type ModerationAction,
  type ModerationReportView
} from '@libs/moderationTypes';
import CommentReportReview, { type ReviewRequest } from './CommentReportReview';

type ReportPage = {
  reports: ModerationReportView[];
  nextCursor: number | null;
};
type QueueStatus = ModerationReportView['status'];

const targetLabels = {
  PRODUCT: '상품',
  BOARD: '게시글',
  PRODUCT_COMMENT: '상품 댓글',
  BOARD_COMMENT: '게시글 댓글'
};

const actionLabels = {
  DISMISS: '검토 완료',
  HIDE: '숨김',
  RESTORE: '복구',
  VIOLATION: '위반 확인'
};
const publicQueryKeys = new Set([
  'getProducts',
  'getSearchProducts',
  'userProducts',
  'product',
  'boards',
  'board-detail',
  'getChats',
  'getProductComments',
  'board-comments'
]);
const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-indigo-600 disabled:opacity-50';

export function ReportsAccess() {
  const currentUser = useCurrentUser();
  if (currentUser.isPending)
    return (
      <p role="status" className="mt-5">
        관리 권한을 확인하는 중입니다.
      </p>
    );
  if (currentUser.isError)
    return (
      <p role="alert" className="mt-5">
        관리 권한을 확인하지 못했습니다.
      </p>
    );
  if (!currentUser.data?.user || !currentUser.data.canModerate)
    return <p className="mt-5">신고를 검토할 권한이 필요합니다.</p>;
  return <ReportQueue key={currentUser.data.user.id} />;
}

export default function ReportQueue() {
  const [status, setStatus] = useState<QueueStatus>('PENDING');
  const queryClient = useQueryClient();
  const [reportCache] = useState(() => new QueryClient());
  const queue = useInfiniteQuery(
    {
      queryKey: ['moderation-reports', status],
      initialPageParam: null as number | null,
      queryFn: async ({ pageParam, signal }) => {
        const response = await privateApi.get<ReportPage>(
          '/api/moderation/reports',
          {
            params: { status, beforeId: pageParam },
            signal
          }
        );
        return response.data;
      },
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      gcTime: 0,
      retry: false
    },
    reportCache
  );
  const mutation = useMutation({
    mutationFn: ({ id, ...input }: { id: number } & ReviewRequest) =>
      privateApi.patch(`/api/moderation/reports/${id}`, input),
    onError: async (error) => {
      if (axios.isAxiosError(error) && error.response?.status === 409) {
        await reportCache.invalidateQueries({
          queryKey: ['moderation-reports']
        });
      }
    },
    onSuccess: async () => {
      await Promise.all([
        reportCache.invalidateQueries({ queryKey: ['moderation-reports'] }),
        queryClient.invalidateQueries({
          predicate: ({ queryKey: [key] }) =>
            typeof key === 'string' && publicQueryKeys.has(key),
          refetchType: 'none'
        })
      ]);
    }
  });
  const mutationAuthError =
    axios.isAxiosError(mutation.error) &&
    [401, 403].includes(mutation.error.response?.status ?? 0);
  const reports =
    queue.isError || mutationAuthError
      ? []
      : (queue.data?.pages.flatMap((page) => page.reports) ?? []);

  return (
    <section className="mt-5 space-y-4">
      <div role="group" aria-label="신고 처리 상태" className="flex gap-2">
        {(['PENDING', 'RESOLVED'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            className={`${buttonClass} aria-pressed:border-indigo-600 aria-pressed:text-indigo-700`}
            onClick={() => {
              if (!mutation.isPending) mutation.reset();
              setStatus(value);
            }}
          >
            {value === 'PENDING' ? '검토 대기' : '처리 완료'}
          </button>
        ))}
      </div>
      {queue.isPending && (
        <p role="status" className="text-sm text-slate-600">
          신고를 불러오는 중입니다.
        </p>
      )}
      {queue.isError && (
        <div
          role="alert"
          className="flex items-center gap-2 text-sm text-rose-700"
        >
          신고 목록을 불러오지 못했습니다.
          <button
            type="button"
            className={buttonClass}
            onClick={() => void queue.refetch()}
          >
            다시 불러오기
          </button>
        </div>
      )}
      {queue.isSuccess && !reports.length && (
        <p className="text-sm text-slate-600">표시할 신고가 없습니다.</p>
      )}
      {mutation.isError && (
        <p role="alert" className="text-sm text-rose-700">
          신고를 처리하지 못했습니다. 목록을 확인한 뒤 다시 시도해 주세요.
        </p>
      )}
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-slate-600">
          신고 처리 결과를 저장했습니다.
        </p>
      )}
      {reports.length > 0 && (
        <ul className="space-y-3">
          {reports.map((report) => {
            const pending = report.status === 'PENDING';
            const active = report.target.exists && !report.target.authorDeleted;
            const actions: ModerationAction[] = pending ? ['DISMISS'] : [];
            const comment = isCommentReport(report.targetType);
            if (
              pending &&
              active &&
              report.target.isCurrentVersion !== false &&
              (!report.target.hidden || report.target.state === 'AUTO_HIDDEN')
            )
              actions.push('HIDE');
            if (!pending && report.appealPending) actions.push('HIDE');
            if (
              pending &&
              comment &&
              (!active || report.target.isCurrentVersion === false)
            )
              actions.push('VIOLATION');
            if (report.target.canRestore) actions.push('RESTORE');

            return (
              <li
                key={report.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
              >
                <div>
                  <h2 className="font-semibold text-slate-900">
                    {targetLabels[report.targetType]} #{report.targetId}
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    {comment
                      ? `신고 ${report.reportCount ?? 1}건 · 버전 ${report.targetVersion ?? 0}`
                      : `신고자 #${report.reporterId}`}{' '}
                    ·{' '}
                    {new Date(report.createdAt).toLocaleString('ko-KR', {
                      timeZone: 'Asia/Seoul'
                    })}
                    {report.outcome && ` · ${actionLabels[report.outcome]}`}
                  </p>
                  {(report.target.authorDeleted || !report.target.exists) && (
                    <p className="mt-1 text-xs text-slate-600">삭제된 항목</p>
                  )}
                  {comment && (
                    <p className="mt-1 text-xs text-slate-600">
                      {[
                        report.urgent && '우선 검토',
                        report.reportBurst && '단시간 신고 집중',
                        report.target.state === 'AUTO_HIDDEN' &&
                          '임시 블라인드',
                        report.target.isCurrentVersion === false &&
                          '이전 댓글 버전',
                        report.appealPending && '이의제기 검토 대기',
                        report.category &&
                          commentReportCategories[report.category]
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
                {report.reason && (
                  <p className="whitespace-pre-wrap break-words text-sm text-slate-700">
                    신고 사유 · {report.reason}
                  </p>
                )}
                {(report.snapshotTitle || report.snapshotText) && (
                  <details className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                    <summary className="cursor-pointer font-medium">
                      신고 당시 내용
                    </summary>
                    {report.snapshotTitle && (
                      <p className="font-medium">{report.snapshotTitle}</p>
                    )}
                    <p className="whitespace-pre-wrap break-words">
                      {report.snapshotText}
                    </p>
                  </details>
                )}
                {comment ? (
                  <CommentReportReview
                    report={report}
                    actions={actions}
                    disabled={mutation.isPending}
                    submit={(input) =>
                      mutation.mutate({ id: report.id, ...input })
                    }
                  />
                ) : (
                  actions.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {actions.map((action) => (
                        <button
                          key={action}
                          type="button"
                          className={buttonClass}
                          disabled={mutation.isPending}
                          onClick={() => {
                            if (
                              action === 'DISMISS' &&
                              !window.confirm(
                                '검토를 완료하고 보관한 원문을 삭제할까요?'
                              )
                            )
                              return;
                            mutation.mutate({ id: report.id, action });
                          }}
                        >
                          {actionLabels[action]}
                        </button>
                      ))}
                    </div>
                  )
                )}
              </li>
            );
          })}
        </ul>
      )}
      {reports.length > 0 && queue.hasNextPage && (
        <button
          type="button"
          className={buttonClass}
          disabled={queue.isFetching}
          onClick={() => void queue.fetchNextPage()}
        >
          더 불러오기
        </button>
      )}
    </section>
  );
}
