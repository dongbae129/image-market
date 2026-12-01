'use client';
import Link from 'next/link';
import type { userResponse } from './headmenu';
import { useQuery } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import useLogout from '@libs/client/logout';
import { getFetch } from '@libs/client/fetcher';

const UserCard = () => {
  const { data } = useQuery<userResponse>({
    queryKey: ['userInfo'],
    queryFn: () => getFetch('/api/user'),
    staleTime: 1000 * 60 * 10
  });
  const image = data?.user?.image;
  const profileImage = !image
    ? '/localimages/default-avatar.svg'
    : image.startsWith('/') || /^https?:\/\//i.test(image)
      ? image
      : `/uploads/${image}`;

  const logout = useLogout();
  const user = data?.ok ? data.user : undefined;
  if (user) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <img
            src={profileImage}
            alt=""
            className="size-12 shrink-0 rounded-full bg-slate-100 object-cover ring-1 ring-slate-200"
          />
          <Link
            href={`/profile/${user.id}`}
            className="group min-w-0 flex-1 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <span className="block truncate text-base font-semibold leading-tight text-slate-900 group-hover:text-indigo-700">
              {user.name || '사용자'}
            </span>
            <span
              className="mt-1 block truncate text-xs text-slate-500"
              title={user.email}
            >
              {user.email}
            </span>
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <LogOut size={14} aria-hidden="true" />
            로그아웃
          </button>
        </div>

        <dl className="grid grid-cols-2 divide-x divide-slate-200 rounded-xl bg-slate-50 px-1 py-2.5">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 px-3">
            <dt className="text-xs font-medium text-slate-600">코인</dt>
            <dd className="break-all text-sm font-semibold tabular-nums text-slate-900">
              {user.coin.toLocaleString('ko-KR')}
            </dd>
          </div>
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 px-3">
            <dt className="text-xs font-medium text-slate-600">쿠폰</dt>
            <dd className="break-all text-sm font-semibold tabular-nums text-slate-900">
              {user.bonusCoupon.toLocaleString('ko-KR')}
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1">
        <Link href="/signin">
          <div className="bg-blue-200 text-center w-full flex items-center justify-center h-[80%] rounded">
            <i className="font-bold text-xl">
              <span>I-MARKET </span>
              <span className="font-normal text-base">로그인</span>
            </i>
          </div>
        </Link>
      </div>

      <div className="flex flex-[0.2] bg-slate-50 rounded font-bold justify-around">
        <div className="">
          <Link href={'/help/account'}>
            <div className="block text-center text-sm">
              <span className="w-full">계정찾기</span>
            </div>
          </Link>
        </div>

        <div className="">
          <Link href={'/register'}>
            <div className="profile_selection before:left-[-41px] block text-center relative text-sm">
              <span className="w-full">회원가입</span>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default UserCard;
