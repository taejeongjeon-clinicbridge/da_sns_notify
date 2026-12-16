import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as callbackRoute } from '@/app/api/auth/callback/route';
import { GET as loginRoute } from '@/app/api/auth/login/route';
import { challengeOf } from '@/lib/auth/oauth';
import type { AuthConfig } from '@/lib/config';
import { createLogger } from '@/lib/log';
import { appConfig, C, COGNITO_DOMAIN, cookiesOf, fakeFetch, L, type FakeReply } from '@/test/web-auth-fakes';
import { createWebAuth, DEFAULT_AFTER_LOGIN, safeNextPath, type WebAuthDeps } from './auth-web';
import { appError } from './errors';
import { createRouteKit, EMPTY_SEGMENT } from './http';

const APP_ORIGIN = 'https://app.example.com';
const CALLBACK_URL = `${APP_ORIGIN}/api/auth/callback`;

/** publicRoute 로 감싼 두 핸들러. 핸들러와 감싸개의 로그는 같은 lines 에 모인다. */
function setup(cfg: AuthConfig, over: Partial<WebAuthDeps> = {}) {
  const lines: string[] = [];
  const logger = createLogger((_level, line) => lines.push(line), undefined, { NODE_ENV: 'production' });
  const checkIdentity = vi.fn<WebAuthDeps['checkIdentity']>(async () => {});
  const auth = createWebAuth({
    authConfig: () => cfg,
    appConfig: () => appConfig(cfg.mode === 'local' ? 'http://localhost:3000' : APP_ORIGIN),
    checkIdentity,
    logger,
    ...over,
  });
  const { publicRoute } = createRouteKit({ logger });
  // 요청 주소의 호스트는 배포 환경의 안쪽 주소다. 결과에 나오면 안 된다.
  const call = (name: 'login' | 'callback') => (query: string, cookie?: string) =>
    publicRoute(auth[name])(
      new Request(`http://internal.invalid:8080/api/auth/${name}${query}`, { headers: cookie ? { cookie } : {} }),
      EMPTY_SEGMENT,
    );
  return { login: call('login'), callback: call('callback'), checkIdentity, lines };
}

interface Flow {
  state: string;
  verifier: string;
  next: string;
}
const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
const decode = (value: string): Flow => JSON.parse(Buffer.from(value, 'base64url').toString()) as Flow;

/** 302 이고 본문이 비었다. Location 을 돌려준다. */
async function redirectOf(res: Response): Promise<string> {
  expect(res.status).toBe(302);
  expect(await res.text()).toBe('');
  expect(res.headers.get('cache-control')).toBe('no-store');
  return res.headers.get('location')!;
}

/** Cognito 로그인을 시작해 받은 쿠키와 이동할 주소. */
async function startLogin(query = '?next=/reservations') {
  const res = await setup(C).login(query);
  const location = new URL(await redirectOf(res));
  const { mbx_oauth } = cookiesOf(res);
  return { res, location, cookie: `mbx_oauth=${mbx_oauth!.value}`, flow: decode(mbx_oauth!.value) };
}

const CLEARED_FLOW = { mbx_oauth: { value: '', attrs: expect.arrayContaining(['Path=/api/auth', 'Max-Age=0']) } };

type Reason = 'state' | 'denied' | 'failed' | 'forbidden';

/** 실패한 callback: 이유만 든 302, 세션 쿠키 없이 흐름 쿠키를 지우고, 이유 code 를 warn 한 줄로 남긴다. */
async function expectFailure(res: Response, lines: string[], reason: Reason, secrets: string[] = []): Promise<void> {
  expect(await redirectOf(res)).toBe(`${APP_ORIGIN}/login?error=${reason}`);
  expect(cookiesOf(res)).toEqual(CLEARED_FLOW);

  expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
    { level: 'warn', time: expect.any(String), route: '/api/auth/callback', code: `LOGIN_${reason.toUpperCase()}` },
    {
      level: 'info',
      time: expect.any(String),
      route: '/api/auth/callback',
      method: 'GET',
      status: 302,
      ms: expect.any(Number),
    },
  ]);
  for (const secret of secrets) expect(lines.join('\n')).not.toContain(secret);
}

