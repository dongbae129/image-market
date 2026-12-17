import Link from 'next/link';
import { ShieldCheck, ArrowUpRight } from 'lucide-react';
import { adminId } from './access';
import Navigation from './Navigation';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Pinz 관리자',
  robots: { index: false, follow: false }
};

export default async function AdminLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const id = await adminId();
  if (!id)
    return (
      <main className="mx-auto max-w-md px-6 py-32 text-center">
        <ShieldCheck className="mx-auto text-indigo-600" size={40} />
        <h1 className="my-5 text-2xl font-bold">관리자 권한이 필요합니다</h1>
        <Link href="/" className="text-indigo-700">
          홈으로 돌아가기
        </Link>
      </main>
    );
  return (
    <div lang="ko" className="min-h-screen bg-[#f6f7fb] text-slate-900 md:flex">
      <aside className="shrink-0 border-b border-slate-200 bg-white md:w-52 md:border-r xl:w-60">
        <div className="sticky top-0 flex flex-col p-4 md:h-screen md:p-5">
          <div className="flex items-center justify-between px-2 pb-4 md:py-4">
            <Link href="/admin" className="flex items-center gap-2">
              <span className="text-3xl font-black tracking-tighter text-indigo-600">
                Pinz
              </span>
              <span className="rounded bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700">
                관리자
              </span>
            </Link>
            <Link href="/" aria-label="마켓으로 이동" className="md:hidden">
              <ArrowUpRight size={18} />
            </Link>
          </div>
          <Navigation />
          <div className="mt-auto hidden space-y-4 text-sm text-slate-600 md:block">
            <Link
              className="flex items-center justify-between px-3 hover:text-indigo-700"
              href="/"
            >
              마켓으로 이동
              <ArrowUpRight size={16} />
            </Link>
            <div className="flex items-center gap-2 border-t px-3 pt-5">
              <ShieldCheck size={18} className="text-indigo-600" />
              관리자 #{id}
            </div>
          </div>
        </div>
      </aside>
      <main className="mx-auto min-w-0 max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-7 md:py-10 xl:px-12">
        {children}
      </main>
    </div>
  );
}
