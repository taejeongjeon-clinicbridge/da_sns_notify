'use client';

import { Button } from '@/components/ui/button';

export function LogoutButton() {
  async function logout() {
    // 실패해도 로그인 화면으로 간다.
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.location.assign('/login');
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={logout}>
      로그아웃
    </Button>
  );
}
