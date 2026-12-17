import { addDays, kstDateOf } from './kst';
import type { Status } from './schemas/reservation';

export interface BookingInput {
  status: Status;
  visitDate: string | null;
  confirmedAt: string | null;
  preferred1Date: string | null;
}

export function bookingDateOf(r: BookingInput): string | null {
  if (r.status === 'visited' && r.visitDate !== null) return r.visitDate;
  if (r.confirmedAt !== null) return kstDateOf(new Date(r.confirmedAt));
  return r.preferred1Date;
}

export function isLate(
  r: Pick<BookingInput, 'status' | 'preferred1Date'> & { registeredDate: string },
  today: string,
): boolean {
  return r.status === 'reviewing' &&
    (r.registeredDate <= addDays(today, -3) || (r.preferred1Date !== null && r.preferred1Date < today));
}

export function hasNoAmount(r: { status: Status; amount: number | null }): boolean {
  return (r.status === 'confirmed' || r.status === 'visited') && r.amount === null;
}
