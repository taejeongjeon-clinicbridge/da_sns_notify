import { z } from 'zod';
import { ADMIN_TABS, SORT_COLUMNS } from '../reservation-admin';
import type { AdminListPage } from '../reservation-admin';
import { dateSchema } from './date';
import { channelSchema } from './inbound';
import { reservationIdSchema } from './reservation';
import type { Reservation } from './reservation';

const filterShape = {
  from: dateSchema,
  to: dateSchema,
  basis: z.enum(['booking', 'registered']),
  channel: z.union([z.literal('all'), channelSchema]),
};
const datesInOrder = ({ from, to }: { from: string; to: string }) => from <= to;
const reversedDates = { path: ['to'], error: '끝 날짜가 시작 날짜보다 앞입니다.' };

export const reservationAdminSummarySchema = z.strictObject(filterShape).refine(datesInOrder, reversedDates);

export const reservationAdminListSchema = z.strictObject({
  ...filterShape,
  tab: z.enum(ADMIN_TABS),
  sort: z.strictObject({ column: z.enum(SORT_COLUMNS), direction: z.enum(['asc', 'desc']) }).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.int().min(1).optional(),
  focusId: reservationIdSchema.shape.id.toLowerCase().optional(),
}).refine(datesInOrder, reversedDates);

export type ReservationAdminListResponse = Omit<AdminListPage, 'ids'> & {
  rows: Reservation[];
  pageSize: 20;
};
