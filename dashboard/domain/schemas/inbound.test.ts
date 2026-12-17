import { describe, expect, it } from 'vitest';
import { heartbeatSchema, inboundBatchSchema, inboundItemSchema } from './inbound';

const ID = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f';
const DETECTED_AT = '2026-12-16T05:00:00.000Z';
const NAMED = {
  id: ID,
  kind: 'named',
  assetId: '123',
  channel: 'instagram_direct',
  name: ' Emily Carter ',
  detectedAt: DETECTED_AT,
};
const UNNAMED = { id: ID, kind: 'unnamed', assetId: '123', channel: 'wec', count: 2, detectedAt: DETECTED_AT };

describe('inboundItemSchema', () => {
  it('6. 바른 항목은 이름을 trim 하고 시각을 Date 로 바꾼다. 한도에 꼭 맞는 값도 받는다', () => {
    expect(inboundItemSchema.parse(NAMED)).toEqual({
      ...NAMED,
      name: 'Emily Carter',
      detectedAt: new Date(DETECTED_AT),
    });
    expect(inboundItemSchema.parse(UNNAMED)).toEqual({ ...UNNAMED, detectedAt: new Date(DETECTED_AT) });

    expect(inboundItemSchema.safeParse({ ...NAMED, name: '가'.repeat(200) }).success).toBe(true);
    // 길이는 trim 한 뒤에 잰다.
    expect(inboundItemSchema.safeParse({ ...NAMED, name: ` ${'가'.repeat(200)} ` }).success).toBe(true);
    expect(inboundItemSchema.safeParse({ ...NAMED, name: '😀'.repeat(200) }).success).toBe(true);
    expect(inboundItemSchema.safeParse({ ...NAMED, name: '😀'.repeat(201) }).success).toBe(false);
    expect(inboundItemSchema.safeParse({ ...NAMED, assetId: '1'.repeat(100) }).success).toBe(true);
    expect(inboundItemSchema.safeParse({ ...UNNAMED, count: 1 }).success).toBe(true);
    expect(inboundItemSchema.safeParse({ ...UNNAMED, count: 500 }).success).toBe(true);
  });

  it.each<[number, string, unknown]>([
    [7, '모르는 키 preview', { ...NAMED, preview: 'hello' }],
    [8, 'uuid 가 아닌 id', { ...NAMED, id: 'id-1' }],
    [9, '모르는 kind', { ...NAMED, kind: 'other' }],
    [10, '모르는 channel', { ...NAMED, channel: 'messenger' }],
    [11, '공백뿐인 name', { ...NAMED, name: '   ' }],
    [12, '201자 name', { ...NAMED, name: '가'.repeat(201) }],
    [13, '없는 name', { ...NAMED, name: undefined }],
    [14, 'named 에 든 count', { ...NAMED, count: 1 }],
    [15, 'count 0', { ...UNNAMED, count: 0 }],
    [16, 'count 501', { ...UNNAMED, count: 501 }],
    [17, '정수가 아닌 count', { ...UNNAMED, count: 1.5 }],
    [18, '글자인 count', { ...UNNAMED, count: '2' }],
    [19, '시각이 아닌 detectedAt', { ...UNNAMED, detectedAt: 'yesterday' }],
    [20, '없는 날짜인 detectedAt', { ...UNNAMED, detectedAt: '2026-02-30T00:00:00.000Z' }],
    [21, '숫자인 detectedAt', { ...UNNAMED, detectedAt: 1765861200000 }],
    [22, '빈 assetId', { ...UNNAMED, assetId: '' }],
    [23, '글자', 'x'],
    [24, 'null', null],
    [25, '배열', []],
  ])('%i. 거절한다: %s', (_number, _what, value) => {
    expect(inboundItemSchema.safeParse(value).success).toBe(false);
  });
});

describe('inboundBatchSchema', () => {
  it('26. 겉모양만 본다: items 가 1–100개짜리 배열이고 다른 키가 없다', () => {
    const passes = (value: unknown): boolean => inboundBatchSchema.safeParse(value).success;

    expect(passes({ items: [NAMED] })).toBe(true);
    expect(passes({ items: ['x', null, 3] })).toBe(true);
    expect(passes({ items: Array(100).fill(NAMED) })).toBe(true);

    expect(passes({ items: Array(101).fill(NAMED) })).toBe(false);
    expect(passes({ items: [] })).toBe(false);
    expect(passes({ items: {} })).toBe(false);
    expect(passes({})).toBe(false);
    expect(passes({ items: [1], x: 1 })).toBe(false);
  });
});

describe('heartbeatSchema', () => {
  it('27. 열린 채널 0–2개를 받고 모르는 채널·키와 범위 밖 assetId 는 거절한다', () => {
    const passes = (extra: Record<string, unknown>): boolean =>
      heartbeatSchema.safeParse({ assetId: '123', ...extra }).success;

    expect(passes({ channelsOpen: [] })).toBe(true);
    expect(passes({ channelsOpen: ['wec'] })).toBe(true);
    expect(passes({ channelsOpen: ['instagram_direct', 'wec'] })).toBe(true);

    expect(passes({ channelsOpen: ['all'] })).toBe(false);
    expect(passes({ channelsOpen: undefined })).toBe(false);
    expect(passes({ channelsOpen: ['wec', 'wec', 'wec'] })).toBe(false);
    expect(passes({ channelsOpen: ['wec'], at: 1 })).toBe(false);
    expect(passes({ channelsOpen: ['wec'], assetId: '' })).toBe(false);
    expect(passes({ channelsOpen: ['wec'], assetId: '1'.repeat(101) })).toBe(false);
  });
});
