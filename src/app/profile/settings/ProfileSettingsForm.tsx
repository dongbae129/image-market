'use client';

import SetSelect from '@app/_components/setSelect';
import { getFetch } from '@libs/client/fetcher';
import { privateApi } from '@libs/client/axiosIntercepotr';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import store from '@/reducers/store';
import ProfileAvatarEditor, { type AvatarDraft } from './ProfileAvatarEditor';

type SettingsUser = {
  id: number;
  name: string | null;
  email: string;
  image: string | null;
  avatarSource?: string;
  avatarJobId?: string;
  emailActive: boolean | null;
  loginId: string;
  providerType: string;
  coin: number;
  bonusCoupon: number;
};

type UserResponse = {
  ok: boolean;
  deletionGracePeriodMs?: number;
  user?: SettingsUser;
  message?: string;
};

type ApiError = {
  response?: {
    data?: {
      message?: string;
    };
  };
};

const inputClassName =
  'w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20';
const buttonClassName =
  'rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50';

const getAvatarJob = async (jobId: string) => {
  const { data } = await privateApi.get<{
    job: { status: string; canRetry: boolean };
  }>('/api/user/avatar/' + jobId, { timeout: 15_000 });
  return data.job;
};

async function saveAvatar(draft: Exclude<AvatarDraft, null>) {
  if (draft === 'default') {
    await privateApi.delete('/api/user/avatar');
    return;
  }

  const { data } = await privateApi.post<{
    jobId: string;
    url: string;
    fields: Record<string, string>;
  }>('/api/user/avatar', { contentType: draft.type });
  const form = new FormData();
  Object.entries(data.fields).forEach(([key, value]) =>
    form.append(key, value)
  );
  form.append('file', draft);
  const response = await fetch(data.url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok) throw new Error('사진을 업로드하지 못했습니다.');
  await privateApi.post('/api/user/avatar/' + data.jobId);

  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    const job = await getAvatarJob(data.jobId);
    if (job.status === 'COMPLETED') return;
    if (job.status !== 'QUEUED')
      throw new Error('사진을 저장하지 못했습니다. 다시 저장해주세요.');
    await new Promise((resolve) => window.setTimeout(resolve, 2000));
  }
  throw new Error(
    '사진 저장 결과를 확인하지 못했습니다. 잠시 후 다시 확인해주세요.'
  );
}

