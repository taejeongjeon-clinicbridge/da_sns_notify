import { describe, expect, it, vi } from 'vitest';
import { createRefresher, postNoContent } from './session';

describe('postNoContent', () => {
  it('204 면 true', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));

    expect(await postNoContent('/api/auth/logout', undefined, fetchImpl)).toBe(true);
    expect(fetchImpl.mock.calls).toEqual([['/api/auth/logout', { method: 'POST' }]]);
  });

  it.each([200, 401, 403, 500])('%i 이면 false', async (status) => {
    expect(await postNoContent('/api/auth/logout', undefined, async () => new Response('', { status }))).toBe(false);
  });

  it('네트워크 오류면 던지지 않고 false', async () => {
    const offline = async () => {
      throw new TypeError('Failed to fetch');
    };

    expect(await postNoContent('/api/auth/logout', undefined, offline)).toBe(false);
  });

  it('본문이 있으면 JSON 으로 보낸다', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));

    await postNoContent('/api/dev/login', { email: 'dev@clinicbridge.co.kr' }, fetchImpl);

    expect(fetchImpl.mock.calls).toEqual([
      [
        '/api/dev/login',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{"email":"dev@clinicbridge.co.kr"}',
        },
      ],
    ]);
  });
});

describe('createRefresher', () => {
  /** 답이 올 때까지 tookMs 가 걸리는 서버와 탭 하나. refresh 를 새로 만들면 새로고침한 것과 같다. */
  function setup({ tookMs = 100, result = true } = {}) {
    const clock = { now: 1_800_000_000_000 };
    const saved = new Map<string, string>();
    const post = vi.fn(async () => {
      clock.now += tookMs;
      return result;
    });
    const create = () =>
      createRefresher({
        post,
        storage: () => ({
          getItem: (key) => saved.get(key) ?? null,
          setItem: (key, value) => void saved.set(key, value),
        }),
        now: () => clock.now,
      });
    return { clock, post, create, refresh: create() };
  }

  it.each([true, false])('갱신 결과(%s)를 그대로 돌려준다', async (result) => {
    expect(await setup({ result }).refresh()).toBe(result);
  });

  it('진행 중이면 요청을 새로 보내지 않고 같은 결과를 본다(Strict Mode 의 두 번째 effect)', async () => {
    const { post, refresh } = setup();

    expect(await Promise.all([refresh(), refresh()])).toEqual([true, true]);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('끝난 지 10초 안에 다시 부르면 요청 없이 false', async () => {
    const { clock, post, refresh } = setup();
    await refresh();

    clock.now += 9_999;
    expect(await refresh()).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('10초가 지나면 다시 갱신한다', async () => {
    const { clock, post, refresh } = setup();
    await refresh();

    clock.now += 10_000;
    expect(await refresh()).toBe(true);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('갱신이 10초를 넘게 걸려도 바로 이어진 갱신은 막는다', async () => {
    const { post, refresh } = setup({ tookMs: 12_000 });
    expect(await refresh()).toBe(true);

    expect(await refresh()).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('새로고침해도 10초 막기가 이어진다', async () => {
    const { post, create, refresh } = setup();
    await refresh();

    expect(await create()()).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
