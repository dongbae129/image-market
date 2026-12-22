'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ImageIcon,
  Images,
  RefreshCw,
  UploadCloud
} from 'lucide-react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import { profileProductsKey } from '../_lib/profileQueries';

type Upload = {
  type: 'product' | 'board';
  id: number;
  title: string;
  total: number;
  failed: number;
  processing: number;
};
const keys = (id: string) => ['profileUploads', id] as const;
export function useProfileUploads(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys(id),
    enabled,
    retry: false,
    staleTime: 15000,
    queryFn: async ({ signal }) =>
      (await privateApi.get<Upload[]>(`/api/user/${id}/uploads`, { signal }))
        .data
  });
}

const filters = [
  ['all', '전체'],
  ['failed', '실패'],
  ['processing', '처리 중']
] as const;
type Filter = (typeof filters)[number][0];
function matches(item: Upload, filter: Filter) {
  return filter === 'all' || item[filter] > 0;
}

export default function UploadManager({
  userId,
  uploads
}: {
  userId: string;
  uploads: ReturnType<typeof useProfileUploads>;
}) {
  const client = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) =>
      privateApi.delete(`/api/user/${userId}/uploads?productId=${id}`),
    onSuccess: async (_, id) => {
      setConfirmId(null);
      client.setQueryData<Upload[]>(keys(userId), (old) =>
        old?.filter((item) => item.type !== 'product' || item.id !== id)
      );
      client.removeQueries({ queryKey: ['product', String(id)] });
      await client.invalidateQueries({
        queryKey: profileProductsKey(userId, true)
      });
    }
  });
  const items = uploads.data ?? [];
  const visible = items.filter((item) => matches(item, filter));
  const reset = () => {
    setConfirmId(null);
    remove.reset();
  };
  return (
    <section aria-label="내 업로드" className="mx-auto max-w-4xl py-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight">업로드 관리</h2>
        <button
          type="button"
          disabled={uploads.isFetching || remove.isPending}
          onClick={() => {
            reset();
            void uploads.refetch();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:border-slate-400 disabled:opacity-60"
        >
          <RefreshCw
            aria-hidden
            size={14}
            className={uploads.isFetching ? 'motion-safe:animate-spin' : ''}
          />
          상태 새로고침
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-500">
        실패했거나 처리 중인 상품과 게시글만 표시됩니다. 작성 내용은 그대로 두고
        이미지만 다시 올릴 수 있습니다.
      </p>
      <div
        role="group"
        aria-label="업로드 상태"
        className="my-5 flex flex-wrap gap-2"
      >
        {filters.map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={filter === key}
            disabled={remove.isPending}
            onClick={() => {
              reset();
              setFilter(key);
            }}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filter === key ? 'border-indigo-200 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            {label}{' '}
            <span className="ml-1 tabular-nums">
              {items.filter((item) => matches(item, key)).length}
            </span>
          </button>
        ))}
      </div>
      {uploads.isError ? (
        <p
          role="alert"
          className="rounded-xl bg-rose-50 p-5 text-sm text-rose-800"
        >
          목록을 불러오지 못했습니다. 상태 새로고침을 눌러 다시 확인해주세요.
        </p>
      ) : uploads.isPending ? (
        <p role="status" className="py-10 text-center text-sm">
          업로드 상태를 확인하고 있습니다.
        </p>
      ) : !visible.length ? (
        <div
          role="status"
          className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center"
        >
          <CheckCircle2
            aria-hidden
            className="mx-auto mb-3 text-emerald-600"
            size={28}
          />
          <p className="text-sm font-semibold">
            {filter === 'all'
              ? '실패하거나 처리 중인 업로드가 없습니다.'
              : filter === 'failed'
                ? '실패한 업로드가 없습니다.'
                : '처리 중인 업로드가 없습니다.'}
          </p>
          {filter === 'all' && (
            <Link
              href="/upload"
              className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-indigo-700"
            >
              <UploadCloud size={16} />새 작업물 올리기
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
          {visible.map((item) => {
            const product = item.type === 'product';
            const Icon = product ? ImageIcon : Images;
            const label = item.failed
              ? product
                ? '다시 올리기'
                : '이미지 교체'
              : '수정 화면 열기';
            const confirm = product && confirmId === item.id;
            return (
              <li key={item.type + item.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                    <span
                      className={`grid size-11 shrink-0 place-items-center rounded-xl ${item.failed ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'}`}
                    >
                      <Icon aria-hidden size={21} />
                    </span>
                    <div className="min-w-0">
                      <p className="break-words font-bold text-slate-900">
                        {item.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-medium">
                        <span className="text-slate-500">
                          {product ? '상품' : `게시글 · 첨부 ${item.total}장`}
                        </span>
                        {item.failed > 0 && (
                          <span className="text-rose-700">
                            {product ? '처리 실패' : `실패 ${item.failed}장`}
                          </span>
                        )}
                        {item.processing > 0 && (
                          <span className="text-indigo-700">
                            {product
                              ? '처리 중'
                              : `처리 중 ${item.processing}장`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="ml-auto flex items-center gap-3">
                    {product && item.failed > 0 && !confirm && (
                      <button
                        type="button"
                        aria-label={item.title + ' 삭제'}
                        disabled={remove.isPending}
                        onClick={() => {
                          remove.reset();
                          setConfirmId(item.id);
                        }}
                        className="text-xs font-semibold text-slate-500 hover:text-rose-700"
                      >
                        삭제
                      </button>
                    )}
                    {!confirm && (
                      <Link
                        prefetch={false}
                        aria-label={item.title + ' ' + label}
                        href={`/${item.type}/${item.id}/setting`}
                        className={`rounded-lg px-4 py-2 text-sm font-semibold ${item.failed ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
                      >
                        {label}
                      </Link>
                    )}
                  </div>
                </div>
                {confirm && (
                  <div className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-900">
                    <p>
                      이 상품을 목록에서 삭제할까요? 기존 구매자의 다운로드
                      권한은 유지됩니다.
                    </p>
                    {remove.isError && (
                      <p role="alert" className="mt-2 font-semibold">
                        삭제하지 못했습니다. 상태를 새로고침해주세요.
                      </p>
                    )}
                    <div className="mt-3 flex justify-end gap-4">
                      <button disabled={remove.isPending} onClick={reset}>
                        취소
                      </button>
                      <button
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(item.id)}
                        className="rounded-lg bg-rose-700 px-3 py-1.5 text-white"
                      >
                        {remove.isPending ? '삭제 중' : '삭제 확인'}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
