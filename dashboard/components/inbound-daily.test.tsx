import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { InboundDay } from '@/domain/inbound';
import { ApiError, type Api } from '@/lib/client/api';
import { InboundDaily, InboundDailyView, loadInboundDaily, type InboundDailyState } from './inbound-daily';

const day = (date: string, o: Partial<InboundDay> = {}): InboundDay => ({
  date,
  instagram: 0,
  whatsapp: 0,
  unnamedInstagram: 0,
  unnamedWhatsapp: 0,
  detectedMinutes: 0,
  ...o,
});

const NOW = new Date('2026-12-15T15:00:00.000Z'); // KST 12-16 00:00

const render = (state: InboundDailyState) => renderToStaticMarkup(<InboundDailyView state={state} onReload={() => {}} />);

/** 표의 줄마다 칸의 글. */
const rowsOf = (html: string): string[] =>
  [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(([, row]) =>
    [...row.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map(([, text]) => text).join(', '),
  );

const failing = (err: unknown) => vi.fn().mockRejectedValue(err) as Api['get'];

describe('날짜별 인입 표', () => {
  it('1. 최근 날짜부터 그리고, 통합과 이름 미확인을 따로 세고, 감지 시간은 1시간부터 시간으로 내린다', () => {
    const days = [
      day('2026-12-14', { detectedMinutes: 59 }),
      day('2026-12-15', { instagram: 3, whatsapp: 4, unnamedInstagram: 1, unnamedWhatsapp: 2, detectedMinutes: 239 }),
      day('2026-12-16', { detectedMinutes: 1440 }),
    ];

    const html = render({ status: 'ready', days });

    expect(rowsOf(html)).toEqual([
      '날짜, 인스타그램, 왓츠앱, 통합, 이름 미확인, 감지 시간',
      '2026-12-16, 0, 0, 0, 0, 24시간',
      '2026-12-15, 3, 4, 7, 3, 3시간',
      '2026-12-14, 0, 0, 0, 0, 59분',
    ]);
    expect(html).toContain('2026-12-14 ~ 2026-12-16 · 3일');
    expect(html).toContain('다시 읽기');
    expect(html).toContain('overflow-x-auto');
    expect(html).toContain('tabindex="0" role="region" aria-labelledby="inbound-daily"');
    expect(html.match(/<th scope="col"/g)).toHaveLength(6);
    expect(html.match(/<th scope="row"/g)).toHaveLength(3);
    // 그리면서 받은 배열을 뒤집으면 다시 그릴 때마다 순서가 바뀐다.
    expect(days[0].date).toBe('2026-12-14');
    // 감지하지 못한 날은 0분이 아니라 0시간이고, 60분부터 시간이다.
    expect(rowsOf(render({ status: 'ready', days: [day('2026-12-15', { detectedMinutes: 60 }), day('2026-12-16')] }))).toEqual([
      expect.any(String),
      '2026-12-16, 0, 0, 0, 0, 0시간',
      '2026-12-15, 0, 0, 0, 0, 1시간',
    ]);
  });

  it('2. 불러오는 중과 오류를 알리고, 첫 그리기는 불러오는 중이다', () => {
    expect(render({ status: 'loading' })).toMatch(/<p role="status"[^>]*>불러오는 중…<\/p>/);

    const error = render({ status: 'error', message: '서버에 연결하지 못했습니다.' });
    expect(error).toContain('role="alert"');
    expect(error).toContain('서버에 연결하지 못했습니다.');
    expect(error).toContain('다시 시도');

    expect(renderToStaticMarkup(<InboundDaily />)).toContain('불러오는 중…');
  });

  it('3. KST 오늘까지 30일을 한 번 읽는다', async () => {
    const days = [day('2026-12-16', { instagram: 1 })];
    const get = vi.fn().mockResolvedValue({ days });

    const state = await loadInboundDaily(get as Api['get'], NOW);

    expect(state).toEqual({ status: 'ready', days });
    expect(get.mock.calls).toEqual([['/api/analytics/inbound-daily', { from: '2026-11-17', to: '2026-12-16' }]]);
  });

  it('4. 실패하면 ApiError 의 글만 보이고, 401 은 불러오는 중으로 두고, 그 밖의 오류의 글은 감춘다', async () => {
    const offline = new ApiError('NETWORK', 0, '서버에 연결하지 못했습니다.');
    expect(await loadInboundDaily(failing(offline), NOW)).toEqual({
      status: 'error',
      message: '서버에 연결하지 못했습니다.',
    });

    const unauthenticated = new ApiError('UNAUTHENTICATED', 401, 'x');
    expect(await loadInboundDaily(failing(unauthenticated), NOW)).toEqual({ status: 'loading' });

    expect(await loadInboundDaily(failing(new TypeError('Emily Carter')), NOW)).toEqual({
      status: 'error',
      message: '서버 오류가 발생했습니다.',
    });
    for (const reply of [{ days: [] }, {}]) {
      expect(await loadInboundDaily(vi.fn().mockResolvedValue(reply) as Api['get'], NOW)).toEqual({
        status: 'error',
        message: '서버 오류가 발생했습니다.',
      });
    }
  });
});
