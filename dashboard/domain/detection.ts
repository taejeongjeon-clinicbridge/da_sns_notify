// 감지 시간의 규칙(기획서 5-4, 구조 문서 6장 detection.ts). 감지 신호는 5분마다 온다.
// 이웃한 두 신호의 사이가 gapMin 분을 넘으면 그 구간은 감지가 멈춘 것이다.

import { addDays, kstDateOf, kstStartOf } from './kst';

const MINUTE_MS = 60_000;

/** 양 끝을 넣은 KST 날짜. */
export interface DateRange {
  from: string;
  to: string;
}

/** 없는 날짜이거나 거꾸로면 RangeError. 그냥 세면 빈 결과가 "감지가 모자란 날 없음"으로 읽힌다. */
function assertRange(range: DateRange): void {
  if (kstStartOf(range.from) > kstStartOf(range.to)) throw new RangeError('Range ends before it starts');
}

/** range 의 감지 시간을 셀 때 읽어야 하는 신호의 범위. 자정을 걸친 구간은 바깥쪽 신호도 있어야 안다. */
export function beatWindow(range: DateRange, gapMin = 15): { from: Date; to: Date } {
  assertRange(range);
  const gapMs = gapMin * MINUTE_MS;
  return {
    from: new Date(kstStartOf(range.from).getTime() - gapMs),
    to: new Date(kstStartOf(addDays(range.to, 1)).getTime() + gapMs),
  };
}

/** range 의 날짜마다 감지한 분. 이른 날짜부터이고 감지하지 못한 날은 0이다. */
export function coveredMinutesByDay(beats: Date[], range: DateRange, gapMin = 15): Map<string, number> {
  assertRange(range);
  const msByDay = new Map<string, number>();
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) msByDay.set(day, 0);

  const times = beats.map((beat) => beat.getTime()).sort((a, b) => a - b);
  for (let i = 1; i < times.length; i++) {
    const end = times[i];
    let start = times[i - 1];
    if (end - start > gapMin * MINUTE_MS) continue;
    // KST 자정마다 끊어 그날에 더한다.
    while (start < end) {
      const day = kstDateOf(new Date(start));
      const stop = Math.min(end, kstStartOf(addDays(day, 1)).getTime());
      const ms = msByDay.get(day);
      if (ms !== undefined) msByDay.set(day, ms + stop - start);
      start = stop;
    }
  }

  // 구간마다 내리면 조각이 많은 날일수록 줄어든다. 다 더한 뒤 한 번만 내린다.
  return new Map([...msByDay].map(([day, ms]) => [day, Math.floor(ms / MINUTE_MS)]));
}

/** 감지 시간이 thresholdMin 분보다 적은 날. */
export function lowDetectionDays(minutesByDay: Map<string, number>, thresholdMin = 240): string[] {
  return [...minutesByDay].filter(([, minutes]) => minutes < thresholdMin).map(([day]) => day);
}