export default function ProfileSettingsForm() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [avatarDraft, setAvatarDraft] = useState<AvatarDraft>(null);
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [passwordCurrent, setPasswordCurrent] = useState('');
  const [passwordNew, setPasswordNew] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [notice, setNotice] = useState('');
  const [emailFormOpen, setEmailFormOpen] = useState(false);
  const [deleteStep, setDeleteStep] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteLoginId, setDeleteLoginId] = useState('');
  const [acceptBalanceLoss, setAcceptBalanceLoss] = useState(false);
  const [reauthProof, setReauthProof] = useState('');
  const [emailReauthProof, setEmailReauthProof] = useState('');
  const [deletionNotice, setDeletionNotice] = useState('');

  const { data, isLoading, isError } = useQuery<UserResponse>({
    queryKey: ['userInfo'],
    queryFn: () => getFetch('/api/user'),
    enabled: !store.getState().user.restoreState,
    refetchOnMount: false
  });
  const user = data?.user;
  const userName = user?.name;
  const userEmail = user?.email;
  const avatarJobId = user?.avatarJobId;
  const avatarJob = useQuery({
    queryKey: ['profileAvatarJob', avatarJobId],
    queryFn: () => getAvatarJob(avatarJobId!),
    enabled: Boolean(avatarJobId),
    refetchInterval: ({ state }) =>
      state.data?.status === 'QUEUED' && !state.data.canRetry ? 2000 : false
  });
  const avatarProcessing =
    avatarJob.data?.status === 'QUEUED' && !avatarJob.data.canRetry;
  const deletionGracePeriodMs =
    data?.deletionGracePeriodMs ?? 7 * 24 * 60 * 60 * 1000;
  const deletionGracePeriodLabel =
    deletionGracePeriodMs % (24 * 60 * 60 * 1000) === 0
      ? `${deletionGracePeriodMs / (24 * 60 * 60 * 1000)}일`
      : deletionGracePeriodMs % (60 * 60 * 1000) === 0
        ? `${deletionGracePeriodMs / (60 * 60 * 1000)}시간`
        : deletionGracePeriodMs % (60 * 1000) === 0
          ? `${deletionGracePeriodMs / (60 * 1000)}분`
          : `${Math.ceil(deletionGracePeriodMs / 1000)}초`;

  useEffect(() => {
    if (!userEmail) return;
    setName(userName ?? '');
    setNewEmail(userEmail);
  }, [user?.id, userName, userEmail]);

  useEffect(() => {
    const proof = sessionStorage.getItem('accountDeletionReauthProof');
    if (proof) {
      setReauthProof(proof);
      sessionStorage.removeItem('accountDeletionReauthProof');
      setDeleteStep(true);
      setDeletionNotice(
        '카카오 재인증을 완료했습니다. 아래에서 탈퇴 신청을 마무리해주세요.'
      );
    }
    const emailProof = sessionStorage.getItem('accountEmailReauthProof');
    if (emailProof) {
      setEmailReauthProof(emailProof);
      sessionStorage.removeItem('accountEmailReauthProof');
      setEmailFormOpen(true);
      setNotice(
        '카카오 재인증을 완료했습니다. 새 이메일을 입력하고 확인 링크를 요청해주세요.'
      );
    }
  }, []);

  useEffect(() => {
    if (avatarJob.data?.status === 'COMPLETED')
      void queryClient.invalidateQueries({ queryKey: ['userInfo'] });
  }, [avatarJob.data?.status, queryClient]);

  const nameChanged = name.trim() !== (userName ?? '');
  const profileChanged = nameChanged || avatarDraft !== null;
  const saveProfile = useMutation({
    mutationFn: async ({
      userId,
      newName,
      photo
    }: {
      userId: number;
      newName?: string;
      photo: AvatarDraft;
    }) => {
      if (photo) {
        await saveAvatar(photo);
        await queryClient.invalidateQueries({ queryKey: ['userInfo'] });
        setAvatarDraft(null);
      }
      if (newName !== undefined)
        await privateApi.put('/api/user/' + userId, { name: newName });
    },
    onSuccess: () => setNotice('프로필을 저장했습니다.'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['userInfo'] }),
    onError: (error: Error & ApiError) => {
      setNotice(
        error.response?.data?.message ??
          error.message ??
          '프로필을 저장하지 못했습니다.'
      );
    }
  });
  const profileBusy = saveProfile.isPending || avatarProcessing;

  const requestEmailChange = useMutation({
    mutationFn: () =>
      privateApi.post('/api/user/email-change', {
        email: newEmail,
        password: currentPassword,
        reauthProof: emailReauthProof
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setEmailReauthProof('');
      setNotice(
        '새 이메일 주소로 확인 링크를 보냈습니다. 30분 안에 확인해주세요.'
      );
    },
    onError: (error: ApiError) => {
      setNotice(
        error.response?.data?.message ??
          '이메일 변경 확인을 요청하지 못했습니다.'
      );
    }
  });

  const changePassword = useMutation({
    mutationFn: () =>
      privateApi.post('/api/user/password', {
        currentPassword: passwordCurrent,
        newPassword: passwordNew,
        passwordConfirmation
      }),
    onSuccess: () => {
      setPasswordCurrent('');
      setPasswordNew('');
      setPasswordConfirmation('');
      setNotice('비밀번호를 변경했습니다.');
    },
    onError: (error: ApiError) => {
      setNotice(
        error.response?.data?.message ?? '비밀번호를 변경하지 못했습니다.'
      );
    }
  });

  const requestDeletion = useMutation({
    mutationFn: () =>
      privateApi.post('/api/user/deletion', {
        password: deletePassword,
        reauthProof,
        loginId: deleteLoginId,
        acceptBalanceLoss
      }),
    onSuccess: () => {
      sessionStorage.removeItem('accountDeletionReauthProof');
      window.location.href = '/signin?deletionRequested=1';
    },
    onError: (error: ApiError) =>
      setDeletionNotice(
        error.response?.data?.message ?? '탈퇴 신청을 처리하지 못했습니다.'
      )
  });

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const handleProfileSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || profileBusy || !profileChanged) return;
    const trimmedName = name.trim();
    if (nameChanged && !/^[가-힣A-Za-z0-9]{2,16}$/.test(trimmedName)) {
      setNotice('이름은 한글, 영문, 숫자만 사용해 2~16자로 입력해주세요.');
      return;
    }
    setNotice('');
    saveProfile.mutate({
      userId: user.id,
      newName: nameChanged ? trimmedName : undefined,
      photo: avatarDraft
    });
  };

  const handleEmailRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !newEmail.trim() ||
      (user?.providerType === 'LOCAL' && !currentPassword) ||
      (user?.providerType !== 'LOCAL' && !emailReauthProof)
    ) {
      setNotice(
        user?.providerType === 'LOCAL'
          ? '새 이메일과 현재 비밀번호를 입력해주세요.'
          : '카카오 재인증을 먼저 완료해주세요.'
      );
      return;
    }
    requestEmailChange.mutate();
  };

  const handlePasswordChange = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!passwordCurrent || !passwordNew || !passwordConfirmation) {
      setNotice('현재 비밀번호와 새 비밀번호를 모두 입력해주세요.');
      return;
    }
    if (
      passwordNew.length < 8 ||
      new TextEncoder().encode(passwordNew).length > 72
    ) {
      setNotice('새 비밀번호는 8자 이상, 72바이트 이하로 입력해주세요.');
      return;
    }
    if (passwordNew !== passwordConfirmation) {
      setNotice('새 비밀번호 확인이 일치하지 않습니다.');
      return;
    }
    if (changePassword.isPending) return;
    changePassword.mutate();
  };

  const startEmailKakaoReauth = async () => {
    try {
      const response = await privateApi.get('/api/user/email-change/reauth');
      window.location.assign(response.data.url);
    } catch {
      setNotice('카카오 재인증을 시작하지 못했습니다.');
    }
  };

  const beginDeletion = () => {
    if (
      !window.confirm(
        `계정 탈퇴를 신청하면 ${deletionGracePeriodLabel} 동안 계정 활동과 구매 파일 접근이 제한됩니다. 계속할까요?`
      )
    )
      return;
    setDeleteStep(true);
  };

  const startKakaoReauth = async () => {
    try {
      const response = await privateApi.get('/api/user/deletion/reauth');
      window.location.assign(response.data.url);
    } catch {
      setDeletionNotice('카카오 재인증을 시작하지 못했습니다.');
    }
  };

  const handleDeletionSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !acceptBalanceLoss || deleteLoginId !== user.loginId) {
      setDeletionNotice(
        '잔액 소멸에 동의하고 현재 로그인 ID를 정확히 입력해주세요.'
      );
      return;
    }
    if (user.providerType !== 'LOCAL' && !reauthProof) {
      setDeletionNotice('먼저 카카오 재인증을 완료해주세요.');
      return;
    }
    if (
      !window.confirm(
        `두 번째 확인입니다. 코인 ${user.coin}개와 보너스 쿠폰 ${user.bonusCoupon}장은 최종 탈퇴 시 소멸합니다. 입력한 로그인 ID로 탈퇴를 신청할까요?`
      )
    )
      return;
    requestDeletion.mutate();
  };

  if (isLoading) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-600 sm:px-6">
        <p className="mx-auto max-w-2xl" role="status">
          계정 정보를 불러오는 중입니다.
        </p>
      </main>
    );
  }

  if (isError || !data?.ok || !user) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-800 sm:px-6">
        <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">
            계정 정보를 불러올 수 없습니다
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            로그인 상태를 확인하고 다시 시도해주세요.
          </p>
          <Link
            href="/signin"
            className="mt-6 inline-flex rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700"
          >
            로그인
          </Link>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 text-slate-800 sm:px-6 sm:py-10">
      <SetSelect userId={user.name ?? String(user.id)} />
      <main className="mx-auto max-w-2xl lg:ml-[300px] lg:mr-12">
        <div className="mb-8">
          <Link
            href={'/profile/' + user.id}
            className="mb-4 inline-flex text-sm font-medium text-slate-500 transition hover:text-indigo-600"
          >
            ← 프로필로 돌아가기
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">계정 설정</h1>
          <p className="mt-1 text-sm text-slate-500">
            공개 프로필 이름과 로그인 이메일을 관리할 수 있습니다.
          </p>
        </div>

        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            <form onSubmit={handleProfileSubmit}>
              <div className="border-b border-slate-100 p-6 sm:p-8">
                <h2 className="text-lg font-semibold text-slate-900">
                  기본 프로필
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  다른 사용자에게 표시되는 이름입니다. 같은 이름을 사용할 수
                  있습니다.
                </p>

                <ProfileAvatarEditor
                  key={user.id}
                  image={user.image}
                  source={user.avatarSource}
                  draft={avatarDraft}
                  onChange={setAvatarDraft}
                  busy={profileBusy}
                />

                <div className="mt-8">
                  <label
                    htmlFor="profileName"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    공개 표시 이름
                  </label>
                  <input
                    id="profileName"
                    type="text"
                    value={name}
                    maxLength={16}
                    disabled={profileBusy}
                    onChange={(event) => setName(event.target.value)}
                    className={inputClassName}
                    autoComplete="nickname"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    한글, 영문, 숫자를 사용해 2~16자로 입력해주세요.
                  </p>
                </div>
              </div>

              <div className="flex justify-end bg-slate-50/70 px-6 py-4">
                <button
                  type="submit"
                  className={`${buttonClassName} inline-flex items-center gap-2`}
                  disabled={profileBusy || !profileChanged}
                  aria-busy={profileBusy}
                >
                  {profileBusy && (
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/50 border-t-white"
                    />
                  )}
                  {profileBusy ? '저장 중…' : '프로필 저장'}
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  로그인 이메일
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-slate-700">
                    {user.email}
                  </span>
                  <span
                    className={
                      user.emailActive
                        ? 'inline-flex rounded-full border border-emerald-200/60 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700'
                        : 'inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700'
                    }
                  >
                    {user.emailActive ? '인증됨' : '인증 전'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailFormOpen((open) => !open)}
                aria-expanded={emailFormOpen}
                className="self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 sm:self-center"
              >
                {emailFormOpen ? '취소' : '이메일 변경'}
              </button>
            </div>

            {emailFormOpen && (
              <form
                onSubmit={handleEmailRequest}
                className="mt-6 space-y-4 border-t border-slate-100 pt-6"
              >
                {user.providerType === 'LOCAL' ? (
                  <>
                    <div>
                      <label
                        htmlFor="newEmail"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        새로운 이메일
                      </label>
                      <input
                        id="newEmail"
                        type="email"
                        value={newEmail}
                        onChange={(event) => setNewEmail(event.target.value)}
                        className={inputClassName}
                        autoComplete="email"
                        required
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="emailReauth"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        현재 비밀번호 확인
                      </label>
                      <input
                        id="emailReauth"
                        type="password"
                        value={currentPassword}
                        onChange={(event) =>
                          setCurrentPassword(event.target.value)
                        }
                        className={inputClassName}
                        autoComplete="current-password"
                        required
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className={buttonClassName}
                        disabled={requestEmailChange.isPending}
                      >
                        {requestEmailChange.isPending
                          ? '발송 중…'
                          : '확인 링크 발송'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="newEmailKakao"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        새 이메일 주소
                      </label>
                      <input
                        id="newEmailKakao"
                        type="email"
                        value={newEmail}
                        onChange={(event) => setNewEmail(event.target.value)}
                        className={inputClassName}
                        required
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => void startEmailKakaoReauth()}
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium"
                      >
                        {emailReauthProof
                          ? '카카오 재인증 완료'
                          : '카카오 재인증'}
                      </button>
                      <button
                        type="submit"
                        className={buttonClassName}
                        disabled={requestEmailChange.isPending}
                      >
                        {requestEmailChange.isPending
                          ? '발송 중…'
                          : '확인 링크 발송'}
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}

            <p className="mt-4 text-xs leading-5 text-slate-500">
              새 주소 확인을 마쳐야 이메일이 변경됩니다. 이전 주소에도 변경
              알림을 보냅니다.
            </p>
          </section>

          {user.providerType === 'LOCAL' && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
              <h2 className="text-lg font-semibold text-slate-900">
                비밀번호 변경
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                계정 보호를 위해 현재 비밀번호를 확인합니다. 새 비밀번호는 8자
                이상이어야 합니다.
              </p>
              <form onSubmit={handlePasswordChange} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="passwordCurrent"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    현재 비밀번호
                  </label>
                  <input
                    id="passwordCurrent"
                    type="password"
                    autoComplete="current-password"
                    value={passwordCurrent}
                    onChange={(event) => setPasswordCurrent(event.target.value)}
                    className={inputClassName}
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="passwordNew"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    새 비밀번호
                  </label>
                  <input
                    id="passwordNew"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    value={passwordNew}
                    onChange={(event) => setPasswordNew(event.target.value)}
                    className={inputClassName}
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="passwordConfirmation"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    새 비밀번호 확인
                  </label>
                  <input
                    id="passwordConfirmation"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    value={passwordConfirmation}
                    onChange={(event) =>
                      setPasswordConfirmation(event.target.value)
                    }
                    className={inputClassName}
                    required
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className={buttonClassName}
                    disabled={changePassword.isPending}
                  >
                    {changePassword.isPending ? '변경 중…' : '비밀번호 변경'}
                  </button>
                </div>
              </form>
            </section>
          )}

          <section className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm sm:p-8">
            <h2 className="text-lg font-semibold text-rose-800">계정 탈퇴</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              탈퇴 신청 뒤 {deletionGracePeriodLabel} 동안 취소할 수 있습니다.
              유예 중에는 계정 활동, 구매, 본인의 구매 파일 접근이 제한됩니다.
              작성한 게시물과 댓글은 계속 표시되며, 판매 상품은 구매할 수 없게
              됩니다. 취소하지 않으면 코인 {user.coin}개와 보너스 쿠폰{' '}
              {user.bonusCoupon}장이 소멸하고 계정은 복구할 수 없습니다.
            </p>
            {!deleteStep ? (
              <button
                type="button"
                onClick={beginDeletion}
                className="mt-5 rounded-lg border border-rose-300 px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
              >
                탈퇴 신청 시작
              </button>
            ) : (
              <form
                onSubmit={handleDeletionSubmit}
                className="mt-5 space-y-4 border-t border-rose-100 pt-5"
              >
                {user.providerType === 'LOCAL' ? (
                  <div>
                    <label
                      htmlFor="deletionPassword"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      현재 비밀번호 재확인
                    </label>
                    <input
                      id="deletionPassword"
                      type="password"
                      autoComplete="current-password"
                      value={deletePassword}
                      onChange={(event) =>
                        setDeletePassword(event.target.value)
                      }
                      className={inputClassName}
                      required
                    />
                  </div>
                ) : (
                  <div>
                    <p className="text-sm text-slate-600">
                      탈퇴 신청을 계속하려면 연결된 카카오 계정으로 다시
                      인증해주세요.
                    </p>
                    <button
                      type="button"
                      onClick={() => void startKakaoReauth()}
                      className="mt-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium"
                    >
                      {reauthProof ? '카카오 재인증 완료' : '카카오 재인증'}
                    </button>
                  </div>
                )}
                <div>
                  <label
                    htmlFor="deletionLoginId"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    현재 로그인 ID 입력: {user.loginId}
                  </label>
                  <input
                    id="deletionLoginId"
                    value={deleteLoginId}
                    onChange={(event) => setDeleteLoginId(event.target.value)}
                    className={inputClassName}
                    required
                  />
                </div>
                <label className="flex items-start gap-2 text-sm leading-6 text-slate-700">
                  <input
                    type="checkbox"
                    checked={acceptBalanceLoss}
                    onChange={(event) =>
                      setAcceptBalanceLoss(event.target.checked)
                    }
                    className="mt-1"
                  />
                  <span>
                    최종 탈퇴 시 잔여 코인 {user.coin}개와 보너스 쿠폰{' '}
                    {user.bonusCoupon}장이 환불 없이 소멸하는 점을 이해하고
                    동의합니다.
                  </span>
                </label>
                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={requestDeletion.isPending}
                    className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {requestDeletion.isPending
                      ? '신청 중…'
                      : `${deletionGracePeriodLabel} 유예 탈퇴 신청`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteStep(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
                  >
                    취소
                  </button>
                </div>
              </form>
            )}
            {deletionNotice && (
              <p role="status" className="mt-3 text-sm text-rose-700">
                {deletionNotice}
              </p>
            )}
          </section>

          {/* <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
            <h2 className="text-lg font-semibold text-slate-900">로그인 ID</h2>
            <p className="mt-1 text-sm text-slate-500">
              로그인 ID는 변경하거나 다른 계정에서 다시 사용할 수 없습니다.
            </p>
            <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700">
              {user.loginId}
            </div>
          </section> */}
        </div>
      </main>

      {notice && (
        <div
          role="status"
          className="fixed bottom-6 left-4 right-4 z-50 mx-auto flex max-w-lg items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg sm:left-auto sm:right-6"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-indigo-400"
            aria-hidden="true"
          />
          <span>{notice}</span>
        </div>
      )}
    </div>
  );
}
