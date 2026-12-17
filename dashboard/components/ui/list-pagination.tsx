import { Button } from './button';

export function ListPagination({ label, page, pageSize, rowCount, total, sortLabel, pending = false, onPage }: {
  label: string;
  page: number;
  pageSize: number;
  rowCount: number;
  total: number;
  sortLabel?: string;
  pending?: boolean;
  onPage: (page: number) => void;
}) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  const buttons = [...new Set([1, page - 1, page, page + 1, last])].filter((number) => number >= 1 && number <= last);
  const offset = (page - 1) * pageSize;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
      <p aria-live="polite" className="text-xs tabular-nums text-muted-foreground">
        <b className="text-foreground">{total ? `${offset + 1}–${offset + rowCount}` : '0'}</b> / 전체 {total}건{sortLabel && ` · ${sortLabel}`}
      </p>
      <nav aria-label={`${label} 쪽 이동`} className="flex flex-wrap items-center gap-1">
        <Button size="sm" type="button" variant="outline" disabled={pending || page === 1} onClick={() => onPage(page - 1)}>이전</Button>
        {buttons.map((number, index) => (
          <span key={number} className="inline-flex items-center gap-1">
            {index > 0 && number > buttons[index - 1] + 1 && <span aria-hidden="true">…</span>}
            <Button size="sm" type="button" variant={page === number ? 'default' : 'outline'}
              aria-label={`${number}쪽`} aria-current={page === number ? 'page' : undefined}
              disabled={pending} onClick={() => onPage(number)}>{number}</Button>
          </span>
        ))}
        <Button size="sm" type="button" variant="outline" disabled={pending || page === last} onClick={() => onPage(page + 1)}>다음</Button>
      </nav>
    </div>
  );
}
