import bcrypt from 'bcrypt';
import { verify } from 'jsonwebtoken';
import client from '@libs/server/client';
import { isActiveAccount } from '@libs/server/userAccount';
import { generateAndSaveTokens } from '@app/api/_lib/tokenService';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const denied = () =>
    NextResponse.json(
      {
        ok: false,
        message: '로컬 계정 비밀번호 또는 연동 요청을 확인해주세요.'
      },
      { status: 401 }
    );

  let proof: {
    purpose?: string;
    userId: number;
    socialId: string;
    kakaoImage: string;
  };
  let password: string;
  try {
    const body = await request.json();
    if (typeof body.linkProof !== 'string' || typeof body.password !== 'string')
      return denied();
    password = body.password;
    proof = verify(
      body.linkProof,
      process.env.ACCESS_TOKEN_SECRET
    ) as typeof proof;
    if (
      proof.purpose !== 'kakao-profile-link' ||
      !Number.isSafeInteger(proof.userId)
    )
      return denied();
  } catch {
    return denied();
  }

  const local = await client.localUser.findUnique({
    where: { userId: proof.userId }
  });
  if (!local || !(await bcrypt.compare(password, local.password)))
    return denied();

  try {
    const linked = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${proof.userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: proof.userId },
        include: { socialUser: true }
      });
      if (!user || !isActiveAccount(user) || user.socialUser) return null;
      const currentLocal = await tx.localUser.findUnique({
        where: { userId: user.id },
        select: { password: true }
      });
      if (currentLocal?.password !== local.password) return null;
      await tx.socialUser.create({
        data: { userId: user.id, type: 'kakao', socialId: proof.socialId }
      });
      if (user.avatarSource === 'AUTO')
        await tx.user.update({
          where: { id: user.id },
          data: { image: proof.kakaoImage }
        });
      return user.sessionVersion;
    });
    if (linked === null)
      return NextResponse.json(
        { ok: false, message: '이미 연결됐거나 사용할 수 없는 계정입니다.' },
        { status: 409 }
      );
    const { accessToken, refreshToken } = await generateAndSaveTokens(
      String(proof.userId),
      linked
    );
    await setAuthCookies(accessToken, refreshToken);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(
      'Could not link Kakao account:',
      (error as { code?: string })?.code
    );
    return NextResponse.json(
      { ok: false, message: '카카오 계정을 연결하지 못했습니다.' },
      { status: 409 }
    );
  }
}
