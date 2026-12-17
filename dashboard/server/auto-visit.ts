// 매일의 자동 방문완료(구조 문서 5-3, 6.8). 로그인한 사람 없이 도는 유일한 일이다.
// publicRoute 에는 ctx 가 없다. 비밀값을 확인한 뒤 여기서 { db, now } 를 만들어 runAutoVisit 하나만 부른다.
import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb, type Db } from '@/db/client';
import { addAudit, lockDueVisits, updateReservation } from '@/db/repos/reservations';
import { kstDateOf } from '@/domain/kst';
import { autoVisitPatch } from '@/domain/reservation-status';
import { loadCronSecret, loadJobSecret } from '@/lib/config';
import { log } from '@/lib/log';
import { appError } from './errors';
import type { RouteFn } from './http';

/** 트랜잭션 하나가 잠그는 예약 수. 그동안 그 예약을 고치는 사람은 기다린다. */
export const AUTO_VISIT_BATCH = 50;

/**
 * 방문일이 지난 확정 예약을 모두 방문완료(자동)로 바꾼다. 묶음마다 따로 저장하므로, 가운데서 끊기면
 * 앞의 묶음은 남고 다시 부르면 나머지를 한다. 여러 번 또는 동시에 불러도 예약마다 한 번만 바뀐다.
 */
export async function runAutoVisit({ db, now }: { db: Db; now: Date }): Promise<{ changed: number }> {
  const today = kstDateOf(now);
  const by = { userId: null, at: now };
  let changed = 0;
  for (;;) {
    const count = await db.transaction().execute(async (trx) => {
      const due = await lockDueVisits(trx, today, AUTO_VISIT_BATCH);
      for (const r of due) {
        const { patch, audit } = autoVisitPatch(r);
        await updateReservation(trx, r.id, patch, by);
        await addAudit(trx, r.id, audit, by);
      }
      return due.length;
    });
    changed += count;
    if (count < AUTO_VISIT_BATCH) return { changed };
  }
}

export interface AutoVisitDeps {
  secret: () => string;
  cronSecret: () => string;
  getDb: () => Db;
  now: () => Date;
}

export function createAutoVisitRoute(deps: Partial<AutoVisitDeps> = {}): RouteFn {
  const d: AutoVisitDeps = { secret: loadJobSecret, cronSecret: loadCronSecret, getDb, now: () => new Date(), ...deps };
  return async (req) => {
    // Vercel은 GET으로 호출한다. Next.js가 자동 연결한 HEAD 요청으로 변경을 실행하지 않는다.
    if (req.method !== 'GET' && req.method !== 'POST') return new Response(null, { status: 405 });
    assertJobSecret(req, req.method === 'GET' ? d.cronSecret : d.secret);
    const result = await runAutoVisit({ db: d.getDb(), now: d.now() });
    log.info({ code: 'AUTO_VISIT_DONE', count: result.changed });
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  };
}

export const autoVisitRoute = createAutoVisitRoute();

/** 다르면 401. 비밀값이 없거나 쓸 수 없을 때도 401 이고(닫힌 실패), 까닭은 로그의 code 로만 남는다. */
function assertJobSecret(req: Request, secret: () => string): void {
  let expected: string;
  try {
    expected = secret();
  } catch {
    log.error({ code: 'JOB_NOT_CONFIGURED' });
    throw appError('UNAUTHENTICATED');
  }
  // 길이가 다르면 timingSafeEqual 이 던진다. 해시로 길이를 맞춰, 걸린 시간이 값도 길이도 알려 주지 않게 한다.
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const cron = req.method === 'GET';
  const provided = req.headers.get(cron ? 'authorization' : 'x-job-secret') ?? '';
  const target = cron ? `Bearer ${expected}` : expected;
  if (!timingSafeEqual(digest(provided), digest(target))) throw appError('UNAUTHENTICATED');
}
