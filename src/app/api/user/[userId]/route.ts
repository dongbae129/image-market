import client from '@libs/server/client';
import { checkAuth } from '@libs/server/auth';
import {
  getAuthenticatedAccount,
  isActiveAccount,
  isActiveSessionAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';

type Props = {
  params: Promise<{
    userId: string;
  }>;
};

const parseUserId = (value: string) => {
  const userId = Number(value);
  return Number.isSafeInteger(userId) && userId > 0 ? userId : null;
};

export const GET = async (_request: NextRequest, { params }: Props) => {
  const userId = parseUserId((await params).userId);
  if (!userId) {
    return NextResponse.json(
      { ok: false, message: 'invalid user' },
      { status: 400 }
    );
  }

  try {
    const auth = await checkAuth();
    const ownerCandidate = !auth.checkError && Number(auth.userId) === userId;
    const publicUser = await client.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        image: true,
        following: true,
        followed: true,
        ...sessionAccountSelect,
        ...(ownerCandidate && {
          email: true,
          emailActive: true,
          coin: true,
          bonusCoupon: true,
          socialUser: { select: { type: true } }
        })
      }
    });

    if (
      !publicUser ||
      publicUser.delete ||
      publicUser.deletionStatus === 'COMPLETED' ||
      publicUser.deletedAt
    ) {
      return NextResponse.json(
        { ok: false, message: 'not user' },
        { status: 404 }
      );
    }

    const isOwner =
      ownerCandidate && isActiveSessionAccount(publicUser, auth.sessionVersion);

    return NextResponse.json(
      {
        ok: true,
        user: isOwner
          ? {
              id: publicUser.id,
              name: publicUser.name,
              image: publicUser.image,
              following: publicUser.following,
              followed: publicUser.followed,
              email: publicUser.email,
              emailActive: publicUser.emailActive,
              coin: publicUser.coin,
              bonusCoupon: publicUser.bonusCoupon,
              providerType: publicUser.socialUser?.type ?? 'LOCAL'
            }
          : {
              id: publicUser.id,
              name: publicUser.name,
              image: publicUser.image,
              following: publicUser.following,
              followed: publicUser.followed
            }
      },
      isOwner
        ? { headers: { 'Cache-Control': 'private, no-store' } }
        : undefined
    );
  } catch (error) {
    console.error('Failed to load the public user profile:', error);
    return NextResponse.json(
      { ok: false, message: 'failed to load user' },
      { status: 500 }
    );
  }
};

export const PUT = async (request: NextRequest, { params }: Props) => {
  const userId = parseUserId((await params).userId);
  if (!userId) {
    return NextResponse.json(
      { ok: false, message: 'invalid user' },
      { status: 400 }
    );
  }

  const { auth, user } = await getAuthenticatedAccount();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      { ok: false, message: 'need to login' },
      { status: 401 }
    );
  }
  if (Number(auth.userId) !== userId) {
    return NextResponse.json(
      { ok: false, message: 'forbidden' },
      { status: 403 }
    );
  }
  if (!user) {
    return NextResponse.json(
      { ok: false, message: 'not user' },
      { status: 404 }
    );
  }
  if (!isActiveAccount(user)) {
    return NextResponse.json(
      { ok: false, message: 'account is not active' },
      { status: 423 }
    );
  }

  let body: { name?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: 'invalid body' },
      { status: 400 }
    );
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!/^[가-힣A-Za-z0-9]{2,16}$/.test(name)) {
    return NextResponse.json(
      {
        ok: false,
        message: 'name must be 2–16 Korean, English, or numeric characters'
      },
      { status: 400 }
    );
  }

  try {
    const updatedUser = await client.user.updateMany({
      where: {
        id: userId,
        delete: false,
        deletionStatus: 'ACTIVE',
        deletedAt: null,
        sessionVersion: auth.sessionVersion
      },
      data: { name }
    });
    if (!updatedUser.count)
      return NextResponse.json(
        { ok: false, message: 'account is not active' },
        { status: 423 }
      );
    return NextResponse.json({ ok: true, user: { id: userId, name } });
  } catch (error) {
    console.error('Failed to update the profile name:', error);
    return NextResponse.json(
      { ok: false, message: 'failed to update profile' },
      { status: 500 }
    );
  }
};
