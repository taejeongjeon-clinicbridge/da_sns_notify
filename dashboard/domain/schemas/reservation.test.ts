import { describe, expect, it } from 'vitest';
import {
  byThreadQuerySchema,
  changeStatusSchema,
  createReservationSchema,
  itemSchema,
  parseFormSchema,
  patchReservationSchema,
} from './reservation';

const ID = '11111111-1111-4111-8111-111111111111';
const ITEM = {
  name: '할인',
  unitPrice: -30_000,
  qty: 1,
  eventMonth: null,
  custom: true,
  priceItemId: null,
};
const BODY = {
  id: ID,
  source: 'inbox_paste',
  channel: 'instagram_direct',
  assetId: 'a1',
  threadId: 't1',
  name: ' SARAH JOHNSON ',
  nationality: '',
  birthDate: '1995-02-28',
  phone: '',
  gender: 'unknown',
  consultRequired: 'unknown',
  interpreterRequired: 'unknown',
  concerns: ' acne\nscar ',
  rawText: ' raw\n',
  preferred: [
    { date: '2026-12-19', at: '2026-12-19T15:00:00Z', raw: ' 12/20 0:00 ' },
    { date: '2026-12-25', at: null, raw: '12/25' },
    { date: null, at: null, raw: '' },
  ],
  referral: { category: 'unknown', raw: '' },
  items: [ITEM],
};
const bodyWithoutGender: Partial<typeof BODY> = { ...BODY };
delete bodyWithoutGender.gender;

describe('예약 요청', () => {
  it('1. 한 줄 칸의 공백을 다듬고 희망 날짜를 한국 시간으로 맞춘다', () => {
    const result = createReservationSchema.parse(BODY);
    expect(result).toEqual({
      ...BODY,
      name: 'SARAH JOHNSON',
      preferred: [
        { date: '2026-12-20', at: '2026-12-19T15:00:00.000Z', raw: '12/20 0:00' },
        BODY.preferred[1],
        BODY.preferred[2],
      ],
    });
    expect(Object.keys(result.preferred[0])).toEqual(['date', 'at', 'raw']);
  });

  it('2. 널 문자를 없애고 잘린 이모지를 대체 문자로 고친다', () => {
    const broken = '😀'.slice(0, 1);
    const result = createReservationSchema.parse({
      ...BODY,
      name: 'A\u0000B',
      rawText: `앞${broken}뒤`,
      items: [{ ...ITEM, name: `앞${broken}뒤` }],
    });
    expect(result.name).toBe('AB');
    expect(result.rawText).toBe('앞�뒤');
    expect(result.items[0].name).toBe('앞�뒤');
  });

  it('3. 채널이 빠진 요청과 대화 번호가 없는 웹 요청을 받는다', () => {
    expect(createReservationSchema.safeParse({ ...BODY, channel: undefined }).success).toBe(true);
    expect(createReservationSchema.safeParse({
      ...BODY, source: 'web', assetId: null, threadId: null,
    }).success).toBe(true);
  });

  it.each([
    [4, '수신함 대화 번호가 없음', { ...BODY, threadId: null }],
    [5, '웹 등록에 대화 번호가 있음', { ...BODY, source: 'web' }],
    [6, '이름이 공백뿐임', { ...BODY, name: ' ' }],
    [7, '이름이 201자임', { ...BODY, name: 'x'.repeat(201) }],
    [8, '존재하지 않는 생년월일', { ...BODY, birthDate: '1995-02-30' }],
    [9, '범위 밖 생년월일', { ...BODY, birthDate: '1899-12-31' }],
    [10, '범위 밖 확정 일시', { ...BODY, confirmedAt: '9999-12-31T23:00:00Z' }],
    [11, 'UTC로 적지 않은 확정 일시', { ...BODY, confirmedAt: '2026-12-20T14:00:00+09:00' }],
    [12, '두 개뿐인 희망 일시', { ...BODY, preferred: BODY.preferred.slice(0, 2) }],
    [13, '희망 일시의 모르는 항목', {
      ...BODY,
      preferred: [{ ...BODY.preferred[0], extra: 'x' }, ...BODY.preferred.slice(1)],
    }],
    [14, '성별 누락', bodyWithoutGender],
    [15, '직접 보낸 금액', { ...BODY, amount: 1 }],
    [16, '원문이 20,001자임', { ...BODY, rawText: 'x'.repeat(20_001) }],
    [17, '시술이 51줄임', { ...BODY, items: Array(51).fill(ITEM) }],
  ])('%i. 잘못된 등록 요청을 거절한다 (%s)', (_number, _description, input) => {
    expect(createReservationSchema.safeParse(input).success).toBe(false);
  });

  it.each([
    [18, '0개', { qty: 0 }],
    [19, '소수 수량', { qty: 1.5 }],
    [20, '소수 단가', { unitPrice: 0.5 }],
    [21, '글자로 적은 단가', { unitPrice: '1000' }],
    [22, '없는 행사 월', { eventMonth: '2026-13' }],
    [23, '공백 시술명', { name: ' ' }],
  ])('%i. 잘못된 시술 항목을 거절한다 (%s)', (_number, _description, fields) => {
    expect(itemSchema.safeParse({ ...ITEM, ...fields }).success).toBe(false);
  });

  it('24. 예약 상태마다 해당하는 항목만 받는다', () => {
    const valid = [
      { to: 'reviewing' },
      { to: 'confirmed' },
      { to: 'confirmed', confirmedAt: null },
      { to: 'visited', visitDate: '2026-12-20' },
      { to: 'cancelled', cancelReason: 'no_show' },
    ];
    const invalid = [
      { to: 'reviewing', confirmedAt: null },
      { to: 'visited', confirmedAt: '2026-12-20T00:00:00Z' },
      { to: 'cancelled', cancelReason: 'unknown' },
      { to: 'no_show' },
      {},
    ];
    for (const input of valid) expect(changeStatusSchema.parse(input)).toEqual(input);
    for (const input of invalid) expect(changeStatusSchema.safeParse(input).success).toBe(false);
  });

  it('25. 예약 수정에서 바꿀 수 있는 항목만 받는다', () => {
    const input = { id: ID, confirmedAt: null };
    expect(patchReservationSchema.parse(input)).toEqual(input);
    for (const key of ['status', 'amount', 'items', 'rawText', 'threadId', 'autoVisited']) {
      expect(patchReservationSchema.safeParse({ id: ID, [key]: null }).success).toBe(false);
    }
  });

  it('26. 읽을 글의 길이와 대화 번호를 검사한다', () => {
    const source = 'inbox_paste';
    for (const text of ['x', 'x'.repeat(20_000)]) {
      expect(parseFormSchema.safeParse({ text, source }).success).toBe(true);
    }
    expect(parseFormSchema.safeParse({ text: ' \n', source }).success).toBe(false);

    const result = parseFormSchema.safeParse({ text: 'x'.repeat(20_001), source });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ message }) => message)).toEqual([
      '글이 너무 깁니다. 20,000자까지 읽습니다.',
    ]);
    expect(byThreadQuerySchema.safeParse({ assetId: 'a1', threadId: '' }).success).toBe(false);
  });
});
