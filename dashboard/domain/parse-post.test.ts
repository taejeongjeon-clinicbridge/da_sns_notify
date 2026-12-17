import { describe, expect, it } from 'vitest';
import { FORMS, FORMS_TODAY } from '../test/fixtures/forms';
import { classifyReferral, postProcess, resolveBirthDate, resolvePreferred } from './parse-post';
import { fieldsSchema } from './schemas/reservation';

const several = (...dates: string[]) => `날짜 순서가 여러 가지로 읽힙니다 (${dates.join(' 또는 ')})`;

describe('생년월일', () => {
  it.each<[string, string | null, string | null]>([
    ['95/03/14', '1995-03-14', null],
    ['1995-03-14', '1995-03-14', null],
    ['14.03.1995', '1995-03-14', null],
    ['14 March 1995', '1995-03-14', null],
    ['Mar 14th, 1995', '1995-03-14', null],
    ['1995년 3월 14일', '1995-03-14', null],
    ['950314', '1995-03-14', null],
    ['19950314', '1995-03-14', null],
    ['05/05/98', '1998-05-05', null],
    ['95 03 14', '1995-03-14', null],
    // 두 자리 연도는 오늘(2026-12-16)을 넘지 않는 쪽이다.
    ['26/12/16', '2026-12-16', several('2026-12-16', '2016-12-26')],
    ['26/12/17', '1926-12-17', several('1926-12-17', '2017-12-26')],
    ['05/06/98', '1998-06-05', several('1998-06-05', '1998-05-06')],
    ['01/02/03', '2001-02-03', several('2001-02-03', '2003-02-01', '2003-01-02')],
    ['03/04/1990', '1990-04-03', several('1990-04-03', '1990-03-04')],
    ['1995-02-30', null, '날짜로 읽을 수 없습니다'],
    ['2095-03-14', null, '날짜로 읽을 수 없습니다'],
    ['14 March', null, '날짜로 읽을 수 없습니다'],
    ['thirty', null, '날짜로 읽을 수 없습니다'],
  ])('%# 생년월일을 읽고 표시한다 (%s)', (input, date, flag) => {
    expect(resolveBirthDate(input, FORMS_TODAY)).toEqual({
      date,
      flag: flag === null ? null : `${flag}. 원문: ${input}`,
    });
  });
});

describe('희망 일시', () => {
  it.each<[string, string | null]>([
    ['12/16 2pm', '2026-12-16T05:00:00.000Z'],
    ['12/15 2pm', '2027-12-15T05:00:00.000Z'],
    ['1/2', '2027-01-02'],
    ['Jan 31 at 10 am', '2027-01-31T01:00:00.000Z'],
    ['20th of December, 2:30 p.m. (KST, GMT+9)', '2026-12-20T05:30:00.000Z'],
    ['2026-12-20 14:00', '2026-12-20T05:00:00.000Z'],
    ['12/20/26 12 pm', '2026-12-20T03:00:00.000Z'],
    ['12/20 12am', '2026-12-19T15:00:00.000Z'],
    ['Dec 20 noon', '2026-12-20T03:00:00.000Z'],
    ['12월 20일 오후 3시', '2026-12-20T06:00:00.000Z'],
    ['12月20日 15時', '2026-12-20T06:00:00.000Z'],
    // 시각이 확실하지 않으면 날짜만
    ['Dec 20', '2026-12-20'],
    ['Dec 20 morning', '2026-12-20'],
    ['Dec 20 2-4pm', '2026-12-20'],
    ['Dec 20 2pm or 4pm', '2026-12-20'],
    ['Dec 20 at 3:00', '2026-12-20'],
    ['Dec 20 25:00', '2026-12-20'],
    ['Dec 20 3pm GMT+8', '2026-12-20'],
    // 날짜가 없으면 아무것도
    ['anytime after 3.30pm', null],
    ['next Friday 3pm', null],
    ['Feb 29 3pm', null],
    ['', null],
  ])('%# 희망 날짜와 시각을 읽는다 (%s)', (input, expected) => {
    const { date, at } = resolvePreferred(input, FORMS_TODAY);
    expect(at ?? date).toBe(expected);
  });
});

it('42. 희망 일시의 확인 표시를 우선순위에 따라 고른다', () => {
  const yearRollover = '올해로는 지난 날짜라 내년으로 읽었습니다';
  const unreadable = '날짜와 시각으로 읽을 수 없습니다';
  const cases = [
    ['12/24 2pm', null],
    ['1/2 2pm', several('2027-01-02', '2027-02-01')],
    ['01/02/27 2pm', several('2027-02-01', '2027-01-02')],
    ['2025-12-20 2pm', '지난 날짜입니다'],
    ['next week', unreadable],
    ['9999/12/20 2pm', unreadable],
    ['12/15 2pm', yearRollover],
    ['6/15 2pm', yearRollover],
    ['6/14 2pm', null],
    ['2027-12-20 2pm', null],
    ['2099-12-31 2pm', unreadable],
  ] as const;
  for (const [input, flag] of cases) {
    expect(resolvePreferred(input, FORMS_TODAY).flag, input).toBe(
      flag === null ? null : `${flag}. 원문: ${input}`,
    );
  }
  const exact = [
    ['10:30 Dec 20', '2026-12-20', '01:30'],
    ['Jan 5, 2027 2.15 pm', '2027-01-05', '05:15'],
    ['１２月２０日（日）１５：００', '2026-12-20', '06:00'],
    ['12월 20일 일요일 오후 2시 30분에', '2026-12-20', '05:30'],
  ] as const;
  for (const [input, date, utc] of exact) {
    expect(resolvePreferred(input, FORMS_TODAY), input).toEqual({
      date, at: `${date}T${utc}:00.000Z`, flag: null,
    });
  }
  const dateOnly = [
    ['Jan 5 2027 3-4pm', '2027-01-05'],
    ['12月23日下午3点半', '2026-12-23'],
    ...[
      'Dec 20', 'Dec 20 1400', '20 Dec 1400', '12월 20일 저녁 8시',
      'Dec 20 3pm PST', 'Dec 20 after 3pm', '20.12. 14:30 Uhr', 'maybe 12/20 2pm',
    ].map((input) => [input, '2026-12-20'] as const),
  ] as const;
  for (const [input, date] of dateOnly) {
    expect(resolvePreferred(input, FORMS_TODAY), input).toEqual({
      date, at: null, flag: '시각 확인 필요',
    });
  }
});

