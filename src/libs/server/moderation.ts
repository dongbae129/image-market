import {
  Prisma,
  type CommentReportCategory,
  type ModerationOutcome,
  type ModerationReport,
  type ModerationReportStatus,
  type ModerationTargetType
} from '@prisma/client';
import {
  isCommentReport,
  type ModerationReportView
} from '@libs/moderationTypes';
import client from '@libs/server/client';
import {
  isPublicCommentParent,
  lockCommentParent,
  refreshCommentCount,
  type CommentParent
} from '@libs/server/commentVisibility';
import {
  commentReportRateLimit,
  commentReportRateWindow,
  commentReportThreshold,
  commentReportWindow,
  matchHighRiskComment
} from '@libs/server/commentModerationPolicy';

type TargetKey = Pick<ModerationReport, 'targetType' | 'targetId'>;
type Target = {
  id: number;
  moderationHiddenAt: Date | null;
  authorDeletedAt?: Date | null;
  autoHiddenAt?: Date | null;
  moderationVersion?: number;
  userId?: number;
  title?: string;
  description?: string | null;
};

const pageSize = 20;

export class ModerationError extends Error {
  constructor(
    public status: number,
    code: string
  ) {
    super(code);
  }
}

function parentKind(type: ModerationTargetType): CommentParent {
  return type === 'PRODUCT' || type === 'PRODUCT_COMMENT' ? 'product' : 'board';
}

async function findTargetParentId(
  tx: Prisma.TransactionClient,
  { targetType, targetId }: TargetKey
) {
  switch (targetType) {
    case 'PRODUCT_COMMENT': {
      const comment = await tx.chat.findUnique({
        where: { id: targetId },
        select: { productId: true }
      });
      return comment?.productId ?? null;
    }
    case 'BOARD_COMMENT': {
      const comment = await tx.boardChat.findUnique({
        where: { id: targetId },
        select: { boardId: true }
      });
      return comment?.boardId ?? null;
    }
    default:
      return null;
  }
}

async function findTargets(
  db: Prisma.TransactionClient,
  type: ModerationTargetType,
  ids: number[],
  snapshot = false
): Promise<Target[]> {
  const where = { id: { in: ids } };
  const fields = { id: true, moderationHiddenAt: true } as const;
  const post = { ...fields, title: snapshot, description: snapshot };
  const comment = {
    ...fields,
    authorDeletedAt: true,
    autoHiddenAt: true,
    moderationVersion: true,
    userId: true,
    description: snapshot
  } as const;

  switch (type) {
    case 'PRODUCT':
      return db.product.findMany({ where, select: post });
    case 'BOARD':
      return db.board.findMany({ where, select: post });
    case 'PRODUCT_COMMENT':
      return db.chat.findMany({ where, select: comment });
    case 'BOARD_COMMENT':
      return db.boardChat.findMany({ where, select: comment });
  }
}

const reportFields = {
  id: true,
  reporterId: true,
  targetType: true,
  targetId: true,
  targetParentId: true,
  status: true,
  reason: true,
  category: true,
  targetVersion: true,
  appealedAt: true,
  appealResolvedAt: true,
  outcome: true,
  resolvedById: true,
  createdAt: true,
  resolvedAt: true,
  targetAuthorDeleted: true,
  hiddenAt: true
} as const;
type QueueReport = Pick<ModerationReport, keyof typeof reportFields>;
function toReportView(
  report: QueueReport,
  target: Target | undefined,
  reportCount = 1
): ModerationReportView {
  const isComment = isCommentReport(report.targetType);
  const authorDeleted = report.targetAuthorDeleted || !!target?.authorDeletedAt;
  return {
    id: report.id,
    reporterId: report.reporterId,
    targetType: report.targetType,
    targetId: report.targetId,
    status: report.status,
    reason: report.reason,
    category: report.category,
    targetVersion: isComment ? report.targetVersion : undefined,
    reportCount,
    appealPending: !!report.appealedAt && !report.appealResolvedAt,
    outcome: report.outcome,
    resolvedById: report.resolvedById,
    snapshotTitle: null,
    snapshotText: null,
    createdAt: report.createdAt.toISOString(),
    resolvedAt: report.resolvedAt?.toISOString() ?? null,
    target: {
      exists: !!target,
      hidden: !!target?.moderationHiddenAt,
      authorDeleted,
      state: authorDeleted
        ? 'AUTHOR_DELETED'
        : target?.autoHiddenAt
          ? 'AUTO_HIDDEN'
          : target?.moderationHiddenAt
            ? 'ADMIN_HIDDEN'
            : 'VISIBLE',
      isCurrentVersion:
        !isComment || target?.moderationVersion === report.targetVersion,
      parentId: report.targetParentId,
      canRestore: canRestoreTarget(report, target)
    }
  };
}

