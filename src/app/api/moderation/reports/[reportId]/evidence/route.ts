import { z } from 'zod';
import { parseModerationId } from '@libs/server/moderationAccess';
import { readCommentEvidence } from '@libs/server/moderation';
import {
  moderationJson,
  moderationResponse,
  readModerationJson
} from '../../_responses';

const evidence = z.object({
  reason: z.string().trim().min(3).max(500),
  disclosure: z.boolean().default(false)
});

export function POST(
  req: Request,
  { params }: { params: { reportId: string } }
) {
  return moderationResponse(true, async (userId) => {
    const reportId = parseModerationId(params.reportId);
    const input = evidence.safeParse(await readModerationJson(req));
    if (!reportId || !input.success)
      return moderationJson({ error: 'INVALID_EVIDENCE_REQUEST' }, 400);
    return moderationJson(
      await readCommentEvidence(
        userId,
        reportId,
        input.data.reason,
        input.data.disclosure
      )
    );
  });
}