describe('safeNextPath', () => {
  it.each(['/', '/reservations?focus=abc', '/a//b', '/a?b=//c', '/a?b=/..//c', '/검색?q=김 직원#x'])('1. %j → 그대로', (next) => {
    expect(safeNextPath(next)).toBe(next);
  });

  it.each([
    undefined,
    null,
    '',
    '//evil.com',
    'https://evil.com',
    '/\\evil',
    '\\/evil.com',
    'javascript:alert(1)',
    'reservations',
    ' /reservations',
    '/\t/evil.com',
    '/\n/evil.com',
    '/reservations\r\nSet-Cookie: a=b',
    '/reservations\n',
    '/a\u0000',
    '/a\u007f',
    // 점 구간을 풀면 `//evil.com` 이 된다.
    '/.//evil.com',
    '/..//evil.com',
    '/a/..//evil.com',
    '/%2e//evil.com',
  ])('1. %j → /analytics', (next) => {
    expect(safeNextPath(next)).toBe('/analytics');
    expect(DEFAULT_AFTER_LOGIN).toBe('/analytics');
  });

  it('1. 2000자까지만 받는다', () => {
    const longest = `/${'a'.repeat(1999)}`;
    expect(safeNextPath(longest)).toBe(longest);
    expect(safeNextPath(`${longest}a`)).toBe('/analytics');
  });
});