function canRestoreTarget(report: QueueReport, target: Target | undefined) {
  return (
    report.status === 'RESOLVED' &&
    report.outcome === 'HIDE' &&
    !report.targetAuthorDeleted &&
    !target?.authorDeletedAt &&
    !!target?.moderationHiddenAt &&
    !target.autoHiddenAt &&
    (!isCommentReport(report.targetType) ||
      target.moderationVersion === report.targetVersion) &&
    !!report.hiddenAt &&
    target.moderationHiddenAt.getTime() === report.hiddenAt.getTime()
  );
}

export async function submitModerationReport(
  reporterId: number,
  key: TargetKey & {
    reason: string | null;
    category?: CommentReportCategory;
    targetVersion?: number;
  }
) {
  const { targetType, targetId, reason, category, targetVersion } = key;
  const isComment = isCommentReport(targetType);
  try {
    return await client.$transaction(async (tx) => {
      const now = new Date();
      let countEligible = false;
      if (isComment) {
        // Serialize per-account submissions even when they target different posts.
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${reporterId} FOR NO KEY UPDATE`;
        const reporter = await tx.user.findUnique({
          where: { id: reporterId },
          select: { createdAt: true }
        });
        if (!reporter) throw new ModerationError(401, 'UNAUTHORIZED');
        countEligible =
          reporter.createdAt.getTime() <= now.getTime() - commentReportWindow;
      }
      const targetParentId = await findTargetParentId(tx, key);
      const parentId = isComment ? targetParentId : targetId;
      const kind = parentKind(targetType);
      if (
        parentId === null ||
        !(await lockCommentParent(tx, kind, parentId)) ||
        !(await isPublicCommentParent(tx, kind, parentId))
      ) {
        throw new ModerationError(404, 'TARGET_NOT_FOUND');
      }

      const [target] = await findTargets(tx, targetType, [targetId], true);
      if (
        !target ||
        target.authorDeletedAt ||
        (target.moderationHiddenAt && !target.autoHiddenAt)
      ) {
        throw new ModerationError(404, 'TARGET_NOT_FOUND');
      }
      const version = target.moderationVersion ?? 0;
      const group = { targetType, targetId, targetVersion: version };
      if (isComment) {
        if (target.userId === reporterId)
          throw new ModerationError(403, 'SELF_REPORT');
        if (version !== targetVersion)
          throw new ModerationError(409, 'COMMENT_CHANGED');
        const previous = await tx.moderationReport.findUnique({
          where: {
            reporterId_targetType_targetId_targetVersion: {
              reporterId,
              ...group
            }
          },
          select: { id: true }
        });
        if (previous) throw new ModerationError(409, 'ALREADY_REPORTED');
        const recent = await tx.moderationReport.count({
          where: {
            reporterId,
            category: { not: null },
            createdAt: {
              gte: new Date(now.getTime() - commentReportRateWindow)
            }
          }
        });
        if (recent >= commentReportRateLimit)
          throw new ModerationError(429, 'REPORT_RATE_LIMIT');
      }

      const report = await tx.moderationReport.create({
        data: {
          reporterId,
          ...group,
          targetParentId,
          targetAuthorId: target.userId,
          category,
          countEligible,
          reason,
          createdAt: now,
          snapshotTitle: target.title ?? null,
          snapshotText: target.description ?? null
        },
        select: { id: true }
      });
      if (!isComment || target.autoHiddenAt)
        return { ...report, autoHidden: false };
      const previousDecision = await tx.moderationReport.findFirst({
        where: {
          ...group,
          status: 'RESOLVED',
          outcome: { in: ['DISMISS', 'RESTORE'] }
        },
        select: { id: true }
      });
      if (previousDecision) return { ...report, autoHidden: false };
      const term = matchHighRiskComment(target.description ?? '');
      const recentCount = term
        ? 0
        : await tx.moderationReport.count({
            where: {
              ...group,
              countEligible: true,
              createdAt: { gte: new Date(now.getTime() - commentReportWindow) }
            }
          });
      if (!term && recentCount < commentReportThreshold)
        return { ...report, autoHidden: false };
      await setTargetVisibility(tx, key, now, now);
      await refreshCommentCount(tx, kind, parentId);
      await tx.moderationAudit.create({
        data: {
          reportId: report.id,
          authorId: target.userId,
          action: 'AUTO_HIDE',
          reason: term
            ? `고위험 문구 규칙 일치 · ${term}`
            : '24시간 내 유효 신고 3건'
        }
      });
      return { ...report, autoHidden: true };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ModerationError(409, 'ALREADY_REPORTED');
    }
    throw error;
  }
}

// Posts are reviewed individually. Comments share a decision per version.
function reportGroups(condition: Prisma.Sql) {
  return Prisma.sql`
    SELECT "id", "status", "targetType", "targetId", "createdAt", "appeal", "count", COALESCE("urgent", false) AS "urgent", "priority", "reportBurst"
    FROM (
      SELECT "id", "status", "targetType", "targetId", "createdAt", ("appealedAt" IS NOT NULL AND "appealResolvedAt" IS NULL) AS "appeal",
        (COUNT(*) OVER (PARTITION BY "status", "targetType", "targetId", "targetVersion", "individual"))::int AS "count",
        BOOL_OR("category" IN ('THREAT_OR_PRIVACY', 'HATE')) OVER
          (PARTITION BY "status", "targetType", "targetId", "targetVersion", "individual") AS "urgent",
        COUNT(*) FILTER (WHERE "createdAt" >= CURRENT_TIMESTAMP - INTERVAL '10 minutes')
          OVER (PARTITION BY "status", "targetType", "targetId", "targetVersion", "individual") >= 3 AS "reportBurst",
        BOOL_OR(
          ("appealedAt" IS NOT NULL AND "appealResolvedAt" IS NULL)
          OR ("status" = 'PENDING' AND (
            COALESCE("category" IN ('THREAT_OR_PRIVACY', 'HATE'), false)
            OR "createdAt" < CURRENT_TIMESTAMP - INTERVAL '24 hours'
            OR EXISTS (
              SELECT FROM "ModerationAudit" WHERE "reportId" = reports."id" AND "action" = 'AUTO_HIDE'
            )
          ))
        ) OVER (PARTITION BY "status", "targetType", "targetId", "targetVersion", "individual") AS "priority",
        ROW_NUMBER() OVER (PARTITION BY "status", "targetType", "targetId", "targetVersion", "individual"
          ORDER BY ("hiddenAt" IS NOT NULL) DESC, "id" DESC) AS "position"
      FROM (
        SELECT "id","targetType","targetId","status","category","createdAt","appealedAt","appealResolvedAt","targetVersion","hiddenAt", CASE WHEN "targetType" IN ('PRODUCT', 'BOARD') THEN "id" ELSE 0 END AS "individual"
        FROM "ModerationReport" ${condition}
      ) AS reports
    ) AS grouped
    WHERE "position" = 1
`;
}

export async function moderationOverview() {
  const groups = reportGroups(
    Prisma.sql`WHERE "status"='PENDING' OR ("appealedAt" IS NOT NULL AND "appealResolvedAt" IS NULL)`
  );
  const [totals, reports] = await Promise.all([
    client.$queryRaw<
      Array<{ pending: number; urgent: number; appeals: number }>
    >`
 WITH g AS (${groups})
 SELECT COUNT(*) FILTER(WHERE "status"='PENDING')::int AS pending,
 COUNT(*) FILTER(WHERE "status"='PENDING' AND urgent)::int AS urgent,
 COUNT(*) FILTER(WHERE appeal)::int AS appeals FROM g`,
    client.$queryRaw<
      Array<{
        id: number;
        targetType: ModerationTargetType;
        targetId: number;
        createdAt: Date;
        urgent: boolean;
        appeal: boolean;
        count: number;
      }>
    >`
 WITH g AS (${groups})
 SELECT id,"targetType","targetId","createdAt",urgent,appeal,count FROM g
 ORDER BY priority DESC, appeal DESC, urgent DESC, id DESC LIMIT 5`
  ]);
  return { ...totals[0], reports };
}

export async function listModerationReports(
  status: ModerationReportStatus,
  beforeId: number | null,
  target?: ModerationTargetType,
  priority?: 'urgent' | 'appeal'
) {
  const condition = Prisma.sql`WHERE "status" = ${status}::"ModerationReportStatus"
 ${target ? Prisma.sql`AND "targetType"=${target}::"ModerationTargetType"` : Prisma.empty}`;
  const groups = await client.$queryRaw<
    Array<{ id: number; count: number; urgent: boolean; reportBurst: boolean }>
  >`
 WITH "groups" AS (${reportGroups(condition)})
 SELECT "id", "count", "urgent", "reportBurst" FROM "groups"
 WHERE TRUE
 ${priority === 'urgent' ? Prisma.sql`AND urgent` : priority === 'appeal' ? Prisma.sql`AND appeal` : Prisma.empty}
 ${
   beforeId === null
     ? Prisma.empty
     : Prisma.sql`
 AND ("priority", "id") < (COALESCE((SELECT "priority" FROM "groups" WHERE "id" = ${beforeId}), false), ${beforeId})`
 }
 ORDER BY "priority" DESC, "id" DESC LIMIT ${pageSize + 1}
 `;
  const pageGroups = groups.slice(0, pageSize);
  const page = await client.moderationReport.findMany({
    select: reportFields,
    where: { id: { in: pageGroups.map(({ id }) => id) } },
    orderBy: { id: 'desc' }
  });
  const pageById = new Map(page.map((report) => [report.id, report]));
  const idsByType = new Map<ModerationTargetType, number[]>();
  for (const { targetType, targetId } of page) {
    const ids = idsByType.get(targetType) ?? [];
    ids.push(targetId);
    idsByType.set(targetType, ids);
  }
  const targets = new Map<string, Target>();
  await Promise.all(
    Array.from(idsByType, async ([type, ids]) => {
      const matches = await findTargets(client, type, ids);
      for (const target of matches) {
        targets.set(`${type}:${target.id}`, target);
      }
    })
  );

  return {
    reports: pageGroups.flatMap(({ id, count, urgent, reportBurst }) => {
      const report = pageById.get(id);
      return report
        ? [
            {
              ...toReportView(
                report,
                targets.get(`${report.targetType}:${report.targetId}`),
                count
              ),
              urgent,
              reportBurst
            }
          ]
        : [];
    }),
    nextCursor: groups.length > pageSize ? pageGroups[pageSize - 1].id : null
  };
}

async function setTargetVisibility(
  tx: Prisma.TransactionClient,
  { targetType, targetId }: TargetKey,
  moderationHiddenAt: Date | null,
  autoHiddenAt: Date | null = null
) {
  const args = { where: { id: targetId }, data: { moderationHiddenAt } };
  switch (targetType) {
    case 'PRODUCT':
      return tx.product.update(args);
    case 'BOARD':
      return tx.board.update(args);
    case 'PRODUCT_COMMENT':
      return tx.chat.update({
        ...args,
        data: { moderationHiddenAt, autoHiddenAt }
      });
    case 'BOARD_COMMENT':
      return tx.boardChat.update({
        ...args,
        data: { moderationHiddenAt, autoHiddenAt }
      });
  }
}

export async function reviewModerationReport(
  adminId: number,
  id: number,
  action: ModerationOutcome,
  options: {
    reason?: string;
    sanction?: 'WARNING' | 'COMMENT_RESTRICTION';
    restrictionDays?: number;
  } = {}
) {
  return client.$transaction(async (tx) => {
    const initial = await tx.moderationReport.findUnique({
      where: { id },
      select: { targetId: true, targetType: true, targetParentId: true }
    });
    if (!initial) throw new ModerationError(404, 'REPORT_NOT_FOUND');

    const { targetId, targetType, targetParentId } = initial;
    const kind = parentKind(targetType);
    // Lock in the same order as author deletion and report submission.
    await lockCommentParent(tx, kind, targetParentId ?? targetId);
    await tx.$queryRaw`
      SELECT "id" FROM "ModerationReport" WHERE "id" = ${id} FOR UPDATE
    `;

    const report = await tx.moderationReport.findUnique({ where: { id } });
    if (!report) throw new ModerationError(404, 'REPORT_NOT_FOUND');
    const [target] = await findTargets(tx, targetType, [targetId]);
    const isComment = isCommentReport(targetType);
    const isCurrentVersion = target?.moderationVersion === report.targetVersion;
    if (isComment && !options.reason)
      throw new ModerationError(400, 'REVIEW_REASON_REQUIRED');
    if (!isComment && (options.sanction || action === 'VIOLATION'))
      throw new ModerationError(400, 'INVALID_REVIEW');
    if (
      action === 'VIOLATION' &&
      isCurrentVersion &&
      target &&
      !target.authorDeletedAt &&
      !report.targetAuthorDeleted
    ) {
      throw new ModerationError(409, 'CURRENT_COMMENT_REQUIRES_HIDE');
    }

    if (report.status === 'RESOLVED' && report.outcome === action) {
      if (action === 'HIDE' && report.appealedAt && !report.appealResolvedAt) {
        const upheld = await tx.moderationReport.update({
          where: { id },
          data: { appealResolvedAt: new Date() }
        });
        await tx.moderationAudit.create({
          data: {
            reportId: id,
            adminId,
            authorId: report.targetAuthorId,
            action: 'REVIEW',
            reason: `이의제기 기각 · ${options.reason}`
          }
        });
        return toReportView(upheld, target);
      }
      return toReportView(report, target);
    }
    if (action !== 'RESTORE' && report.status !== 'PENDING') {
      throw new ModerationError(409, 'REPORT_ALREADY_RESOLVED');
    }

    const now = new Date();
    let hiddenAt: Date | null = null;
    const clearAutoHide =
      action === 'DISMISS' &&
      isCurrentVersion &&
      !!target?.autoHiddenAt &&
      !target.authorDeletedAt;
    const changesVisibility = action === 'HIDE' || action === 'RESTORE';
    if (changesVisibility) {
      if (!target || target.authorDeletedAt || report.targetAuthorDeleted) {
        throw new ModerationError(409, 'TARGET_UNAVAILABLE');
      }
      if (action === 'RESTORE') {
        if (!canRestoreTarget(report, target)) {
          throw new ModerationError(409, 'TARGET_NOT_RESTORABLE');
        }
      } else {
        if (isComment && !isCurrentVersion) {
          throw new ModerationError(409, 'COMMENT_CHANGED');
        }
        if (target.moderationHiddenAt && !target.autoHiddenAt) {
          throw new ModerationError(409, 'TARGET_ALREADY_HIDDEN');
        }
        hiddenAt = now;
      }
    }
    if (target && (changesVisibility || clearAutoHide)) {
      await setTargetVisibility(tx, initial, hiddenAt);
      target.moderationHiddenAt = hiddenAt;
      target.autoHiddenAt = null;
      if (targetParentId !== null) {
        await refreshCommentCount(tx, kind, targetParentId);
      }
    }

    const data = {
      status: 'RESOLVED',
      outcome: action,
      resolvedAt: now,
      resolvedById: adminId,
      ...(!isComment && { snapshotTitle: null, snapshotText: null }),
      targetAuthorDeleted:
        report.targetAuthorDeleted || !!target?.authorDeletedAt
    } satisfies Prisma.ModerationReportUpdateManyMutationInput;
    const resolved = await tx.moderationReport.update({
      where: { id },
      data: {
        ...data,
        hiddenAt,
        ...(report.appealedAt && { appealResolvedAt: now })
      }
    });
    if (isComment) {
      const group = {
        targetType,
        targetId,
        targetVersion: report.targetVersion
      };
      await tx.moderationReport.updateMany({
        where: {
          ...group,
          id: { not: id },
          ...(action === 'RESTORE'
            ? { outcome: 'HIDE', hiddenAt: null }
            : { status: 'PENDING' })
        },
        data
      });
    }
    await tx.moderationAudit.create({
      data: {
        reportId: id,
        adminId,
        authorId: report.targetAuthorId,
        action: 'REVIEW',
        reason: `${action} · ${options.reason ?? ''}`
      }
    });
    if (isComment) {
      if (action === 'RESTORE') {
        await tx.moderationAudit.updateMany({
          where: {
            reportId: id,
            action: { in: ['WARNING', 'COMMENT_RESTRICTION'] },
            revokedAt: null
          },
          data: { revokedAt: now }
        });
      }
      if (
        options.sanction &&
        (action === 'HIDE' || action === 'VIOLATION') &&
        report.targetAuthorId
      ) {
        await tx.moderationAudit.create({
          data: {
            reportId: id,
            adminId,
            authorId: report.targetAuthorId,
            action: options.sanction,
            reason: options.reason ?? '',
            restrictedUntil:
              options.sanction === 'COMMENT_RESTRICTION'
                ? new Date(
                    now.getTime() +
                      (options.restrictionDays ?? 1) * commentReportWindow
                  )
                : null
          }
        });
      }
    }
    return toReportView(resolved, target);
  });
}

export async function readReportEvidence(
  adminId: number,
  id: number,
  reason: string,
  disclosure: boolean
) {
  return client.$transaction(async (tx) => {
    const report = await tx.moderationReport.findUnique({ where: { id } });
    if (!report) throw new ModerationError(404, 'REPORT_NOT_FOUND');
    const group = {
      targetType: report.targetType,
      targetId: report.targetId,
      targetVersion: report.targetVersion
    };
    const reports = await tx.moderationReport.findMany({
      where: isCommentReport(report.targetType) ? group : { id },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        reporterId: true,
        category: true,
        reason: true,
        createdAt: true
      }
    });
    const [target] = isCommentReport(report.targetType)
      ? await findTargets(tx, report.targetType, [report.targetId], true)
      : [];
    const audit = await tx.moderationAudit.findMany({
      where: { reportId: { in: reports.map((entry) => entry.id) } },
      orderBy: { id: 'desc' },
      take: 50
    });
    await tx.moderationAudit.create({
      data: {
        reportId: id,
        adminId,
        authorId: report.targetAuthorId,
        action: disclosure ? 'EVIDENCE_DISCLOSURE' : 'EVIDENCE_VIEW',
        reason
      }
    });
    return {
      title: report.snapshotTitle,
      snapshot: report.snapshotText,
      current: target?.description ?? null,
      currentVersion: target?.moderationVersion ?? null,
      appeal: report.appealReason,
      reports,
      audit
    };
  });
}

export async function getMyCommentModeration(userId: number) {
  const [submitted, notices] = await Promise.all([
    client.moderationReport.findMany({
      where: {
        reporterId: userId,
        targetType: { in: ['PRODUCT_COMMENT', 'BOARD_COMMENT'] }
      },
      select: {
        id: true,
        targetType: true,
        targetId: true,
        status: true,
        createdAt: true
      },
      orderBy: { id: 'desc' },
      take: 50
    }),
    client.moderationAudit.findMany({
      where: {
        authorId: userId,
        action: {
          in: ['AUTO_HIDE', 'REVIEW', 'WARNING', 'COMMENT_RESTRICTION']
        }
      },
      select: {
        id: true,
        reportId: true,
        action: true,
        reason: true,
        createdAt: true,
        restrictedUntil: true,
        revokedAt: true
      },
      orderBy: { id: 'desc' },
      take: 50
    })
  ]);
  const reports = await client.moderationReport.findMany({
    where: {
      id: { in: notices.map((notice) => notice.reportId) },
      targetAuthorId: userId
    },
    select: {
      id: true,
      targetId: true,
      targetType: true,
      outcome: true,
      targetAuthorDeleted: true,
      appealedAt: true,
      appealResolvedAt: true,
      hiddenAt: true
    }
  });
  const byId = new Map(reports.map((report) => [report.id, report]));
  return {
    submitted,
    notices: notices.flatMap((notice) => {
      const report = byId.get(notice.reportId);
      if (!report) return [];
      return [
        {
          ...notice,
          reason:
            notice.action === 'AUTO_HIDE'
              ? '신고 검토를 위해 댓글을 임시로 가렸습니다.'
              : notice.reason,
          targetId: report.targetId,
          canAppeal:
            notice.action === 'REVIEW' &&
            report.outcome === 'HIDE' &&
            !report.targetAuthorDeleted &&
            !!report.hiddenAt &&
            !report.appealedAt,
          appealPending: !!report.appealedAt && !report.appealResolvedAt
        }
      ];
    })
  };
}

export async function appealCommentModeration(
  userId: number,
  id: number,
  reason: string
) {
  const result = await client.moderationReport.updateMany({
    where: {
      id,
      targetAuthorId: userId,
      targetAuthorDeleted: false,
      targetType: { in: ['PRODUCT_COMMENT', 'BOARD_COMMENT'] },
      status: 'RESOLVED',
      outcome: 'HIDE',
      appealedAt: null,
      hiddenAt: { not: null }
    },
    data: { appealedAt: new Date(), appealReason: reason }
  });
  if (!result.count) throw new ModerationError(409, 'APPEAL_UNAVAILABLE');
}
