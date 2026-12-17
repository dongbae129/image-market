import Link from 'next/link';
import { parseModerationId } from '@libs/server/moderationAccess';
import { adminId, type SearchParams } from '../access';
import { button, dateTime, panel } from '../common';
import { auditEntries } from './data';

export default async function AuditPage({
  searchParams
}: {
  searchParams: SearchParams;
}) {
  if (!(await adminId())) return null;
  const { beforeId } = await searchParams;
  const cursor =
    typeof beforeId === 'string' ? parseModerationId(beforeId) : null;
  const rows = await auditEntries(cursor, 21);
  return (
    <>
      <h1 className="text-2xl font-bold">처리 기록</h1>
      <section className={panel + ' divide-y divide-slate-100 text-sm'}>
        <div className="hidden grid-cols-[150px_110px_140px_110px_1fr] p-5 text-xs font-semibold text-slate-500 lg:grid">
          {['조치 시각 (KST)', '관리자', '신고 대상', '조치', '사유'].map(
            (label) => (
              <span key={label}>{label}</span>
            )
          )}
        </div>
        {rows.slice(0, 20).map((row) => (
          <article
            key={row.id}
            className="grid grid-cols-2 gap-y-2 p-5 lg:grid-cols-[150px_110px_140px_110px_1fr]"
          >
            <time className="text-slate-500">{dateTime(row.createdAt)}</time>
            <span>{row.who}</span>
            <span>{row.subject}</span>
            <strong className="text-indigo-700">{row.label}</strong>
            <p className="col-span-2 whitespace-pre-wrap break-words text-slate-600 lg:col-span-1">
              {row.reason || '사유 없음'}
            </p>
          </article>
        ))}
        {!rows.length && (
          <p className="p-12 text-center text-slate-500">
            처리 기록이 없습니다.
          </p>
        )}
      </section>
      <div className="flex gap-2">
        {cursor && (
          <Link className={button} href="/admin/audit">
            최신 기록
          </Link>
        )}
        {rows.length > 20 && (
          <Link
            className={button}
            href={'/admin/audit?beforeId=' + rows[19].id}
          >
            이전 기록
          </Link>
        )}
      </div>
    </>
  );
}
