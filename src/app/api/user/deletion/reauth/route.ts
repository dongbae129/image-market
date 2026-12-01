import {
  getAuthenticatedAccount,
  isActiveAccount
} from '@libs/server/userAccount';
import { NextResponse } from 'next/server';
import { createDeletionReauthState } from '@libs/server/userDeletion';

export async function GET() {
  const { auth, user } = await getAuthenticatedAccount();
  if (auth.checkError || !auth.userId)
    return NextResponse.json({ ok: false }, { status: 401 });
  if (!user || !isActiveAccount(user) || !user.socialUser)
    return NextResponse.json(
      { ok: false, message: '카카오 계정을 확인할 수 없습니다.' },
      { status: 409 }
    );
  const clientId = process.env.NEXT_PUBLIC_KAKAO_CLIENT_ID;
  const redirectUri = process.env.NEXT_PUBLIC_KAKAO_REDIRECT_URI;
  if (!clientId || !redirectUri)
    return NextResponse.json(
      { ok: false, message: '카카오 로그인 설정이 없습니다.' },
      { status: 503 }
    );
  const url = new URL('https://kauth.kakao.com/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('prompt', 'login');
  url.searchParams.set('state', createDeletionReauthState(user.id));
  return NextResponse.json({ ok: true, url: url.toString() });
}
