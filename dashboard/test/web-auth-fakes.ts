// server/auth-web 시험 셋이 함께 쓰는 설정과 가짜 Cognito.
import type { FetchLike } from '../lib/auth/oauth';
import { LOCAL_EXT_CLIENT_ID, LOCAL_WEB_CLIENT_ID, type AppConfig, type AuthConfig } from '../lib/config';

export const COGNITO_DOMAIN = 'x.auth.ap-northeast-2.amazoncognito.com';

/** 로컬 설정. 키 파일은 읽지 않는다(서명자와 JWKS 를 시험이 넣는다). */
export const L: AuthConfig = {
  mode: 'local',
  issuer: 'http://localhost:3000/local-issuer',
  jwksUri: 'http://localhost:3000/local-issuer/.well-known/jwks.json',
  webClientId: LOCAL_WEB_CLIENT_ID,
  extClientId: LOCAL_EXT_CLIENT_ID,
  cognito: null,
  local: { jwksFile: '.dev/jwks.json', privateKeyFile: '.dev/private.pem' },
};

/** 운영 설정. */
export const C: AuthConfig = {
  mode: 'cognito',
  issuer: 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345',
  jwksUri: 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345/.well-known/jwks.json',
  webClientId: 'web123',
  extClientId: 'ext456',
  cognito: { region: 'ap-northeast-2', userPoolId: 'ap-northeast-2_AbCd12345', domain: COGNITO_DOMAIN },
  local: null,
};

export const appConfig = (appOrigin: string): AppConfig => ({
  appOrigin,
  allowedEmailDomain: 'clinicbridge.co.kr',
  extRedirectUris: [],
  extAuthRelay: false,
});

/** Cognito 가 코드 교환에 성공했을 때의 본문. */
const TOKENS = {
  id_token: 'new.id.token',
  access_token: 'a',
  expires_in: 1800,
  refresh_token: 'new.refresh.token',
};

export type FakeReply = { status: number; body?: unknown } | { reject: unknown };

/** 받은 주소와 폼 본문을 기록하고 정해 준 응답을 돌려준다. */
export function fakeFetch(reply: FakeReply = { status: 200, body: TOKENS }) {
  const calls: { url: string; form: Record<string, string> }[] = [];
  const impl: FetchLike = async (url, init) => {
    calls.push({ url, form: Object.fromEntries(new URLSearchParams(init.body)) });
    if ('reject' in reply) throw reply.reject;
    return { status: reply.status, json: async () => reply.body };
  };
  return { impl, calls };
}

/** 응답의 Set-Cookie: 이름 → 값과 속성. */
export function cookiesOf(res: Response): Record<string, { value: string; attrs: string[] }> {
  return Object.fromEntries(
    res.headers.getSetCookie().map((line) => {
      const [pair = '', ...attrs] = line.split('; ');
      const eq = pair.indexOf('=');
      return [pair.slice(0, eq), { value: pair.slice(eq + 1), attrs }];
    }),
  );
}
