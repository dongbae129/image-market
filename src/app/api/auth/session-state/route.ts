import client from '@libs/server/client';
import { verify, JwtPayload } from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  let body: { accessToken?: unknown; refreshToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ active: false }, { status: 400 });
  }
  let id = 0;
  if (typeof body.accessToken === 'string') {
    try {
      const payload = verify(
        body.accessToken,
        process.env.ACCESS_TOKEN_SECRET
      ) as JwtPayload & { userId?: string; purpose?: string };
      if (payload.purpose) throw new Error('restricted token');
      id = Number(payload.userId);
    } catch {
      /* try the refresh token below */
    }
  }
  if (!Number.isSafeInteger(id) || id <= 0) {
    try {
      if (typeof body.refreshToken !== 'string')
        throw new Error('missing token');
      const payload = verify(
        body.refreshToken,
        process.env.REFRESH_TOKEN_SECRET
      ) as JwtPayload & { userId?: string };
      id = Number(payload.userId);
    } catch {
      return NextResponse.json({ active: false }, { status: 401 });
    }
  }
  if (!Number.isSafeInteger(id) || id <= 0)
    return NextResponse.json({ active: false }, { status: 401 });
  const user = await client.user.findUnique({
    where: { id },
    select: { delete: true, deletionStatus: true, deletedAt: true }
  });
  const active = Boolean(
    user && !user.delete && user.deletionStatus === 'ACTIVE' && !user.deletedAt
  );
  return NextResponse.json({ active }, { status: active ? 200 : 423 });
}
