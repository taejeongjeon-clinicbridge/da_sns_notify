// 예약 시험이 함께 쓰는 값. 사람과 전화번호는 지어낸 것이다.
import type { NewReservation } from '../db/repos/reservations';
import type { Item } from '../domain/schemas/reservation';

export const rid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const none = { date: null, at: null, raw: '' };
export const ITEM: Item = { name: '피코토닝', unitPrice: 150_000, qty: 2, eventMonth: null, custom: false, priceItemId: null };

/** 폼에서 읽은 항목. API 의 ReservationFields 모양이다. */
export const FIELDS = {
  name: 'SARAH JOHNSON',
  nationality: 'USA',
  birthDate: '1995-03-14',
  phone: '+1 415 555 0132',
  gender: 'female' as const,
  consultRequired: 'yes' as const,
  interpreterRequired: 'no' as const,
  concerns: 'acne scar\npico toning',
  preferred: [
    { date: '2026-12-20', at: '2026-12-20T05:00:00.000Z', raw: '12/20 2pm' },
    { date: '2026-12-21', at: null, raw: 'Dec 21' },
    none,
  ] as NewReservation['preferred'],
  referral: { category: 'instagram' as const, raw: 'Instagram' },
};

/** 저장소에 바로 넣는 예약(검토중, 2026-12-16 14:00 KST 등록). */
export const newReservation = (createdBy: string, o: Partial<NewReservation> = {}): NewReservation => ({
  ...FIELDS,
  id: rid(1),
  source: 'inbox_bubble',
  channel: 'instagram_direct',
  assetId: '123',
  threadId: 't-1',
  threadCustomerName: null,
  memo: '',
  items: [],
  amount: null,
  rawText: '[Appointment Request]\n- Full name: SARAH JOHNSON',
  confirmedAt: null,
  visitDate: null,
  registeredAt: '2026-12-16T05:00:00.000Z',
  registeredDate: '2026-12-16',
  createdBy,
  ...o,
});
