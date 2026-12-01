'use client';
import Button from '@app/_components/button';
import Input from '@app/_components/input';
import axios, { AxiosError } from 'axios';
import type { NextPage } from 'next';
import { useForm } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import SnsSign from '@app/_components/snsSign';

interface SignInForm {
  userId: string;
  password: string;
  formErrors?: string;
}

const Signin: NextPage = () => {
  // const { restoreState } = store.getState().user;
  // const { data } = useQuery<userResponse>({
  //   queryKey: ['userInfo'],
  //   enabled: !restoreState
  // });
  const [errorMsg, setErrorMsg] = useState('');
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [showDeletionDecision, setShowDeletionDecision] = useState(false);
  const [deletionExpired, setDeletionExpired] = useState(false);
  const [deletionRequestedAt, setDeletionRequestedAt] = useState<string | null>(null);
  const [deletionScheduledAt, setDeletionScheduledAt] = useState<string | null>(
    null
  );

  const { register, handleSubmit, setError } = useForm<SignInForm>();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pendingDeletion =
      sessionStorage.getItem('accountDeletionPending') === '1' ||
      params.has('pendingDeletion');
    if (pendingDeletion) {
      const scheduledAt = sessionStorage.getItem('accountDeletionScheduledAt');
      setDeletionRequestedAt(sessionStorage.getItem('accountDeletionRequestedAt'));
      setShowDeletionDecision(true);
      setDeletionScheduledAt(scheduledAt);
      setDeletionExpired(
        sessionStorage.getItem('accountDeletionExpired') === '1' ||
          Boolean(scheduledAt && new Date(scheduledAt).getTime() <= Date.now())
      );
    }
    if (params.has('deletionRequested'))
      setErrorMsg(
        '탈퇴 신청을 접수했습니다. 유예기간이 끝나기 전 다시 로그인하면 취소할 수 있습니다.'
      );
    if (params.has('deletionCompleted'))
      setErrorMsg('계정 탈퇴가 최종 처리되었습니다. 다시 되돌릴 수 없습니다.');
  }, []);

  const signInUser = (data: SignInForm) =>
    axios.post('/api/auth/login', data).then((res) => res.data);
  const { mutate, isPending } = useMutation({
    mutationFn: signInUser,
    onError: (
      error: AxiosError<{
        message: string;
        pendingDeletion?: boolean;
        deletionRequestedAt?: string;
        deletionScheduledAt?: string | null;
        deletionExpired?: boolean;
      }>
    ) => {
      if (error.response?.data?.pendingDeletion) {
        setDeletionRequestedAt(error.response.data.deletionRequestedAt ?? null);
        setShowDeletionDecision(true);
        setDeletionScheduledAt(error.response.data.deletionScheduledAt ?? null);
        setDeletionExpired(error.response.data.deletionExpired === true);
        setErrorMsg('');
        return;
      }
      const errorMessage =
        error.response?.data?.message || '로그인 실패했습니다';
      setErrorMsg(errorMessage);
      alert(errorMessage);
    },
    onSuccess: () => {
      setIsRedirecting(true);
      window.location.href = '/';
    }
  });

  const cancelDeletion = async () => {
    try {
      setIsRedirecting(true);
      await axios.post('/api/user/deletion/cancel', { deletionRequestedAt });
      clearDeletionDecisionInfo();
      window.location.href = '/';
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      setErrorMsg(
        message ?? '탈퇴 취소를 완료하지 못했습니다. 다시 시도해주세요.'
      );
      if (
        axios.isAxiosError(error) &&
        [401, 409].includes(error.response?.status ?? 0)
      )
        clearDeletionDecisionInfo();
    } finally {
      setIsRedirecting(false);
    }
  };

  const clearDeletionDecisionInfo = () => {
    sessionStorage.removeItem('accountDeletionPending');
    sessionStorage.removeItem('accountDeletionRequestedAt');
    sessionStorage.removeItem('accountDeletionScheduledAt');
    sessionStorage.removeItem('accountDeletionExpired');
    setShowDeletionDecision(false);
    setDeletionRequestedAt(null);
    setDeletionScheduledAt(null);
    setDeletionExpired(false);
  };

  const leaveDeletionDecision = async () => {
    try {
      setIsRedirecting(true);
      await axios.post('/api/user/deletion/decision/clear');
      clearDeletionDecisionInfo();
      window.location.href = '/';
    } catch {
      setErrorMsg('로그인 상태를 종료하지 못했습니다. 다시 시도해주세요.');
    } finally {
      setIsRedirecting(false);
    }
  };

  const finalizeDeletion = async () => {
    if (
      !window.confirm(
        '최종 탈퇴하면 계정 정보와 로그인 수단이 삭제되고, 코인과 쿠폰은 소멸하며, 판매 중인 상품은 내려갑니다. 본인 게시글은 삭제 처리되고, 다른 게시글에 남긴 댓글은 [deleted] 사용자로 표시됩니다. 구매자의 기존 구매 권리는 유지되며, 이 작업은 되돌릴 수 없습니다. 최종 탈퇴하시겠습니까?'
      )
    )
      return;
    try {
      setIsRedirecting(true);
      await axios.post('/api/user/deletion/finalize', {
        confirmFinalDeletion: true,
        deletionRequestedAt
      });
      clearDeletionDecisionInfo();
      window.location.href = '/signin?deletionCompleted=1';
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      setErrorMsg(
        message ?? '최종 탈퇴를 처리하지 못했습니다. 다시 시도해주세요.'
      );
      if (
        axios.isAxiosError(error) &&
        [401, 409].includes(error.response?.status ?? 0)
      )
        clearDeletionDecisionInfo();
    } finally {
      setIsRedirecting(false);
    }
  };

  if (showDeletionDecision) {
    return (
      <div className="signwrap">
        <section className="rounded-xl border border-amber-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">
            {deletionExpired
              ? '탈퇴 유예기간이 종료되었습니다'
              : '탈퇴 신청된 계정입니다'}
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {deletionScheduledAt
              ? `탈퇴 예정일: ${new Date(deletionScheduledAt).toLocaleString('ko-KR')}. `
              : ''}
            {deletionExpired
              ? '이번에 탈퇴를 취소하면 계정과 잔액이 복구됩니다. 최종 탈퇴를 선택하면 계정 정보와 로그인 수단이 삭제되고, 코인과 쿠폰은 소멸하며, 판매 상품은 내려갑니다. 본인 게시글은 삭제 처리되고 다른 게시글에 남긴 댓글은 [deleted] 사용자로 표시됩니다. 구매자의 기존 구매 권리는 유지됩니다. 최종 탈퇴는 되돌릴 수 없습니다.'
              : '유예 기간에는 계정 활동을 할 수 없습니다. 탈퇴를 취소하거나 이 화면을 나갈 수 있습니다.'}
          </p>
          <button
            type="button"
            disabled={isRedirecting}
            onClick={() => void cancelDeletion()}
            className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 font-semibold text-white disabled:opacity-50"
          >
            탈퇴 취소
          </button>
          {deletionExpired ? (
            <button
              type="button"
              disabled={isRedirecting}
              onClick={() => void finalizeDeletion()}
              className="mt-2 w-full rounded-lg bg-rose-700 px-4 py-3 font-semibold text-white disabled:opacity-50"
            >
              {isRedirecting ? '최종 탈퇴 처리 중…' : '최종 탈퇴'}
            </button>
          ) : (
            <button
              type="button"
              disabled={isRedirecting}
              onClick={() => void leaveDeletionDecision()}
              className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-medium text-slate-700"
            >
              탈퇴 신청 유지하고 나가기
            </button>
          )}
          {errorMsg && (
            <p role="status" className="mt-3 text-sm text-rose-700">
              {errorMsg}
            </p>
          )}
        </section>
      </div>
    );
  }

  const onValid = ({ userId, password }: SignInForm) => {
    if (isPending) return;
    if (userId === '' || password === '') {
      return setError('formErrors', { message: 'id and password is required' });
    }
    mutate({ userId, password });
  };
  const isLoading = isPending || isRedirecting;

  return (
    <div className="signwrap">
      <div className="test">
        <SnsSign snsMessage="로그인" separationMessage="아이디로 로그인" />
        <div className="sign-login">
          <form onSubmit={handleSubmit(onValid)}>
            <div className="mt-1 mb-3">
              <Input
                label="id"
                name="userId"
                type="text"
                register={register('userId', { required: true })}
                required
              />
            </div>
            <div className="mt-1 mb-3">
              <Input
                label="password"
                name="password"
                type="password"
                register={register('password', { required: true })}
                required
              />
            </div>
            <div className="mt-8 h-10">
              <Button isLoading={isLoading} text="LOGIN" />
            </div>
          </form>
        </div>
        <div className="errormsg">{errorMsg}</div>
      </div>
      <style jsx>{`
        .signwrap {
          max-width: 28rem;
          margin: auto;
          margin-top: 8rem;
        }
        form {
          margin-top: 2rem;
        }
        .errormsg {
          color: red;
        }
      `}</style>
    </div>
  );
};

export default Signin;
