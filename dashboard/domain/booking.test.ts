import { describe, expect, it } from 'vitest';
import { bookingDateOf, type BookingInput } from './booking';

const INPUT: BookingInput = {
  status: 'reviewing',
  visitDate: null,
  confirmedAt: '2026-12-20T15:00Z',
  preferred1Date: '2026-12-25',
};

describe('bookingDateOf', () => {
  it.each<[number, string, Partial<BookingInput>, string | null]>([
    [1, '방문완료는 방문일', { status: 'visited', visitDate: '2026-12-18' }, '2026-12-18'],
    [2, '검토중은 확정 일시의 한국 날짜', {}, '2026-12-21'],
    [3, '취소는 확정 일시의 한국 날짜', { status: 'cancelled', visitDate: '2026-12-18' }, '2026-12-21'],
    [4, '확정 일시가 없으면 첫 희망일', { confirmedAt: null }, '2026-12-25'],
    [5, '확정 일시와 희망일이 모두 없으면 null', { confirmedAt: null, preferred1Date: null }, null],
  ])('%i. %s', (_number, _description, input, expected) => {
    expect(bookingDateOf({ ...INPUT, ...input })).toBe(expected);
  });
});
