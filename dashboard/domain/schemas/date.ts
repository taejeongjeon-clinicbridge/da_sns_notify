import { z } from 'zod';

const DATE_ERROR = '날짜는 YYYY-MM-DD 로 적습니다.';
const INSTANT_ERROR = '시각을 읽을 수 없습니다.';

export const dateBetween = (from: string, to: string) =>
  z.iso
    .date({ error: DATE_ERROR, abort: true })
    // 잘못된 날짜로 후속 날짜 계산이 실행되지 않도록 중단한다.
    .refine((date) => date >= from && date < to, { error: DATE_ERROR, abort: true });

export const dateSchema = dateBetween('2000-01-01', '2100-01-01');

export const instantSchema = z.iso
  .datetime({ error: INSTANT_ERROR, abort: true })
  .transform((iso) => new Date(iso))
  .refine(
    (instant) => instant.getTime() >= Date.UTC(2000, 0, 1) && instant.getTime() < Date.UTC(2099, 11, 31),
    { error: INSTANT_ERROR, abort: true },
  )
  .transform((instant) => instant.toISOString());
