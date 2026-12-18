import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { passwordHash, TEMP_TTL } from '@/lib/auth/temporary';
import { identityFromToken } from '@/lib/auth/identity';
import { EMPTY_SEGMENT } from '@/server/http';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { POST } from './route';
import { POST as session } from './session/route';

setupLocalAuthEnv();
const origin = 'http://localhost:3000';
const password = 'sample-only-test!';
function submit(value: string, source = origin) {
  return POST(new Request(origin + '/api/auth/temporary', {
    method: 'POST', headers: { origin: source, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: value }),
  }), EMPTY_SEGMENT);
}
beforeAll(async () => {
  const salt = randomBytes(16).toString('hex');
  const hash = await passwordHash(password, salt);
  vi.stubEnv('TEMP_ACCESS_CONFIG', ['v1','admin',salt,hash.toString('hex'),randomBytes(32).toString('hex')].join('.'));
});
afterAll(() => { vi.unstubAllEnvs(); });

it('다른 사이트 요청과 틀린 비밀번호로는 접속할 수 없다', async () => {
  expect((await submit(password, 'https://other.example')).status).toBe(403);
  const wrong = await submit('wrong');
  expect(wrong.status).toBe(401);
  expect(wrong.headers.get('set-cookie')).toBeNull();
});

it('관리자 세션은 쿠키로만 사용하고 변조, 만료, 설정 제거 시 차단한다', async () => {
  const response = await submit(password);
  expect(response.status).toBe(204);
  const header = response.headers.get('set-cookie')!;
  expect(header).toMatch(/HttpOnly/i);
  expect(header).toMatch(/Secure/i);
  const token = /mbx_id=([^;]+)/.exec(header)![1];
  expect((await identityFromToken(token, 'cookie')).role).toBe('admin');
  await expect(identityFromToken(token, 'bearer')).rejects.toMatchObject({ status: 401 });
  await expect(identityFromToken(token + '1', 'cookie')).rejects.toMatchObject({ status: 401 });
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + TEMP_TTL * 1000);
  try {
    await expect(identityFromToken(token, 'cookie')).rejects.toMatchObject({ status: 401 });
  } finally { clock.mockRestore(); }
  const current = process.env.TEMP_ACCESS_CONFIG;
  vi.stubEnv('TEMP_ACCESS_CONFIG', '');
  try {
    await expect(identityFromToken(token, 'cookie')).rejects.toMatchObject({ status: 401 });
    expect((await submit(password)).status).toBe(404);
  } finally { vi.stubEnv('TEMP_ACCESS_CONFIG', current); }
});

it('확장 프로그램 접속은 전용 토큰만 발급하고 웹 쿠키와 구분한다', async () => {
  const source = 'chrome-extension://' + 'a'.repeat(32);
  const res = await submit(password, source);
  expect(res.status).toBe(200);
  expect(res.headers.get('set-cookie')).toBeNull();
  const { idToken, expiresIn, role } = await res.json();
  expect(expiresIn).toBe(TEMP_TTL);
  expect(role).toBe('admin');
  expect(await identityFromToken(idToken, 'bearer')).toMatchObject({ via: 'bearer', role });
  await expect(identityFromToken(idToken, 'cookie')).rejects.toMatchObject({ status: 401 });
  await expect(identityFromToken(idToken + '1', 'bearer')).rejects.toMatchObject({ status: 401 });
  expect((await submit('wrong', source)).status).toBe(401);
});

it('비밀번호를 다시 보내지 않고 기기별로 갱신하며 로그아웃한 기기는 갱신을 거부한다', async () => {
  const source = 'chrome-extension://' + 'b'.repeat(32);
  const { refreshToken } = await (await submit(password, source)).json();
  const request = (action: 'refresh' | 'logout') => session(new Request(origin + '/api/auth/temporary/session', {
    method: 'POST', headers: { origin: source, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, refreshToken }),
  }), EMPTY_SEGMENT);
  const renewal = await request('refresh');
  expect(renewal.status).toBe(200);
  const { idToken } = await renewal.json();
  expect((await identityFromToken(idToken, 'bearer')).role).toBe('admin');
  expect((await request('logout')).status).toBe(204);
  expect((await request('refresh')).status).toBe(401);
});
