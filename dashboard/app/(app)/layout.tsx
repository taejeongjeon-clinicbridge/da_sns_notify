import { cookies } from 'next/headers';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoutButton } from '@/components/logout-button';
import { SessionRefresh } from '@/components/session-refresh';
import { ID_COOKIE } from '@/lib/auth/cookies';
import { identityFromToken, type Identity } from '@/lib/auth/identity';
import { log } from '@/lib/log';
import { AppError } from '@/server/errors';

const MENU = [
  { href: '/analytics', label: '분석' },
  { href: '/reservations', label: '예약 관리' },
  { href: '/prices', label: '가격표' },
];

const ROLE_LABELS: Record<Identity['role'], string> = { admin: '관리자', counselor: '상담사' };

/** 화면을 그릴지만 정한다. 데이터의 경계는 server/http.ts 의 route() 다. */
export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const jar = await cookies();
  let identity: Identity;
  try {
    identity = await identityFromToken(jar.get(ID_COOKIE)?.value, 'cookie');
  } catch (err) {
    if (!(err instanceof AppError)) {
      // 던진 오류는 Next 가 글과 cause 를 서버 로그에 그대로 찍는다. DB 오류 글에는 접속 정보나 이름이 들 수 있다.
      log.error({ code: 'LAYOUT_IDENTITY' });
      log.debugError(err);
      throw new Error('layout identity');
    }
    // key 가 매번 달라야 router.refresh() 뒤에도 또 401 일 때 새로 mount 되어 되풀이 막기가 돈다.
    // 없으면 effect 가 다시 돌지 않아 "로그인 확인 중…" 에 멈춘다.
    if (err.status === 401) return <SessionRefresh key={Date.now()} />;
    if (err.status === 403) return <AccessDenied />;
    throw err;
  }

  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b px-6 py-3">
        <nav aria-label="주 메뉴" className="-ml-3 flex items-center gap-1">
          {MENU.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex min-w-0 items-center gap-3 text-sm">
          <span className="truncate">{identity.email}</span>
          <span className="whitespace-nowrap text-muted-foreground">{ROLE_LABELS[identity.role]}</span>
          <LogoutButton />
        </div>
      </header>
      <main className="p-6">{children}</main>
    </div>
  );
}

function AccessDenied() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 break-keep p-4 text-center">
      <p>접근 권한이 없습니다. 회사 계정으로 다시 로그인해 주세요.</p>
      <LogoutButton />
    </main>
  );
}
