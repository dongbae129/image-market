import { CommentReportCategory, ModerationTargetType } from '@prisma/client';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { isCommentReport } from '@libs/moderationTypes';
import {
  listModerationReports,
  submitModerationReport
} from '@libs/server/moderation';
import {
  isModerationId,
  parseModerationId
} from '@libs/server/moderationAccess';
import {
  moderationJson,
  moderationResponse,
  readModerationJson,
  revalidateModerationVisibility
} from './_responses';

export const dynamic = 'force-dynamic';

const submission = z
  .object({
    targetType: z.enum(ModerationTargetType),
    targetId: z.number().refine(isModerationId),
    targetVersion: z.number().int().min(0).max(2147483647).optional(),
    category: z.enum(CommentReportCategory).optional(),
    reason: z
      .string()
      .trim()
      .max(500)
      .refine((value) => value.length === 0 || value.length >= 3)
      .nullish()
      .transform((value) => value || null)
  })
  .refine(
    (input) =>
      !isCommentReport(input.targetType) ||
      (input.targetVersion !== undefined &&
        input.category &&
        (input.category !== 'OTHER' || input.reason))
  );

export function POST(req: NextRequest) {
  return moderationResponse(false, async (userId) => {
    const result = submission.safeParse(await readModerationJson(req));
    if (!result.success)
      return moderationJson({ error: 'INVALID_REPORT' }, 400);

    const { targetType, targetId, targetVersion, category, reason } =
      result.data;
    const comment = isCommentReport(targetType);
    const report = await submitModerationReport(userId, {
      targetType,
      targetId,
      reason,
      ...(comment && { targetVersion, category })
    });
    if (report.autoHidden) revalidateModerationVisibility();
    return moderationJson({ reportId: report.id }, 201);
  });
}

export function GET(req: NextRequest) {
  return moderationResponse(true, async () => {
    const status = req.nextUrl.searchParams.get('status') ?? 'PENDING';
    const rawCursor = req.nextUrl.searchParams.get('beforeId');
    const beforeId = rawCursor !== null ? parseModerationId(rawCursor) : null;
    if (status !== 'PENDING' && status !== 'RESOLVED') {
      return moderationJson({ error: 'INVALID_STATUS' }, 400);
    }
    if (rawCursor !== null && beforeId === null) {
      return moderationJson({ error: 'INVALID_CURSOR' }, 400);
    }
    const filters = z
      .object({
        target: z.enum(ModerationTargetType).optional(),
        priority: z.enum(['urgent', 'appeal']).optional()
      })
      .safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!filters.success)
      return moderationJson({ error: 'INVALID_FILTER' }, 400);
    return moderationJson(
      await listModerationReports(
        status,
        beforeId,
        filters.data.target,
        filters.data.priority
      )
    );
  });
}
