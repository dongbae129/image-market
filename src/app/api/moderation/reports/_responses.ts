import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import {
  isModerationAdmin,
  isModerationId
} from '@libs/server/moderationAccess';
import { ModerationError } from '@libs/server/moderation';
import { checkActiveSession } from '@libs/server/userAccount';

export function revalidateModerationVisibility() {
  for (const tag of [
    'getProducts',
    'userProducts',
    'product',
    'boards',
    'board-detail'
  ]) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      console.error('Moderation cache invalidation failed', { tag });
    }
  }
}

export function moderationJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' }
  });
}

export function readModerationJson(request: Request): Promise<unknown> {
  const mimeType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  return mimeType === 'application/json'
    ? request.json().catch(() => null)
    : Promise.resolve(null);
}

export async function moderationResponse(
  adminRequired: boolean,
  handler: (userId: number) => Promise<NextResponse>
) {
  try {
    const auth = await checkActiveSession();
    const userId = Number(auth.userId);
    if (auth.checkError || !isModerationId(userId)) {
      return moderationJson({ error: 'UNAUTHORIZED' }, 401);
    }
    if (adminRequired && !(await isModerationAdmin(userId))) {
      return moderationJson({ error: 'FORBIDDEN' }, 403);
    }
    return await handler(userId);
  } catch (error) {
    if (error instanceof ModerationError) {
      return moderationJson({ error: error.message }, error.status);
    }
    console.error('Moderation API request failed', {
      name: error instanceof Error ? error.name : 'UnknownError'
    });
    return moderationJson({ error: 'INTERNAL_ERROR' }, 500);
  }
}
