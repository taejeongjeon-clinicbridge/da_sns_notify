'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const REFRESH_AT_KEY = 'mbx_refresh_at';
const RETRY_BLOCK_MS = 10_000;

/** 이 탭에서 진행 중인 갱신. 성공하면 true. 끝나면 비운다. */
let inflight: Promise<boolean> | null = null;

/**
 * 진행 중인 갱신이 있으면 거기에 붙고, 없을 때만 시각을 보고 새로 시작한다.
 * 이 순서를 바꾸면 Strict Mode 의 두 번째 effect 가 방금 적은 시각을 보고 갱신 중에 로그인 화면으로 보낸다.
 */
function refreshOnce(): Promise<boolean> {
  if (inflight) return inflight;

  const last = Number(sessionStorage.getItem(REFRESH_AT_KEY));
  if (Date.now() - last < RETRY_BLOCK_MS) return Promise.resolve(false);

  sessionStorage.setItem(REFRESH_AT_KEY, String(Date.now()));
  inflight = fetch('/api/auth/refresh', { method: 'POST' })
    .then(
      (res) => res.status === 204,
      () => false,
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** 로그인이 만료된 화면 대신 그린다. 갱신되면 화면을 다시 그리고, 아니면 로그인 화면으로 보낸다. */
export function SessionRefresh() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    void refreshOnce().then((refreshed) => {
      if (!active) return;
      if (refreshed) {
        router.refresh();
      } else {
        window.location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <p role="status" className="text-sm text-muted-foreground">
        로그인 확인 중…
      </p>
    </main>
  );
}
