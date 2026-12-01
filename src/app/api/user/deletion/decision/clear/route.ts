import {
  clearDeletionDecisionCookie,
  isSameOriginRequest
} from '@app/api/_lib/deletionDecisionCookie';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request))
    return NextResponse.json({ ok: false }, { status: 403 });

  return clearDeletionDecisionCookie(NextResponse.json({ ok: true }));
}
