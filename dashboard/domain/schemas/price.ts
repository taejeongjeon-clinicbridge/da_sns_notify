import { z } from 'zod';
import { itemSchema } from './reservation';

const bookingMonthSchema = itemSchema.shape.eventMonth.unwrap();
const keywordsSchema = z.array(z.string().trim().max(200))
  .transform((keywords) => keywords.filter((keyword) => keyword !== ''))
  .refine((keywords) => keywords.length <= 50, { error: '찾는 말은 50개까지 넣을 수 있습니다.' });

export const priceRowSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  price: z.int().min(0).max(1_000_000_000),
  keywords: keywordsSchema,
  eventMonth: bookingMonthSchema.nullable(),
});
export type PriceRow = z.infer<typeof priceRowSchema>;
export type PriceItem = PriceRow & { id: string; updatedAt: string };

export const pricePatchSchema = priceRowSchema.partial().refine(
  ({ name, price, keywords, eventMonth }) => [name, price, keywords, eventMonth].some((value) => value !== undefined),
  { error: '수정할 값을 하나 이상 넣으세요.' },
);
export const priceIdSchema = z.strictObject({ id: z.uuid() });
export const priceBulkSchema = z.strictObject({ rows: z.array(z.unknown()).min(1).max(500) });
export const priceMatchSchema = z.strictObject({
  concerns: z.string().max(20_000).trim(),
  bookingMonth: bookingMonthSchema,
});
