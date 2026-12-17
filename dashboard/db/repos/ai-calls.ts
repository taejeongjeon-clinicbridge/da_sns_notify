import type { Db } from '../client';

export interface CallLimit {
  windowMs: number;
  max: number;
}

export interface NewCall {
  userId: string;
  at: Date;
  source: 'inbox_bubble' | 'inbox_paste' | 'web';
  charCount: number;
}

export async function takeCall(db: Db, call: NewCall, limits: CallLimit[]): Promise<{ id: number } | { waitMs: number }> {
  return db.transaction().execute(async (trx) => {
    await trx.selectFrom('users').select('id').where('id', '=', call.userId).forNoKeyUpdate().execute();

    const atMs = call.at.getTime();
    let waitMs = 0;
    for (const { windowMs, max } of limits) {
      // 뒤에서 max 번째 호출이 시간 범위를 벗어날 때 다시 자리가 난다.
      const oldest = await trx
        .selectFrom('ai_parse_calls')
        .select('at')
        .where('user_id', '=', call.userId)
        .where('at', '>', new Date(atMs - windowMs))
        .orderBy('at', 'desc')
        .offset(max - 1)
        .limit(1)
        .executeTakeFirst();
      if (oldest) waitMs = Math.max(waitMs, oldest.at.getTime() + windowMs - atMs);
    }
    if (waitMs > 0) return { waitMs };

    return trx
      .insertInto('ai_parse_calls')
      .values({ user_id: call.userId, at: call.at, source: call.source, ok: false, char_count: call.charCount })
      .returning('id')
      .executeTakeFirstOrThrow();
  });
}

export async function markCallOk(db: Db, id: number): Promise<void> {
  await db.updateTable('ai_parse_calls').set({ ok: true }).where('id', '=', id).execute();
}
