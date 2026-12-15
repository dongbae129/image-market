'use client';

import Link from 'next/link';
import { usePathname, useSelectedLayoutSegments } from 'next/navigation';
import { Gem, Upload, Bell } from 'lucide-react';
import SearchBox from '@components/SearchInput';
import ThemeToggle from '@components/themeToggle';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import { profileAvatarSrc } from '@libs/profileAvatar';
import { Suspense } from 'react';

export function LayoutHeader() {
  const [section, profileId, child] = useSelectedLayoutSegments();
  const userId = Number(profileId);
  const isProfilePage =
    section === 'profile' &&
    !child &&
    /^\d+$/.test(profileId ?? '') &&
    userId > 0 &&
    userId <= 2_147_483_647;
  return !section || isProfilePage ? null : <Header />;
}

type HeaderUser = { id: number; image: string | null };

export default function Header({
  initialUser
}: {
  initialUser?: HeaderUser | null;
}) {
  const pathname = usePathname();
  const { data, isPending, isError } = useCurrentUser();
  const clientUser = data?.ok ? (data.user ?? null) : null;
  const user = data === undefined ? initialUser : clientUser;
  const avatarClass =
    'w-9 h-9 rounded-full bg-pink-100 p-0.5 border border-slate-200 overflow-hidden';
  const avatar = (
    <img
      src={profileAvatarSrc(user?.image)}
      alt=""
      className="w-full h-full object-cover rounded-full"
    />
  );

  // 현재 페이지 경로에 따라 HOME / BOARD 활성화 여부 판별
  const isHomeActive = pathname === '/';
  const isBoardActive = pathname.startsWith('/board');

  return (
    <header className="bg-white border-b border-slate-200/80 sticky top-0 z-50">
      <div className="max-w-[1440px] mx-auto px-6 py-3.5 flex items-center justify-between gap-6">
        {/* 1. Logo & Left Navigation (HOME, BOARD) */}
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-400 via-rose-400 to-indigo-500 flex items-center justify-center shadow-xs">
              <div className="w-3.5 h-3.5 bg-white rounded-full" />
            </div>
            <span className="font-extrabold text-2xl tracking-tight text-slate-900">
              Pinz
            </span>
          </Link>

          {/* HOME & BOARD: 호버 효과 + 클릭/활성화 시 하단 라인 효과 적용 */}
          <nav className="flex items-center gap-6 font-bold text-sm">
            {/* HOME */}
            <Link
              href="/"
              className={`relative py-1.5 transition-colors ${
                isHomeActive
                  ? 'text-slate-900'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              HOME
              {isHomeActive && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-slate-900 rounded-full" />
              )}
            </Link>

            {/* BOARD */}
            <Link
              href="/board"
              className={`relative py-1.5 transition-colors ${
                isBoardActive
                  ? 'text-slate-900'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              BOARD
              {isBoardActive && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-slate-900 rounded-full" />
              )}
            </Link>
          </nav>
        </div>

        {/* 2. Center Search Bar */}
        <Suspense fallback={<div className="h-12 w-full max-w-2xl" />}>
          <SearchBox />
        </Suspense>
        {/* <div className="flex-1 max-w-xl">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="검색어를 입력하세요..."
              className="w-full bg-slate-100/80 hover:bg-slate-100 focus:bg-white text-sm pl-11 pr-12 py-2.5 rounded-full border border-transparent focus:border-slate-300 transition outline-none font-medium text-slate-700 placeholder:text-slate-400"
            />
           
          </div>
        </div> */}

        {/* 3. Right Action Utilities (PAY, UPLOAD) */}
        {/* PAY, UPLOAD: 클릭해도 하단 라인 효과가 생성되지 않음 */}
        <div className="flex items-center gap-4 font-bold text-sm">
          {/* PAY */}
          <Link
            href="/payment"
            className="px-3 py-2 text-slate-700 hover:text-indigo-600 hover:bg-slate-100 rounded-full flex items-center gap-1.5 transition-colors"
          >
            <Gem className="w-4 h-4 text-indigo-500" /> PAY
          </Link>

          {/* UPLOAD */}
          <Link
            href="/upload?type=product"
            className="px-4 py-2 bg-slate-900 hover:bg-indigo-600 text-white rounded-full flex items-center gap-1.5 shadow-xs transition-all active:scale-95"
          >
            <Upload className="w-4 h-4" /> UPLOAD
          </Link>

          {/* 알림 & 프로필 */}
          <div className="flex items-center gap-3 pl-2 border-l border-slate-200">
            {user && (
              <Link
                href="/moderation"
                aria-label="댓글 신고 내역"
                className="rounded-full p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <Bell className="h-5 w-5" />
              </Link>
            )}
            {user === undefined && (isPending || isError) ? (
              <span
                className={avatarClass}
                role="status"
                aria-label={isError ? '계정 확인 실패' : '계정 확인 중'}
              >
                {avatar}
              </span>
            ) : (
              <Link
                href={user ? `/profile/${user.id}` : '/signin'}
                aria-label={user ? '내 프로필' : '로그인'}
                className={`${avatarClass} hover:opacity-90 transition`}
              >
                {avatar}
              </Link>
            )}
            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
}
