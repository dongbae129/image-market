import Link from 'next/link';
import {
  Inbox,
  ShieldAlert,
  MessagesSquare,
  ArrowUpRight,
  ChevronRight,
  CheckCircle2,
  History
} from 'lucide-react';
import { moderationOverview } from '@libs/server/moderation';
import { adminId } from './access';
import { auditEntries } from './audit/data';
import { Badge, targets, dateTime, panel } from './common';

export default async function Overview() {
  if (!(await adminId())) return null;
  const [data, audit] = await Promise.all([
    moderationOverview(),
    auditEntries(null, 5)
  ]);
  const cards = [
    ['처리 대기', data.pending, '', Inbox, 'bg-indigo-50 text-indigo-600'],
    [
      '긴급 검토',
      data.urgent,
      '?priority=urgent',
      ShieldAlert,
      'bg-rose-50 text-rose-600'
    ],
    [
      '이의제기',
      data.appeals,
      '?status=RESOLVED&priority=appeal',
      MessagesSquare,
      'bg-violet-50 text-violet-600'
    ]
  ] as const;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">운영 현황</h1>
        <span className="text-xs text-slate-500">
          {dateTime(new Date())} 기준 · KST
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-5">
        {cards.map(([label, value, query, Icon, color]) => (
          <Link
            key={label}
            prefetch={false}
            href={'/admin/reports' + query}
            className={
              panel + ' group p-3 transition hover:border-indigo-300 sm:p-6'
            }
          >
            <div className="flex items-center justify-between">
              <span className={'rounded-xl p-2.5 ' + color}>
                <Icon size={21} />
              </span>
              <ArrowUpRight
                size={18}
                className="text-slate-400 group-hover:text-indigo-600"
              />
            </div>
            <div className="mb-1 mt-4 text-xs font-medium text-slate-600 sm:text-sm">
              {label}
            </div>
            <strong className="break-all text-2xl tabular-nums sm:text-4xl">
              {value.toLocaleString('ko-KR')}
            </strong>
            <span className="ml-1 text-xs text-slate-500">건</span>
          </Link>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
        <section className={panel}>
          <div className="flex items-center justify-between border-b border-slate-100 p-5">
            <h2 className="font-bold">우선 처리할 신고</h2>
            <Link
              href="/admin/reports"
              className="text-sm font-medium text-indigo-700"
            >
              전체 보기 →
            </Link>
          </div>
          {data.reports.map((r) => (
            <Link
              key={r.id}
              prefetch={false}
              className="flex items-center gap-3 border-b border-slate-100 p-5 last:border-0 hover:bg-indigo-50/50"
              href={
                '/admin/reports?' +
                (r.appeal
                  ? 'status=RESOLVED&priority=appeal&'
                  : r.urgent
                    ? 'priority=urgent&'
                    : '') +
                'id=' +
                r.id
              }
            >
              <Badge urgent={r.urgent} appeal={r.appeal} />
              <div className="flex-1 text-sm font-semibold">
                {targets[r.targetType]} #{r.targetId}
                <p className="mt-1 text-xs font-normal text-slate-500">
                  신고 {r.count}건 · {dateTime(r.createdAt)}
                </p>
              </div>
              <ChevronRight size={16} className="text-slate-400" />
            </Link>
          ))}
          {!data.reports.length && (
            <div className="py-20 text-center text-sm text-slate-500">
              <CheckCircle2
                className="mx-auto mb-3 text-emerald-500"
                size={32}
              />
              대기 중인 신고가 없습니다.
            </div>
          )}
        </section>
        <section className={panel}>
          <div className="flex items-center justify-between border-b border-slate-100 p-5">
            <h2 className="font-bold">최근 처리 기록</h2>
            <Link
              href="/admin/audit"
              className="text-sm font-medium text-indigo-700"
            >
              전체 보기 →
            </Link>
          </div>
          {audit.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 px-5 py-4 text-sm"
            >
              <History size={17} className="shrink-0 text-indigo-500" />
              <div>
                <strong>{row.label}</strong> · {row.subject}
                <p className="mt-1 text-xs text-slate-500">
                  {row.who} · {dateTime(row.createdAt)}
                </p>
              </div>
            </div>
          ))}
          {!audit.length && (
            <p className="py-20 text-center text-sm text-slate-500">
              아직 처리 기록이 없습니다.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