describe('로컬', () => {
  it('2. login → 로그인 화면으로 보내고 쿠키를 달지 않는다', async () => {
    const { login, lines } = setup(L);

    const res = await login('');

    expect(await redirectOf(res)).toBe('http://localhost:3000/login?next=%2Fanalytics');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(lines).toHaveLength(1);
  });

  it.each([
    ['/reservations?focus=abc', '/reservations?focus=abc'],
    [encodeURIComponent('/reservations?focus=abc&x=김#y'), '/reservations?focus=abc&x=김#y'],
    ['//evil.com', '/analytics'],
  ])('2. login?next=%s → next 는 %s', async (query, next) => {
    const res = await setup(L).login(`?next=${query}`);

    const location = new URL(await redirectOf(res));
    expect(location.origin + location.pathname).toBe('http://localhost:3000/login');
    expect([...location.searchParams]).toEqual([['next', next]]);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('3. callback → 404', async () => {
    const { impl, calls } = fakeFetch();
    const { callback, checkIdentity } = setup(L, { fetchImpl: impl });
    const cookie = `mbx_oauth=${encode({ state: 's', verifier: 'v', next: '/reservations' })}`;

    const res = await callback('?code=abc&state=s', cookie);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(calls).toEqual([]);
    expect(checkIdentity).not.toHaveBeenCalled();
  });
});

describe('login (Cognito)', () => {
  it('4. Cognito 로 보내고 state · verifier · next 를 쿠키에 넣는다', async () => {
    const { res, location, flow } = await startLogin('?next=/reservations');

    expect(location.origin + location.pathname).toBe(`https://${COGNITO_DOMAIN}/oauth2/authorize`);
    expect(Object.fromEntries(location.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: 'web123',
      redirect_uri: CALLBACK_URL,
      code_challenge_method: 'S256',
      identity_provider: 'Google',
    });

    const cookies = cookiesOf(res);
    expect(Object.keys(cookies)).toEqual(['mbx_oauth']);
    expect(cookies.mbx_oauth!.value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cookies.mbx_oauth!.attrs).toEqual(
      expect.arrayContaining(['Path=/api/auth', 'Max-Age=600', 'HttpOnly', 'Secure']),
    );

    expect(flow).toEqual({
      state: location.searchParams.get('state'),
      verifier: expect.any(String),
      next: '/reservations',
    });
    expect(location.searchParams.get('code_challenge')).toBe(challengeOf(flow.verifier));
    expect(location.href).not.toContain(flow.verifier);
  });

  it.each([
    ['다른 사이트', '?next=//evil.com'],
    ['너무 긴 값', `?next=/${'a'.repeat(5000)}`],
    ['빈 값', '?next='],
    ['없음', ''],
  ])('4. next 가 받을 수 없는 값(%s) → 쿠키의 next 는 /analytics', async (_name, query) => {
    expect((await startLogin(query)).flow.next).toBe('/analytics');
  });

  it('4. 부를 때마다 state 와 verifier 가 다르고, 로그에 남지 않는다', async () => {
    const { login, lines } = setup(C);
    const flows = [cookiesOf(await login('')), cookiesOf(await login(''))].map((c) => decode(c.mbx_oauth!.value));

    expect(flows[0]!.state).not.toBe(flows[1]!.state);
    expect(flows[0]!.verifier).not.toBe(flows[1]!.verifier);
    expect(lines).toHaveLength(2);
    for (const { state, verifier } of flows) {
      expect(lines.join('\n')).not.toContain(state);
      expect(lines.join('\n')).not.toContain(verifier);
    }
  });
});

describe('callback (Cognito)', () => {
  let cookie: string;
  let flow: Flow;
  beforeEach(async () => {
    ({ cookie, flow } = await startLogin('?next=/reservations'));
  });

  it('5. 성공 → 코드를 바꾸고 신원을 본 뒤 세션 쿠키를 달고 next 로 보낸다', async () => {
    const { impl, calls } = fakeFetch();
    const { callback, checkIdentity, lines } = setup(C, { fetchImpl: impl });

    const res = await callback(`?code=abc&state=${flow.state}`, cookie);

    expect(await redirectOf(res)).toBe('https://app.example.com/reservations');
    expect(calls).toEqual([
      {
        url: `https://${COGNITO_DOMAIN}/oauth2/token`,
        form: {
          grant_type: 'authorization_code',
          client_id: 'web123',
          code: 'abc',
          code_verifier: flow.verifier,
          redirect_uri: CALLBACK_URL,
        },
      },
    ]);
    expect(checkIdentity.mock.calls).toEqual([['new.id.token']]);
    expect(cookiesOf(res)).toEqual({
      mbx_id: {
        value: 'new.id.token',
        attrs: expect.arrayContaining(['Path=/', 'Max-Age=1800', 'HttpOnly', 'Secure']),
      },
      mbx_rt: {
        value: 'new.refresh.token',
        attrs: expect.arrayContaining(['Path=/api/auth', 'Max-Age=2592000', 'HttpOnly', 'Secure']),
      },
      ...CLEARED_FLOW,
    });

    // 감싸개의 한 줄뿐이다. 실패를 알리는 warn 줄이 없다.
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: 'info', status: 302 });
    expect(lines[0]).not.toContain('code');
    for (const secret of [flow.state, flow.verifier, 'new.id.token', 'new.refresh.token']) {
      expect(lines[0]).not.toContain(secret);
    }
  });

  it('5. 교환 응답에 refresh_token 이 없으면 앞 사람의 mbx_rt 를 지운다', async () => {
    const withoutRefresh = { id_token: 'new.id.token', access_token: 'a', expires_in: 1800 };
    const { callback } = setup(C, { fetchImpl: fakeFetch({ status: 200, body: withoutRefresh }).impl });

    const res = await callback(`?code=abc&state=${flow.state}`, `${cookie}; mbx_rt=someone.else`);

    expect(await redirectOf(res)).toBe('https://app.example.com/reservations');
    const { mbx_id, mbx_rt } = cookiesOf(res);
    expect(mbx_id!.value).toBe('new.id.token');
    expect(mbx_rt).toEqual({ value: '', attrs: expect.arrayContaining(['Path=/api/auth', 'Max-Age=0']) });
  });

  it('5. refresh_token 이 있으면 mbx_id 와 mbx_rt 는 한 줄씩이다', async () => {
    const res = await setup(C, { fetchImpl: fakeFetch().impl }).callback(`?code=abc&state=${flow.state}`, cookie);

    const names = res.headers.getSetCookie().map((line) => line.split('=')[0]);
    expect(names.sort()).toEqual(['mbx_id', 'mbx_oauth', 'mbx_rt']);
  });

  it('6. state 가 다르거나, 쿠키나 code 가 없으면 → error=state, 코드를 바꾸지 않는다', async () => {
    const good = `?code=abc&state=${flow.state}`;
    const cases: [query: string, cookie?: string][] = [
      ['?code=abc&state=other', cookie],
      [`?code=abc&state=${flow.state}x`, cookie],
      [`?code=abc&state=${flow.state.slice(0, -1)}`, cookie],
      ['?code=abc&state=', cookie],
      ['?code=abc', cookie],
      [`?state=${flow.state}`, cookie],
      [`?code=&state=${flow.state}`, cookie],
      ['', cookie],
      [good],
      [good, 'mbx_oauth='],
      [good, `mbx_id=${cookie.slice('mbx_oauth='.length)}`],
    ];

    for (const [query, sent] of cases) {
      const { impl, calls } = fakeFetch();
      const { callback, checkIdentity, lines } = setup(C, { fetchImpl: impl });

      await expectFailure(await callback(query, sent), lines, 'state', [flow.state, flow.verifier, 'abc']);
      expect(calls).toEqual([]);
      expect(checkIdentity).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['base64url 이 아님', '%%%'],
    ['JSON 이 아님', Buffer.from('{').toString('base64url')],
    ['null', encode(null)],
    ['배열', encode(['s', 'v', '/'])],
    ['verifier 없음', encode({ state: 's', next: '/' })],
    ['빈 verifier', encode({ state: 's', verifier: '', next: '/' })],
    ['next 없음', encode({ state: 's', verifier: 'v' })],
    ['글자가 아닌 state', encode({ state: 1, verifier: 'v', next: '/' })],
  ])('6. 읽을 수 없는 쿠키(%s) → error=state', async (_name, value) => {
    const { impl, calls } = fakeFetch();
    const { callback, lines } = setup(C, { fetchImpl: impl });

    for (const state of ['s', '1']) {
      lines.length = 0;
      await expectFailure(await callback(`?code=abc&state=${state}`, `mbx_oauth=${value}`), lines, 'state');
    }
    expect(calls).toEqual([]);
  });

  it('6. 쿠키의 state 가 비었으면 state 가 없는 요청과 맞지 않는다', async () => {
    const empty = `mbx_oauth=${encode({ state: '', verifier: 'v', next: '/' })}`;
    for (const query of ['?code=abc&state=', '?code=abc']) {
      const { impl, calls } = fakeFetch();
      const { callback, lines } = setup(C, { fetchImpl: impl });

      await expectFailure(await callback(query, empty), lines, 'state');
      expect(calls).toEqual([]);
    }
  });

  it('7. 쿼리에 error 가 있으면 다른 것을 보지 않고 error=denied', async () => {
    const queries = [
      `?error=access_denied&error_description=PreSignUp+secret-text&state=${flow.state}`,
      `?error=access_denied&code=abc&state=${flow.state}`,
      '?error=',
    ];
    for (const query of queries) {
      const { impl, calls } = fakeFetch();
      const { callback, lines } = setup(C, { fetchImpl: impl });

      await expectFailure(await callback(query, cookie), lines, 'denied', [flow.state, 'access_denied', 'secret-text']);
      expect(calls).toEqual([]);
    }

    // 쿠키가 없어도 같다.
    const { callback, lines } = setup(C);
    await expectFailure(await callback('?error=access_denied'), lines, 'denied');
  });

  it.each<[string, FakeReply]>([
    ['400 invalid_grant', { status: 400, body: { error: 'invalid_grant' } }],
    ['500', { status: 500, body: {} }],
    ['id_token 이 없는 200', { status: 200, body: { expires_in: 1800 } }],
    ['네트워크 오류', { reject: new TypeError('fetch failed') }],
  ])('8. 코드 교환이 %s → error=failed, 신원을 보지 않는다', async (_name, reply) => {
    const { impl, calls } = fakeFetch(reply);
    const { callback, checkIdentity, lines } = setup(C, { fetchImpl: impl });

    const res = await callback(`?code=abc&state=${flow.state}`, cookie);

    await expectFailure(res, lines, 'failed', [flow.state, flow.verifier, 'abc', 'invalid_grant', 'fetch failed']);
    expect(calls).toHaveLength(1);
    expect(checkIdentity).not.toHaveBeenCalled();
  });

  it.each<[string, unknown, Reason]>([
    ['FORBIDDEN', appError('FORBIDDEN'), 'forbidden'],
    ['UNAUTHENTICATED', appError('UNAUTHENTICATED'), 'failed'],
    ['INTERNAL', appError('INTERNAL'), 'failed'],
    ['Error', new Error('x secret-row'), 'failed'],
    ['code 만 같은 오류', Object.assign(new Error('x'), { code: 'FORBIDDEN' }), 'failed'],
  ])('9. checkIdentity 가 %s 를 던지면 세션 쿠키 없이 error', async (_name, thrown, reason) => {
    const { callback, lines } = setup(C, {
      fetchImpl: fakeFetch().impl,
      checkIdentity: async () => {
        throw thrown;
      },
    });

    const res = await callback(`?code=abc&state=${flow.state}`, cookie);

    await expectFailure(res, lines, reason, [flow.state, flow.verifier, 'new.id.token', 'secret-row']);
  });

  it.each<[string, unknown, number]>([
    ['DB 오류', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }), 1],
    ['AppError', appError('FORBIDDEN'), 0],
  ])('9. 예상 못 한 오류만 debugError 로 낸다: %s', async (_name, thrown, times) => {
    const debugError = vi.fn();
    const { callback } = setup(C, {
      fetchImpl: fakeFetch().impl,
      checkIdentity: async () => {
        throw thrown;
      },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debugError },
    });

    await callback(`?code=abc&state=${flow.state}`, cookie);

    expect(debugError.mock.calls).toEqual(Array.from({ length: times }, () => [thrown]));
  });

  it.each([
    ['//evil.com', 'https://app.example.com/analytics'],
    ['https://evil.com', 'https://app.example.com/analytics'],
    ['/\t/evil.com', 'https://app.example.com/analytics'],
    ['@evil.com', 'https://app.example.com/analytics'],
    ['/reservations?focus=abc#x', 'https://app.example.com/reservations?focus=abc#x'],
  ])('10. 쿠키의 next 가 %j 이면 %s 로 간다. 쿼리의 next 는 보지 않는다', async (next, expected) => {
    const changed = `mbx_oauth=${encode({ ...flow, next })}`;

    const res = await setup(C, { fetchImpl: fakeFetch().impl }).callback(
      `?code=abc&state=${flow.state}&next=/elsewhere`,
      changed,
    );

    expect(await redirectOf(res)).toBe(expected);
    expect(cookiesOf(res)).toHaveProperty('mbx_id');
  });
});

