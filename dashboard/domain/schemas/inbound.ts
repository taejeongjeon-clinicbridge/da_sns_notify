// 인입 API 의 요청 모양(구조 문서 5-2).
// 모르는 키는 거절한다. 미리보기 문구를 실수로 보내도 저장되지 않는다.

import { z } from 'zod';
import { CHANNELS, normalizeName } from '../inbound';

export const channelSchema = z.enum(CHANNELS);

const assetIdSchema = z.string().min(1).max(100);
const nameSchema = z.string().transform(normalizeName).refine((name) => {
  const length = [...name].length;
  return length >= 1 && length <= 200;
});

/** 묶음의 겉모양만 본다. 항목 하나의 형식 오류가 나머지를 막지 않게, 항목은 핸들러가 inboundItemSchema 로 하나씩 본다. */
export const inboundBatchSchema = z.strictObject({
  items: z.array(z.unknown()).min(1).max(100),
});

const itemBase = {
  id: z.uuid(),
  assetId: assetIdSchema,
  channel: channelSchema,
  detectedAt: z.iso.datetime().transform((iso) => new Date(iso)),
};

export const inboundItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...itemBase, kind: z.literal('named'), name: nameSchema }),
  z.strictObject({ ...itemBase, kind: z.literal('unnamed'), count: z.int().min(1).max(500) }),
]);
export type InboundItem = z.infer<typeof inboundItemSchema>;

/** 열린 채널이 없다는 신호도 받으므로 빈 배열을 거절하지 않는다. */
export const heartbeatSchema = z.strictObject({
  assetId: assetIdSchema,
  channelsOpen: z.array(channelSchema).max(CHANNELS.length),
});
export type Heartbeat = z.infer<typeof heartbeatSchema>;
