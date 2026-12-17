// 인입 표에 저장하고 집계에 필요한 값을 읽는 곳(구조 문서 3.1, 5-2). 같은 인입이 여러 브라우저에서 동시에, 여러 번 온다.
// 함수 하나가 문 하나다. 먼저 읽어 보고 넣으면 그 사이에 다른 요청이 끼어든다.
// DB 오류는 그대로 던진다.
import { sql } from 'kysely';
import type { Channel, InboundCell, NamedKey, UnnamedDay } from '../../domain/inbound';
import type { Db } from '../client';

export type SaveResult = 'accepted' | 'duplicate';

export interface SaveNamedInput extends NamedKey {
  at: Date;
  reportedBy: string;
}

/** 이름 있는 인입. 같은 열쇠가 다시 오면 더 이른 시각만 남기고 처음 알린 사람은 바꾸지 않는다. */
export async function saveNamed(db: Db, input: SaveNamedInput): Promise<SaveResult> {
  const row = await db
    .insertInto('inbound_named')
    .values({
      kst_date: input.kstDate,
      asset_id: input.assetId,
      channel: input.channel,
      sender_name: input.name,
      first_detected_at: input.at,
      reported_by: input.reportedBy,
    })
    .onConflict((oc) =>
      oc
        .columns(['kst_date', 'asset_id', 'channel', 'sender_name'])
        .doUpdateSet((eb) => ({ first_detected_at: eb.ref('excluded.first_detected_at') }))
        .whereRef('inbound_named.first_detected_at', '>', 'excluded.first_detected_at'),
    )
    // xmax 가 0 이면 지금 넣은 행이고, 아니면 시각을 고친 행이다. 고칠 것이 없는 충돌은 행을 돌려주지 않는다.
    .returning(sql<boolean>`xmax = 0`.as('inserted'))
    .executeTakeFirst();
  return row?.inserted ? 'accepted' : 'duplicate';
}

export interface SaveUnnamedInput {
  clientId: string;
  kstDate: string;
  assetId: string;
  channel: Channel;
  count: number;
  at: Date;
  reportedBy: string;
}

/** 이름 미확인 인입. 같은 clientId 가 다시 오면 처음 값을 그대로 둔다. */
export async function saveUnnamed(db: Db, input: SaveUnnamedInput): Promise<SaveResult> {
  const row = await db
    .insertInto('inbound_unnamed')
    .values({
      client_id: input.clientId,
      kst_date: input.kstDate,
      asset_id: input.assetId,
      channel: input.channel,
      count: input.count,
      detected_at: input.at,
      reported_by: input.reportedBy,
    })
    .onConflict((oc) => oc.column('client_id').doNothing())
    .returning('id')
    .executeTakeFirst();
  return row ? 'accepted' : 'duplicate';
}

export interface SaveBeatInput {
  assetId: string;
  receivedAt: Date;
  igOpen: boolean;
  waOpen: boolean;
  reportedBy: string;
}

/** 감지 신호. 멱등 열쇠가 없다. 같은 신호가 두 번 저장돼도 감지 시간은 같다. */
export async function saveBeat(db: Db, input: SaveBeatInput): Promise<void> {
  await db
    .insertInto('detection_heartbeats')
    .values({
      asset_id: input.assetId,
      received_at: input.receivedAt,
      ig_open: input.igOpen,
      wa_open: input.waOpen,
      reported_by: input.reportedBy,
    })
    .execute();
}

/** 이름 있는 인입의 날짜·KST 시·채널별 건수. from 과 to 를 넣는다. 날짜·시·채널 순서. */
export async function namedCells(db: Db, from: string, to: string): Promise<InboundCell[]> {
  return db
    .selectFrom('inbound_named')
    .select([
      'kst_date as date',
      // extract 는 numeric 이라 ::int 가 없으면 글자로 온다. 시간대를 적지 않으면 DB 설정의 시가 된다.
      sql<number>`extract(hour from first_detected_at at time zone 'Asia/Seoul')::int`.as('hour'),
      'channel',
      sql<number>`count(*)::int`.as('count'),
    ])
    .where('kst_date', '>=', from)
    .where('kst_date', '<=', to)
    .groupBy(['kst_date', 'hour', 'channel'])
    .orderBy('kst_date')
    .orderBy('hour')
    .orderBy('channel')
    .execute();
}

/** 이름 미확인 인입의 날짜·채널별 건수. from 과 to 를 넣는다. 날짜·채널 순서. */
export async function unnamedDays(db: Db, from: string, to: string): Promise<UnnamedDay[]> {
  return db
    .selectFrom('inbound_unnamed')
    .select(['kst_date as date', 'channel', sql<number>`sum(count)::int`.as('count')])
    .where('kst_date', '>=', from)
    .where('kst_date', '<=', to)
    .groupBy(['kst_date', 'channel'])
    .orderBy('kst_date')
    .orderBy('channel')
    .execute();
}

/** 감지 신호의 시각. 양 끝을 넣고 이른 것부터. */
export async function beats(db: Db, window: { from: Date; to: Date; exclusiveEnd?: boolean }): Promise<Date[]> {
  const rows = await db
    .selectFrom('detection_heartbeats')
    .select('received_at')
    .where('received_at', '>=', window.from)
    .where('received_at', window.exclusiveEnd ? '<' : '<=', window.to)
    .orderBy('received_at')
    .execute();
  return rows.map((row) => row.received_at);
}
