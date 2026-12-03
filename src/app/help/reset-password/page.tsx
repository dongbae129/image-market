'use client';

import { AuthCard, AuthField, AuthSubmit } from '@app/_components/AuthForm';
import axios from 'axios';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';

type ResetForm = { password: string; passwordConfirmation: string };

export default function ResetPassword() {
  const [token, setToken] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const {
    register,
    handleSubmit,
    getValues,
    setError,
    formState: { errors, isSubmitting }
  } = useForm<ResetForm>();

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get(
      'token'
    );
    setToken(value && /^[a-f0-9]{64}$/.test(value) ? value : '');
  }, []);

  const submit = async (values: ResetForm) => {
    if (!token) return;
    try {
      await axios.post('/api/find/reset-password', { token, ...values });
      window.history.replaceState(null, '', window.location.pathname);
      setCompleted(true);
    } catch (error) {
      setError('root.server', {
        message: axios.isAxiosError<{ message?: string }>(error)
          ? (error.response?.data?.message ??
            '비밀번호를 재설정하지 못했습니다.')
          : '비밀번호를 재설정하지 못했습니다.'
      });
    }
  };

  const footer = completed
    ? { href: '/signin', text: '로그인' }
    : { href: '/help?mode=password', text: '재설정 링크 다시 요청하기' };

  return (
    <AuthCard>
      <Link href="/" className="mx-auto block w-fit">
        <img
          src="/localimages/pinz-logo.svg"
          alt="Pinz 홈"
          width={84}
          height={28}
        />
      </Link>
      <h1 className="mt-7 text-center text-2xl font-bold tracking-tight text-slate-900">
        {completed ? '비밀번호를 변경했습니다' : '비밀번호 재설정'}
      </h1>

      {!completed && token && (
        <form className="mt-6 space-y-4" onSubmit={handleSubmit(submit)}>
          <div>
            <AuthField
              label="새 비밀번호"
              id="password"
              type="password"
              autoComplete="new-password"
              aria-describedby="reset-password-guide"
              required
              {...register('password', { required: true })}
            />
            <p
              id="reset-password-guide"
              className="mt-1.5 text-xs leading-5 text-slate-600"
            >
              10자 이상, 영문·숫자·특수문자 각각 포함
            </p>
          </div>
          <AuthField
            label="비밀번호 확인"
            id="passwordConfirmation"
            type="password"
            autoComplete="new-password"
            required
            {...register('passwordConfirmation', {
              validate: (value) =>
                value === getValues('password') ||
                '비밀번호가 일치하지 않습니다.'
            })}
          />
          {(errors.passwordConfirmation?.message ||
            errors.root?.server?.message) && (
            <p role="alert" className="text-sm leading-5 text-rose-700">
              {errors.passwordConfirmation?.message ||
                errors.root?.server?.message}
            </p>
          )}
          <AuthSubmit loading={isSubmitting}>비밀번호 재설정</AuthSubmit>
        </form>
      )}
      {!completed && token === '' && (
        <p role="alert" className="mt-4 text-center text-sm text-rose-700">
          유효한 재설정 링크가 필요합니다.
        </p>
      )}
      <div className="mt-6 border-t border-slate-100 pt-5 text-center">
        <Link
          href={footer.href}
          className="text-sm font-semibold text-indigo-700 hover:underline"
        >
          {footer.text}
        </Link>
      </div>
    </AuthCard>
  );
}
