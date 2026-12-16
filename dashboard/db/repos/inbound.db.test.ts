import { sql } from 'kysely';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Channel } from '../../domain/inbound';
import { kstDateOf } from '../../domain/kst';
import { makeCtx } from '../../test/ctx';
import { getTestDb } from '../../test/setup-db';
import { saveNamed, saveUnnamed, type SaveNamedInput, type SaveUnnamedInput } from './inbound';

const at = (time: string): Date => new Date(`2026-12-16T${time}:00.000Z`);
const NOT_A_CHANNEL = 'messenger' as Channel;
const NOBODY = '00000000-0000-4000-8000-000000000009';

let me: string;
let other: string;
beforeEach(async () => {
  me = (await makeCtx()).identity.userId;
  other = (await makeCtx({ sub: 'sub-2', email: 'b@clinicbridge.co.kr' })).identity.userId;
});

const named = (o: Partial<SaveNamedInput> = {}): SaveNamedInput => ({
  kstDate: '2026-12-16',
  assetId: '123',
  channel: 'instagram_direct',
  name: 'Emily Carter',
  at: at('05:00'),
  reportedBy: me,
  ...o,
});
const unnamed = (o: Partial<SaveUnnamedInput> = {}): SaveUnnamedInput => ({
  clientId: '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f',
  kstDate: '2026-12-16',
  assetId: '123',
  channel: 'wec',
  count: 2,
  at: at('05:00'),
  reportedBy: me,
  ...o,
});

const namedRows = () => getTestDb().selectFrom('inbound_named').selectAll().orderBy('id').execute();
const unnamedRows = () => getTestDb().selectFrom('inbound_unnamed').selectAll().orderBy('id').execute();

describe('saveNamed', () => {
  it('1. 새 이름은 accepted 이고 준 값 그대로 한 행이 된다', async () => {
    expect(await saveNamed(getTestDb(), named())).toBe('accepted');
    expect(await namedRows()).toEqual([
      {
        id: 1,
        kst_date: '2026-12-16',
        asset_id: '123',
        channel: 'instagram_direct',
        sender_name: 'Emily Carter',
        first_detected_at: at('05:00'),
        reported_by: me,
        created_at: expect.any(Date),
      },
    ]);
  });

  it('2. 같은 열쇠는 duplicate 이고, 더 이른 시각만 남기며 처음 알린 사람은 바꾸지 않는다', async () => {
    await saveNamed(getTestDb(), named());

    expect(await saveNamed(getTestDb(), named({ at: at('07:00'), reportedBy: other }))).toBe('duplicate');
    expect(await namedRows()).toMatchObject([{ first_detected_at: at('05:00'), reported_by: me }]);

    expect(await saveNamed(getTestDb(), named({ at: at('03:00'), reportedBy: other }))).toBe('duplicate');
    expect(await namedRows()).toMatchObject([{ first_detected_at: at('03:00'), reported_by: me }]);

    expect(await saveNamed(getTestDb(), named({ at: at('03:00'), reportedBy: other }))).toBe('duplicate');
    expect(await namedRows()).toMatchObject([{ first_detected_at: at('03:00'), reported_by: me }]);
  });

  it('3. 날짜·채널·계정·이름(대소문자까지) 가운데 하나만 달라도 다른 인입이다', async () => {
    const inputs = [
      named(),
      named({ kstDate: '2026-12-17' }),
      named({ channel: 'wec' }),
      named({ assetId: '999' }),
      named({ name: 'emily carter' }),
    ];
    for (const input of inputs) expect(await saveNamed(getTestDb(), input)).toBe('accepted');
    expect(await namedRows()).toHaveLength(5);
  });

  it('4. 같은 이름 넷을 동시에 저장해도 accepted 는 하나, 행도 하나다', async () => {
    // 접속 넷을 먼저 열어 둔다. 없으면 첫 저장이 끝난 뒤에 나머지가 도착해 겹치지 않는다.
    await Promise.all(Array.from({ length: 4 }, () => sql`select pg_sleep(0.05)`.execute(getTestDb())));
    const results = await Promise.all(Array.from({ length: 4 }, () => saveNamed(getTestDb(), named())));
    expect(results.sort()).toEqual(['accepted', 'duplicate', 'duplicate', 'duplicate']);
    expect(await namedRows()).toHaveLength(1);
  });
});

describe('saveUnnamed', () => {
  it('5. 같은 clientId 는 duplicate 이고 처음 값을 지킨다. 다른 clientId 는 새로 들어간다', async () => {
    const first = {
      id: 1,
      client_id: '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f',
      kst_date: '2026-12-16',
      asset_id: '123',
      channel: 'wec',
      count: 2,
      detected_at: at('05:00'),
      reported_by: me,
      created_at: expect.any(Date),
    };
    expect(await saveUnnamed(getTestDb(), unnamed())).toBe('accepted');
    expect(await unnamedRows()).toEqual([first]);

    expect(await saveUnnamed(getTestDb(), unnamed({ count: 9, kstDate: '2026-12-17' }))).toBe('duplicate');
    expect(await unnamedRows()).toEqual([first]);

    const clientId = '00000000-0000-4000-8000-000000000001';
    expect(await saveUnnamed(getTestDb(), unnamed({ clientId }))).toBe('accepted');
    expect((await unnamedRows()).map((row) => row.client_id)).toEqual([first.client_id, clientId]);
  });
});

describe('표의 제약', () => {
  it('6. 범위 밖의 값과 없는 사람은 DB 가 거절하고 그 오류가 그대로 나온다', async () => {
    const db = getTestDb();
    for (const input of [named({ name: '' }), named({ name: 'a'.repeat(201) }), named({ channel: NOT_A_CHANNEL })]) {
      await expect(saveNamed(db, input)).rejects.toMatchObject({ code: '23514' });
    }
    for (const input of [unnamed({ channel: NOT_A_CHANNEL }), unnamed({ count: 501 }), unnamed({ count: 0 })]) {
      await expect(saveUnnamed(db, input)).rejects.toMatchObject({ code: '23514' });
    }
    await expect(saveNamed(db, named({ name: 'a\u0000b' }))).rejects.toMatchObject({ code: '22021' });
    await expect(saveNamed(db, named({ reportedBy: NOBODY }))).rejects.toMatchObject({ code: '23503' });
    await expect(saveUnnamed(db, unnamed({ reportedBy: NOBODY }))).rejects.toMatchObject({ code: '23503' });
    expect(await namedRows()).toEqual([]);
    expect(await unnamedRows()).toEqual([]);

    // 한도에 딱 맞는 값은 들어간다.
    expect(await saveNamed(db, named({ name: 'a'.repeat(200) }))).toBe('accepted');
    expect(await saveUnnamed(db, unnamed({ count: 500 }))).toBe('accepted');
  });
});

describe('KST 날짜', () => {
  it('7. kstDateOf 로 넣은 날짜가 DB 가 Asia/Seoul 로 계산한 날짜와 같다', async () => {
    const instants = ['2026-12-15T14:59:59.999Z', '2026-12-15T15:00:00.000Z', '2026-12-16T14:59:00.000Z'];
    for (const [i, text] of instants.entries()) {
      const instant = new Date(text);
      await saveNamed(getTestDb(), named({ name: `Guest ${i}`, at: instant, kstDate: kstDateOf(instant) }));
    }
    const { rows } = await sql<{ same: boolean }>`
      select kst_date = (first_detected_at at time zone 'Asia/Seoul')::date as same from inbound_named
    `.execute(getTestDb());
    expect(rows).toEqual([{ same: true }, { same: true }, { same: true }]);
  });
});
