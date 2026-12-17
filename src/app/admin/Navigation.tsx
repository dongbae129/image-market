'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Flag, History } from 'lucide-react';
export default function Navigation() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="관리자 메뉴"
      className="grid grid-cols-3 gap-1 md:mt-7 md:grid-cols-1 md:gap-2"
    >
      {(
        [
          ['/admin', '운영 현황', LayoutDashboard],
          ['/admin/reports', '신고 관리', Flag],
          ['/admin/audit', '처리 기록', History]
        ] as const
      ).map(([href, label, Icon]) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-current={pathname === href ? 'page' : undefined}
          className="flex items-center justify-center gap-1 rounded-xl py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 aria-[current=page]:bg-indigo-600 aria-[current=page]:text-white sm:gap-3 sm:text-sm md:justify-start md:px-4"
        >
          <Icon size={17} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
