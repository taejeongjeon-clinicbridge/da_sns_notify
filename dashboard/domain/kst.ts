// KST 날짜 함수(구조 문서 1.4, 6장 kst.ts). KST 는 UTC+9 고정이고 서머타임이 없다.
// 프로세스 시간대에 기대지 않도록 Intl 과 현지 시각 getter 를 쓰지 않는다.
// 순간에는 9시간을 더한 뒤 UTC getter 만 쓰고, 날짜 글자는 UTC 자정으로 셈한다.

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const KST_OFFSET_MS = 9 * 60 * MINUTE_MS;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WALL_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type Ymd = { y: number; m: number; d: number };

function instantMs(i: Date): number {
  const t = i.getTime();
  if (Number.isNaN(t)) throw new RangeError('Invalid Date');
  return t;
}

// 날짜 글자를 읽고, 실제로 있는 날짜인지 UTC getter 로 되읽어 확인한다.
// Date.UTC 는 0–99년을 19xx년으로 바꾸므로 setUTCFullYear 로 만든다(0000–9999년을 그대로 읽는다).
function parseDate(date: string): Ymd & { utcMs: number } {
  const match = DATE_RE.exec(date);
  if (!match) throw new RangeError('Invalid date');
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const utcMs = new Date(0).setUTCFullYear(y, m - 1, d);
  const back = new Date(utcMs);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) {
    throw new RangeError('Invalid date');
  }
  return { y, m, d, utcMs };
}

// UTC 자정 기준 밀리초를 'YYYY-MM-DD' 로 낸다. 결과가 0000–9999년을 벗어나면
// 다른 함수가 다시 읽을 수 없는 글자가 되므로 RangeError 를 던진다.
function formatUtcDate(ms: number): string {
  const t = new Date(ms);
  const y = t.getUTCFullYear();
  if (!(y >= 0 && y <= 9999)) throw new RangeError('Date out of range');
  const mm = String(t.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(t.getUTCDate()).padStart(2, '0');
  return `${String(y).padStart(4, '0')}-${mm}-${dd}`;
}

export function kstDateOf(i: Date): string {
  return formatUtcDate(instantMs(i) + KST_OFFSET_MS);
}

export function kstStartOf(date: string): Date {
  return new Date(parseDate(date).utcMs - KST_OFFSET_MS);
}

export function kstWallToInstant(wall: string): Date {
  const match = WALL_RE.exec(wall);
  if (!match) throw new RangeError('Invalid wall time');
  const { utcMs } = parseDate(match[1]);
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  if (hour > 23 || minute > 59) throw new RangeError('Invalid wall time');
  return new Date(utcMs + (hour * 60 + minute) * MINUTE_MS - KST_OFFSET_MS);
}

export function addDays(date: string, n: number): string {
  if (!Number.isInteger(n)) throw new RangeError('Day count must be an integer');
  return formatUtcDate(parseDate(date).utcMs + n * DAY_MS);
}

export function kstHourOf(i: Date): number {
  const hour = new Date(instantMs(i) + KST_OFFSET_MS).getUTCHours();
  if (Number.isNaN(hour)) throw new RangeError('Date out of range');
  return hour;
}

// kstWeekdayOf 의 값(0 = 월요일)으로 찾는 요일 글자.
export const KST_WEEKDAY_LABELS = ['월', '화', '수', '목', '금', '토', '일'] as const;

/** 0 = 월요일, 6 = 일요일. */
export function kstWeekdayOf(date: string): Weekday {
  const day = new Date(parseDate(date).utcMs).getUTCDay();
  return ((day + 6) % 7) as Weekday;
}

export function ageOn(birth: string, today: string): number {
  const b = parseDate(birth);
  const t = parseDate(today);
  if (b.utcMs > t.utcMs) throw new RangeError('Birth date is after today');
  const beforeBirthday = t.m < b.m || (t.m === b.m && t.d < b.d);
  return t.y - b.y - (beforeBirthday ? 1 : 0);
}
