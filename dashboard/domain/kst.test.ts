import { describe, expect, it } from 'vitest';
import {
  addDays,
  ageOn,
  kstDateOf,
  kstHourOf,
  kstStartOf,
  kstWallToInstant,
  kstWeekdayOf,
} from './kst';

describe('kstDateOf', () => {
  it('1. KST 23:59 는 그날이다', () => {
    expect(kstDateOf(new Date('2026-12-15T14:59:00.000Z'))).toBe('2026-12-15');
  });

  it('2. KST 00:01 과 00:00 은 다음 날이다', () => {
    expect(kstDateOf(new Date('2026-12-15T15:01:00.000Z'))).toBe('2026-12-16');
    expect(kstDateOf(new Date('2026-12-15T15:00:00.000Z'))).toBe('2026-12-16');
  });

  it('3. 해와 윤일을 넘는다', () => {
    expect(kstDateOf(new Date('2026-12-31T15:00:00.000Z'))).toBe('2027-01-01');
    expect(kstDateOf(new Date('2028-02-28T15:00:00.000Z'))).toBe('2028-02-29');
  });

  it('4. Invalid Date 는 RangeError', () => {
    expect(() => kstDateOf(new Date(NaN))).toThrow(RangeError);
  });

  it('KST 23:59:59.999 도 그날이다', () => {
    expect(kstDateOf(new Date('2026-12-15T14:59:59.999Z'))).toBe('2026-12-15');
  });

  it('KST 로 옮겨 Date 범위를 넘으면 RangeError', () => {
    expect(() => kstDateOf(new Date(8.64e15))).toThrow(RangeError);
  });
});

describe('kstStartOf', () => {
  it('5. KST 날짜의 00:00 인 순간', () => {
    expect(kstStartOf('2026-12-16').toISOString()).toBe('2026-12-15T15:00:00.000Z');
  });

  it('6. 없는 날짜와 어긋난 글자는 RangeError', () => {
    expect(() => kstStartOf('2026-02-30')).toThrow(RangeError);
    expect(() => kstStartOf('2026-2-3')).toThrow(RangeError);
    expect(() => kstStartOf('')).toThrow(RangeError);
  });

  it('7. kstDateOf(kstStartOf(d)) 는 d 로 돌아온다', () => {
    for (const d of ['2026-01-01', '2026-12-31', '2028-02-29']) {
      expect(kstDateOf(kstStartOf(d))).toBe(d);
    }
  });

  it('0000–0099년도 실제 날짜로 읽는다', () => {
    expect(() => kstStartOf('0099-12-31')).not.toThrow();
    expect(kstDateOf(kstStartOf('0001-01-01'))).toBe('0001-01-01');
  });
});

describe('kstWallToInstant', () => {
  it('8. 벽시계 글자를 KST 로 읽는다', () => {
    expect(kstWallToInstant('2026-12-16T14:00').toISOString()).toBe('2026-12-16T05:00:00.000Z');
    expect(kstWallToInstant('2026-12-16T00:30').toISOString()).toBe('2026-12-15T15:30:00.000Z');
  });

  it('9. 24시, 공백 구분, 초가 붙은 글자는 RangeError', () => {
    expect(() => kstWallToInstant('2026-12-16T24:00')).toThrow(RangeError);
    expect(() => kstWallToInstant('2026-12-16 14:00')).toThrow(RangeError);
    expect(() => kstWallToInstant('2026-12-16T14:00:00')).toThrow(RangeError);
  });

  it('없는 날짜와 60분은 RangeError', () => {
    expect(() => kstWallToInstant('2026-02-30T10:00')).toThrow(RangeError);
    expect(() => kstWallToInstant('2026-12-16T14:60')).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it('10. 달력 날짜에 n 일을 더한다', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-12-16', 0)).toBe('2026-12-16');
    expect(() => addDays('2026-12-16', 1.5)).toThrow(RangeError);
  });

  it('n 이 NaN 이나 Infinity 면, 날짜가 없는 날이면 RangeError', () => {
    expect(() => addDays('2026-12-16', NaN)).toThrow(RangeError);
    expect(() => addDays('2026-12-16', Infinity)).toThrow(RangeError);
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
  });

  it('결과는 0000–9999년이다', () => {
    expect(addDays('0100-01-01', -1)).toBe('0099-12-31');
    expect(() => addDays('9999-12-31', 1)).toThrow(RangeError);
  });
});

describe('kstHourOf', () => {
  it('11. KST 의 시(0..23)', () => {
    expect(kstHourOf(new Date('2026-12-15T15:01:00.000Z'))).toBe(0);
    expect(kstHourOf(new Date('2026-12-15T14:59:00.000Z'))).toBe(23);
    expect(kstHourOf(new Date('2026-12-16T05:00:00.000Z'))).toBe(14);
  });

  it('Invalid Date 와 KST 로 옮겨 Date 범위를 넘는 순간은 RangeError', () => {
    expect(() => kstHourOf(new Date(NaN))).toThrow(RangeError);
    expect(() => kstHourOf(new Date(8.64e15))).toThrow(RangeError);
  });
});

describe('kstWeekdayOf', () => {
  it('12. 월 = 0 … 일 = 6', () => {
    expect(kstWeekdayOf('2026-12-14')).toBe(0);
    expect(kstWeekdayOf('2026-12-16')).toBe(2);
    expect(kstWeekdayOf('2026-12-20')).toBe(6);
    expect(kstWeekdayOf('2026-11-30')).toBe(0);
  });

  it('없는 날짜는 RangeError', () => {
    expect(() => kstWeekdayOf('2026-02-30')).toThrow(RangeError);
  });
});

describe('ageOn', () => {
  it('13. 만 나이. 2월 29일생은 평년에 3월 1일에 한 살을 먹는다', () => {
    expect(ageOn('2000-12-16', '2026-12-16')).toBe(26);
    expect(ageOn('2000-12-17', '2026-12-16')).toBe(25);
    expect(ageOn('2000-02-29', '2026-02-28')).toBe(25);
    expect(ageOn('2000-02-29', '2026-03-01')).toBe(26);
    expect(ageOn('2026-12-16', '2026-12-16')).toBe(0);
    expect(() => ageOn('2027-01-01', '2026-12-16')).toThrow(RangeError);
  });

  it('1970년 이전 생년월일', () => {
    expect(ageOn('1955-03-10', '2026-03-09')).toBe(70);
  });

  it('없는 날짜는 RangeError', () => {
    expect(() => ageOn('2000-02-30', '2026-12-16')).toThrow(RangeError);
    expect(() => ageOn('2000-12-16', '2026-13-01')).toThrow(RangeError);
  });
});
