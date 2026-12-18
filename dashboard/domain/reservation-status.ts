import { kstDateOf } from './kst';
import type { CancelReason, Origin, Reservation, Status } from './schemas/reservation';

export type AuditAction = 'created' | 'fields_changed' | 'status_changed' | 'confirmed_at_changed' | 'items_changed' | 'deleted';
export type Changes = Record<string, { old: unknown; new: unknown }>;
export interface AuditEntry {
  actorKind: 'user' | 'auto';
  origin: Origin | 'system';
  action: AuditAction;
  changes: Changes;
}

export type AuditLine = AuditEntry & { at: string; actorName: string | null };

export type StatusState = Pick<Reservation,
  'status' | 'confirmedAt' | 'visitDate' | 'cancelReason' | 'autoVisited' | 'everConfirmed' | 'everVisited'>;

export interface StatusRequest {
  to: Status;
  confirmedAt?: string | null;
  visitDate?: string | null;
  cancelReason?: CancelReason | null;
  origin: Origin;
}

export type StatusError = 'CONFIRM_NEEDS_DATETIME' | 'CONFIRM_NEEDS_NEW_DATETIME' | 'VISIT_NEEDS_DATE' | 'VISIT_IN_FUTURE';
export type StatusResult = { patch: Partial<StatusState>; audit: AuditEntry[] } | { error: StatusError };

export const dateOfInstant = (iso: string | null): string | null => iso === null ? null : kstDateOf(new Date(iso));

function statusChanges(before: StatusState, after: StatusState): Changes {
  const changes: Changes = {};
  for (const key of ['status', 'confirmedAt', 'visitDate', 'cancelReason'] as const) {
    if (before[key] !== after[key]) {
      changes[key] = { old: before[key], new: after[key] };
    }
  }
  return changes;
}

export function applyStatusChange(r: StatusState, req: StatusRequest, today: string): StatusResult {
  if (r.status === req.to) return { patch: {}, audit: [] };

  const confirmedAt = req.to === 'confirmed' ? (req.confirmedAt ?? r.confirmedAt) : r.confirmedAt;
  let visitDate = r.visitDate;
  if (req.to === 'confirmed') {
    visitDate = dateOfInstant(confirmedAt);
    if (visitDate === null) return { error: 'CONFIRM_NEEDS_DATETIME' };
    if (req.confirmedAt == null && visitDate < today) return { error: 'CONFIRM_NEEDS_NEW_DATETIME' };
  } else if (req.to === 'visited') {
    const confirmedDate = dateOfInstant(r.confirmedAt);
    const scheduledDate = r.status === 'confirmed' ? confirmedDate : null;
    const known = [confirmedDate, r.visitDate].filter((date) => date !== null);
    visitDate = req.visitDate ?? scheduledDate ?? known.find((date) => date <= today)
      ?? (known.length > 0 || req.origin === 'inbox' ? today : null);
    if (visitDate === null) return { error: 'VISIT_NEEDS_DATE' };
    if (visitDate > today && visitDate !== scheduledDate) return { error: 'VISIT_IN_FUTURE' };
  } else if (req.to === 'reviewing') {
    visitDate = dateOfInstant(r.confirmedAt);
  }

  const after: StatusState = {
    status: req.to,
    confirmedAt,
    visitDate,
    cancelReason: req.to === 'cancelled' ? (req.cancelReason ?? null) : null,
    autoVisited: false,
    everConfirmed: r.everConfirmed || req.to === 'confirmed' || req.to === 'visited',
    everVisited: r.everVisited || req.to === 'visited',
  };
  return withAutoVisit(after, [
    { actorKind: 'user', origin: req.origin, action: 'status_changed', changes: statusChanges(r, after) },
  ], today);
}

export function shouldAutoVisit(r: Pick<StatusState, 'status' | 'visitDate'>, today: string): boolean {
  return r.status === 'confirmed' && r.visitDate !== null && r.visitDate < today;
}

export function autoVisitPatch(r: StatusState): { patch: Partial<StatusState>; audit: AuditEntry[] } {
  return {
    patch: { status: 'visited', autoVisited: true, everConfirmed: true, everVisited: true },
    audit: [{
      actorKind: 'auto',
      origin: 'system',
      action: 'status_changed',
      changes: { status: { old: r.status, new: 'visited' } },
    }],
  };
}

/** 지난 날짜의 확정 예약이면 자동 방문완료 변경과 기록을 더한다. */
export function withAutoVisit<P extends Partial<StatusState>>(
  after: StatusState & P, audit: AuditEntry[], today: string,
): { patch: StatusState & P; audit: AuditEntry[] } {
  if (!shouldAutoVisit(after, today)) return { patch: after, audit };

  const auto = autoVisitPatch(after);
  return { patch: { ...after, ...auto.patch }, audit: [...audit, ...auto.audit] };
}
