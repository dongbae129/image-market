import { z } from 'zod';
import {
  appealCommentModeration,
  getMyCommentModeration
} from '@libs/server/moderation';
import { isModerationId } from '@libs/server/moderationAccess';
import {
  moderationJson,
  moderationResponse,
  readModerationJson
} from '../_responses';

export const dynamic = 'force-dynamic';

const appeal = z.object({
  reportId: z.number().refine(isModerationId),
  reason: z.string().trim().min(3).max(500)
});

export function GET() {
  return moderationResponse(false, async (userId) =>
    moderationJson(await getMyCommentModeration(userId))
  );
}

export function POST(req: Request) {
  return moderationResponse(false, async (userId) => {
    const input = appeal.safeParse(await readModerationJson(req));
    if (!input.success) return moderationJson({ error: 'INVALID_APPEAL' }, 400);
    await appealCommentModeration(
      userId,
      input.data.reportId,
      input.data.reason
    );
    return moderationJson({ ok: true });
  });
}
