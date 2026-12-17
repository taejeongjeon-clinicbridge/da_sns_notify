'use client';

import { useRef, useState, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { COMMA_PRICE_GUIDE, parsePriceLines, PRICE_IMPORT_MAX_ROWS } from '@/domain/price-import';
import type { PriceRow } from '@/domain/schemas/price';
import { api, ApiError } from '@/lib/client/api';

type InvalidLine = { line: number; reason: string };
type FilePreview = { rows: PriceRow[]; invalid: InvalidLine[] };
type BulkResult = {
  inserted: number;
  skipped: { index: number; reason: 'DUPLICATE' }[];
  invalid: { index: number; reason: string }[];
};
type ImportControls = {
  locked: RefObject<boolean>;
  pending: boolean;
  setPending: (pending: boolean) => void;
  onApplied: () => Promise<void>;
};

const issueClass = 'max-h-36 list-inside list-disc overflow-auto text-sm text-red-700';

function useBulkApply({ locked, pending, setPending, onApplied }: ImportControls) {
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState(false);
  const [applying, setApplying] = useState(false);

  function reset() {
    setResult(null);
    setError('');
  }

  async function run(rows?: PriceRow[]) {
    if (locked.current || rows?.length === 0) return;
    locked.current = true;
    setPending(true);
    setApplying(true);
    setError('');
    setRefreshError(false);

    try {
      if (rows) {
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
      setApplying(false);
    }
  }

  return { run, reset, pending, applying, result, error, refreshError };
}

function showPrice(row: PriceRow) {
  return `${row.name} · ${row.price.toLocaleString('ko-KR')}원 · ${row.eventMonth ?? '공통'}`;
}

function Preview({ label, rows, invalid, describeRow }: {
  label: string;
  rows: PriceRow[];
  invalid: InvalidLine[];
  describeRow: (index: number) => string;
}) {
  return (
    <div aria-label={label} className="space-y-1 text-sm">
      <p>유효 {rows.length}줄 · 형식 오류 {invalid.length}줄</p>
      {rows.length > 0 && (
        <ul aria-label="유효한 줄" className="max-h-28 list-inside list-disc overflow-auto rounded-md bg-muted p-2">
          {rows.map((row, index) => (
            <li key={index}>
              {describeRow(index)} · {showPrice(row)}
              {row.keywords.length > 0 && <span> · 찾는 말 {row.keywords.join(', ')}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BulkActions({ apply, label, rows, invalid, overLimit = false, describeRow, originalLines }: {
  apply: ReturnType<typeof useBulkApply>;
  label: string;
  rows: PriceRow[];
  invalid: InvalidLine[];
  overLimit?: boolean;
  describeRow: (index: number) => string;
  originalLines?: number[];
}) {
  const { result, pending, applying, error, refreshError, run } = apply;
  const skipped = result?.skipped ?? [];
  const saveErrors = result?.invalid ?? [];
  const errors = [
    ...invalid.map(({ line, reason }) => ({ key: `input-${line}`, line, text: `${line}줄 · ${reason}` })),
    ...saveErrors.map(({ index, reason }) => ({
      key: `save-${index}`, line: originalLines?.[index] ?? Infinity, text: `${describeRow(index)} · ${reason}`,
    })),
  ];
  if (originalLines) errors.sort((left, right) => left.line - right.line);

  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={pending || rows.length === 0 || overLimit}
        onClick={() => void run(rows)}>{label}</Button>
      {applying && <p role="status" className="text-sm text-muted-foreground">처리 중…</p>}
      {result && <p role="status" className="text-sm">추가 {result.inserted}건 · 중복 {skipped.length}건 · 오류 {errors.length}건</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {refreshError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-red-700">가격표 목록을 다시 불러오지 못했습니다.</p>
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void run()}>목록 다시 읽기</Button>
        </div>
      )}
      {skipped.length > 0 && (
        <ul aria-label="중복으로 건너뛴 줄" className="list-inside list-disc text-sm text-muted-foreground">
          {skipped.map(({ index }) => (
            <li key={index}>{describeRow(index)} · 같은 시술명과 적용 월의 가격이 이미 있습니다.</li>
          ))}
        </ul>
      )}
      {errors.length > 0 && (
        <ul aria-label="오류 줄" className={issueClass}>
          {errors.map(({ key, text }) => <li key={key}>{text}</li>)}
        </ul>
      )}
    </>
  );
}

function PasteImport({ exampleMonth, controls }: { exampleMonth: string; controls: ImportControls }) {
  const [text, setText] = useState('');
  const apply = useBulkApply(controls);
  const { rows, lines, invalid } = parsePriceLines(text);
  const overLimit = rows.length + invalid.length > PRICE_IMPORT_MAX_ROWS;
  const describeRow = (index: number) => `${lines[index]}줄`;

  return (
    <details className="mt-3 border-t pt-3">
      <summary className="cursor-pointer text-sm font-medium">여러 줄 한 번에 넣기 (엑셀에서 복사해 붙여넣기)</summary>
      <div className="mt-2 space-y-2">
        <textarea aria-label="시술 여러 줄 붙여넣기" aria-describedby="price-import-guide" rows={4} value={text}
          disabled={controls.pending} className="w-full rounded-md border border-input bg-background p-2 text-sm"
          placeholder={`시술명, 가격, 찾는 말, 적용 월(비우면 공통)\n아쿠아필 바디, 120000, body peel\n피코토닝 1회, 110000, , ${exampleMonth}`}
          onChange={(event) => {
            setText(event.target.value);
            apply.reset();
          }} />
        <p id="price-import-guide" className="break-keep text-sm text-muted-foreground">
          한 줄에 한 시술씩 최대 {PRICE_IMPORT_MAX_ROWS}개를 넣을 수 있습니다. 엑셀에서 복사하면 탭으로, 직접 쓰면 쉼표로 나눕니다.
          {' '}{COMMA_PRICE_GUIDE} 적용 월을 비우면 공통 가격으로 저장합니다. 시술명과 적용 월이 같은 행은 건너뜁니다.
        </p>

        {overLimit && <p role="alert" className="text-sm text-red-700">붙여넣은 내용을 500줄 이하로 나누어 주세요.</p>}
        {(rows.length > 0 || invalid.length > 0) && (
          <Preview label="붙여넣기 미리보기" rows={rows} invalid={invalid} describeRow={describeRow} />
        )}
        <BulkActions apply={apply} label="가격표에 반영" rows={rows} invalid={invalid}
          overLimit={overLimit} describeRow={describeRow} originalLines={lines} />
      </div>
    </details>
  );
}

function FileImport({ controls }: { controls: ImportControls }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const readId = useRef(0);
  const apply = useBulkApply(controls);
  const rows = preview?.rows ?? [];
  const describeRow = (index: number) => `미리보기 ${index + 1}행`;
  const describeSavedRow = (index: number) => {
    const row = rows[index];
    return row ? `${describeRow(index)} · ${row.name} · ${row.eventMonth ?? '공통'}` : describeRow(index);
  };

  async function read(nextFile: File | null) {
    if (controls.locked.current) return;
    const id = ++readId.current;
    setPreview(null);
    setReadError('');
    setReading(nextFile !== null);
    apply.reset();
    if (!nextFile) return;

    const data = new FormData();
    data.append('file', nextFile);

    try {
      const response = await api.send<FilePreview>('POST', '/api/price-items/parse-file', data);
      if (id === readId.current) setPreview(response);
    } catch (err) {
      if (id === readId.current) {
        setReadError(err instanceof ApiError
          ? err.fields.file || err.message
          : '파일을 읽지 못했습니다. 잠시 뒤 다시 시도하세요.');
      }
    } finally {
      if (id === readId.current) setReading(false);
    }
  }

  return (
    <details className="mt-3 border-t pt-3">
      <summary className="cursor-pointer text-sm font-medium">엑셀·CSV 파일 올리기</summary>
      <div className="mt-2 space-y-2">
        <p id="price-file-guide" className="break-keep text-sm text-muted-foreground">
          시술명, 가격, 찾는 말, 적용 월 순서로 최대 {PRICE_IMPORT_MAX_ROWS}행을 넣을 수 있습니다.
          엑셀(.xlsx)은 첫 시트를 읽습니다. 적용 월을 비우면 공통 가격으로 저장합니다.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept=".xlsx,.csv" aria-label="가격표 파일" aria-describedby="price-file-guide"
            disabled={controls.pending} className="max-w-full text-sm"
            onChange={(event) => {
              const nextFile = event.currentTarget.files?.[0] ?? null;
              setFile(nextFile);
              void read(nextFile);
            }} />
          <Button type="button" size="sm" variant="outline" disabled={!file || reading || controls.pending}
            onClick={() => void read(file)}>파일 다시 읽기</Button>
        </div>
        {reading && <p role="status" className="text-sm text-muted-foreground">파일을 읽는 중…</p>}
        {readError && <p role="alert" className="text-sm text-red-700">{readError}</p>}
        {preview && <Preview label="파일 미리보기" rows={rows} invalid={preview.invalid} describeRow={describeRow} />}
        <BulkActions apply={apply} label="파일 내용 반영" rows={rows} invalid={preview?.invalid ?? []}
          describeRow={describeSavedRow} />
      </div>
    </details>
  );
}

export function PriceImport({ exampleMonth, onApplied }: { exampleMonth: string; onApplied: () => Promise<void> }) {
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const controls = { locked, pending, setPending, onApplied };

  return (
    <>
      <PasteImport exampleMonth={exampleMonth} controls={controls} />
      <FileImport controls={controls} />
    </>
  );
}
