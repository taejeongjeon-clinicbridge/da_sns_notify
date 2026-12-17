import { kstDateOf } from './kst';
import type { Status } from './schemas/reservation';

export interface BookingInput {
  status: Status;
  visitDate: string | null;
  confirmedAt: string | null;
  preferred1Date: string | null;
}

export function bookingDateOf(r: BookingInput): string | null {
  if (r.status === 'visited') return r.visitDate;
  if (r.confirmedAt !== null) return kstDateOf(new Date(r.confirmedAt));
  return r.preferred1Date;
}
