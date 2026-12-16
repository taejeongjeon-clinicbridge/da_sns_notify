// 경로 시험의 로컬 인증. 시험 파일의 최상위에서 const env = useLocalAuthEnv() 로 부른다
// (React hook 이 아니지만 lint 는 hook 으로 본다: 그 줄에 eslint-disable-next-line react-hooks/rules-of-hooks).
// 환경 값은 beforeAll 에서 들어간다. 경로 모듈은 그 아래에 건 beforeAll 이나 시험 안에서 동적 import 한다.
// 키는 파일마다 임시 폴더에 새로 만든다(.dev/ 를 쓰지 않는다). 토큰은 운영과 같은 검증기를 지난다.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import {
  issueLocalTokens,
  loadLocalSigner,
  type DevProfile,
  type LocalSigner,
  type LocalTokens,
} from '../lib/auth/dev-token';
import { resetIdentityCacheForTests } from '../lib/auth/identity';
import { loadAuthConfig, LOCAL_WEB_CLIENT_ID } from '../lib/config';
import { writeDevKeys } from '../scripts/dev-keys';

export interface LocalAuthEnv {
  /** beforeAll 이 돈 뒤에만 읽을 수 있다. 그 전에 읽으면 던진다. */
  readonly signer: LocalSigner;
  /** 기본: dev@clinicbridge.co.kr, 이름 없음, 검증됨, 그룹 없음, aud 'local-web', 지금. */
  tokensFor(p?: Partial<DevProfile> & { audience?: string; now?: Date }): LocalTokens;
}

export function useLocalAuthEnv(): LocalAuthEnv {
  let dir: string | null = null;
  let signer: LocalSigner | null = null;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'local-auth-'));
    writeDevKeys(dir);
    const values = {
      AUTH_MODE: 'local',
      AUTH_ISSUER: 'http://localhost:3000/dev-issuer',
      AUTH_JWKS_FILE: path.join(dir, 'jwks.json'),
      DEV_JWT_PRIVATE_KEY_FILE: path.join(dir, 'private.pem'),
      APP_ORIGIN: 'http://localhost:3000',
      ALLOWED_EMAIL_DOMAIN: 'clinicbridge.co.kr',
      EXT_REDIRECT_URIS: 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth',
      EXT_AUTH_RELAY: '',
    };
    for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
    signer = loadLocalSigner(loadAuthConfig());
  });

  // test/setup-db.ts 가 시험마다 users 를 비운다. 캐시에 남은 userId 가 없는 행을 가리키지 않게 한다.
  beforeEach(() => {
    resetIdentityCacheForTests();
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
  });

  const env: LocalAuthEnv = {
    get signer() {
      if (signer === null) throw new Error('useLocalAuthEnv: signer 는 beforeAll 이 돈 뒤에만 읽을 수 있습니다.');
      return signer;
    },
    tokensFor({ audience = LOCAL_WEB_CLIENT_ID, now = new Date(), ...profile } = {}) {
      return issueLocalTokens(env.signer, {
        audience,
        profile: { email: 'dev@clinicbridge.co.kr', name: null, emailVerified: true, groups: [], ...profile },
        now,
      });
    },
  };
  return env;
}
