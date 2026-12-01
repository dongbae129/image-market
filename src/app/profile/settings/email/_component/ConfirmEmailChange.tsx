'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';

type ConfirmationState = 'loading' | 'success' | 'error';

export default function ConfirmEmailChange() {
  const token = useSearchParams().get('token');
  const submitted = useRef(false);
  const [state, setState] = useState<ConfirmationState>('loading');

  useEffect(() => {
    if (!token || submitted.current) {
      if (!token) setState('error');
      return;
    }

    submitted.current = true;
    axios
      .post('/api/user/email-change/confirm', { token })
      .then(() => setState('success'))
      .catch(() => setState('error'));
  }, [token]);

  const message =
    state === 'loading'
      ? '이메일 변경을 확인하고 있습니다.'
      : state === 'success'
        ? '이메일 주소를 변경했습니다.'
        : '확인 링크가 만료되었거나 이미 사용되었습니다.';

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-16 text-slate-800 sm:px-6">
      <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div
          className={
            state === 'success'
              ? 'mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600'
              : 'mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-600'
          }
          aria-hidden="true"
        >
          {state === 'loading' ? '…' : state === 'success' ? '✓' : '!'}
        </div>
        <h1 className="mt-5 text-xl font-bold text-slate-900">이메일 변경</h1>
        <p className="mt-2 text-sm text-slate-600" role="status">
          {message}
        </p>
        <Link
          href="/profile/settings"
          className="mt-6 inline-flex rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700"
        >
          계정 설정으로 돌아가기
        </Link>
      </section>
    </main>
  );
}
