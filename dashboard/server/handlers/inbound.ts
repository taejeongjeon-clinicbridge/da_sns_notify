// 인입 묶음을 저장한다(구조 문서 5-2). 항목마다 따로 저장하고 결과도 항목마다 돌려준다.
// 익스텐션은 retry 가 아닌 항목을 대기열에서 지운다. 다시 보내면 저장될 수 있는 항목에 다른 답을 하면 그 인입을 잃는다.

import { saveBeat, saveNamed, saveUnnamed } from '@/db/repos/inbound';
import { namedKey, resolveDetectedAt } from '@/domain/inbound';
import { kstDateOf } from '@/domain/kst';
import { inboundItemSchema, type Heartbeat } from '@/domain/schemas/inbound';
import { log } from '@/lib/log';
import type { Ctx } from '@/server/http';

type Outcome =
  | { status: 'accepted' | 'duplicate' | 'retry' }
  | { status: 'rejected'; reason: 'TOO_OLD' | 'INVALID' };
type ItemResult = { id: string | null } & Outcome;

const INVALID: Outcome = { status: 'rejected', reason: 'INVALID' };
const RETRY: Outcome = { status: 'retry' };

/** results 는 items 와 길이와 순서가 같다. 저장하다 난 오류는 던지지 않고 그 항목의 결과로 답한다. */
export async function inboundBatchHandler(
  ctx: Ctx,
  input: { items: unknown[] },
): Promise<{ serverTime: string; results: ItemResult[] }> {
  const results: ItemResult[] = [];
  let down = false;
  for (const raw of input.items) {
    const id = idOf(raw);
    if (down) {
      results.push({ id, ...RETRY });
      continue;
    }
    try {
      results.push({ id, ...(await saveItem(ctx, raw)) });
    } catch (err) {
      log.debugError(err);
      const fault = faultOf(err);
      // 접속 시도 하나가 5초, 질의 하나가 4초까지 걸린다(db/client.ts). 계속하면 익스텐션의 10초를 넘어 이미 저장한 결과도 전하지 못한다.
      down = fault === 'down';
      results.push({ id, ...(fault === 'value' ? INVALID : RETRY) });
    }
  }

  // 응답은 200 이라 저장 실패는 이 로그로만 보인다.
  const retried = results.filter((r) => r.status === 'retry').length;
  const rejected = results.filter((r) => r.status === 'rejected').length;
  if (retried > 0) log.error({ code: down ? 'INBOUND_DB_DOWN' : 'INBOUND_RETRY', count: retried });
  if (rejected > 0) log.warn({ code: 'INBOUND_REJECTED', count: rejected });

  return { serverTime: ctx.now.toISOString(), results };
}

/** 받은 id 그대로. 익스텐션이 어느 항목의 결과인지 알아보게, 형식이 틀린 id 도 돌려준다. */
function idOf(raw: unknown): string | null {
  const id = (raw as { id?: unknown } | null)?.id;
  return typeof id === 'string' ? id : null;
}

async function saveItem(ctx: Ctx, raw: unknown): Promise<Outcome> {
  const parsed = inboundItemSchema.safeParse(raw);
  if (!parsed.success) return INVALID;
  const item = parsed.data;

  const resolved = resolveDetectedAt(item.detectedAt, ctx.now);
  if ('reject' in resolved) return { status: 'rejected', reason: resolved.reject };
  const { at } = resolved;
  const reportedBy = ctx.identity.userId;

  if (item.kind === 'named') {
    return { status: await saveNamed(ctx.db, { ...namedKey({ ...item, at }), at, reportedBy }) };
  }
  return {
    status: await saveUnnamed(ctx.db, {
      clientId: item.id,
      kstDate: kstDateOf(at),
      assetId: item.assetId,
      channel: item.channel,
      count: item.count,
      at,
      reportedBy,
    }),
  };
}

function faultOf(err: unknown): 'value' | 'down' | 'other' {
  // 코드의 버그다. 접속 실패로 보면 한 항목이 뒤의 모든 항목을 막는다. localhost 의 접속 거절인 AggregateError 는 여기에 들지 않는다
  if ([TypeError, RangeError, ReferenceError, SyntaxError].some((type) => err instanceof type)) return 'other';
  const code = (err as { code?: unknown } | null)?.code;
  // SQLSTATE 가 없으면 DB 가 답한 것이 아니다(접속 거절·시간 초과·끊긴 연결). 숫자가 하나는 든다: 'EPIPE' 와 가른다
  if (typeof code !== 'string' || !/^(?=.*\d)[0-9A-Z]{5}$/.test(code)) return 'down';
  // 08·57P 끊긴 연결, 28 로그인 거절, 3D000 DB 없음, 53300 접속이 가득 참, 57014 질의 시간 초과
  if (/^(?:08|28|57P)|^(?:3D000|53300|57014)$/.test(code)) return 'down';
  // 23 계열(빈 값·제약·외래 열쇠)은 값 탓으로 보지 않는다. 표의 제약은 스키마가 먼저 보므로 여기까지 왔으면 서버나 migration 의 잘못이고, 버리면 잃는다
  return /^22/.test(code) ? 'value' : 'other';
}

/** 감지 신호를 저장한다. 시각은 서버가 받은 시각이다: PC 시계가 틀려도 감지 시간이 어긋나지 않는다. */
export async function heartbeatHandler(ctx: Ctx, input: Heartbeat): Promise<{ ok: true; serverTime: string }> {
  await saveBeat(ctx.db, {
    assetId: input.assetId,
    receivedAt: ctx.now,
    igOpen: input.channelsOpen.includes('instagram_direct'),
    waOpen: input.channelsOpen.includes('wec'),
    reportedBy: ctx.identity.userId,
  });
  return { ok: true, serverTime: ctx.now.toISOString() };
}