// 경로 파일을 그대로 부른다: 설정은 환경 값에서, 로그는 console 로.
describe('경로 파일 (기본 deps)', () => {
  const lines: string[] = [];
  beforeEach(() => {
    lines.length = 0;
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line));
    }
    vi.stubEnv('APP_ORIGIN', APP_ORIGIN);
    vi.stubEnv('ALLOWED_EMAIL_DOMAIN', 'clinicbridge.co.kr');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ['login', loginRoute, '?next=/reservations'],
    ['callback', callbackRoute, '?code=abc&state=s'],
  ])('운영에서 AUTH_MODE=local 이면 %s 은 500, 쿠키 없음', async (name, GET, query) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUTH_MODE', 'local');
    const cookie = `mbx_oauth=${encode({ state: 's', verifier: 'v', next: '/' })}`;

    const res = await GET(new Request(`${APP_ORIGIN}/api/auth/${name}${query}`, { headers: { cookie } }), EMPTY_SEGMENT);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 'INTERNAL', message: expect.any(String) } });
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(lines).toHaveLength(1);
  });

  it('callback 이 실패하면 기본 logger 로 이유 code 가 찍히고 쿼리의 값은 찍히지 않는다', async () => {
    vi.stubEnv('AUTH_MODE', 'cognito');
    vi.stubEnv('COGNITO_REGION', C.cognito!.region);
    vi.stubEnv('COGNITO_USER_POOL_ID', C.cognito!.userPoolId);
    vi.stubEnv('COGNITO_DOMAIN', C.cognito!.domain);
    vi.stubEnv('COGNITO_WEB_CLIENT_ID', C.webClientId);
    vi.stubEnv('COGNITO_EXT_CLIENT_ID', C.extClientId);
    const query = '?error=access_denied&error_description=secret-text&code=the-code&state=the-state';

    const res = await callbackRoute(new Request(`${APP_ORIGIN}/api/auth/callback${query}`), EMPTY_SEGMENT);

    await expectFailure(res, lines, 'denied', ['access_denied', 'secret-text', 'the-code', 'the-state']);
  });
});
