import { listModerationReports } from '@libs/server/moderation';
import { parseModerationId } from '@libs/server/moderationAccess';
import { adminId, type SearchParams } from '../access';
import { targets } from '../common';
import ReportQueue from './ReportQueue';

export default async function ReportsPage({
  searchParams
}: {
  searchParams: SearchParams;
}) {
  if (!(await adminId())) return null;
  const params = await searchParams;
  const priority =
    params.priority === 'urgent' || params.priority === 'appeal'
      ? params.priority
      : undefined;
  const status =
    priority === 'appeal' || (!priority && params.status === 'RESOLVED')
      ? 'RESOLVED'
      : 'PENDING';
  const target =
    typeof params.target === 'string' && Object.hasOwn(targets, params.target)
      ? (params.target as keyof typeof targets)
      : undefined;
  const beforeId =
    typeof params.beforeId === 'string'
      ? parseModerationId(params.beforeId)
      : null;
  const id =
    typeof params.id === 'string' ? parseModerationId(params.id) : null;
  const page = await listModerationReports(status, beforeId, target, priority);
  return (
    <>
      <h1 className="text-2xl font-bold">신고 관리</h1>
      <ReportQueue
        {...page}
        filters={{ status, target, priority, beforeId }}
        id={id}
      />
    </>
  );
}
