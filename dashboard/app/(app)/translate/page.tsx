'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/client/api';
import { languages, type Translation } from '@/domain/schemas/translate';

export default function TranslatePage() {
  const [text, setText] = useState('');
  const [targetLang, setTarget] = useState('KO');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  async function submit() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setResult('');
    setError('');
    try {
      const reply = await api.send<Translation>('POST', '/api/translate', { text, targetLang, purpose: 'bubble' });
      if (reply.ok) setResult(reply.text);
      else if (reply.code === 'QUOTA') setError('이번 달 DeepL 번역 한도를 모두 사용했습니다.');
      else if (reply.code === 'BAD_KEY') setError('관리자에게 DeepL 키 확인을 요청해 주세요.');
      else setError('번역에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } catch {
      setError('번역 서버에 연결하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="text-xl font-semibold">메시지 번역</h1>
      <p className="text-sm text-muted-foreground">입력한 문장을 DeepL Free로 보냅니다. 이름, 연락처, 진료 정보는 지우고 번역하세요.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="grid gap-3 rounded-xl border bg-card p-4 text-sm font-medium">
          <span className="flex h-10 items-center justify-between">원문 · 언어 자동 감지
            <span className="font-normal tabular-nums text-muted-foreground">{text.length} / 5,000</span>
          </span>
          <textarea className="min-h-64 resize-y rounded-md border bg-background p-3 font-normal"
            placeholder="번역할 문장을 입력하세요" maxLength={5000} value={text} disabled={busy}
            onChange={e => { setText(e.target.value); setResult(''); setError(''); }} />
        </label>
        <div className="grid gap-3 rounded-xl border bg-card p-4 text-sm">
          <select aria-label="번역할 언어" disabled={busy} value={targetLang}
            className="h-10 w-fit rounded-md border bg-background px-3 font-medium"
            onChange={e => { setTarget(e.target.value); setResult(''); setError(''); }}>
            {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <div role="status" className="min-h-64 whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3">
            {busy ? '번역 중…' : result || error || '번역 결과가 여기에 표시됩니다.'}
          </div>
        </div>
      </div>
      <Button disabled={busy || !text.trim()} onClick={submit}>번역하기</Button>
    </div>
  );
}
