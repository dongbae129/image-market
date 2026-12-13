import { ModerationOutcome } from '@prisma/client';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { reviewModerationReport } from '@libs/server/moderation';
import { parseModerationId } from '@libs/server/moderationAccess';
import {
  moderationJson,
  moderationResponse,
  readModerationJson,
  revalidateModerationVisibility
} from '../_responses';

const review = z
  .object({
    action: z.enum(ModerationOutcome),
    reason: z.string().trim().min(3).max(500).optional(),
    sanction: z.enum(['WARNING', 'COMMENT_RESTRICTION']).optional(),
    restrictionDays: z
      .union([z.literal(1), z.literal(7), z.literal(30)])
      .optional()
  })
  .refine(
    ({ action, reason, sanction, restrictionDays }) =>
      (!sanction ||
        ((action === 'HIDE' || action === 'VIOLATION') && reason)) &&
      (sanction === 'COMMENT_RESTRICTION'
        ? restrictionDays !== undefined
        : restrictionDays === undefined)
  );

export function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ reportId: string }> }
) {
  return moderationResponse(true, async (userId) => {
    const reportId = parseModerationId((await params).reportId);
    const result = review.safeParse(await readModerationJson(req));
    if (reportId === null || !result.success) {
      return moderationJson({ error: 'INVALID_REVIEW' }, 400);
    }

    const { action, ...options } = result.data;
    const report = await reviewModerationReport(
      userId,
      reportId,
      action,
      options
    );
    if (action !== 'DISMISS' || report.targetVersion !== undefined)
      revalidateModerationVisibility();
    return moderationJson({ report });
  });
}
