// 인입의 규칙(구조 문서 5-2, 6장 inbound.ts). 같은 KST 날짜·계정·채널·이름은 1건이다.

import type { DateRange } from './detection';
import { addDays, kstDateOf } from './kst';

export const CHANNELS = ['instagram_direct', 'wec'] as const;
export type Channel = (typeof CHANNELS)[number];

// 익스텐션이 보관하는 72시간에 여유를 더한 값.
const MAX_AGE_MS = 80 * 3_600_000;

/** 앞뒤 공백만 지운다. 이름이 전화번호일 수 있어, 더 바꾸거나 가리면 다른 고객이 한 사람이 된다. */
export const normalizeName = (s: string): string => s.trim();

/** 저장할 시각을 정한다. 미래의 시각은 PC 시계가 빠른 것으로 보고 now 로 당긴다. */
export function resolveDetectedAt(detectedAt: Date, now: Date): { at: Date } | { reject: 'TOO_OLD' } {
  const ageMs = now.getTime() - detectedAt.getTime();
  if (ageMs > MAX_AGE_MS) return { reject: 'TOO_OLD' };
  return { at: ageMs < 0 ? now : detectedAt };
}

export interface NamedKey {
  kstDate: string;
  assetId: string;
  channel: Channel;
  name: string;
}

/** 이름 있는 인입을 하루 1건으로 묶는 열쇠. at 은 resolveDetectedAt 이 정한 시각이다. */
export function namedKey(item: { assetId: string; channel: Channel; name: string; at: Date }): NamedKey {
  return {
    kstDate: kstDateOf(item.at),
    assetId: item.assetId,
    channel: item.channel,
    name: normalizeName(item.name),
  };
}

/** 이름 있는 인입의 날짜·KST 시·채널별 건수. */
export interface InboundCell {
  date: string;
  hour: number;
  channel: Channel;
  count: number;
}

/** 이름 미확인 인입의 날짜·채널별 건수. */
export interface UnnamedDay {
  date: string;
  channel: Channel;
  count: number;
}

/** 하루치. instagram·whatsapp 은 이름 있는 인입만이고, 이름 미확인은 따로 준다. */
export interface InboundDay {
  date: string;
  instagram: number;
  whatsapp: number;
  unnamedInstagram: number;
  unnamedWhatsapp: number;
  detectedMinutes: number;
}

export type ChannelFilter = 'all' | Channel;

export function inChannel<T extends { channel: Channel }>(rows: T[], filter: ChannelFilter): T[] {
  return filter === 'all' ? rows : rows.filter((row) => row.channel === filter);
}

const NAMED_COLUMN = { instagram_direct: 'instagram', wec: 'whatsapp' } as const;
const UNNAMED_COLUMN = { instagram_direct: 'unnamedInstagram', wec: 'unnamedWhatsapp' } as const;

/** range 의 날짜마다 한 줄. 이른 날짜부터이고 없는 값은 0, 범위 밖의 행은 무시한다. */
export function inboundDays(
  cells: InboundCell[],
  unnamed: UnnamedDay[],
  minutesByDay: Map<string, number>,
  range: DateRange,
): InboundDay[] {
  const days = new Map<string, InboundDay>();
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    days.set(date, {
      date,
      instagram: 0,
      whatsapp: 0,
      unnamedInstagram: 0,
      unnamedWhatsapp: 0,
      detectedMinutes: minutesByDay.get(date) ?? 0,
    });
  }
  for (const { date, channel, count } of cells) {
    const day = days.get(date);
    if (day) day[NAMED_COLUMN[channel]] += count;
  }
  for (const { date, channel, count } of unnamed) {
    const day = days.get(date);
    if (day) day[UNNAMED_COLUMN[channel]] += count;
  }
  return [...days.values()];
}
