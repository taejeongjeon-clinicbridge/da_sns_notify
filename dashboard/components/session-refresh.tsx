'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { goToLogin, postNoContent, refreshOnce } from '@/lib/client/session';

let lastLocalAttempt = 0;

async function startLocalSession(email: string) {
  if (window.location.hostname !== '127.0.0.1' || Date.now() - lastLocalAttempt < 10000) return false;
  lastLocalAttempt = Date.now();
  return postNoContent('/api/dev/login', { email, role: 'admin' });
}

/** 로그인이 만료된 화면 대신 그린다. 갱신되면 화면을 다시 그리고, 아니면 로그인 화면으로 보낸다. */
export function SessionRefresh({ localEmail }: { localEmail?: string }) {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    void refreshOnce().then(async (refreshed) => {
      if (!active) return;
      const ready = refreshed || (localEmail && await startLocalSession(localEmail));
      if (!active) return;
      if (ready) {
        router.refresh();
      } else {
        goToLogin();
      }
    });
    return () => {
      active = false;
    };
  }, [router, localEmail]);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <p role="status" className="text-sm text-muted-foreground">
        로그인 확인 중…
      </p>
    </main>
  );
}
