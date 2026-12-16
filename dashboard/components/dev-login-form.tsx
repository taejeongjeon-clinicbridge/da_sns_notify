'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { postNoContent } from '@/lib/client/session';

const FIELD_CLASS =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

interface DevLoginFormProps {
  /** 서버가 safeNextPath 로 거른 경로. */
  next: string;
  defaultEmail: string;
}

export function DevLoginForm({ next, defaultEmail }: DevLoginFormProps) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setFailed(false);
    const ok = await postNoContent('/api/dev/login', { email: form.get('email'), role: form.get('role') });
    if (ok) {
      window.location.assign(next);
      return;
    }
    setPending(false);
    setFailed(true);
  }

  return (
    <form onSubmit={login} className="space-y-4">
      <label className="block space-y-1.5 text-sm">
        <span>이메일</span>
        <input name="email" type="email" required defaultValue={defaultEmail} className={FIELD_CLASS} />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span>권한</span>
        <select name="role" defaultValue="counselor" className={FIELD_CLASS}>
          <option value="counselor">상담사</option>
          <option value="admin">관리자</option>
        </select>
      </label>
      {failed && (
        <p role="alert" className="text-sm text-red-700">
          로그인하지 못했습니다.
        </p>
      )}
      {/* disabled 로 바꾸면 누른 단추에서 focus 가 사라진다. 이중 제출은 login 이 막는다. */}
      <Button
        type="submit"
        aria-disabled={pending}
        className="w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        로그인
      </Button>
    </form>
  );
}
