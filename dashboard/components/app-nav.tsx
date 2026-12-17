'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const MENU = [
  { href: '/analytics', label: '분석' },
  { href: '/reservations', label: '예약 관리' },
  { href: '/prices', label: '가격표' },
  { href: '/translate', label: '번역' },
];

export function AppNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="주 메뉴" className="-ml-3 flex flex-wrap items-center gap-1">
      {MENU.map(({ href, label }) => {
        const current = pathname === href || pathname?.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} aria-current={current ? 'page' : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${current ? 'bg-accent text-accent-foreground' : ''}`}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
