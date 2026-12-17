import { createServer, connect, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { sql } from 'kysely';
import { createDb, type Db, type QueryLimits } from '../db/client';
import { getTestDb } from './setup-db';

/** 시험 DB 에 붙는 새 pool. 접속 다섯을 먼저 열어 둔다. 쓰고 나면 destroy() 한다. */
export async function openRaceDb(limits?: QueryLimits): Promise<Db> {
  const db = createDb(process.env.DATABASE_URL!, limits);
  await Promise.all(Array.from({ length: 5 }, () => sql`select pg_sleep(0.03)`.execute(db)));
  return db;
}

/**
 * lock 이 잡은 잠금을 쥔 채 start 를 띄우고, 그 모두가 잠금 앞에서 기다리는 것을 본 뒤 한꺼번에 놓는다.
 * 놓을 때 lock 이 바꾼 것은 되돌린다. end 가 'commit' 이면 저장한다(먼저 고치던 사람이 이긴 경우).
 */
export async function raceBehindLock<T>(
  lock: (trx: Db) => Promise<unknown>,
  start: () => Promise<T>[],
  end: 'rollback' | 'commit' = 'rollback',
): Promise<PromiseSettledResult<T>[]> {
  const holder = await getTestDb().startTransaction().execute();
  let runs: Promise<T>[] = [];
  try {
    await lock(holder);
    runs = start();
    runs.forEach((run) => run.catch(() => {}));
    await waitForBlocked(runs.length);
  } finally {
    await holder[end]().execute();
  }
  return Promise.allSettled(runs);
}

async function waitForBlocked(count: number): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'
    `.execute(getTestDb());
    if (rows[0]!.n >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`잠금을 기다리는 질의가 ${count}개가 되지 않았다.`);
}

/**
 * 시험 DB 앞에 서는 중계. text 가 지나가면 그것을 DB 로 넘긴 뒤 답은 돌려주지 않고 연결을 끊는다.
 * 'commit' 을 주면 "저장은 됐는데 답만 잃었다"가 된다.
 */
export async function openCuttingDb(text: string): Promise<{ db: Db; close: () => Promise<void> }> {
  const target = new URL(process.env.DATABASE_URL!);
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    const upstream = connect(Number(target.port), target.hostname);
    let cut = false;
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => {});
    }
    client.on('data', (chunk) => {
      if (chunk.includes(text)) cut = true;
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => {
      // DB 가 답했다 = 일을 마쳤다. 그 답을 버린다.
      if (cut) client.destroy();
      else client.write(chunk);
    });
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);
  const db = createDb(url.href);
  return {
    db,
    close: async () => {
      await db.destroy();
      sockets.forEach((socket) => socket.destroy());
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** table 에 넣는 문만 실패하는 db. text 는 Postgres 오류 글처럼 행의 값이 든 글이다. */
export function failingInsert(db: Db, table: string, text = 'insert failed'): Db {
  return db.withPlugin({
    transformQuery: ({ node }) => {
      if (node.kind === 'InsertQueryNode' && node.into?.table.identifier.name === table) {
        throw Object.assign(new Error(text), { code: '23514' });
      }
      return node;
    },
    transformResult: async ({ result }) => result,
  });
}
