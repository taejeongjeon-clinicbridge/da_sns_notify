// 로그인 쿠키의 이름·속성을 정하는 유일한 곳(구조 문서 4-1).
// next/headers 를 쓰지 않는다: 읽을 때는 Request 의 헤더를, 쓸 때는 NextResponse 를 받는다.

import type { NextResponse } from 'next/server';

export const ID_COOKIE = 'mbx_id';
export const REFRESH_COOKIE = 'mbx_rt';
export const OAUTH_COOKIE = 'mbx_oauth'; // 웹 로그인 중 state·verifier 보관
export const EXT_COOKIE = 'mbx_ext'; // 익스텐션 중계 로그인 중 보관
export const SUPABASE_OAUTH_COOKIE = '__Host-mbx_oauth';
export const SUPABASE_EXT_COOKIE = '__Host-mbx_ext';
export const AUTH_COOKIE_PATH = '/api/auth';
export const REFRESH_COOKIE_MAX_AGE_SEC = 2592000; // 30일 [잠정]
export const FLOW_COOKIE_MAX_AGE_SEC = 600;

type FlowCookie = typeof OAUTH_COOKIE | typeof EXT_COOKIE | typeof SUPABASE_OAUTH_COOKIE | typeof SUPABASE_EXT_COOKIE;

/**
 * 헤더에 적힌 값 그대로. 없으면 null.
 * NextResponse 는 쿠키 값을 encodeURIComponent 로 적는다. 여기서는 되돌리지 않으므로
 * base64url 과 `.` 밖의 글자가 든 값은 쓰는 쪽이 먼저 base64url 로 바꿔 넣는다.
 */
export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function setSessionCookies(
  res: NextResponse,
  t: { idToken: string; expiresIn: number; refreshToken?: string },
): void {
  setCookie(res, ID_COOKIE, t.idToken, '/', t.expiresIn);
  if (t.refreshToken) setCookie(res, REFRESH_COOKIE, t.refreshToken, AUTH_COOKIE_PATH, REFRESH_COOKIE_MAX_AGE_SEC);
}

export function clearSessionCookies(res: NextResponse): void {
  setCookie(res, ID_COOKIE, '', '/', 0);
  setCookie(res, REFRESH_COOKIE, '', AUTH_COOKIE_PATH, 0);
}

export function setFlowCookie(res: NextResponse, name: FlowCookie, value: string): void {
  setCookie(res, name, value, flowCookiePath(name), FLOW_COOKIE_MAX_AGE_SEC);
}

export function clearFlowCookie(res: NextResponse, name: FlowCookie): void {
  setCookie(res, name, '', flowCookiePath(name), 0);
}

function flowCookiePath(name: FlowCookie): string {
  return name.startsWith('__Host-') ? '/' : AUTH_COOKIE_PATH;
}

function setCookie(res: NextResponse, name: string, value: string, path: string, maxAge: number): void {
  res.cookies.set(name, value, { httpOnly: true, secure: true, sameSite: 'lax', path, maxAge });
}
