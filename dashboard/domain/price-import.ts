import { priceRowSchema, type PriceRow } from './schemas/price';

type PriceKey = Pick<PriceRow, 'name' | 'eventMonth'>;

export const PRICE_IMPORT_MAX_ROWS = 500;
export const COMMA_PRICE_GUIDE = '쉼표로 구분할 때 가격은 천 단위 쉼표 없이 적으세요.';

const MONTH_LIKE = /^\d{4}\s*[-/.년]/;

function parseCells(line: string): PriceRow | string {
  const tabSeparated = line.includes('\t');
  const cells = line.split(tabSeparated ? '\t' : ',').map((cell) => cell.trim());
  const [name, amount = '', ...details] = cells;

  if (tabSeparated && cells.length > 4) return '탭으로 구분할 때는 네 칸까지 적으세요.';
  const integer = tabSeparated && /^\d{1,3}(?:,\d{3})+$/.test(amount)
    ? amount.replaceAll(',', '')
    : amount;
  if (!/^\d+$/.test(integer)) return '가격은 0 이상인 정수로 적으세요.';
  if (!tabSeparated && /^[1-9]\d{0,2}$/.test(amount) && /^\d{3}$/.test(details[0] ?? '')) {
    return COMMA_PRICE_GUIDE;
  }

  let month: string | undefined;
  let keywords: string[];
  if (tabSeparated) {
    const [aliases = '', eventMonth] = details;
    keywords = aliases.split(',');
    month = eventMonth;
  } else {
    const last = details.at(-1);
    if (last && MONTH_LIKE.test(last)) month = details.pop();
    keywords = details;
  }

  const result = priceRowSchema.safeParse({
    name,
    price: Number(integer),
    keywords,
    eventMonth: month || null,
  });
  if (result.success) return result.data;

  return priceRowErrorReason(result.error.issues[0]?.path[0]);
}

export function priceRowErrorReason(field: PropertyKey | undefined): string {
  switch (field) {
    case 'name': return '시술명은 1~200자로 적으세요.';
    case 'price': return '가격은 0원부터 10억 원까지 적으세요.';
    case 'keywords': return '찾는 말은 200자씩 최대 50개까지 적으세요.';
    case 'eventMonth': return '적용 월은 2000-01부터 2099-12 사이의 YYYY-MM 형식으로 적으세요.';
    default: return '시술명, 가격, 찾는 말, 적용 월을 확인하세요.';
  }
}

export function parsePriceLines(text: string): {
  rows: PriceRow[];
  lines: number[];
  invalid: { line: number; reason: string }[];
} {
  const rows: PriceRow[] = [];
  const lines: number[] = [];
  const invalid: { line: number; reason: string }[] = [];
  let inputCount = 0;

  text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).forEach((input, index) => {
    if (!input.trim()) return;
    const line = index + 1;
    inputCount += 1;
    const result = inputCount > PRICE_IMPORT_MAX_ROWS
      ? '한 번에 최대 500행까지 붙여넣을 수 있습니다.'
      : parseCells(input);

    if (typeof result === 'string') {
      invalid.push({ line, reason: result });
      return;
    }
    rows.push(result);
    lines.push(line);
  });

  return { rows, lines, invalid };
}

export function priceKeyOf({ name, eventMonth }: PriceKey): string {
  return JSON.stringify([name, eventMonth]);
}

export function dedupeAgainst(rows: readonly PriceRow[], existing: readonly PriceKey[]): {
  fresh: PriceRow[];
  skipped: { index: number; reason: 'DUPLICATE' }[];
} {
  const seen = new Set(existing.map(priceKeyOf));
  const fresh: PriceRow[] = [];
  const skipped: { index: number; reason: 'DUPLICATE' }[] = [];

  rows.forEach((row, index) => {
    const key = priceKeyOf(row);
    if (seen.has(key)) {
      skipped.push({ index, reason: 'DUPLICATE' });
      return;
    }
    seen.add(key);
    fresh.push(row);
  });

  return { fresh, skipped };
}
