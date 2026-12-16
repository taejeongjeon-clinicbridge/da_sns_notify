// DB 접속을 만드는 유일한 곳(구조 문서 3장). 다른 곳에서 pg.Pool·Kysely 를 새로 만들지 않는다.
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { loadDbConfig } from '../lib/config';
import { log } from '../lib/log';
import type { Database } from './types';

// import 될 때 정한다. 금액(bigint)은 number, date 는 'YYYY-MM-DD' 글자(현지 시각 Date 로 바꾸지 않는다).
// timestamptz 는 기본값(Date) 그대로 둔다.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export type Db = Kysely<Database>;

export function createDb(connectionString: string): Db {
  // 기본값은 끝없이 기다린다: 답이 없는 DB 앞에서 요청이 실패하지도 끝나지도 않는다. 네트워크가 필요해 시험은 두지 않는다.
  // 5초는 새 접속뿐 아니라 다섯이 모두 쓰이는 동안 빈자리를 기다리는 시간에도 걸린다. 저장은 접속을 한 번에 하나만, 분석 읽기는 셋까지 함께 쓴다.
  const pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000 });
  // 쉬고 있는 연결이 끊겨도 프로세스를 죽이지 않는다. 오류 글에는 주소가 들 수 있어 code 만 남긴다.
  pool.on('error', () => {
    log.error({ code: 'DB_POOL_ERROR' });
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

// Next 개발 서버가 모듈을 다시 읽어도 pool 이 늘지 않게 globalThis 에 둔다.
const store = globalThis as typeof globalThis & { __inboundDb?: Db };

/** 프로세스에 하나. 처음 부를 때 loadDbConfig().url 로 만든다. */
export function getDb(): Db {
  store.__inboundDb ??= createDb(loadDbConfig().url);
  return store.__inboundDb;
}

/** getDb() 가 만든 접속을 닫고 잊는다. 다음 getDb() 는 새로 만든다. */
export async function closeDb(): Promise<void> {
  const db = store.__inboundDb;
  store.__inboundDb = undefined;
  await db?.destroy();
}
