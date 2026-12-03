'use client';

import axios from 'axios';
import { ArrowLeft, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

type HelpForm = {
  email: string;
};

export default function FindAccount({
  searchParams
}: {
  searchParams: { mode?: string | string[] };
}) {
  const mode = searchParams.mode === 'password' ? 'password' : 'id';
  const title = mode === 'id' ? '아이디 찾기' : '비밀번호 찾기';
  const [sentTo, setSentTo] = useState('');
  const {
    handleSubmit,
    register,
    setError,
    clearErrors,
    formState: { errors, isSubmitting }
  } = useForm<HelpForm>();

  const onValid = async ({ email }: HelpForm) => {
    clearErrors('root.server');
    try {
      await axios.post('/api/find', { email, mode });
      setSentTo(email);
    } catch {
      setError('root.server', {
        message: '안내 메일을 보내지 못했습니다. 잠시 후 다시 시도해주세요.'
      });
    }
  };

  return (
    <main className="flex min-h-[70vh] items-start justify-center bg-slate-50 px-4 py-10 sm:py-16">
      <section
        aria-labelledby="account-help-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white px-6 py-8 shadow-sm sm:px-8 sm:py-10"
      >
        <Link
          href="/"
          className="mx-auto flex w-fit rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600"
        >
          <img
            src="/localimages/pinz-logo.svg"
            alt="Pinz 홈"
            width={84}
            height={28}
          />
        </Link>

        <div className="mt-7 text-center">
          {sentTo && (
            <MailCheck
              size={24}
              aria-hidden="true"
              className="mx-auto mb-3 text-indigo-600"
            />
          )}
          <h1
            id="account-help-title"
            className="text-2xl font-bold tracking-tight text-slate-900"
          >
            {sentTo ? '이메일을 확인해주세요' : title}
          </h1>
          <p className="mt-2 break-words text-sm leading-6 text-slate-600">
            {sentTo
              ? `가입한 이메일이라면 ${sentTo}로 안내 메일이 도착합니다. 스팸함도 확인해주세요.`
              : mode === 'id'
                ? '가입할 때 사용한 이메일로 로그인 아이디를 보내드립니다.'
                : '가입할 때 사용한 이메일로 비밀번호 재설정 링크를 보내드립니다.'}
          </p>
        </div>

        {!sentTo && (
          <form className="mt-7 space-y-5" onSubmit={handleSubmit(onValid)}>
            <div>
              <label
                htmlFor="recovery-email"
                className="block text-sm font-semibold text-slate-800"
              >
                가입 이메일
              </label>
              <input
                {...register('email', { required: true })}
                id="recovery-email"
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                required
                className="mt-2 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            {errors.root?.server?.message && (
              <p role="alert" className="text-sm leading-5 text-red-700">
                {errors.root.server.message}
              </p>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
            >
              {isSubmitting ? '보내는 중…' : '안내 메일 보내기'}
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-slate-100 pt-5 text-center">
          <Link
            href="/signin"
            className="inline-flex items-center gap-2 rounded-sm text-sm font-medium text-slate-600 hover:text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            로그인으로 돌아가기
          </Link>
        </div>
      </section>
    </main>
  );
}
