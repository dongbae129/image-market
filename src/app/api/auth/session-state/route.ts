import client from '@libs/server/client';
import {
  isCurrentSession,
  type SessionClaims
} from '@libs/server/sessionVersion';
import { verify, JwtPayload } from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';

async function checkSessionToken(token: unknown, secret: string) {
  if (typeof token !== 'string') return false;
  let claims: JwtPayload & SessionClaims & { userId?: string; id?: number };
  try {
    claims = verify(token, secret) as typeof claims;
  } catch {
    return false;
  }
  if (claims.purpose !== undefined) return false;
  const id = Number(claims.userId ?? claims.id);
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const user = await client.user.findUnique({
    where: { id },
    select: {
      delete: true,
      deletionStatus: true,
      deletedAt: true,
      sessionVersion: true
    }
  });
  return Boolean(
    user &&
      !user.delete &&
      user.deletionStatus === 'ACTIVE' &&
      !user.deletedAt &&
      isCurrentSession(claims, user.sessionVersion)
  );
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object')
    return NextResponse.json({ active: false }, { status: 400 });

  const active =
    (await checkSessionToken(
      body.accessToken,
      process.env.ACCESS_TOKEN_SECRET
    )) ||
    (await checkSessionToken(
      body.refreshToken,
      process.env.REFRESH_TOKEN_SECRET
    ));
  return NextResponse.json({ active }, { status: active ? 200 : 401 });
}
