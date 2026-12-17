'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { privateApi } from '@libs/client/axiosIntercepotr';
import {
  commentReportCategories,
  isCommentReport,
  type ModerationAction,
  type ModerationReportView
} from '@libs/moderationTypes';
import {
  Badge,
  panel,
  button,
  targets,
  actions as outcomes,
  dateTime
} from '../common';
import CommentReportReview, { type ReviewRequest } from './CommentReportReview';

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

type Filters = {
  status: 'PENDING' | 'RESOLVED';
  target?: keyof typeof targets;
  priority?: 'urgent' | 'appeal';
  beforeId: number | null;
};
type Props = {
  reports: ModerationReportView[];
  filters: Filters;
  nextCursor: number | null;
  id: number | null;
};

function Review({
  report,
  disabled,
  submit
}: {
  report: ModerationReportView;
  disabled: boolean;
  submit: (input: ReviewRequest) => void;
}) {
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
    <div className="space-y-4 break-words">
      <Badge
        done={!pending}
        appeal={report.appealPending}
        urgent={report.urgent}
      />
      <h2 className="text-xl font-bold">
        {targets[report.targetType]} #{report.targetId}
      </h2>
      <p className="text-sm text-slate-500">
        신고 #{report.id} · {dateTime(report.createdAt)} ·{' '}
        {comment
          ? '버전 ' + (report.targetVersion ?? 0)
          : '신고자 #' + report.reporterId}
      </p>
      {!active && <p>삭제된 항목</p>}
      {report.outcome && (
        <p className="text-sm">처리 결과 · {outcomes[report.outcome]}</p>
      )}
      {comment && (
        <p className="text-sm text-indigo-700">
          {[
            report.reportBurst && '단시간 신고 집중',
            report.target.state === 'AUTO_HIDDEN' && '임시 블라인드',
            report.target.isCurrentVersion === false && '이전 댓글 버전',
            report.category && commentReportCategories[report.category]
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {report.reason && (
        <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm">
          신고 사유 · {report.reason}
        </p>
      )}
      <CommentReportReview
        report={report}
        actions={actions}
        disabled={disabled}
        submit={submit}
      />
    </div>
  );
}

export default function ReportQueue({
  reports,
  filters,
  id,
  nextCursor
}: Props) {
  const router = useRouter();
  const client = useQueryClient();
  function url(values: Partial<Filters> & { id?: number } = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...filters, ...values }))
      if (value) params.set(key, String(value));
    return '/admin/reports?' + params;
  }
  const mutation = useMutation({
    mutationFn: ({ id, ...input }: { id: number } & ReviewRequest) =>
      privateApi.patch('/api/moderation/reports/' + id, input),
    onError: (error) => {
      if (
        axios.isAxiosError(error) &&
        [401, 403, 409].includes(error.response?.status ?? 0)
      )
        router.refresh();
    },
    onSuccess: () => {
      void client.invalidateQueries({
        predicate: ({ queryKey: [key] }) =>
          typeof key === 'string' && publicQueryKeys.has(key),
        refetchType: 'none'
      });
      router.refresh();
    }
  });
  const selected = id ? reports.find((r) => r.id === id) : reports[0];
  if (
    axios.isAxiosError(mutation.error) &&
    [401, 403].includes(mutation.error.response?.status ?? 0)
  )
    return <p role="alert">관리 권한을 확인해 주세요.</p>;
  return (
    <div className="space-y-4">
      <div className={'flex flex-wrap gap-2 ' + (id ? 'hidden md:flex' : '')}>
        {(
          [
            ['PENDING', '처리 대기', undefined],
            ['PENDING', '긴급 검토', 'urgent'],
            ['RESOLVED', '이의제기', 'appeal'],
            ['RESOLVED', '처리 완료', undefined]
          ] as const
        ).map(([status, label, priority]) => (
          <Link
            key={label}
            href={url({ status, priority, beforeId: null })}
            aria-current={
              filters.status === status && filters.priority === priority
                ? 'page'
                : undefined
            }
            className={
              button +
              ' aria-[current=page]:border-indigo-500 aria-[current=page]:bg-indigo-50 aria-[current=page]:text-indigo-700'
            }
          >
            {label}
          </Link>
        ))}
        <select
          aria-label="신고 대상"
          className={button + ' sm:ml-auto'}
          value={filters.target ?? ''}
          onChange={(e) =>
            router.push(
              url({
                target: e.target.value as Filters['target'],
                beforeId: null
              })
            )
          }
        >
          <option value="">모든 대상</option>
          {Object.entries(targets).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {mutation.isError && (
        <p role="alert" className="text-rose-700">
          신고를 처리하지 못했습니다. 목록을 확인한 뒤 다시 시도해 주세요.
        </p>
      )}
      {mutation.isSuccess && (
        <p role="status" className="text-emerald-700">
          신고 처리 결과를 저장했습니다.
        </p>
      )}
      <div className="grid items-start gap-5 md:grid-cols-[2fr_3fr]">
        <div className={id ? 'hidden md:block' : ''}>
          <div className={panel + ' divide-y divide-slate-100 overflow-hidden'}>
            {reports.map((r) => (
              <Link
                key={r.id}
                prefetch={false}
                href={url({ id: r.id })}
                aria-current={r.id === selected?.id ? 'true' : undefined}
                className="block border-l-4 border-transparent p-4 hover:bg-slate-50 md:aria-[current=true]:border-indigo-600 md:aria-[current=true]:bg-indigo-50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                  {targets[r.targetType]} #{r.targetId}
                  <Badge
                    urgent={r.urgent}
                    done={r.status === 'RESOLVED'}
                    appeal={r.appealPending}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  신고 {r.reportCount ?? 1}건 · {dateTime(r.createdAt)}
                </p>
              </Link>
            ))}
            {!reports.length && (
              <p className="p-6 text-sm text-slate-500">
                표시할 신고가 없습니다.
              </p>
            )}
          </div>
          <div className="mt-3 flex gap-2">
            {filters.beforeId && (
              <Link className={button} href={url({ beforeId: null })}>
                첫 페이지
              </Link>
            )}
            {nextCursor && (
              <Link className={button} href={url({ beforeId: nextCursor })}>
                다음 페이지 →
              </Link>
            )}
          </div>
        </div>
        <section
          className={
            panel +
            ' min-w-0 p-5 md:sticky md:top-5 md:block md:max-h-[calc(100vh-2.5rem)] md:overflow-y-auto sm:p-6 ' +
            (!id ? 'hidden' : '')
          }
        >
          <Link
            className="mb-5 block text-sm font-semibold text-indigo-700 md:hidden"
            href={url()}
          >
            ← 신고 목록
          </Link>
          {selected ? (
            <Review
              key={[selected.id, selected.outcome, selected.appealPending].join(
                '-'
              )}
              report={selected}
              disabled={mutation.isPending}
              submit={(input) => mutation.mutate({ id: selected.id, ...input })}
            />
          ) : (
            <p className="text-sm text-slate-500">
              {id
                ? '현재 목록에 해당 신고가 없습니다.'
                : '신고를 선택해 주세요.'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
