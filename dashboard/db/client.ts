// DB 접속을 만드는 유일한 곳(구조 문서 3장). 다른 곳에서 pg.Pool·Kysely 를 새로 만들지 않는다.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { isDevelopment, loadDbConfig } from '../lib/config';
import { log } from '../lib/log';
import { MemoryDialect } from './memory-dialect';
import { getSupabaseConnection, postgresOptions, SUPABASE_SCHEMA } from './supabase';
import type { Database } from './types';

// import 될 때 정한다. 금액(bigint)은 number, date 는 'YYYY-MM-DD' 글자(현지 시각 Date 로 바꾸지 않는다).
// timestamptz 는 기본값(Date) 그대로 둔다.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export type Db = Kysely<Database>;

/** 질의 하나의 제한(ms). */
export interface QueryLimits {
  /** 서버가 끊는다(statement_timeout, 57014). 잠긴 표 앞에서 기다리는 일까지 서버에서 끝난다. */
  statementMs: number;
  /** 이쪽에서 끊는다. 망이 먹통이면 서버의 답도 오지 않는다. 서버가 먼저 답하도록 statementMs 보다 길게 둔다. */
  queryMs: number;
}

// 접속을 기다리는 5초 + 질의 4초 = 9초. 익스텐션은 10초를 기다린다(lib/serverconfig.js 의 SERVER_TIMEOUT_MS).
// 하나가 걸리면 묶음 저장은 거기서 멈추고 답한다. 제한 안에 끝나는 느린 질의가 여럿이면 그 합은 여기서 막지 못한다.
const QUERY_LIMITS: QueryLimits = { statementMs: 3000, queryMs: 4000 };

export function createDb(connectionString: string, limits: QueryLimits = QUERY_LIMITS): Db {
  const supabase = getSupabaseConnection(connectionString);
  const transactionPooler = supabase?.transactionPooler === true;
  // 기본값은 끝없이 기다린다: 답이 없는 DB 앞에서 요청이 실패하지도 끝나지도 않는다.
  // 5초는 새 접속뿐 아니라 다섯이 모두 쓰이는 동안 빈자리를 기다리는 시간에도 걸린다. 저장은 접속을 한 번에 하나만, 분석 읽기는 셋까지 함께 쓴다.
  const pool = new pg.Pool({
    ...postgresOptions(connectionString),
    max: transactionPooler ? 1 : 5,
    connectionTimeoutMillis: 5000,
    // Supavisor 트랜잭션 모드에서는 접속 시에 지정하는 서버 제한 대신 아래 소켓 제한을 쓴다.
    statement_timeout: transactionPooler ? undefined : limits.statementMs,
  });
  // 쉬고 있는 연결이 끊겨도 프로세스를 죽이지 않는다. 오류 글에는 주소가 들 수 있어 code 만 남긴다.
  pool.on('error', () => {
    log.error({ code: 'DB_POOL_ERROR' });
  });
  pool.on('connect', (client) => {
    // pool 은 쉬는 접속만 듣는다. 빌려 간 접속이 끊길 때 듣는 것이 없으면 uncaughtException 이 된다.
    // 그때는 그 접속의 질의가 실패하므로 여기서 따로 적지 않는다.
    client.on('error', () => {});
    limitQueries(client, limits.queryMs);
  });
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
  // pg의 이름 없는 쿼리와 스키마를 명시한 테이블 참조는 Supavisor의 트랜잭션 모드에서도 쓸 수 있다.
  return supabase ? db.withSchema(SUPABASE_SCHEMA) : db;
}

/**
 * 제한을 넘긴 질의를 실패시키고 그 접속을 버린다. 서버가 끊은 질의(57014)의 접속도 버린다.
 * pg 의 query_timeout 은 쓰지 않는다: 질의만 실패시키고 접속은 그대로 pool 에 돌아가, 다음 질의가 끝나지 않은 질의 뒤에 선다.
 * end() 는 도는 질의가 있으면 소켓을 바로 끊고(질의는 code 없는 오류로 실패한다), pool 은 end() 를 부른 접속을 다시 쓰지 않는다.
 */
function limitQueries(client: pg.PoolClient, queryMs: number): void {
  // Kysely 가 쓰는 Promise 방식만 감싼다. cursor 나 stream 방식은 지원하지 않는다.
  const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
  const limited = async (...args: unknown[]): Promise<unknown> => {
    const timer = setTimeout(() => {
      void client.end();
      // 앞 질의의 ReadyForQuery 에서 연결이 멈췄으면 end() 만으로는 소켓이 닫히지 않는다.
      client.connection.stream.destroy();
    }, queryMs);
    try {
      return await query(...args);
    } catch (err) {
      if ((err as { code?: unknown }).code === '57014') void client.end();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };
  client.query = limited as typeof client.query;
}

// Next 개발 서버가 모듈을 다시 읽어도 pool 이 늘지 않게 globalThis 에 둔다.
const store = globalThis as typeof globalThis & { __inboundDb?: Db };

/** 프로세스에 하나. 개발 서버는 첫 질의에서 메모리 DB를 준비한다. */
export function getDb(): Db {
  if (store.__inboundDb === undefined) {
    if (isDevelopment()) {
      store.__inboundDb = new Kysely<Database>({
        dialect: new MemoryDialect({
          pglite: async () => (await import('./open-memory-db')).openMemoryDb(),
        }),
      });
    } else {
      store.__inboundDb = createDb(loadDbConfig().url);
    }
  }
  return store.__inboundDb;
}

/** getDb() 가 만든 접속을 닫고 잊는다. 다음 getDb() 는 새로 만든다. */
export async function closeDb(): Promise<void> {
  const db = store.__inboundDb;
  store.__inboundDb = undefined;
  await db?.destroy();
}

// 개발 서버를 재시작하면 메모리의 예약도 사라진다. 변경 전부터 열린 DB에만 새 열을 추가한다.
const prepared = new WeakMap<Db, Promise<void>>();
export async function prepareDevReservations(db: Db): Promise<void> {
  if (!isDevelopment() || db !== store.__inboundDb) return;
  let task = prepared.get(db);
  if (!task) {
    task = (async () => {
      const { rows } = await sql<{ column_name: string }>`
        select column_name from information_schema.columns where table_name = 'reservations'
      `.execute(db);
      const { readFile } = await import('node:fs/promises');
      for (const [column, file] of [
        ['companion', '0006_reservation_clinic.sql'], ['needs_check', '0008_reservation_needs_check.sql'],
      ]) {
        if (rows.some((row) => row.column_name === column)) continue;
        await sql.raw(await readFile(`db/migrations/${file}`, 'utf8')).execute(db);
      }
    })();
    prepared.set(db, task);
    task.catch(() => prepared.delete(db));
  }
  return task;
}
