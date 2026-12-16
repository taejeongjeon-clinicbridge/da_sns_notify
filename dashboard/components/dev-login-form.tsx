'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';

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
    const form = new FormData(event.currentTarget);
    setPending(true);
    setFailed(false);
    const ok = await requestDevLogin({ email: form.get('email'), role: form.get('role') });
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
      <Button type="submit" disabled={pending} className="w-full">
        로그인
      </Button>
    </form>
  );
}

async function requestDevLogin(body: Record<string, FormDataEntryValue | null>): Promise<boolean> {
  try {
    const res = await fetch('/api/dev/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.status === 204;
  } catch {
    return false;
  }
}
