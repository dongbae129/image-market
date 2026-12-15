'use client';
import { newAxios } from '@libs/client/fetcher';
import axios from 'axios';
import type { NextPage } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useDispatch } from 'react-redux';
import store from '@reducers/store';
import { setAccessToken, setLogedIn, setRestoreState } from '@/reducers/user';

interface LoginResponse {
  ok: boolean;
  accessToken: string;
  refresh?: string;
  reason?: number;
  linkProof?: string;
  userInfo: unknown;
  userId: number;
  pendingDeletion?: boolean;
  deletionRequestedAt?: string;
  deletionScheduledAt?: string | null;
  deletionExpired?: boolean;
  deletionReauthProof?: string;
  emailReauthProof?: string;
  message?: string;
}
const KakaoHandler: NextPage = () => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const started = useRef(false);
  const [linkProof, setLinkProof] = useState('');
  const [password, setPassword] = useState('');
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState('');

  const linkKakao = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLinking(true);
    setLinkError('');
    try {
      await axios.post('/api/oauth/link', { linkProof, password });
      window.location.assign('/');
    } catch (error) {
      setLinkError(
        axios.isAxiosError<{ message?: string }>(error)
          ? (error.response?.data?.message ??
              '카카오 연결을 다시 시도해주세요.')
          : '카카오 연결을 다시 시도해주세요.'
      );
      setLinking(false);
    }
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URL(window.location.toString()).searchParams;
    const code = params.get('code'); // 인가코드 받는 부분
    const state = params.get('state');
    axios
      .post<LoginResponse>(
        `/api/oauth/kakao?code=${code}${state ? `&state=${encodeURIComponent(state)}` : ''}`
      )
      .then(async (res) => {
        if (res.data.deletionReauthProof) {
          sessionStorage.setItem(
            'accountDeletionReauthProof',
            res.data.deletionReauthProof
          );
          router.replace('/profile/settings?deletionReauth=complete');
          return;
        }
        if (res.data.emailReauthProof) {
          sessionStorage.setItem(
            'accountEmailReauthProof',
            res.data.emailReauthProof
          );
          router.replace('/profile/settings?emailReauth=complete');
          return;
        }
        if (res.data.pendingDeletion) {
          sessionStorage.setItem('accountDeletionPending', '1');
          sessionStorage.setItem(
            'accountDeletionRequestedAt',
            res.data.deletionRequestedAt ?? ''
          );
          sessionStorage.setItem(
            'accountDeletionScheduledAt',
            res.data.deletionScheduledAt ?? ''
          );
          sessionStorage.setItem(
            'accountDeletionExpired',
            res.data.deletionExpired ? '1' : '0'
          );
          router.replace('/signin?pendingDeletion=1');
          return;
        }
        if (res.data.reason === 1 && res.data.linkProof) {
          setLinkProof(res.data.linkProof);
          return;
        }
        dispatch(setAccessToken(res.data.accessToken));
        // axios.defaults.headers.common[
        //   'authorization'
        // ] = `Bearer ${res.data.accessToken}`;

        newAxios.defaults.headers.common['authorization'] =
          `Bearer ${res.data.accessToken}`;
        store.dispatch(setRestoreState(true));
        store.dispatch(setLogedIn(true));
        queryClient.invalidateQueries({ queryKey: ['userInfo'] });
        if (res.data.userInfo) router.push('/');
      })
      .catch((error) => {
        const message = axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message
          : undefined;
        window.alert(message ?? '카카오 로그인을 완료하지 못했습니다.');
        router.replace('/signin');
      });
  }, [dispatch, queryClient, router]);

  if (!linkProof) return <div>카톡 로그인중</div>;

  return (
    <form
      onSubmit={linkKakao}
      className="mx-auto mt-20 max-w-sm space-y-4 px-4"
    >
      <h1 className="text-xl font-semibold">기존 계정에 카카오 연결</h1>
      <label className="block">
        기존 계정 비밀번호
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-1 block w-full rounded border px-3 py-2"
        />
      </label>
      <button
        type="submit"
        disabled={linking}
        className="rounded bg-indigo-600 px-4 py-2 text-white"
      >
        연결하기
      </button>
      <button
        type="button"
        onClick={() => router.replace('/signin')}
        className="ml-3 px-2 py-2"
      >
        취소
      </button>
      {linkError && <p role="alert">{linkError}</p>}
    </form>
  );
};

export default KakaoHandler;
