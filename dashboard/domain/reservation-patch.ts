import { dateOfInstant, withAutoVisit } from './reservation-status';
import type { AuditEntry, Changes } from './reservation-status';
import type { Origin, PatchReservation, Reservation } from './schemas/reservation';

export type PatchError = 'CONFIRM_NEEDS_DATETIME' | 'VISIT_NEEDS_DATE' | 'VISIT_IN_FUTURE' | 'REASON_NEEDS_CANCELLED';
export type ReservationPatch = Partial<Reservation>;

function changed(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

export function applyPatch(r: Reservation, input: Omit<PatchReservation, 'id'>, origin: Origin, today: string):
  { patch: ReservationPatch; audit: AuditEntry[] } | { error: PatchError } {
  const provided = Object.entries(input).filter(([, value]) => value !== undefined);
  const after = { ...r, ...Object.fromEntries(provided) };

  if (after.status === 'confirmed' && after.confirmedAt === null) return { error: 'CONFIRM_NEEDS_DATETIME' };
  if (after.status === 'visited') {
    if (after.visitDate === null) return { error: 'VISIT_NEEDS_DATE' };
    if (after.visitDate !== r.visitDate && after.visitDate > today) return { error: 'VISIT_IN_FUTURE' };
  }
  if (after.status !== 'cancelled' && after.cancelReason !== null) return { error: 'REASON_NEEDS_CANCELLED' };

  const followsConfirmation = after.status === 'reviewing' || after.status === 'confirmed';
  if (followsConfirmation) after.visitDate = dateOfInstant(after.confirmedAt);

  const keys = Object.keys(after) as Array<keyof Reservation>;
  const fields: Changes = {};
  const confirmation: Changes = {};
  for (const key of keys) {
    if (!changed(r[key], after[key])) continue;
    if (key === 'preferred') {
      after.preferred.forEach((value, index) => {
        const old = r.preferred[index];
        if (changed(old, value)) fields[`preferred${index + 1}`] = { old, new: value };
      });
    } else if (key === 'confirmedAt' || (key === 'visitDate' && followsConfirmation)) {
      confirmation[key] = { old: r[key], new: after[key] };
    } else {
      fields[key] = { old: r[key], new: after[key] };
    }
  }

  const audit: AuditEntry[] = [];
  if (Object.keys(fields).length > 0) audit.push({ actorKind: 'user', origin, action: 'fields_changed', changes: fields });
  if (Object.keys(confirmation).length > 0) {
    audit.push({ actorKind: 'user', origin, action: 'confirmed_at_changed', changes: confirmation });
  }

  const result = withAutoVisit(after, audit, today);
  const patch = Object.fromEntries(keys.filter((key) => changed(r[key], result.patch[key]))
    .map((key) => [key, result.patch[key]]));
  return { patch, audit: result.audit };
}
