import { z } from 'zod';
import type { CHANNELS } from '../inbound';
import { kstDateOf } from '../kst';
import { dateBetween, dateSchema, instantSchema } from './date';
import { channelSchema } from './inbound';

export const LIMITS = {
  name: 200,
  nationality: 100,
  phone: 100,
  concerns: 20_000,
  raw: 1_000,
  text: 20_000,
  memo: 5_000,
} as const;

export const SOURCES = ['inbox_bubble', 'inbox_paste', 'web'] as const;
export const STATUSES = ['reviewing', 'confirmed', 'visited', 'cancelled'] as const;
export const CANCEL_REASONS = ['no_show', 'customer_request', 'schedule_unavailable', 'other'] as const;
export const GENDERS = ['female', 'male', 'unknown'] as const;
export const ANSWERS = ['yes', 'no', 'unknown'] as const;
export const REFERRALS = ['instagram', 'google', 'friend', 'tiktok', 'youtube', 'other', 'unknown'] as const;

export type Channel = (typeof CHANNELS)[number];
export type Status = (typeof STATUSES)[number];
export type CancelReason = (typeof CANCEL_REASONS)[number];
export type Origin = 'web' | 'inbox';

export const cleanText = (s: string): string => s.replaceAll('\u0000', '').toWellFormed();

const multiline = () => z.string().overwrite(cleanText);
const singleLine = (max: number) => multiline().trim().max(max);
const assetId = singleLine(100).min(1);
const threadId = singleLine(200).min(1);
const textSchema = multiline().max(LIMITS.text, { error: '글이 너무 깁니다. 20,000자까지 읽습니다.' });
const memoSchema = multiline().max(LIMITS.memo);

const preferredSchema = z.strictObject({
  date: dateSchema.nullable(),
  at: instantSchema.nullable(),
  raw: singleLine(LIMITS.raw),
}).transform(({ date, at, raw }) => ({
  date: at === null ? date : kstDateOf(new Date(at)),
  at,
  raw,
}));
export type Preferred = z.infer<typeof preferredSchema>;

const fieldShape = {
  name: singleLine(LIMITS.name).min(1, { error: '이름을 넣으세요.' }),
  visitKind: singleLine(100).optional(),
  budget: singleLine(200).optional(),
  treatmentHistory: singleLine(LIMITS.raw).optional(),
  companion: singleLine(LIMITS.raw).optional(),
  nameKo: singleLine(LIMITS.name).optional(),
  concernsKo: multiline().max(LIMITS.concerns).optional(),
  nationality: singleLine(LIMITS.nationality),
  birthDate: dateBetween('1900-01-01', '2100-01-01').nullable(),
  phone: singleLine(LIMITS.phone),
  gender: z.enum(GENDERS),
  consultRequired: z.enum(ANSWERS),
  interpreterRequired: z.enum(ANSWERS),
  concerns: multiline().max(LIMITS.concerns),
  preferred: z.tuple([preferredSchema, preferredSchema, preferredSchema]),
  referral: z.strictObject({ category: z.enum(REFERRALS), raw: singleLine(LIMITS.raw) }),
};

export const fieldsSchema = z.strictObject(fieldShape);
export type ReservationFields = z.infer<typeof fieldsSchema>;

export const itemSchema = z.strictObject({
  name: singleLine(200).min(1, { error: '시술명을 넣으세요.' }),
  unitPrice: z.int().min(-1_000_000_000).max(1_000_000_000),
  qty: z.int().min(1).max(999),
  eventMonth: z.string().regex(/^20\d{2}-(?:0[1-9]|1[0-2])$/).nullable(),
  custom: z.boolean(),
  priceItemId: z.uuid().nullable(),
});
export type Item = z.infer<typeof itemSchema>;

const items = z.array(itemSchema).max(50);
export const reservationIdSchema = z.strictObject({ id: z.uuid() });

export const createReservationSchema = z.strictObject({
  ...fieldShape,
  ...reservationIdSchema.shape,
  source: z.enum(SOURCES),
  channel: channelSchema.nullish(),
  assetId: assetId.nullish(),
  threadId: threadId.nullish(),
  threadCustomerName: singleLine(200).nullish(),
  registeredAt: instantSchema.optional(),
  rawText: textSchema,
  items,
  confirmedAt: instantSchema.nullish(),
  memo: memoSchema.nullish(),
})
  .refine(({ source, assetId, threadId }) => source === 'web' || (assetId != null && threadId != null), {
    path: ['threadId'],
    error: '수신함에서 등록하려면 계정과 대화 번호가 필요합니다.',
  })
  .refine(({ source, assetId, threadId }) => source !== 'web' || (assetId == null && threadId == null), {
    path: ['threadId'],
    error: '웹에서 등록한 예약에는 대화 번호를 붙이지 않습니다.',
  });
export type CreateReservation = z.infer<typeof createReservationSchema>;

export const patchReservationSchema = z.strictObject({
  ...fieldShape,
  channel: channelSchema,
  threadCustomerName: singleLine(200).nullable().transform(value => value || null),
  registeredAt: instantSchema,
  confirmedAt: instantSchema.nullable(),
  visitDate: dateSchema.nullable(),
  cancelReason: z.enum(CANCEL_REASONS).nullable(),
  memo: memoSchema,
  needsCheck: z.boolean(),
}).partial().extend(reservationIdSchema.shape);
export type PatchReservation = z.infer<typeof patchReservationSchema>;

export const changeStatusSchema = z.discriminatedUnion('to', [
  z.strictObject({ to: z.literal('reviewing') }),
  z.strictObject({ to: z.literal('confirmed'), confirmedAt: instantSchema.nullish() }),
  z.strictObject({ to: z.literal('visited'), visitDate: dateSchema.nullish() }),
  z.strictObject({ to: z.literal('cancelled'), cancelReason: z.enum(CANCEL_REASONS).nullish() }),
]);
export type ChangeStatus = z.infer<typeof changeStatusSchema>;

export const putItemsSchema = z.strictObject({ ...reservationIdSchema.shape, items });
export const byThreadQuerySchema = z.strictObject({ assetId, threadId });

export const parseFormSchema = z.strictObject({
  text: textSchema.refine((text) => text.trim().length > 0, { error: '읽을 글을 붙여 넣으세요.' }),
  source: z.enum(SOURCES),
});

export type Reservation = ReservationFields & {
  id: string;
  source: (typeof SOURCES)[number];
  channel: Channel;
  assetId: string | null;
  threadId: string | null;
  threadCustomerName: string | null;
  status: Status;
  confirmedAt: string | null;
  visitDate: string | null;
  cancelReason: CancelReason | null;
  memo: string;
  items: Item[];
  amount: number | null;
  rawText: string;
  autoVisited: boolean;
  everConfirmed: boolean;
  everVisited: boolean;
  needsCheck: boolean;
  registeredAt: string;
  registeredDate: string;
  bookingDate: string | null;
  createdBy: { id: string; name: string | null };
  updatedAt: string;
};
