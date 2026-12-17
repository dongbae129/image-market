import type { ModerationAudit, ModerationTargetType } from '@prisma/client';
import client from '@libs/server/client';
import { actions, targets } from '../common';

const labels = {
  AUTO_HIDE: '자동 숨김',
  REVIEW: '검토',
  WARNING: '경고',
  COMMENT_RESTRICTION: '댓글 작성 제한',
  EVIDENCE_VIEW: '원문 열람',
  EVIDENCE_DISCLOSURE: '자료 제공'
};
type Entry = Pick<
  ModerationAudit,
  'id' | 'reportId' | 'adminId' | 'action' | 'reason' | 'createdAt'
> & { targetId: number | null; targetType: ModerationTargetType | null };
export async function auditEntries(beforeId: number | null, limit: number) {
  const rows = await client.$queryRaw<Entry[]>`
SELECT a.id,a."reportId",a."adminId",a.action,a.reason,a."createdAt",r."targetType",r."targetId"
FROM "ModerationAudit" a LEFT JOIN "ModerationReport" r ON r.id=a."reportId"
WHERE a.id < ${beforeId ?? 2147483648} ORDER BY a.id DESC LIMIT ${limit}`;
  return rows.map((row) => {
    const match =
      row.action === 'REVIEW' &&
      /^(HIDE|RESTORE|DISMISS|VIOLATION) · ([\s\S]*)$/.exec(row.reason);
    return {
      ...row,
      label: match
        ? actions[match[1] as keyof typeof actions]
        : labels[row.action],
      reason: match ? match[2] : row.reason,
      who: row.adminId ? '관리자 #' + row.adminId : '시스템',
      subject: row.targetType
        ? targets[row.targetType] + ' #' + row.targetId
        : '신고 #' + row.reportId
    };
  });
}
