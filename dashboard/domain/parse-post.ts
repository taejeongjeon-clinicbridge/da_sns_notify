import { z } from 'zod';
import { addDays, kstWallToInstant } from './kst';
import { instantSchema } from './schemas/date';
import { ANSWERS, cleanText, GENDERS, LIMITS, type Item, type REFERRALS, type ReservationFields } from './schemas/reservation';

export const RAW_KEYS = [
  'name', 'nationality', 'birthDate', 'phone', 'gender', 'consultRequired', 'interpreterRequired',
  'concerns', 'preferred1', 'preferred2', 'preferred3', 'referral',
] as const;

export const KOREAN_KEYS = ['nameKo', 'nationalityKo', 'concernsKo'] as const;

export type RawKey = (typeof RAW_KEYS)[number];
export const CLINIC_KEYS = ['visitKind', 'budget', 'treatmentHistory', 'companion'] as const;
export type RawForm = Partial<Record<typeof CLINIC_KEYS[number], string | null>> & Record<RawKey, string | null> & { layout: 'form' | 'free' | 'several' };

export type PersonResult = ParsedForm & { itemsDraft: Item[]; rawText?: string };
export type ParseResponse = PersonResult & { additional?: PersonResult[] };

export interface ParsedForm {
  fields: ReservationFields;
  flags: Partial<Record<RawKey, string>>;
  formLike: boolean;
  freeText: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';

// 같은 구분 기호를 반복해야 시각의 숫자를 연도로 읽지 않는다.
const THREE_NUMBERS = /(?<!\d|\d[:.])(\d{1,2})\s*([-./])\s*(\d{1,2})\s*\2\s*(\d{4}|\d{2})(?!\d|\s*:)/;
const YMD = /(?<!\d)(\d{4})\s*[-./\s年년]\s*(\d{1,2})\s*[-./\s月월]\s*(\d{1,2})(?!\d|:|\s*(?:[ap]\.?m))\s*[日일]?/i;
const DAY_FIRST = new RegExp(`(?<!\\d|\\d[:.])${DAY}[\\s.\\-/]*(?:of\\s+)?${MONTH}(?:[\\s,.\\-/]*((?:19|20)\\d{2})(?!\\d|\\s*:))?`, 'i');
const MONTH_FIRST = new RegExp(`\\b${MONTH}\\s*${DAY}(?!\\d)(?:[\\s,.\\-/]*((?:19|20)\\d{2})(?!\\d|\\s*:))?`, 'i');
const TWO_NUMBERS = /(?<!\d)(\d{1,2})\s*[/.月월]\s*(\d{1,2})(?!\d|:|\s*(?:[ap]\.?m))\s*[日일]?/i;

const HALF_DAY = /(\d{1,2})(?:[:.](\d{2}))?\s*(a|p)\.?m\b\.?/i;
const HALF_DAY_FIRST = /(오전|오후|午前|午後|上午|下午)\s*(\d{1,2})(?:\s*[:시時点點]\s*(?:(\d{2})\s*[분分]?)?)?/;
const WHOLE_DAY = /(\d{1,2})\s*[:시時点點]\s*(?:(\d{2})\s*[분分]?)?/;
const TIME_FILLER =
  /\b(?:at|on|the|kst|kr|(?:korean?|seoul)(?: standard)? time|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)\b|한국\s*시간|[월화수목금토일]요일|[月火水木金土日]曜日?|(?:星期|周|週)[一二三四五六日天]|[(][월화수목금토일月火水木金土日][)]|에/giu;

type DateOrder = [year: number | null, month: number, day: number];

function readDate(text: string): { orders: DateOrder[]; remainder: string } {
  const matched = (match: RegExpExecArray, orders: DateOrder[]) => ({
    orders,
    remainder: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`,
  });
  const monthNumber = (month: string) => MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1;
  const dayFirst = DAY_FIRST.exec(text);
  if (dayFirst) {
    const [, day, month, year] = dayFirst;
    return matched(dayFirst, [[year ? Number(year) : null, monthNumber(month), Number(day)]]);
  }
  const monthFirst = MONTH_FIRST.exec(text);
  if (monthFirst) {
    const [, month, day, year] = monthFirst;
    return matched(monthFirst, [[year ? Number(year) : null, monthNumber(month), Number(day)]]);
  }
  const ymd = YMD.exec(text);
  if (ymd) return matched(ymd, [[Number(ymd[1]), Number(ymd[2]), Number(ymd[3])]]);

  const three = THREE_NUMBERS.exec(text);
  if (three) {
    const first = Number(three[1]);
    const second = Number(three[3]);
    const last = Number(three[4]);
    const orders: DateOrder[] = [[last, second, first], [last, first, second]];
    if (three[4].length === 2) orders.unshift([first, second, last]);
    return matched(three, orders);
  }
  const two = TWO_NUMBERS.exec(text);
  if (two) {
    const [, first, second] = two.map(Number);
    return matched(two, [[null, first, second], [null, second, first]]);
  }
  return { orders: [], remainder: text };
}

const isoDate = z.iso.date();
const formatDate = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const ambiguity = (dates: string[], s: string) =>
  `날짜 순서가 여러 가지로 읽힙니다 (${dates.join(' 또는 ')}). 원문: ${s}`;

export function resolveBirthDate(s: string, today: string): { date: string | null; flag: string | null } {
  const text = s.normalize('NFKC').trim()
    .replace(/^(\d{2}|\d{4})(\d{2})(\d{2})$/, '$1/$2/$3')
    .replace(/^(\d{2})\s+(\d{2})\s+(\d{2})$/, '$1/$2/$3');
  const missingSeparator = /^(\d{2})\/(\d{2})((?:19|20)\d{2})$/.test(text);
  const { orders } = readDate(missingSeparator ? text.replace(/(\d{4})$/, '/$1') : text);
  const dates = new Set<string>();
  for (const [year, month, day] of orders) {
    if (year === null) continue;
    let date = formatDate(year < 100 ? 2000 + year : year, month, day);
    if (year < 100 && date > today) date = formatDate(1900 + year, month, day);
    if (date >= '1900-01-01' && date < '2100-01-01' && date <= today && isoDate.safeParse(date).success) {
      dates.add(date);
    }
  }
  const candidates = [...dates];
  const date = candidates[0] ?? null;
  if (date === null) return { date, flag: `날짜로 읽을 수 없습니다. 원문: ${s}` };
  if (missingSeparator && candidates.length === 1) return { date, flag: `구분자가 빠진 생년월일입니다. 확인해 주세요. 원문: ${s}` };
  return { date, flag: candidates.length > 1 ? ambiguity(candidates, s) : null };
}

/** 날짜를 뺀 나머지에서 뜻이 분명한 시각 하나를 읽는다. */
function readTime(text: string): string | null {
  const rest = text.replace(/(?:GMT|UTC)\s*\+\s*0?9(?::00)?/i, ' ').replace(/\bnoon\b/i, '12:00');
  let match = HALF_DAY.exec(rest);
  let half = match?.[3]?.toLowerCase();
  let [hour, minute] = [match?.[1], match?.[2]];
  if (!match) {
    match = HALF_DAY_FIRST.exec(rest);
    if (match) [half, hour, minute] = [/전|前|上/.test(match[1]) ? 'a' : 'p', match[2], match[3]];
  }
  if (!match) {
    match = WHOLE_DAY.exec(rest);
    if (match) [hour, minute] = [match[1], match[2]];
  }
  if (!match || /[\p{L}\p{N}]/u.test(rest.replace(match[0], ' ').replace(TIME_FILLER, ' '))) return null;

  let h = Number(hour);
  if (half !== undefined) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === 'p' ? 12 : 0);
  } else if (h < 8) {
    return null;
  }
  return h > 23 || Number(minute ?? 0) > 59 ? null : `${String(h).padStart(2, '0')}:${minute ?? '00'}`;
}

export function resolvePreferred(s: string, today: string): {
  date: string | null;
  at: string | null;
  flag: string | null;
} {
  const { orders, remainder } = readDate(s.normalize('NFKC'));
  const currentYear = Number(today.slice(0, 4));
  const dates = new Set<string>();
  for (const [year, month, day] of orders) {
    const fullYear = year === null ? currentYear : year < 100 ? 2000 + year : year;
    let date = formatDate(fullYear, month, day);
    if (!isoDate.safeParse(date).success) continue;
    if (year === null && date < today) date = formatDate(fullYear + 1, month, day);
    if (date >= '2000-01-01' && date < '2099-12-31' && isoDate.safeParse(date).success) dates.add(date);
  }
  const candidates = [...dates];
  const upcoming = candidates.filter((date) => date >= today);
  const available = upcoming.length ? upcoming : candidates;
  const date = available[0];
  if (!date) return { date: null, at: null, flag: `날짜와 시각으로 읽을 수 없습니다. 원문: ${s}` };

  const time = readTime(remainder);
  const instant = time === null ? null : instantSchema.safeParse(kstWallToInstant(`${date}T${time}`).toISOString());
  const at = instant?.success ? instant.data : null;

  let flag = null;
  if (available.length > 1) flag = ambiguity(available, s);
  else if (date < today) flag = `지난 날짜입니다. 원문: ${s}`;
  else if (orders[0][0] === null && date > addDays(today, 180)) {
    flag = `올해로는 지난 날짜라 내년으로 읽었습니다. 원문: ${s}`;
  } else if (at === null) flag = '시각 확인 필요';
  return { date, at, flag };
}

export function classifyReferral(s: string): (typeof REFERRALS)[number] {
  if (!s.trim()) return 'unknown';
  if (/insta|\big\b|인스타/i.test(s)) return 'instagram';
  if (/google|구글/i.test(s)) return 'google';
  if (/friend|family|recommend|sister|mother|지인|친구|소개|가족|朋友|友達|介绍|紹介/i.test(s)) return 'friend';
  if (/tik\s*tok|틱톡/i.test(s)) return 'tiktok';
  if (/you\s*tube|유튜브/i.test(s)) return 'youtube';
  return 'other';
}

const TEXT_LIMITS: Partial<Record<RawKey, number>> = {
  name: LIMITS.name,
  nationality: LIMITS.nationality,
  phone: LIMITS.phone,
  concerns: LIMITS.concerns,
};
const ENUM_VALUES = {
  gender: GENDERS,
  consultRequired: ANSWERS,
  interpreterRequired: ANSWERS,
} as const;

function normalizedWords(s: string): string {
  return s.normalize('NFKC').toLowerCase();
}

function isWrittenIn(value: string, source: string): boolean {
  const words = normalizedWords(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.every((word) => {
    const whole = /^[a-z0-9]+$/.test(word) ? '[a-z0-9]' : '';
    const before = whole || (/^\d/.test(word) ? '\\d' : '');
    const after = whole || (/\d$/.test(word) ? '\\d' : '');
    return new RegExp(`${before && `(?<!${before})`}${word}${after && `(?!${after})`}`, 'u').test(source);
  });
}

export function postProcess(raw: unknown, text: string, today: string): ParsedForm {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Expected form object');
  const input = raw as Record<string, unknown>;
  const layout = input.layout === 'form' || input.layout === 'several' ? input.layout : 'free';
  const source = normalizedWords(text);
  const flags: ParsedForm['flags'] = {};
  const values = {} as Record<RawKey, string>;
  let found = 0;

  for (const key of RAW_KEYS) {
    const inputValue = input[key];
    const cleaned = typeof inputValue === 'string'
      ? cleanText(inputValue.trim().slice(0, TEXT_LIMITS[key] ?? LIMITS.raw)).trim()
      : '';
    const options: readonly string[] | undefined = Object.hasOwn(ENUM_VALUES, key)
      ? ENUM_VALUES[key as keyof typeof ENUM_VALUES]
      : undefined;
    const value = options ? (options.includes(cleaned) ? cleaned : 'unknown') : /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : '';
    values[key] = value;

    const optional = key === 'preferred2' || key === 'preferred3';
    const readable = options ? value !== 'unknown' : value !== '';
    if (!readable && !optional) {
      flags[key] = layout === 'form'
        ? (options ? '폼에 값이 없거나 읽을 수 없습니다' : '폼에 값이 없습니다')
        : '글에서 찾지 못했습니다';
    }
    if (!readable) continue;

    if (!optional) found++;
    if (!options && !isWrittenIn(value, source)) flags[key] = '글에 그대로 없는 값입니다. 원문과 견줘 보세요.';
  }

  const addFlag = (key: RawKey, flag: string | null) => {
    if (!flag) return;
    flags[key] = flags[key] ? `${flags[key]} ${flag}` : flag;
  };

  if (layout === 'several') {
    const warning = '두 사람 이상의 예약이 든 글입니다. 첫 사람만 읽었습니다.';
    flags.name = flags.name ? `${warning} ${flags.name}` : warning;
  } else if (layout === 'free' && !flags.name && values.name) {
    flags.name = `여권에 적힌 이름과 같은지 확인하세요. 원문: ${values.name}`;
  }

  if (input.reviewConcerns === true) flags.concerns = '누구의 시술인지 원문에서 확인해 주세요.';
  const birth = values.birthDate ? resolveBirthDate(values.birthDate, today) : null;
  addFlag('birthDate', birth?.flag ?? null);
  const preferred = (key: 'preferred1' | 'preferred2' | 'preferred3') => {
    const rawValue = values[key];
    if (!rawValue) return { date: null, at: null, raw: rawValue };
    const { date, at, flag } = resolvePreferred(rawValue, today);
    addFlag(key, flag);
    return { date, at, raw: rawValue };
  };

  // 번역은 원문 대조와 예약폼 판정에서 제외하고, 대응하는 원문이 있을 때만 사용한다.
  function korean(key: typeof KOREAN_KEYS[number], original: string, limit: number) {
    const translated = input[key];
    if (!original || typeof translated !== 'string') return '';
    const value = cleanText(translated.trim());
    return value.length <= limit && /[가-힣]/.test(value) ? value : '';
  }
  const nameKo = korean('nameKo', values.name, LIMITS.name).replace(/[\r\n]+/g, ' ');
  const concernsKo = korean('concernsKo', values.concerns, LIMITS.concerns);
  const nationality = /^(singapore(an)?|sgp?|싱가포르|싱가폴)$/i.test(values.nationality)
    ? '싱가폴'
    : korean('nationalityKo', values.nationality, LIMITS.nationality).replace(/[\r\n]+/g, ' ') || values.nationality;

  const clinic: Partial<ReservationFields> = {};
  for (const key of CLINIC_KEYS) {
    const rawField = input[key];
    if (typeof rawField !== 'string') continue;
    const value = cleanText(rawField.trim()).slice(0, key === 'budget' ? 200 : key === 'visitKind' ? 100 : LIMITS.raw);
    if (value && isWrittenIn(value, source)) clinic[key] = value;
  }

  return {
    fields: {
      ...clinic,
      name: values.name,
      ...(nameKo && { nameKo }),
      ...(concernsKo && { concernsKo }),
      nationality,
      birthDate: birth?.date ?? null,
      phone: values.phone,
      gender: values.gender as ReservationFields['gender'],
      consultRequired: values.consultRequired as ReservationFields['consultRequired'],
      interpreterRequired: values.interpreterRequired as ReservationFields['interpreterRequired'],
      concerns: values.concerns,
      preferred: [preferred('preferred1'), preferred('preferred2'), preferred('preferred3')],
      referral: { category: classifyReferral(values.referral), raw: values.referral },
    },
    flags,
    formLike: found >= 3,
    freeText: layout === 'free',
  };
}
