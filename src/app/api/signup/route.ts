import client from '@libs/server/client';
import bcrypt from 'bcrypt';
import { getLoginIdDigest } from '@libs/server/userDeletion';
import { NextRequest, NextResponse } from 'next/server';

export const POST = async (req: NextRequest) => {
  const body = await req.json();

  const { name, userId, password, email } = body;
  if (userId === '' || password === '') {
    NextResponse.json({
      ok: false,
      message: 'input the signup-information'
    });
  }
  if (
    typeof userId !== 'string' ||
    !userId ||
    typeof password !== 'string' ||
    !password ||
    typeof email !== 'string' ||
    !email
  ) {
    return NextResponse.json(
      { ok: false, message: 'input the signup-information' },
      { status: 400 }
    );
  }
  let reserved;
  try {
    reserved = await client.userLoginIdReservation.findUnique({
      where: { digest: getLoginIdDigest(userId) }
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        message: '계정 식별 보호 설정이 완료될 때까지 가입할 수 없습니다.'
      },
      { status: 503 }
    );
  }
  const userExist = await client.localUser.findFirst({
    where: {
      memId: userId,
      email
    }
  });
  if (userExist || reserved) {
    return NextResponse.json(
      {
        ok: false,
        error: 'existe duplicated userId or email'
      },
      {
        status: 409
      }
    );
  } else {
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await client.user.create({
      data: {
        name: name ? name : 'Annoymous',
        email,
        emailActive: false
      }
    });
    await client.localUser.create({
      data: {
        memId: userId,
        password: hashedPassword,
        userId: user.id,
        email
      }
    });

    return NextResponse.json({
      ok: true,
      message: 'signup success',
      user
    });
  }
};
