'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { postNoContent } from '@/lib/client/session';

export function LogoutButton() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    // 쿠키는 서버만 지울 수 있다. 실패했는데 로그인 화면으로 보내면 로그인된 채 남은 것을 알 수 없다.
    if (await postNoContent('/api/auth/logout')) {
      window.location.assign('/login');
      return;
    }
    setPending(false);
    setFailed(true);
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
      {failed && (
        <p role="alert" className="break-keep text-sm text-red-700">
          로그아웃하지 못했습니다. 다시 시도하세요.
        </p>
      )}
      {/* disabled 로 바꾸면 누른 단추에서 focus 가 사라진다. 두 번 눌리는 것은 logout 이 막는다. */}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={logout}
        aria-disabled={pending}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        로그아웃
      </Button>
    </div>
  );
}
