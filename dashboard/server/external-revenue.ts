// 외부(Apps Script 등)에서 읽는 매출 집계. 로그인 대신 전용 API 키를 확인한다.
// 세는 규칙은 분석 화면과 같은 domain/ 함수를 쓰고, 고객 정보가 없는 합계만 내보낸다.
import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb, type Db } from '@/db/client';
import { analyticsRows } from '@/db/repos/analytics';
import { analyticsSeries } from '@/domain/analytics-series';
import { kstDateOf } from '@/domain/kst';
import { cards, isConfirmedAwaitingVisit } from '@/domain/metrics';
import { resolvePeriod } from '@/domain/period';
import { externalRevenueQuerySchema } from '@/domain/schemas/analytics';
import { loadRevenueApiKey } from '@/lib/config';
import { log } from '@/lib/log';
import { appError } from './errors';
import { parseInput, type RouteFn } from './http';

export interface ExternalRevenueDeps {
  apiKey: () => string;
  getDb: () => Db;
  now: () => Date;
}

export function createExternalRevenueRoute(deps: Partial<ExternalRevenueDeps> = {}): RouteFn {
  const d: ExternalRevenueDeps = { apiKey: loadRevenueApiKey, getDb, now: () => new Date(), ...deps };
  return async (req) => {
    assertApiKey(req, d.apiKey);
    const query = parseInput(externalRevenueQuerySchema, Object.fromEntries(new URL(req.url).searchParams));
    const today = kstDateOf(d.now());
    const { from, to } = query.from && query.to
      ? { from: query.from, to: query.to }
      : resolvePeriod('thisMonth', today);
    const { basis, channel } = query;
    const filter = { from, to, basis, channel };
    const input = { reservations: await analyticsRows(d.getDb(), from, to), cells: [], unnamed: [], beats: [] };
    const { revenue, visited, confirmed, averageTicket } = cards(input, filter);
    // 예약 관리 화면의 매출은 방문완료(revenue)에 확정을 더한 값이라 확정 금액을 따로 낸다.
    const confirmedRevenue = input.reservations
      .filter((row) => isConfirmedAwaitingVisit(row, filter))
      .reduce((sum, row) => sum + BigInt(row.amount ?? 0), 0n);
    const { series, notices } = analyticsSeries(input, filter, 'day', today);

    // 시트에서 바로 계산할 수 있게 금액을 숫자로 낸다.
    return Response.json({
      from, to, basis, channel, currency: 'KRW',
      total: {
        revenue: Number(revenue),
        visited,
        confirmedRevenue: Number(confirmedRevenue),
        confirmed,
        averageTicket: averageTicket === null ? null : Number(averageTicket),
        visitsWithoutAmount: notices.visitsWithoutAmount,
      },
      daily: series.performance.map((day) => ({
        date: day.key, revenue: Number(day.revenue), visited: day.visited, visitsWithoutAmount: day.visitsWithoutAmount,
      })),
    });
  };
}

export const externalRevenueRoute = createExternalRevenueRoute();

/** 다르면 401. 키가 설정되지 않았을 때도 401 이고, 까닭은 로그의 code 로만 남는다. */
function assertApiKey(req: Request, apiKey: () => string): void {
  let expected: string;
  try {
    expected = apiKey();
  } catch {
    log.error({ code: 'REVENUE_API_NOT_CONFIGURED' });
    throw appError('UNAUTHENTICATED', 'API 키를 확인해 주세요.');
  }
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const provided = req.headers.get('authorization') ?? '';
  if (!timingSafeEqual(digest(provided), digest(`Bearer ${expected}`))) {
    throw appError('UNAUTHENTICATED', 'API 키를 확인해 주세요.');
  }
}
