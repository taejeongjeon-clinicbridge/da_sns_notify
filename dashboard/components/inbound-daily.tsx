'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { InboundDay } from '@/domain/inbound';
import { addDays, kstDateOf } from '@/domain/kst';
import { api, ApiError, type Api } from '@/lib/client/api';

const DAYS = 30;

const COLUMNS = ['날짜', '인스타그램', '왓츠앱', '통합', '이름 미확인', '감지 시간'];

// 좁은 화면에서 칸이 줄어들면 한글이 한 글자씩 꺾인다. 꺾지 않고 표가 가로로 밀리게 한다.
const CELL_CLASS = 'whitespace-nowrap px-3 py-2 text-right first:text-left';

export type InboundDailyState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; days: InboundDay[] };

/** now 의 KST 날짜까지 30일을 읽는다. 던지지 않는다. */
export async function loadInboundDaily(get: Api['get'], now: Date): Promise<InboundDailyState> {
  try {
    const to = kstDateOf(now);
    const from = addDays(to, 1 - DAYS);
    const { days } = await get<{ days: InboundDay[] }>('/api/analytics/inbound-daily', { from, to });
    if (!Array.isArray(days) || days.length === 0) throw new Error('empty days');
    return { status: 'ready', days };
  } catch (err) {
    // ApiError 가 아닌 오류의 글에는 무엇이 들었는지 알 수 없어 그리지 않는다.
    if (!(err instanceof ApiError)) return { status: 'error', message: '서버 오류가 발생했습니다.' };
    // api 가 이미 로그인 화면으로 보내고 있다.
    if (err.status === 401) return { status: 'loading' };
    return { status: 'error', message: err.message };
  }
}

function formatDetected(minutes: number): string {
  return minutes > 0 && minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간`;
}

interface InboundDailyViewProps {
  state: InboundDailyState;
  onReload: () => void;
}

export function InboundDailyView({ state, onReload }: InboundDailyViewProps) {
  if (state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        불러오는 중…
      </p>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p role="alert" className="break-keep text-sm text-red-700">
          {state.message}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onReload}>
          다시 시도
        </Button>
      </div>
    );
  }

  // 서버는 이른 날짜부터 준다.
  const { days } = state;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm tabular-nums">{`${days[0].date} ~ ${days[days.length - 1].date} · ${days.length}일`}</p>
        <Button type="button" variant="outline" size="sm" onClick={onReload}>
          다시 읽기
        </Button>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="inbound-daily"
        className="overflow-x-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <table className="w-full text-sm tabular-nums">
          <thead className="bg-muted">
            <tr>
              {COLUMNS.map((label) => (
                <th key={label} scope="col" className={`${CELL_CLASS} font-medium`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((day) => (
              <tr key={day.date} className="border-t">
                <th scope="row" className={`${CELL_CLASS} font-normal`}>
                  {day.date}
                </th>
                <td className={CELL_CLASS}>{day.instagram}</td>
                <td className={CELL_CLASS}>{day.whatsapp}</td>
                <td className={CELL_CLASS}>{day.instagram + day.whatsapp}</td>
                <td className={CELL_CLASS}>{day.unnamedInstagram + day.unnamedWhatsapp}</td>
                <td className={CELL_CLASS}>{formatDetected(day.detectedMinutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 오늘까지 30일의 날짜별 인입. page 가 서버에서 그린 글은 로그인하지 않은 사람도 받으므로 브라우저에서 읽는다. */
export function InboundDaily() {
  const [state, setState] = useState<InboundDailyState>({ status: 'loading' });
  const [reloads, setReloads] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const focusBack = useRef(false);

  useEffect(() => {
    let active = true;
    void loadInboundDaily(api.get, new Date()).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [reloads]);

  useEffect(() => {
    if (state.status === 'loading' || !focusBack.current) return;
    focusBack.current = false;
    if (document.activeElement === document.body) box.current?.querySelector('button')?.focus();
  }, [state]);

  function reload() {
    focusBack.current = true;
    setState({ status: 'loading' });
    setReloads((n) => n + 1);
  }

  return (
    <div ref={box}>
      <InboundDailyView state={state} onReload={reload} />
    </div>
  );
}
