import { describe, expect, it, vi } from 'vitest';
import { api as browserApi, ApiError, createApi } from './api';
import { goToLogin } from './session';

const NETWORK = {
  code: 'NETWORK',
  status: 0,
  message: '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.',
  fields: {},
};
const internal = (status: number) => ({ code: 'INTERNAL', status, message: '서버 오류가 발생했습니다.', fields: {} });

const json = (status: number, body: unknown) => Response.json(body, { status });
const html = (status: number) =>
  new Response('<html></html>', { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
const unauthenticated = (code = 'UNAUTHENTICATED') =>
  json(401, { error: { code, message: '로그인이 필요합니다.' } });
const offline = () => new TypeError('Failed to fetch');

/** 답을 차례로 주는 서버. Error 를 넣은 차례에는 던진다. 남은 답이 없으면 시험이 실패한다. */
function setup(answers: (Response | Error)[], { refreshed = true } = {}) {
  const order: string[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
    order.push('요청');
    const answer = answers.shift();
    if (!answer) throw new Error(`답을 정하지 않은 요청: ${init.method} ${url}`);
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const refresh = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve));
    order.push('갱신 끝');
    return refreshed;
  });
  const toLogin = vi.fn();
  return { api: createApi({ fetch: fetchImpl, refresh, goToLogin: toLogin }), order, fetchImpl, refresh, toLogin };
}

/** 던진 ApiError 의 네 값. 던지지 않거나 다른 오류면 시험이 실패한다. */
async function errorOf(request: Promise<unknown>) {
  const err = await request.then(
    () => expect.fail('던지지 않았다'),
    (reason: unknown) => reason,
  );
  if (!(err instanceof ApiError)) throw err;
  return { code: err.code, status: err.status, message: err.message, fields: err.fields };
}

