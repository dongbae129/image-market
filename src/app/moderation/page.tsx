'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  privateApi,
  type SessionRequestConfig
} from '@libs/client/axiosIntercepotr';
import { useCurrentUser } from '@libs/client/useCurrentUser';

type CommentModerationHistory = {
  submitted: Array<{
    id: number;
    targetId: number;
    status: 'PENDING' | 'RESOLVED';
    createdAt: string;
  }>;
  notices: Array<{
    id: number;
    reportId: number;
    targetId: number;
    action: 'AUTO_HIDE' | 'REVIEW' | 'WARNING' | 'COMMENT_RESTRICTION';
    reason: string;
    restrictedUntil: string | null;
    revokedAt: string | null;
    canAppeal: boolean;
    appealPending: boolean;
  }>;
};

const labels = {
  AUTO_HIDE: '임시 블라인드',
  REVIEW: '검토 결과',
  WARNING: '경고',
  COMMENT_RESTRICTION: '댓글 작성 제한'
};

function ModerationHistory({ userId }: { userId: number }) {
  const [appeal, setAppeal] = useState<number>();
  const [reason, setReason] = useState('');
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['my-comment-moderation', userId],
    queryFn: async ({ signal }) => {
      const config: SessionRequestConfig = {
        signal,
        redirectOnAuthFailure: false
      };
      const { data } = await privateApi.get<CommentModerationHistory>(
        '/api/moderation/reports/mine',
        config
      );
      return data;
    },
    gcTime: 0,
    retry: false
  });
  const mutation = useMutation({
    mutationFn: (reportId: number) =>
      privateApi.post('/api/moderation/reports/mine', {
        reportId,
        reason: reason.trim()
      }),
    onSuccess: async () => {
      await refetch();
      setAppeal(undefined);
      setReason('');
    }
  });
  if (isPending) return <p role="status">신고 내역을 불러오는 중입니다.</p>;
  if (isError || !data)
    return <p role="alert">신고 내역을 불러오지 못했습니다.</p>;

  return (
    <div className="space-y-6">
      {mutation.isSuccess && <p role="status">이의제기가 접수됐습니다.</p>}
      <section>
        <h2 className="font-semibold">내가 제출한 댓글 신고</h2>
        {data.submitted.length ? (
          <ul className="mt-2 space-y-2">
            {data.submitted.map((item) => (
              <li key={item.id} className="rounded border p-3 text-sm">
                댓글 #{item.targetId} ·{' '}
                {item.status === 'RESOLVED' ? '검토 완료' : '접수됨'}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm">접수한 댓글 신고가 없습니다.</p>
        )}
      </section>
      <section>
        <h2 className="font-semibold">내 댓글 처리 내역</h2>
        {data.notices.length ? (
          <ul className="mt-2 space-y-2">
            {data.notices.map((notice) => (
              <li
                key={notice.id}
                className="space-y-2 rounded border p-3 text-sm"
              >
                <p>
                  댓글 #{notice.targetId} · {labels[notice.action]}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {notice.reason}
                </p>
                {notice.revokedAt && <p>조치 해제</p>}
                {!notice.revokedAt && notice.restrictedUntil && (
                  <p>
                    {new Date(notice.restrictedUntil).toLocaleString('ko-KR')}
                    까지
                  </p>
                )}
                {notice.appealPending && <p>이의제기 검토 중</p>}
                {notice.canAppeal && appeal !== notice.reportId && (
                  <button
                    type="button"
                    className="rounded border px-3 py-1.5"
                    onClick={() => {
                      setAppeal(notice.reportId);
                      setReason('');
                      mutation.reset();
                    }}
                  >
                    이의제기
                  </button>
                )}
                {notice.canAppeal && appeal === notice.reportId && (
                  <form
                    className="space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!mutation.isPending && reason.trim().length >= 3)
                        mutation.mutate(notice.reportId);
                    }}
                  >
                    <label className="block">
                      이의제기 사유
                      <textarea
                        className="block w-full rounded border p-2"
                        required
                        maxLength={500}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </label>
                    {mutation.isError && (
                      <p role="alert">이의제기를 접수하지 못했습니다.</p>
                    )}
                    <button
                      type="submit"
                      className="rounded border px-3 py-1.5"
                      disabled={mutation.isPending || reason.trim().length < 3}
                    >
                      신청
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm">처리 내역이 없습니다.</p>
        )}
      </section>
    </div>
  );
}

export default function ModerationPage() {
  const currentUser = useCurrentUser();
  const userId = currentUser.data?.user?.id;
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <h1 className="text-2xl font-bold">댓글 신고 내역</h1>
      {currentUser.isPending ? (
        <p role="status">계정을 확인하는 중입니다.</p>
      ) : currentUser.isError ? (
        <p role="alert">계정을 확인하지 못했습니다.</p>
      ) : userId ? (
        <ModerationHistory key={userId} userId={userId} />
      ) : (
        <p>신고 내역을 보려면 로그인해 주세요.</p>
      )}
    </main>
  );
}
