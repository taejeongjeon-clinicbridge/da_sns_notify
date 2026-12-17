'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { COMMA_PRICE_GUIDE, parsePriceLines, PRICE_IMPORT_MAX_ROWS } from '@/domain/price-import';
import { api, ApiError } from '@/lib/client/api';

type InvalidLine = { line: number; reason: string };
type BulkResult = {
  inserted: number;
  skipped: { index: number; reason: 'DUPLICATE' }[];
  invalid: { index: number; reason: string }[];
};

export function PriceImport({ exampleMonth, onApplied }: { exampleMonth: string; onApplied: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const { rows, lines, invalid } = parsePriceLines(text);
  const overLimit = rows.length + invalid.length > PRICE_IMPORT_MAX_ROWS;

  const skipped: InvalidLine[] = (result?.skipped ?? []).map(({ index }) => ({
    line: lines[index], reason: '같은 시술명과 적용 월의 가격이 이미 있습니다.',
  }));
  const errors = [...invalid, ...(result?.invalid ?? []).map(({ index, reason }) => ({
    line: lines[index], reason,
  }))].sort((left, right) => left.line - right.line);

  async function run(refreshOnly: boolean) {
    if (locked.current || (!refreshOnly && (rows.length === 0 || overLimit))) return;
    locked.current = true;
    setPending(true);
    setError('');
    setRefreshError(false);

    try {
      if (!refreshOnly) {
        const response = await api.send<BulkResult>('POST', '/api/price-items/bulk', { rows });
        setResult(response);
      }
      try {
        await onApplied();
      } catch {
        setRefreshError(true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '가격표에 반영하지 못했습니다. 잠시 뒤 다시 시도하세요.');
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <details className="mt-3 border-t pt-3">
      <summary className="cursor-pointer text-sm font-medium">여러 줄 한 번에 넣기 (엑셀에서 복사해 붙여넣기)</summary>
      <div className="mt-2 space-y-2">
        <textarea aria-label="시술 여러 줄 붙여넣기" aria-describedby="price-import-guide" rows={4} value={text}
          disabled={pending} className="w-full rounded-md border border-input bg-background p-2 text-sm"
          placeholder={`시술명, 가격, 찾는 말, 적용 월(비우면 공통)\n아쿠아필 바디, 120000, body peel\n피코토닝 1회, 110000, , ${exampleMonth}`}
          onChange={(event) => {
            setText(event.target.value);
            setResult(null);
            setError('');
          }} />
        <p id="price-import-guide" className="break-keep text-sm text-muted-foreground">
          한 줄에 한 시술씩 최대 {PRICE_IMPORT_MAX_ROWS}개를 넣을 수 있습니다. 엑셀에서 복사하면 탭으로, 직접 쓰면 쉼표로 나눕니다.
          {' '}{COMMA_PRICE_GUIDE} 적용 월을 비우면 공통 가격으로 저장합니다. 시술명과 적용 월이 같은 행은 건너뜁니다.
        </p>

        {overLimit && <p role="alert" className="text-sm text-red-700">붙여넣은 내용을 500줄 이하로 나누어 주세요.</p>}
        {(rows.length > 0 || invalid.length > 0) && (
          <div aria-label="붙여넣기 미리보기" className="space-y-1 text-sm">
            <p>유효 {rows.length}줄 · 형식 오류 {invalid.length}줄</p>
            {rows.length > 0 && (
              <ul aria-label="유효한 줄" className="max-h-28 list-inside list-disc overflow-auto rounded-md bg-muted p-2">
                {rows.map((row, index) => (
                  <li key={lines[index]}>{lines[index]}줄 · {row.name} · {row.price.toLocaleString('ko-KR')}원 · {row.eventMonth ?? '공통'}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <Button type="button" size="sm" variant="outline" disabled={pending || rows.length === 0 || overLimit}
          onClick={() => void run(false)}>가격표에 반영</Button>
        {pending && <p role="status" className="text-sm text-muted-foreground">처리 중…</p>}
        {result && <p role="status" className="text-sm">추가 {result.inserted}건 · 중복 {skipped.length}건 · 오류 {errors.length}건</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {refreshError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-red-700">가격표 목록을 다시 불러오지 못했습니다.</p>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void run(true)}>목록 다시 읽기</Button>
          </div>
        )}
        {skipped.length > 0 && (
          <ul aria-label="중복으로 건너뛴 줄" className="list-inside list-disc text-sm text-muted-foreground">
            {skipped.map(({ line, reason }) => <li key={line}>{line}줄 · {reason}</li>)}
          </ul>
        )}
        {errors.length > 0 && (
          <ul aria-label="오류 줄" className="max-h-36 list-inside list-disc overflow-auto text-sm text-red-700">
            {errors.map(({ line, reason }) => <li key={line}>{line}줄 · {reason}</li>)}
          </ul>
        )}
      </div>
    </details>
  );
}
