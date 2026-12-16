// 인입의 규칙(구조 문서 5-2, 6장 inbound.ts). 같은 KST 날짜·계정·채널·이름은 1건이다.

import { kstDateOf } from './kst';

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
