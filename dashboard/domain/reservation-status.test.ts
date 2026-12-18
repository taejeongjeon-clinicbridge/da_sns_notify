import { describe, expect, it } from 'vitest';
import { applyStatusChange, autoVisitPatch, shouldAutoVisit } from './reservation-status';
import type { StatusState } from './reservation-status';
import { STATUSES } from './schemas/reservation';

const TODAY = '2026-12-16';
const TODAY_START = '2026-12-15T15:00:00.000Z';
const YESTERDAY_END = '2026-12-15T14:59:59.999Z';
const FUTURE_AT = '2026-12-20T05:00Z';
const EARLIER_VISIT = '2026-12-14';

const reviewing: StatusState = {
  status: 'reviewing',
  confirmedAt: null,
  visitDate: null,
  cancelReason: null,
  autoVisited: false,
  everConfirmed: false,
  everVisited: false,
};
const confirmed: StatusState = {
  ...reviewing,
  status: 'confirmed',
  confirmedAt: TODAY_START,
  visitDate: TODAY,
  everConfirmed: true,
};
const visited: StatusState = { ...confirmed, status: 'visited', autoVisited: true, everVisited: true };
const autoAudit = {
  actorKind: 'auto',
  origin: 'system',
  action: 'status_changed',
  changes: { status: { old: 'confirmed', new: 'visited' } },
};

