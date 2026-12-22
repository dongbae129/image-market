'use client';
import { useProfileUser } from '../_lib/useProfileUser';
import UploadManager, { useProfileUploads } from './UploadManager';
import UserInfo from '@app/profile/_component/UserInfo';
import UserMasnoryProducts from '@app/profile/_component/UserMasnoryProducts';
import ProfileBoards from './ProfileBoards';
import Link from 'next/link';

type ProfileProps = {
  ssrItemCount: number;
  name: string;
  boardPage?: number;
  uploadsTab?: boolean;
};
export default function ProfilePage({
  ssrItemCount,
  name,
  boardPage,
  uploadsTab = false
}: ProfileProps) {
  const { data: profile } = useProfileUser(name);
  const isOwner = Boolean(
    profile?.ok &&
      profile.user.id === Number(name) &&
      profile.user.email !== undefined
  );
  const uploads = useProfileUploads(name, isOwner);
  const showUploads = isOwner && uploadsTab;
  const failed = uploads.data?.filter((item) => item.failed > 0).length ?? 0;
  const boardTab = boardPage !== undefined;

  return (
    <main className="min-h-screen text-slate-800 px-4 md:px-8 lg:px-12 py-10">
      <UserInfo name={name} />
      <section className="mt-8">
        <nav
          aria-label="프로필 콘텐츠"
          className="mb-5 flex gap-2 overflow-x-auto border-b border-slate-200 pb-4"
        >
          {[
            {
              label: '상품',
              href: '?tab=products',
              selected: !boardTab && !showUploads
            },
            { label: '게시판', href: '?tab=boards', selected: boardTab },
            ...(isOwner
              ? [
                  {
                    label: '업로드 관리',
                    href: '?tab=uploads',
                    selected: showUploads
                  }
                ]
              : [])
          ].map(({ label, href, selected }) => (
            <Link
              key={href}
              href={href}
              scroll={false}
              aria-current={selected ? 'page' : undefined}
              className={`shrink-0 rounded-xl px-4 py-2 text-sm font-semibold transition ${selected ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              <span>{label}</span>
              {href === '?tab=uploads' && failed > 0 && (
                <span
                  aria-label={`실패 ${failed}건`}
                  className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-rose-100 px-1.5 text-xs leading-5 text-rose-800"
                >
                  {failed}
                </span>
              )}
            </Link>
          ))}
        </nav>
        {showUploads ? (
          <UploadManager key={name} userId={name} uploads={uploads} />
        ) : boardTab ? (
          <ProfileBoards userId={name} page={boardPage} />
        ) : (
          <UserMasnoryProducts ssrItemCount={ssrItemCount} name={name} />
        )}
      </section>
    </main>
  );
}
