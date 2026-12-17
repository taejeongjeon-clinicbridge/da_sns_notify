'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';

export function TemporaryAccessForm({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const password = new FormData(event.currentTarget).get('password');
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/temporary', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }), redirect: 'error',
      });
      if (response.status === 204) {
        window.location.replace(next);
        return;
      }
      setError(response.status === 429 ? '요청이 많습니다. 1분 뒤에 다시 시도해 주세요.'
        : response.status === 401 ? '비밀번호가 맞지 않습니다.' : '접속하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } catch {
      setError('서버에 연결할 수 없습니다. 네트워크를 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="grid gap-2 text-sm font-medium">임시 비밀번호
        <input type="password" name="password" autoComplete="current-password" required maxLength={512}
          className="h-11 rounded-md border bg-background px-3 focus-visible:ring-2 focus-visible:ring-ring" />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? '확인 중…' : '대시보드 열기'}</Button>
    </form>
  );
}
