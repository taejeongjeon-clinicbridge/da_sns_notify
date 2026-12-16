import { NextResponse } from 'next/server';
import { describe, expect, it } from 'vitest';
import {
  clearFlowCookie,
  clearSessionCookies,
  EXT_COOKIE,
  ID_COOKIE,
  OAUTH_COOKIE,
  readCookie,
  REFRESH_COOKIE,
  setFlowCookie,
  setSessionCookies,
} from './cookies';

const URL_ = 'http://localhost:3000/api/x';

/** Set-Cookie 한 줄을 이름·값과 소문자 속성으로 나눈다. */
function parse(line: string): { pair: string; attrs: string[] } {
  const [pair = '', ...attrs] = line.split('; ');
  return { pair, attrs: attrs.map((a) => a.toLowerCase()) };
}

/** 응답의 Set-Cookie 를 이름=값으로 찾는다. */
function setCookies(res: NextResponse): Map<string, string[]> {
  return new Map(res.headers.getSetCookie().map((line) => [parse(line).pair, parse(line).attrs]));
}

function withCookie(cookie?: string): Request {
  return new Request(URL_, cookie === undefined ? {} : { headers: { cookie } });
}

const LOCKED = ['httponly', 'secure', 'samesite=lax'];

describe('setSessionCookies', () => {
  it('sets the id cookie on / for expiresIn and the refresh cookie on /api/auth for 30 days', () => {
    const res = new NextResponse();
    setSessionCookies(res, { idToken: 'a.b.c', expiresIn: 3600, refreshToken: 'r' });

    expect(res.headers.getSetCookie()).toHaveLength(2);
    const cookies = setCookies(res);
    expect(cookies.get('mbx_id=a.b.c')).toEqual(expect.arrayContaining([...LOCKED, 'path=/', 'max-age=3600']));
    expect(cookies.get('mbx_rt=r')).toEqual(expect.arrayContaining([...LOCKED, 'path=/api/auth', 'max-age=2592000']));
  });

  it('leaves the refresh cookie alone when there is no refresh token', () => {
    const res = new NextResponse();
    setSessionCookies(res, { idToken: 'a.b.c', expiresIn: 3600 });

    expect([...setCookies(res).keys()]).toEqual(['mbx_id=a.b.c']);
  });
});

describe('clearSessionCookies', () => {
  it('expires both cookies on the paths they were set on', () => {
    const res = new NextResponse();
    clearSessionCookies(res);

    expect(res.headers.getSetCookie()).toHaveLength(2);
    const cookies = setCookies(res);
    expect(cookies.get('mbx_id=')).toEqual(expect.arrayContaining([...LOCKED, 'path=/', 'max-age=0']));
    expect(cookies.get('mbx_rt=')).toEqual(expect.arrayContaining([...LOCKED, 'path=/api/auth', 'max-age=0']));
  });
});

describe('flow cookies', () => {
  it.each([OAUTH_COOKIE, EXT_COOKIE] as const)('sets %s on /api/auth for 10 minutes and expires it there', (name) => {
    const set = new NextResponse();
    setFlowCookie(set, name, 'v');
    expect(set.headers.getSetCookie()).toHaveLength(1);
    expect(setCookies(set).get(`${name}=v`)).toEqual(
      expect.arrayContaining([...LOCKED, 'path=/api/auth', 'max-age=600']),
    );

    const cleared = new NextResponse();
    clearFlowCookie(cleared, name);
    expect(cleared.headers.getSetCookie()).toHaveLength(1);
    expect(setCookies(cleared).get(`${name}=`)).toEqual(
      expect.arrayContaining([...LOCKED, 'path=/api/auth', 'max-age=0']),
    );
  });
});

describe('readCookie', () => {
  it('returns the value of the named cookie', () => {
    expect(readCookie(withCookie('a=1; mbx_id=x.y.z; b=2'), ID_COOKIE)).toBe('x.y.z');
  });

  it('returns null without a cookie header or without that name', () => {
    expect(readCookie(withCookie(), ID_COOKIE)).toBeNull();
    expect(readCookie(withCookie('a=1; b=2'), ID_COOKIE)).toBeNull();
    expect(readCookie(withCookie('xmbx_id=1; mbx_id2=2; mbx_id'), ID_COOKIE)).toBeNull();
  });

  it('keeps everything after the first =', () => {
    expect(readCookie(withCookie('mbx_rt=a=b==; b=2'), REFRESH_COOKIE)).toBe('a=b==');
  });
});
