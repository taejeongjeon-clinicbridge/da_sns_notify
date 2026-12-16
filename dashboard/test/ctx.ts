// 핸들러·저장소 DB 시험의 Ctx. users 행을 실제로 넣는다(reported_by 같은 열이 참조한다).
// 시험마다 표가 비므로 beforeEach 나 시험 안에서 부른다.
import { upsertUserBySub } from '../db/repos/users';
import type { Identity } from '../lib/auth/identity';
import type { Ctx } from '../server/http';
import { getTestDb } from './setup-db';

export const TEST_NOW = new Date('2026-12-16T05:00:00.000Z');

/** 기본: sub-1, dev@clinicbridge.co.kr, 이름 없음, counselor, bearer, TEST_NOW. 같은 sub 로 다시 부르면 같은 사람이다. */
export async function makeCtx(overrides: Partial<Omit<Identity, 'userId'>> & { now?: Date } = {}): Promise<Ctx> {
  const {
    sub = 'sub-1',
    email = 'dev@clinicbridge.co.kr',
    name = null,
    role = 'counselor',
    via = 'bearer',
    now = TEST_NOW,
  } = overrides;
  const db = getTestDb();
  const { id: userId } = await upsertUserBySub(db, { authSub: sub, email, name, role, now });
  return { identity: { userId, sub, email, name, role, via }, db, now };
}
