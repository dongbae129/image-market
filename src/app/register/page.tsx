'use client';

import { AuthCard, AuthField, AuthSubmit } from '@app/_components/AuthForm';
import { KAKAO_AUTH_URL } from '@app/_components/snsSign';
import SvgIcon from '@app/_components/svgIcon';
import type { userResponse } from '@app/_components/headmenu';
import SvgData from '@/json/data.json';
import { getSignupPasswordError } from '@libs/signupPassword';
import { useMutation, useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';

type RegisterForm = {
  password: string;
  passwordConfirmation: string;
  userId: string;
  name: string;
};

export default function Register() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'profile'>('email');
  const [email, setEmail] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [emailError, setEmailError] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepChanged = useRef(false);
  const {
    register,
    handleSubmit,
    getValues,
    watch,
    clearErrors,
    setError,
    formState: { errors }
  } = useForm<RegisterForm>({
    defaultValues: {
      password: '',
      passwordConfirmation: '',
      userId: '',
      name: ''
    }
  });

  const { data } = useQuery<userResponse>({ queryKey: ['userInfo'] });
  useEffect(() => {
    if (data?.ok && data.user.id) router.replace('/');
  }, [data, router]);

  useEffect(() => {
    if (stepChanged.current) headingRef.current?.focus();
  }, [step]);

  const changeStep = (nextStep: typeof step) => {
    clearErrors();
    stepChanged.current = true;
    setStep(nextStep);
  };

  const restartEmailVerification = () => {
    setCodeSent(false);
    setCode('');
    setEmailError('이메일 인증이 만료됐습니다. 인증번호를 다시 요청해주세요.');
    changeStep('email');
  };

  const loginId = watch('userId').trim();
  const idCheck = useMutation({
    mutationFn: async (userId: string) => {
      const { data } = await axios.post<{ available: boolean }>(
        '/api/signup/check-id',
        { email, userId }
      );
      return { userId, available: data.available };
    },
    onError: (error) => {
      if (
        axios.isAxiosError<{ code?: string }>(error) &&
        error.response?.data?.code === 'EMAIL_VERIFICATION_REQUIRED'
      )
        restartEmailVerification();
    }
  });
  const checkedId = idCheck.data?.userId === loginId ? idCheck.data : undefined;

  const emailVerification = useMutation({
    mutationFn: async (action: 'send' | 'verify') => {
      const { data } = await axios.post<{ email?: string }>(
        '/api/signup/email',
        {
          action,
          email,
          code: action === 'verify' ? code : undefined
        }
      );
      return data;
    },
    onMutate: () => setEmailError(''),
    onSuccess: (data, action) => {
      if (action === 'send') {
        setCode('');
        setCodeSent(true);
      } else if (data.email) {
        setEmail(data.email);
        changeStep('profile');
      }
    },
    onError: (error) =>
      setEmailError(
        axios.isAxiosError<{ message?: string }>(error)
          ? (error.response?.data?.message ??
              '이메일 인증을 처리하지 못했습니다.')
          : '이메일 인증을 처리하지 못했습니다.'
      )
  });

  const signup = useMutation({
    mutationFn: async (values: RegisterForm) => {
      const { data } = await axios.post<{ ok: boolean }>('/api/signup', {
        ...values,
        email
      });
      if (!data.ok) throw new Error('Signup did not complete');
    },
    onSuccess: () => router.push('/signin'),
    onError: (error) => {
      const response = axios.isAxiosError<{ code?: string; message?: string }>(
        error
      )
        ? error.response
        : undefined;
      if (response?.data?.code === 'EMAIL_VERIFICATION_REQUIRED') {
        idCheck.reset();
        restartEmailVerification();
        return;
      }
      if (response?.data?.code === 'LOGIN_ID_UNAVAILABLE') {
        idCheck.reset();
        setError('userId', {
          message: response.data.message ?? '사용할 수 없는 아이디입니다.'
        });
        return;
      }
      setError('root.signup', {
        message:
          response?.data?.message ??
          '가입을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.'
      });
    }
  });

  const firstStep = step === 'email';

  const onSubmit = handleSubmit((values) => {
    if (signup.isPending) return;
    clearErrors('root.signup');
    signup.mutate({
      ...values,
      userId: values.userId.trim(),
      name: values.name.trim()
    });
  });

  const submitEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!emailVerification.isPending)
      emailVerification.mutate(codeSent ? 'verify' : 'send');
  };

  const fieldError = (message?: string) =>
    message ? (
      <p role="alert" className="mt-1.5 text-xs text-rose-700">
        {message}
      </p>
    ) : null;

  return (
    <AuthCard>
      <Link
        href="/"
        className="mx-auto block w-fit rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600"
      >
        <img
          src="/localimages/pinz-logo.svg"
          alt="Pinz 홈"
          width={84}
          height={28}
        />
      </Link>

      <div className="mt-7">
        <div
          className="flex items-center gap-2"
          role="progressbar"
          aria-label="회원가입 진행 단계"
          aria-valuemin={0}
          aria-valuemax={2}
          aria-valuenow={firstStep ? 1 : 2}
        >
          <span className="h-1 flex-1 rounded-full bg-indigo-600" />
          <span
            className={`h-1 flex-1 rounded-full ${firstStep ? 'bg-slate-200' : 'bg-indigo-600'}`}
          />
        </div>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-5 text-2xl font-bold tracking-tight text-slate-900 outline-none"
        >
          {firstStep ? 'Pinz 회원가입' : '가입 정보 입력'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {firstStep
            ? '가입할 이메일로 받은 인증번호를 확인해주세요.'
            : `${email} 인증을 완료했습니다.`}
        </p>
      </div>

      {firstStep ? (
        <form className="mt-6 space-y-4" onSubmit={submitEmail}>
          <AuthField
            label="email"
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            readOnly={codeSent || emailVerification.isPending}
            required
          />
          {codeSent && (
            <>
              <p role="status" className="text-sm text-slate-600">
                메일로 보낸 인증번호 6자리를 10분 안에 입력해주세요.
              </p>
              <AuthField
                label="인증번호"
                id="signup-code"
                type="text"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, ''))
                }
                required
              />
              <div className="flex flex-wrap gap-4 text-sm font-medium text-indigo-700">
                <button
                  type="button"
                  disabled={emailVerification.isPending}
                  onClick={() => emailVerification.mutate('send')}
                  className="enabled:hover:underline disabled:opacity-60"
                >
                  인증번호 다시 보내기
                </button>
                <button
                  type="button"
                  disabled={emailVerification.isPending}
                  onClick={() => {
                    setCodeSent(false);
                    setCode('');
                    setEmailError('');
                  }}
                  className="enabled:hover:underline disabled:opacity-60"
                >
                  이메일 변경
                </button>
              </div>
            </>
          )}
          {fieldError(emailError)}
          <AuthSubmit loading={emailVerification.isPending}>
            {codeSent ? '인증번호 확인' : '인증번호 보내기'}
          </AuthSubmit>
        </form>
      ) : (
        <form className="mt-6 space-y-4" onSubmit={onSubmit}>
          <div>
            <AuthField
              label="닉네임"
              id="name"
              type="text"
              autoComplete="nickname"
              required
              {...register('name', {
                validate: (value) => !!value.trim() || '닉네임을 입력해주세요.'
              })}
            />
            {fieldError(errors.name?.message)}
          </div>
          <div key="signup-userId">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <AuthField
                label="로그인 아이디"
                id="userId"
                type="text"
                autoComplete="username"
                required
                {...register('userId', {
                  onChange: () => {
                    idCheck.reset();
                    clearErrors('userId');
                  },
                  validate: (value) => {
                    if (!value.trim()) return '로그인 아이디를 입력해주세요.';
                    if (
                      checkedId?.available &&
                      checkedId.userId === value.trim()
                    )
                      return true;
                    return checkedId
                      ? '사용할 수 없는 아이디입니다.'
                      : '로그인 아이디 중복 확인을 해주세요.';
                  }
                })}
              />
              <button
                type="button"
                disabled={!loginId || idCheck.isPending || signup.isPending}
                onClick={() => {
                  clearErrors('userId');
                  idCheck.mutate(loginId);
                }}
                className="h-11 rounded-lg border border-indigo-200 px-3 text-sm font-semibold text-indigo-700 enabled:hover:bg-indigo-50 disabled:opacity-50"
              >
                {idCheck.isPending ? '확인 중…' : '중복 확인'}
              </button>
            </div>
            {checkedId && !errors.userId && (
              <p
                role="status"
                className={`mt-1.5 text-xs ${checkedId.available ? 'text-emerald-700' : 'text-rose-700'}`}
              >
                {checkedId.available
                  ? '사용할 수 있는 아이디입니다.'
                  : '사용할 수 없는 아이디입니다.'}
              </p>
            )}
            {idCheck.isError &&
              fieldError('아이디를 확인하지 못했습니다. 다시 시도해주세요.')}
            {fieldError(errors.userId?.message)}
          </div>
          <div>
            <AuthField
              label="password"
              id="password"
              type="password"
              autoComplete="new-password"
              aria-describedby="signup-password-guide"
              required
              {...register('password', {
                required: '비밀번호를 입력해주세요.',
                validate: (value) =>
                  getSignupPasswordError(value, getValues('userId')) ?? true
              })}
            />
            <p
              id="signup-password-guide"
              className="mt-1.5 text-xs leading-5 text-slate-600"
            >
              10자 이상, 영문·숫자·특수문자 각각 포함
            </p>
            {fieldError(errors.password?.message)}
          </div>
          <div>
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
            {fieldError(errors.passwordConfirmation?.message)}
          </div>
          {fieldError(errors.root?.signup?.message)}
          <AuthSubmit loading={signup.isPending}>회원가입 완료</AuthSubmit>
          <button
            type="button"
            disabled={signup.isPending}
            onClick={() => {
              idCheck.reset();
              setEmailError('');
              changeStep('email');
            }}
            className="inline-flex items-center gap-2 rounded text-sm font-medium text-slate-600 enabled:hover:text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600 disabled:opacity-60"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            이전 단계
          </button>
        </form>
      )}

      {firstStep && (
        <>
          <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
            <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
            또는
            <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
          </div>
          <Link
            href={KAKAO_AUTH_URL}
            className="relative flex min-h-11 items-center justify-center rounded-lg bg-[#fee500] px-10 text-sm font-semibold text-slate-900 transition-colors hover:bg-[#f3da00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <span aria-hidden="true" className="absolute left-3 size-5">
              <SvgIcon svgInfo={SvgData.SVG.kakao} viewBox="0 0 25 25" />
            </span>
            카카오로 시작하기
          </Link>
          <p className="mt-6 text-center text-sm text-slate-600">
            이미 계정이 있나요?{' '}
            <Link
              href="/signin"
              className="font-semibold text-indigo-700 hover:underline"
            >
              로그인
            </Link>
          </p>
        </>
      )}
    </AuthCard>
  );
}