describe('예약 상태 변경', () => {
  it.each(STATUSES)('1. 같은 상태(%s)는 추가 값을 보내도 그대로 둔다', (status) => {
    expect(applyStatusChange({ ...reviewing, status }, {
      to: status,
      confirmedAt: FUTURE_AT,
      visitDate: '2026-12-17',
      cancelReason: 'other',
      origin: 'web',
    }, TODAY)).toEqual({ patch: {}, audit: [] });
  });

  it('2. 확정에는 받은 일시를 먼저 쓰고, 둘 다 없으면 오류를 돌려준다', () => {
    const req = { to: 'confirmed', origin: 'web' } as const;
    expect(applyStatusChange(reviewing, { ...req, confirmedAt: TODAY_START }, TODAY))
      .toMatchObject({ patch: confirmed });
    const existing = { ...reviewing, confirmedAt: TODAY_START, visitDate: TODAY };
    expect(applyStatusChange(existing, req, TODAY)).toEqual({
      patch: confirmed,
      audit: [{
        actorKind: 'user',
        origin: 'web',
        action: 'status_changed',
        changes: { status: { old: 'reviewing', new: 'confirmed' } },
      }],
    });
    const later = '2026-12-20T15:00Z';
    expect(applyStatusChange(existing, { ...req, confirmedAt: later }, TODAY)).toMatchObject({
      patch: { ...confirmed, confirmedAt: later, visitDate: '2026-12-21' },
    });
    for (const confirmedAt of [undefined, null]) {
      expect(applyStatusChange(reviewing, { ...req, confirmedAt }, TODAY))
        .toEqual({ error: 'CONFIRM_NEEDS_DATETIME' });
    }
  });

  it('3. 새 일시가 한국 시간으로 어제면 확정과 자동 방문완료를 차례로 기록한다', () => {
    const req = { to: 'confirmed', origin: 'web' } as const;
    expect(applyStatusChange(reviewing, { ...req, confirmedAt: YESTERDAY_END }, TODAY)).toEqual({
      patch: { ...visited, confirmedAt: YESTERDAY_END, visitDate: '2026-12-15' },
      audit: [{
        actorKind: 'user',
        origin: 'web',
        action: 'status_changed',
        changes: {
          status: { old: 'reviewing', new: 'confirmed' },
          confirmedAt: { old: null, new: YESTERDAY_END },
          visitDate: { old: null, new: '2026-12-15' },
        },
      }, autoAudit],
    });
    expect(applyStatusChange({ ...visited, confirmedAt: YESTERDAY_END }, req, TODAY))
      .toEqual({ error: 'CONFIRM_NEEDS_NEW_DATETIME' });
    const result = applyStatusChange(visited, req, TODAY);
    expect(result).toMatchObject({ patch: { ...confirmed, everVisited: true } });
    expect('audit' in result && result.audit).toHaveLength(1);
  });

  it('4. 확정 예약은 미래라도 예약일을 방문일로 사용하고 다른 미래 날짜는 막는다', () => {
    const req = { to: 'visited', origin: 'web' } as const;
    const manual = { status: 'visited', autoVisited: false, everConfirmed: true, everVisited: true };
    expect(applyStatusChange(reviewing, { ...req, visitDate: EARLIER_VISIT }, TODAY))
      .toMatchObject({ patch: { ...manual, visitDate: EARLIER_VISIT } });
    expect(applyStatusChange(confirmed, req, TODAY))
      .toMatchObject({ patch: { ...manual, visitDate: TODAY } });
    expect(applyStatusChange(reviewing, { ...req, origin: 'inbox' }, TODAY))
      .toMatchObject({ patch: { ...manual, visitDate: TODAY } });
    expect(applyStatusChange(reviewing, req, TODAY)).toEqual({ error: 'VISIT_NEEDS_DATE' });

    const future = { ...confirmed, confirmedAt: FUTURE_AT, visitDate: '2026-12-20' };
    for (const origin of ['inbox', 'web'] as const) {
      for (const visitDate of [undefined, future.visitDate]) {
        expect(applyStatusChange(future, { ...req, origin, visitDate }, TODAY))
          .toMatchObject({ patch: { ...manual, confirmedAt: FUTURE_AT, visitDate: future.visitDate } });
      }
    }
    expect(applyStatusChange(future, { ...req, visitDate: '2026-12-17' }, TODAY))
      .toEqual({ error: 'VISIT_IN_FUTURE' });
    expect(applyStatusChange(future, { ...req, visitDate: TODAY }, TODAY))
      .toMatchObject({ patch: { ...manual, visitDate: TODAY } });

    for (const [confirmedAt, visitDate] of [[null, EARLIER_VISIT], [FUTURE_AT, EARLIER_VISIT], [TODAY_START, TODAY]]) {
      const cancelled: StatusState = {
        ...reviewing, status: 'cancelled', confirmedAt, visitDate: EARLIER_VISIT, cancelReason: 'other',
      };
      expect(applyStatusChange(cancelled, req, TODAY))
        .toMatchObject({ patch: { ...manual, visitDate, cancelReason: null } });
    }
  });

  it('5. 취소하면 사유를 남기고, 검토중으로 돌아가면 확정 일시에 방문일을 맞춘다', () => {
    const req = { to: 'cancelled', origin: 'web' } as const;
    const earlier = { ...visited, visitDate: EARLIER_VISIT };
    const cancelled = { ...earlier, status: 'cancelled', cancelReason: 'no_show', autoVisited: false } as const;
    expect(applyStatusChange(earlier, { ...req, cancelReason: 'no_show' }, TODAY)).toEqual({
      patch: cancelled,
      audit: [{
        actorKind: 'user',
        origin: 'web',
        action: 'status_changed',
        changes: {
          status: { old: 'visited', new: 'cancelled' },
          cancelReason: { old: null, new: 'no_show' },
        },
      }],
    });
    expect(applyStatusChange(earlier, req, TODAY)).toMatchObject({ patch: { ...cancelled, cancelReason: null } });

    const reopen = { to: 'reviewing', origin: 'web' } as const;
    expect(applyStatusChange(cancelled, reopen, TODAY)).toMatchObject({
      patch: { ...cancelled, status: 'reviewing', visitDate: TODAY, cancelReason: null },
    });
    expect(applyStatusChange({ ...cancelled, confirmedAt: null }, reopen, TODAY))
      .toMatchObject({ patch: { status: 'reviewing', visitDate: null, cancelReason: null } });
  });

  it('6. 방문일이 지난 확정 예약만 자동 전환 대상이다', () => {
    expect(shouldAutoVisit(confirmed, TODAY)).toBe(false);
    expect(shouldAutoVisit(confirmed, '2026-12-17')).toBe(true);
    expect(shouldAutoVisit({ ...confirmed, visitDate: null }, '2026-12-17')).toBe(false);
    for (const status of ['reviewing', 'visited', 'cancelled'] as const) {
      expect(shouldAutoVisit({ status, visitDate: TODAY }, '2026-12-17')).toBe(false);
    }
  });

  it('7. 자동 전환은 상태와 도달 여부를 바꾸고 상태 변경만 기록한다', () => {
    expect(autoVisitPatch(confirmed)).toEqual({
      patch: { status: 'visited', autoVisited: true, everConfirmed: true, everVisited: true },
      audit: [autoAudit],
    });
  });
});
