import { describe, expect, it } from 'vitest';
import { beatWindow, coveredMinutesByDay, lowDetectionDays, type DateRange } from './detection';

const kst = (s: string): Date => new Date(s + '+09:00');
const DAY: DateRange = { from: '2026-12-16', to: '2026-12-16' };
const MINUTE_MS = 60_000;

/** 12-16 의 시각들. 날짜까지 적은 것은 그대로 쓴다. */
const at = (...times: string[]): Date[] => times.map((t) => kst(t.includes('T') ? t : `2026-12-16T${t}`));
const covered = (beats: Date[], range: DateRange = DAY) => Object.fromEntries(coveredMinutesByDay(beats, range));

/** 거꾸로 된 범위와, 어느 한쪽이 없는 날짜인 범위를 곧바로 거절하는지 본다. 글까지 보아 한참 돌다 던지는 것과 가른다. */
function expectRejectsBadRange(read: (range: DateRange) => unknown): void {
  expect(() => read({ from: '2026-12-17', to: '2026-12-16' })).toThrow(new RangeError('Range ends before it starts'));
  for (const bad of ['2026-12-99', '2026-02-30', 'bad']) {
    expect(() => read({ ...DAY, from: bad })).toThrow(new RangeError('Invalid date'));
    expect(() => read({ ...DAY, to: bad })).toThrow(new RangeError('Invalid date'));
  }
  expect(() => read(DAY)).not.toThrow();
}

describe('coveredMinutesByDay', () => {
  it('1. 신호가 없거나 하나면 0분이고, 이어지면 처음부터 끝까지다', () => {
    expect(covered([])).toEqual({ '2026-12-16': 0 });
    expect(covered(at('10:00'))).toEqual({ '2026-12-16': 0 });
    expect(covered(at('10:00', '10:05', '10:10'))).toEqual({ '2026-12-16': 10 });
  });

  it('2. 사이가 정확히 15분이면 감지한 것이고 1ms 라도 넘으면 0이다. gapMin 을 주면 그 값으로 본다', () => {
    expect(covered(at('10:00', '10:15'))).toEqual({ '2026-12-16': 15 });
    expect(covered(at('10:00:00.000', '10:15:00.001'))).toEqual({ '2026-12-16': 0 });
    expect(covered(at('10:00', '10:05', '10:21', '10:26'))).toEqual({ '2026-12-16': 10 });
    expect(coveredMinutesByDay(at('10:00', '10:05', '10:11'), DAY, 5).get('2026-12-16')).toBe(5);
  });

  it('3. KST 자정을 걸친 구간은 두 날에 나눠 더하고, 범위의 날짜만 이른 것부터 낸다. 틀린 범위는 RangeError', () => {
    const beats = at('2026-12-15T23:55', '00:05', '23:50', '2026-12-17T00:00', '2026-12-17T00:02');
    const range = { from: '2026-12-15', to: '2026-12-17' };

    expect(covered(beats, range)).toEqual({ '2026-12-15': 5, '2026-12-16': 15, '2026-12-17': 2 });
    expect([...coveredMinutesByDay(beats, range).keys()]).toEqual(['2026-12-15', '2026-12-16', '2026-12-17']);
    expect(covered(beats)).toEqual({ '2026-12-16': 15 });

    expectRejectsBadRange((r) => coveredMinutesByDay(beats, r));
  });

  it('4. 순서가 없고 같은 시각이 있어도 되고, 밀리초로 더한 뒤 분으로 내린다. 입력은 그대로다', () => {
    const beats = at('10:10', '10:00', '10:05', '10:05', '10:05:30');
    const before = [...beats];
    expect(covered(beats)).toEqual({ '2026-12-16': 10 });
    expect(beats).toEqual(before);

    const allDay = Array.from({ length: 289 }, (_, i) => new Date(kst('2026-12-16T00:00').getTime() + i * 5 * MINUTE_MS));
    expect(covered(allDay)).toEqual({ '2026-12-16': 1440 });
    expect(covered(at('10:00:00', '10:01:59'))).toEqual({ '2026-12-16': 1 });
  });
});

describe('beatWindow', () => {
  it('5. 첫날 0시와 마지막 날의 다음 0시에서 gapMin 분씩 넓다. 틀린 범위는 RangeError', () => {
    expect(beatWindow(DAY)).toEqual({
      from: new Date('2026-12-15T14:45:00.000Z'),
      to: new Date('2026-12-16T15:15:00.000Z'),
    });
    expect(beatWindow({ from: '2026-12-30', to: '2027-01-02' }, 0)).toEqual({
      from: kst('2026-12-30T00:00'),
      to: kst('2027-01-03T00:00'),
    });

    expectRejectsBadRange((r) => beatWindow(r));
  });
});

describe('lowDetectionDays', () => {
  it('6. 기준보다 적은 날만 낸다. 기준과 같으면 빠진다', () => {
    const minutes = new Map([
      ['2026-12-14', 239],
      ['2026-12-15', 240],
      ['2026-12-16', 0],
    ]);
    expect(lowDetectionDays(minutes)).toEqual(['2026-12-14', '2026-12-16']);
    expect(lowDetectionDays(minutes, 1)).toEqual(['2026-12-16']);
  });
});