describe('createApi', () => {
  it('등록의 성공 상태와 본문을 함께 반환하고 401 재시도에서 본문을 유지한다', async () => {
    const body = { reservation: { id: 'same-id' } };
    const input = { id: 'same-id', source: 'web' };
    const { api, fetchImpl, refresh } = setup([json(201, body), unauthenticated(), json(200, body)]);

    expect(await api.sendWithStatus('POST', '/api/reservations', input)).toEqual({ status: 201, body });
    expect(await api.sendWithStatus('POST', '/api/reservations', input)).toEqual({ status: 200, body });
    expect(refresh).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls.map(([, request]) => request.body)).toEqual([
      JSON.stringify(input), JSON.stringify(input), JSON.stringify(input),
    ]);
  });

  it('파일은 JSON 헤더 없이 보내고 401 뒤에 같은 FormData를 다시 보낸다', async () => {
    const { api, fetchImpl, order } = setup([unauthenticated(), json(200, { rows: [], invalid: [] })]);
    const data = new FormData();
    data.append('file', new Blob(['시술,가격\n피코토닝,110000']), 'prices.csv');

    expect(await api.send('POST', '/api/price-items/parse-file', data)).toEqual({ rows: [], invalid: [] });
    expect(order).toEqual(['요청', '갱신 끝', '요청']);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe('/api/price-items/parse-file');
      expect(init.method).toBe('POST');
      expect(init.headers).toBeUndefined();
      expect(init.body).toBe(data);
      expect(data.getAll('file')).toHaveLength(1);
    }
  });

  it('1. 조건은 쿼리로(undefined 는 뺀다), 본문은 JSON 으로 보낸다', async () => {
    const { api, fetchImpl, refresh } = setup([1, 2, 3, 4].map((n) => json(200, { n })));

    expect(await api.get('/api/x', { from: '2026-12-01', q: undefined, channel: 'all' })).toEqual({ n: 1 });
    await api.get('/api/x');
    await api.get('/api/x', { q: undefined });
    expect(await api.send('POST', '/api/x', { n: 1 })).toEqual({ n: 4 });

    expect(fetchImpl.mock.calls).toEqual([
      ['/api/x?from=2026-12-01&channel=all', { method: 'GET' }],
      ['/api/x', { method: 'GET' }],
      ['/api/x', { method: 'GET' }],
      ['/api/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"n":1}' }],
    ]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('2. 204 는 null 이고, 본문이 없으면 content-type 도 없다', async () => {
    const { api, fetchImpl } = setup([new Response(null, { status: 204 })]);

    expect(await api.send('DELETE', '/api/x/1')).toBeNull();
    expect(fetchImpl.mock.calls).toEqual([['/api/x/1', { method: 'DELETE' }]]);
  });

  it.each([
    ['TOKEN_EXPIRED', true],
    ['UNAUTHENTICATED', true],
    ['UNAUTHENTICATED', false],
  ])('3. 401(%s)이면 갱신(결과 %s)하고 같은 요청을 한 번 다시 보낸다', async (code, refreshed) => {
    const { api, order, fetchImpl, refresh, toLogin } = setup([unauthenticated(code), json(200, { ok: true })], {
      refreshed,
    });

    expect(await api.send('POST', '/api/x', { n: 1 })).toEqual({ ok: true });

    expect(refresh).toHaveBeenCalledTimes(1);
    // 갱신이 끝난 뒤에 다시 보내야 새 쿠키가 실린다.
    expect(order).toEqual(['요청', '갱신 끝', '요청']);
    expect(fetchImpl.mock.calls[1]).toEqual([
      '/api/x',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"n":1}' },
    ]);
    expect(toLogin).not.toHaveBeenCalled();
  });

  it('4. 다시 보내도 401 이면 로그인 화면으로 보내고 던진다. 세 번째 요청은 없다', async () => {
    const { api, fetchImpl, refresh, toLogin } = setup([unauthenticated('TOKEN_EXPIRED'), unauthenticated()]);

    expect(await errorOf(api.get('/api/x'))).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });

    expect(toLogin).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('5. 서버가 준 오류는 그대로 ApiError 가 된다', async () => {
    const { api, refresh, toLogin } = setup([
      json(400, { error: { code: 'VALIDATION', message: '입력값을 확인해 주세요.', fields: { to: 'x' } } }),
      json(403, { error: { code: 'FORBIDDEN', message: '접근 권한이 없습니다.', fields: null } }),
    ]);

    expect(await errorOf(api.get('/api/x'))).toEqual({
      code: 'VALIDATION',
      status: 400,
      message: '입력값을 확인해 주세요.',
      fields: { to: 'x' },
    });
    expect(await errorOf(api.get('/api/x'))).toEqual({
      code: 'FORBIDDEN',
      status: 403,
      message: '접근 권한이 없습니다.',
      fields: {},
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(toLogin).not.toHaveBeenCalled();
  });

  it('6. 답을 받지 못하면 NETWORK, 우리 모양이 아닌 답은 INTERNAL', async () => {
    const cutOff = new Response(new ReadableStream({ start: (stream) => stream.error(offline()) }), { status: 200 });

    expect(await errorOf(setup([offline()]).api.get('/api/x'))).toEqual(NETWORK);
    expect(await errorOf(setup([cutOff]).api.get('/api/x'))).toEqual(NETWORK);
    expect(await errorOf(setup([html(502)]).api.get('/api/x'))).toEqual(internal(502));
    expect(await errorOf(setup([json(403, { message: 'Forbidden' })]).api.get('/api/x'))).toEqual(internal(403));
    expect(await errorOf(setup([html(200)]).api.get('/api/x'))).toEqual(internal(200));

    const { api, toLogin } = setup([unauthenticated(), offline()]);
    expect(await errorOf(api.get('/api/x'))).toEqual(NETWORK);
    expect(toLogin).not.toHaveBeenCalled();
  });
});

describe('api', () => {
  it('브라우저 요청에서 두 번 401을 받으면 갱신을 거쳐 로그인으로 보낸다', async () => {
    const replace = vi.fn();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(unauthenticated('TOKEN_EXPIRED'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(unauthenticated());
    vi.stubGlobal('fetch', fetchImpl);
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: vi.fn() });
    vi.stubGlobal('window', { location: { pathname: '/analytics', search: '', replace } });

    try {
      expect(await errorOf(browserApi.get('/api/x'))).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
      expect(fetchImpl.mock.calls).toEqual([
        ['/api/x', { method: 'GET' }],
        ['/api/auth/refresh', { method: 'POST' }],
        ['/api/x', { method: 'GET' }],
      ]);
      expect(replace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Fanalytics');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('goToLogin', () => {
  it('7. 지금 경로와 쿼리를 next 에 담아 로그인 화면으로 바꾼다', () => {
    const replace = vi.fn();

    goToLogin({ pathname: '/reservations', search: '?focus=1', replace });

    expect(replace.mock.calls).toEqual([['/login?next=%2Freservations%3Ffocus%3D1']]);
  });
});
