import { describe, expect, it } from 'vitest';
import { applyPatch } from './reservation-patch';
import type { PatchError } from './reservation-patch';
import type { PatchReservation, Reservation } from './schemas/reservation';

const TODAY = '2026-12-16';
const TODAY_START = '2026-12-15T15:00:00.000Z';
const REVIEWING: Reservation = {
  id: '11111111-1111-4111-8111-111111111111',
  source: 'web',
  channel: 'instagram_direct',
  assetId: null,
  threadId: null,
  threadCustomerName: null,
  name: '고객',
  nationality: '',
  birthDate: null,
  phone: '',
  gender: 'unknown',
  consultRequired: 'unknown',
  interpreterRequired: 'unknown',
  concerns: '',
  preferred: [
    { date: null, at: null, raw: '' },
    { date: null, at: null, raw: '' },
    { date: null, at: null, raw: '' },
  ],
  referral: { category: 'unknown', raw: '' },
  status: 'reviewing',
  confirmedAt: null,
  visitDate: null,
  cancelReason: null,
  memo: '',
  items: [],
  amount: null,
  rawText: '',
  autoVisited: false,
  everConfirmed: false,
  everVisited: false,
  needsCheck: false,
  registeredAt: TODAY_START,
  registeredDate: TODAY,
  bookingDate: null,
  createdBy: { id: '22222222-2222-4222-8222-222222222222', name: null },
  updatedAt: TODAY_START,
};
const CONFIRMED: Reservation = {
  ...REVIEWING, status: 'confirmed', confirmedAt: TODAY_START, visitDate: TODAY, everConfirmed: true,
};
const VISITED: Reservation = {
  ...CONFIRMED, status: 'visited', visitDate: '2026-12-15', everVisited: true,
};
type Input = Omit<PatchReservation, 'id'>;
const edit = (reservation: Reservation, input: Input) => applyPatch(reservation, input, 'web', TODAY);
const empty = { patch: {}, audit: [] };
const user = { actorKind: 'user', origin: 'web' };

describe('예약 항목 수정', () => {
  it('1. 빈 요청과 값이 같은 요청은 저장할 항목과 기록을 만들지 않는다', () => {
    expect(edit(REVIEWING, {})).toEqual(empty);
    expect(edit(REVIEWING, {
      name: REVIEWING.name,
      memo: undefined,
      preferred: [
        { ...REVIEWING.preferred[0] },
        { ...REVIEWING.preferred[1] },
        { ...REVIEWING.preferred[2] },
      ],
      referral: { ...REVIEWING.referral },
    })).toEqual(empty);
  });

  it('2. 바뀐 항목만 쓰고 희망 일시는 바뀐 순위만 기록한다', () => {
    const second = { date: '2026-12-22', at: null, raw: '12/22' };
    const preferred: Reservation['preferred'] = [REVIEWING.preferred[0], second, REVIEWING.preferred[2]];
    expect(edit(REVIEWING, { name: REVIEWING.name, phone: '010-0000-0000', preferred })).toEqual({
      patch: { phone: '010-0000-0000', preferred },
      audit: [{
        ...user,
        action: 'fields_changed',
        changes: {
          phone: { old: '', new: '010-0000-0000' },
          preferred2: { old: REVIEWING.preferred[1], new: second },
        },
      }],
    });
  });

  it('3. 검토중과 확정은 방문일을 확정 일시에 맞추고 별도 기록을 남긴다', () => {
    const confirmedAt = '2026-12-21T15:00Z';
    for (const reservation of [REVIEWING, CONFIRMED]) {
      expect(edit(reservation, { visitDate: '2026-12-17' })).toEqual(empty);
      expect(edit(reservation, { confirmedAt, visitDate: '2026-12-17', memo: '메모' })).toEqual({
        patch: { confirmedAt, visitDate: '2026-12-22', memo: '메모' },
        audit: [{
          ...user, action: 'fields_changed', changes: { memo: { old: '', new: '메모' } },
        }, {
          ...user,
          action: 'confirmed_at_changed',
          changes: {
            confirmedAt: { old: reservation.confirmedAt, new: confirmedAt },
            visitDate: { old: reservation.visitDate, new: '2026-12-22' },
          },
        }],
      });
    }
    expect(edit({ ...REVIEWING, confirmedAt: TODAY_START, visitDate: TODAY }, { confirmedAt: null }))
      .toMatchObject({ patch: { confirmedAt: null, visitDate: null } });
  });

  it('4. 방문완료와 취소는 방문일을 따로 고치고 방문완료는 미래 날짜를 막는다', () => {
    const confirmedAt = '2026-12-21T15:00Z';
    expect(edit(VISITED, { confirmedAt })).toEqual({
      patch: { confirmedAt },
      audit: [{
        ...user,
        action: 'confirmed_at_changed',
        changes: { confirmedAt: { old: TODAY_START, new: confirmedAt } },
      }],
    });
    expect(edit(VISITED, { visitDate: TODAY })).toEqual({
      patch: { visitDate: TODAY },
      audit: [{
        ...user, action: 'fields_changed', changes: { visitDate: { old: '2026-12-15', new: TODAY } },
      }],
    });
    const tomorrow = '2026-12-17';
    expect(edit(VISITED, { visitDate: tomorrow })).toEqual({ error: 'VISIT_IN_FUTURE' });
    expect(edit({ ...VISITED, visitDate: tomorrow }, { visitDate: tomorrow })).toEqual(empty);
    expect(edit(VISITED, { visitDate: TODAY, cancelReason: null })).toMatchObject({ patch: { visitDate: TODAY } });

    const cancelled: Reservation = { ...VISITED, status: 'cancelled' };
    expect(edit(cancelled, { visitDate: tomorrow })).toMatchObject({ patch: { visitDate: tomorrow } });
    expect(edit(cancelled, { cancelReason: 'other', visitDate: null }))
      .toMatchObject({ patch: { cancelReason: 'other', visitDate: null } });
  });

  it('5. 확정 일시를 지난 날로 옮기면 자동 전환 기록을 뒤에 붙인다', () => {
    const confirmedAt = '2026-12-15T05:00Z';
    expect(edit(CONFIRMED, { confirmedAt })).toEqual({
      patch: { confirmedAt, visitDate: '2026-12-15', status: 'visited', autoVisited: true, everVisited: true },
      audit: [{
        ...user,
        action: 'confirmed_at_changed',
        changes: {
          confirmedAt: { old: TODAY_START, new: confirmedAt },
          visitDate: { old: TODAY, new: '2026-12-15' },
        },
      }, {
        actorKind: 'auto',
        origin: 'system',
        action: 'status_changed',
        changes: { status: { old: 'confirmed', new: 'visited' } },
      }],
    });
  });

  const errors: Array<[Reservation, Input, PatchError]> = [
    [CONFIRMED, { confirmedAt: null }, 'CONFIRM_NEEDS_DATETIME'],
    [VISITED, { visitDate: null }, 'VISIT_NEEDS_DATE'],
    [REVIEWING, { cancelReason: 'no_show' }, 'REASON_NEEDS_CANCELLED'],
  ];
  it.each(errors)('6. 예약 상태에 맞지 않는 변경을 막는다 (%#)', (reservation, input, error) => {
    expect(edit(reservation, input)).toEqual({ error });
  });
});
