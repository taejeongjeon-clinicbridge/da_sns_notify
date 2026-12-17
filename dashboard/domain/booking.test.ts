import { describe, expect, it } from 'vitest';
import { bookingDateOf, hasNoAmount, isLate, type BookingInput } from './booking';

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
    [6, '날짜만 있는 첫 희망일도 예약일로 쓴다', { status: 'visited', confirmedAt: null }, '2026-12-25'],
  ])('%i. %s', (_number, _description, input, expected) => {
    expect(bookingDateOf({ ...INPUT, ...input })).toBe(expected);
  });
});

describe('isLate', () => {
  it('KST 등록일로 사흘이 된 검토중 예약을 센다', () => {
    const row = { status: 'reviewing', preferred1Date: null } as const;
    expect(isLate({ ...row, registeredDate: '2026-12-15' }, '2026-12-17')).toBe(false);
    expect(isLate({ ...row, registeredDate: '2026-12-14' }, '2026-12-17')).toBe(true);
    expect(isLate({ ...row, status: 'confirmed', registeredDate: '2026-12-14' }, '2026-12-17')).toBe(false);
  });

  it('검토중 예약의 첫 희망일이 오늘보다 앞서면 시각 없이도 센다', () => {
    const row = { status: 'reviewing', registeredDate: '2026-12-16' } as const;
    expect(isLate({ ...row, preferred1Date: '2026-12-16' }, '2026-12-17')).toBe(true);
    expect(isLate({ ...row, preferred1Date: '2026-12-17' }, '2026-12-17')).toBe(false);
  });
});

describe('hasNoAmount', () => {
  it('확정과 방문완료에서 금액이 비어 있는 경우만 센다', () => {
    expect(hasNoAmount({ status: 'confirmed', amount: null })).toBe(true);
    expect(hasNoAmount({ status: 'visited', amount: null })).toBe(true);
    expect(hasNoAmount({ status: 'reviewing', amount: null })).toBe(false);
    expect(hasNoAmount({ status: 'cancelled', amount: null })).toBe(false);
    expect(hasNoAmount({ status: 'confirmed', amount: 0 })).toBe(false);
    expect(hasNoAmount({ status: 'visited', amount: -100 })).toBe(false);
  });
});