it.each(FORMS.map((fixture, index) => ({ ...fixture, number: index + 43 })))(
  '$number. 폼에서 값을 읽어 저장할 수 있다 ($title)',
  ({ text, raw, expected }) => {
    const { fields, flags, formLike, freeText } = postProcess(raw, text, FORMS_TODAY);
    expect({
      birthDate: fields.birthDate,
      preferred: fields.preferred.map(({ at, date }) => at ?? date),
      referral: fields.referral.category,
      flags,
      formLike,
    }).toEqual(expected);
    expect(freeText).toBe(raw.layout === 'free');
    const withName = { ...fields, name: fields.name || 'x' };
    expect(fieldsSchema.parse(withName)).toEqual(withName);
  },
);

it('54. 원문과 낱말째 견주고 여러 확인 표시를 이어 적는다', () => {
  const parse = (raw: unknown, text: string) => postProcess({ layout: 'form', ...raw as object }, text, FORMS_TODAY);
  const absent = '글에 그대로 없는 값입니다. 원문과 견줘 보세요.';
  const nationality = parse({ nationality: 'USA' }, 'Canada');
  expect(nationality.fields.nationality).toBe('USA');
  expect(nationality.flags.nationality).toBe(absent);
  const matching = parse({ name: 'Emily Carter', phone: '+1 415 555 0132' },
    'first name: Emily\nlast name: CARTER\n+1(415)555-0132');
  expect(matching.flags.name).toBeUndefined();
  expect(matching.flags.phone).toBeUndefined();

  const text = '+1 415 555 0132, Dec 20 2pm';
  expect(parse({ phone: '+1 415 555 013' }, text).flags.phone).toBe(absent);
  expect(parse({ phone: '+1 415 555 132' }, text).flags.phone).toBe(absent);
  expect(parse({ preferred1: 'Dec 2 2pm' }, text).flags.preferred1).toBe(
    `${absent} 올해로는 지난 날짜라 내년으로 읽었습니다. 원문: Dec 2 2pm`,
  );
  expect(parse({ preferred1: 'Dec 25' }, text).flags.preferred1).toBe(`${absent} 시각 확인 필요`);
  const emptyPhone = parse({ phone: '-' }, text);
  expect(emptyPhone.flags.phone).toBe('폼에 값이 없습니다');
  expect(emptyPhone.fields.phone).toBe('');
  expect(parse({ nationality: '中国' }, '我是中国人').flags.nationality).toBeUndefined();
  expect(parse({ preferred1: '2月3日' }, '12月3日').flags.preferred1).toContain(absent);
  expect(parse({ preferred1: '12月2' }, '12月20日').flags.preferred1).toContain(absent);
});

it('55. 잘못된 값의 형식을 다듬으며 두 사람의 글에는 이름 확인을 먼저 표시한다', () => {
  const { fields, flags, freeText } = postProcess(
    { layout: 'unspecified', phone: 5, gender: 'F', name: 'a'.repeat(300), extra: 'ignored' }, '', FORMS_TODAY,
  );
  expect(fields).toMatchObject({ phone: '', gender: 'unknown', name: 'a'.repeat(200) });
  expect(flags.gender).toBe('글에서 찾지 못했습니다');
  expect(freeText).toBe(true);
  expect(postProcess({ layout: 'several' }, '', FORMS_TODAY).flags.name).toBe(
    '두 사람 이상의 예약이 든 글입니다. 첫 사람만 읽었습니다. 글에서 찾지 못했습니다',
  );
  for (const raw of [null, 'text', [], undefined]) {
    expect(() => postProcess(raw, '', FORMS_TODAY)).toThrow();
  }
});

it('56. 희망 2·3순위를 빼고 세 항목을 읽으면 폼으로 본다', () => {
  const raw = { name: 'Emily', nationality: 'Australia' };
  const text = 'Emily Australia Dec 20 Dec 21 female';
  expect(postProcess(raw, text, FORMS_TODAY).formLike).toBe(false);
  const withChoices = { ...raw, preferred2: 'Dec 20', preferred3: 'Dec 21' };
  expect(postProcess(withChoices, text, FORMS_TODAY).formLike).toBe(false);
  expect(postProcess({ ...withChoices, gender: 'female' }, text, FORMS_TODAY).formLike).toBe(true);
});

it('57. 유입 경로를 낱말로 가른다', () => {
  const cases = [
    ['Instagram', 'instagram'], ['ig ad', 'instagram'], ['Google maps', 'google'],
    ['my friend', 'friend'], ['TikTok', 'tiktok'], ['youtube', 'youtube'],
    ['magazine', 'other'], ['big sale', 'other'], ['', 'unknown'], ['지인 소개', 'friend'],
  ] as const;
  for (const [text, category] of cases) {
    expect(classifyReferral(text), text).toBe(category);
  }
});
