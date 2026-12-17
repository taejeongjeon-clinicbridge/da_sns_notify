import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ConfigError,
  type Env,
  isLocalAuthEnabled,
  isProduction,
  loadAppConfig,
  loadAuthConfig,
  loadDbConfig,
} from './config';

const LOCAL_VALUES: Env = {
  AUTH_ISSUER: 'http://localhost:3000/dev-issuer',
  AUTH_JWKS_FILE: '.dev/jwks.json',
  DEV_JWT_PRIVATE_KEY_FILE: '.dev/private.pem',
};

const COGNITO_VALUES: Env = {
  COGNITO_REGION: 'ap-northeast-2',
  COGNITO_USER_POOL_ID: 'ap-northeast-2_AbCd12345',
  COGNITO_DOMAIN: 'x.auth.ap-northeast-2.amazoncognito.com',
  COGNITO_WEB_CLIENT_ID: 'web123',
  COGNITO_EXT_CLIENT_ID: 'ext456',
};

const COGNITO_KEYS = [
  'COGNITO_REGION',
  'COGNITO_USER_POOL_ID',
  'COGNITO_DOMAIN',
  'COGNITO_WEB_CLIENT_ID',
  'COGNITO_EXT_CLIENT_ID',
] as const;

/** 던진 오류를 돌려준다. 던지지 않으면 시험이 실패한다. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error('던지지 않았다');
}

/** 읽은 키를 적어 두는 env. */
function recordingEnv(values: Env): { env: Env; read: Set<string> } {
  const read = new Set<string>();
  const env = new Proxy(values, {
    get(target, key) {
      if (typeof key === 'string') read.add(key);
      return Reflect.get(target, key);
    },
  });
  return { env, read };
}

describe('loadAuthConfig', () => {
  it('1. 운영 + AUTH_MODE=local 이면 로컬 값이 다 있어도 AUTH_MODE 가 든 ConfigError', () => {
    const err = thrown(() => loadAuthConfig({ NODE_ENV: 'production', AUTH_MODE: 'local', ...LOCAL_VALUES }));
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as ConfigError).message).toContain('AUTH_MODE');
  });

  it('1. 운영이면 AUTH_ISSUER·AUTH_JWKS_FILE·DEV_JWT_PRIVATE_KEY_FILE 을 읽지 않는다', () => {
    const local = recordingEnv({ NODE_ENV: 'production', AUTH_MODE: 'local', ...LOCAL_VALUES });
    expect(() => loadAuthConfig(local.env)).toThrow(ConfigError);

    const cognito = recordingEnv({ NODE_ENV: 'production', AUTH_MODE: 'cognito', ...COGNITO_VALUES, ...LOCAL_VALUES });
    loadAuthConfig(cognito.env);

    for (const read of [local.read, cognito.read]) {
      expect(read.has('AUTH_ISSUER')).toBe(false);
      expect(read.has('AUTH_JWKS_FILE')).toBe(false);
      expect(read.has('DEV_JWT_PRIVATE_KEY_FILE')).toBe(false);
    }
  });

  it('2. 운영 + AUTH_MODE 없음 → ConfigError', () => {
    expect(() => loadAuthConfig({ NODE_ENV: 'production', ...COGNITO_VALUES })).toThrow(ConfigError);
  });

  it.each(COGNITO_KEYS)('3. 운영 + cognito + %s 빈 값 → 그 키 이름이 든 ConfigError(값은 넣지 않는다)', (key) => {
    const err = thrown(() =>
      loadAuthConfig({ NODE_ENV: 'production', AUTH_MODE: 'cognito', ...COGNITO_VALUES, [key]: '  ' }),
    );
    expect(err).toBeInstanceOf(ConfigError);
    const message = (err as ConfigError).message;
    expect(message).toContain(key);
    for (const value of Object.values(COGNITO_VALUES)) expect(message).not.toContain(value);
  });

  it('4. 운영 + cognito 값 전부(AUTH_ISSUER 도 있음) → Cognito 발급자만 쓴다', () => {
    const config = loadAuthConfig({
      NODE_ENV: 'production',
      AUTH_MODE: 'cognito',
      ...COGNITO_VALUES,
      AUTH_ISSUER: 'http://localhost:3000/dev-issuer',
    });
    const issuer = 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345';
    expect(config.mode).toBe('cognito');
    expect(config.issuer).toBe(issuer);
    expect(config.jwksUri).toBe(issuer + '/.well-known/jwks.json');
    expect(config.local).toBeNull();
    expect(config.webClientId).toBe('web123');
    expect(config.extClientId).toBe('ext456');
    expect(config.cognito).toEqual({
      region: 'ap-northeast-2',
      userPoolId: 'ap-northeast-2_AbCd12345',
      domain: 'x.auth.ap-northeast-2.amazoncognito.com',
    });
    expect(JSON.stringify(config)).not.toContain('localhost');
  });

  it('5. development + local 값 전부 → 로컬 발급자와 고정 client id', () => {
    const config = loadAuthConfig({ NODE_ENV: 'development', AUTH_MODE: 'local', ...LOCAL_VALUES, ...COGNITO_VALUES });
    expect(config).toStrictEqual({
      mode: 'local',
      issuer: 'http://localhost:3000/dev-issuer',
      jwksUri: 'http://localhost:3000/dev-issuer/.well-known/jwks.json',
      webClientId: 'local-web',
      extClientId: 'local-ext',
      cognito: null,
      local: { jwksFile: '.dev/jwks.json', privateKeyFile: '.dev/private.pem' },
    });
  });

  it('6. development + local + AUTH_JWKS_FILE 빈 값 → ConfigError', () => {
    const err = thrown(() =>
      loadAuthConfig({ NODE_ENV: 'development', AUTH_MODE: 'local', ...LOCAL_VALUES, AUTH_JWKS_FILE: '' }),
    );
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as ConfigError).message).toContain('AUTH_JWKS_FILE');
  });

  it('6. development + local + 로컬 값 하나라도 없으면 ConfigError', () => {
    for (const key of Object.keys(LOCAL_VALUES)) {
      const env: Env = { NODE_ENV: 'development', AUTH_MODE: 'local', ...LOCAL_VALUES };
      delete env[key];
      expect(() => loadAuthConfig(env)).toThrow(ConfigError);
    }
  });

  it('6. AUTH_MODE 빈 값이나 모르는 값 → ConfigError', () => {
    for (const mode of ['', 'LOCAL', ' local', 'none', undefined]) {
      expect(() =>
        loadAuthConfig({ NODE_ENV: 'development', AUTH_MODE: mode, ...LOCAL_VALUES, ...COGNITO_VALUES }),
      ).toThrow(ConfigError);
    }
  });

  it('7. test + cognito 값 전부 → mode cognito', () => {
    const config = loadAuthConfig({ NODE_ENV: 'test', AUTH_MODE: 'cognito', ...COGNITO_VALUES });
    expect(config.mode).toBe('cognito');
    expect(config.local).toBeNull();
  });

  it.each([
    ['COGNITO_REGION', 'ap-northeast-2/../x'],
    ['COGNITO_USER_POOL_ID', 'us-east-1_Abc'],
    ['COGNITO_USER_POOL_ID', 'ap-northeast-2_Ab-c'],
    ['COGNITO_DOMAIN', 'https://x.example'],
    ['COGNITO_DOMAIN', 'x.example/'],
    ['COGNITO_DOMAIN', 'x.example:443'],
    ['COGNITO_DOMAIN', 'a@x.example'],
  ])('8. 형식이 틀린 %s=%s → ConfigError', (key, value) => {
    const err = thrown(() => loadAuthConfig({ NODE_ENV: 'test', AUTH_MODE: 'cognito', ...COGNITO_VALUES, [key]: value }));
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as ConfigError).message).toContain(key);
    expect((err as ConfigError).message).not.toContain(value);
  });

  it.each(['localhost:3000/dev-issuer', 'ftp://localhost/dev-issuer', 'http://localhost:3000/dev-issuer/', 'http://localhost:3000/dev-issuer?x=1'])(
    '8. 형식이 틀린 AUTH_ISSUER=%s → ConfigError',
    (issuer) => {
      expect(() =>
        loadAuthConfig({ NODE_ENV: 'development', AUTH_MODE: 'local', ...LOCAL_VALUES, AUTH_ISSUER: issuer }),
      ).toThrow(ConfigError);
    },
  );
});

describe('isLocalAuthEnabled', () => {
  it.each([
    ['production', 'local', false],
    ['development', 'local', true],
    ['development', 'cognito', false],
    [undefined, 'local', true],
  ] as const)('9. NODE_ENV=%s, AUTH_MODE=%s → %s', (nodeEnv, mode, expected) => {
    expect(isLocalAuthEnabled({ NODE_ENV: nodeEnv, AUTH_MODE: mode })).toBe(expected);
  });

  it('9. isProduction 은 NODE_ENV === production 일 때만 true', () => {
    expect(isProduction({ NODE_ENV: 'production' })).toBe(true);
    expect(isProduction({ NODE_ENV: 'development' })).toBe(false);
    expect(isProduction({})).toBe(false);
  });

  describe('운영 빌드(next build 가 소스의 process.env.NODE_ENV 를 production 으로 바꿔 넣는다)', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    it.each(['development', 'staging', 'test', undefined])('실행할 때 NODE_ENV=%s 여도 로컬 인증이 열리지 않는다', async (nodeEnv) => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.resetModules();
      const built = await import('./config');
      const env: Env = { NODE_ENV: nodeEnv, AUTH_MODE: 'local', ...LOCAL_VALUES };

      expect(built.isProduction(env)).toBe(true);
      expect(built.isLocalAuthEnabled(env)).toBe(false);
      expect(() => built.loadAuthConfig(env)).toThrow('AUTH_MODE: 운영에서는 supabase 또는 cognito 여야 합니다.');
    });
  });
});

describe('loadAppConfig', () => {
  const APP: Env = {
    APP_ORIGIN: 'http://localhost:3000',
    ALLOWED_EMAIL_DOMAIN: 'ClinicBridge.co.kr',
    EXT_REDIRECT_URIS: 'https://a.chromiumapp.org/auth,https://b.chromiumapp.org/auth',
    EXT_AUTH_RELAY: '1',
  };

  it('10. 정상 값 → 기대 객체(도메인은 소문자)', () => {
    expect(loadAppConfig(APP)).toStrictEqual({
      appOrigin: 'http://localhost:3000',
      allowedEmailDomain: 'clinicbridge.co.kr',
      extRedirectUris: ['https://a.chromiumapp.org/auth', 'https://b.chromiumapp.org/auth'],
      extAuthRelay: true,
    });
  });

  it('10. EXT_REDIRECT_URIS 는 쉼표로 나눠 trim 하고 빈 것을 버린다', () => {
    expect(loadAppConfig({ ...APP, EXT_REDIRECT_URIS: ' a , b ,' }).extRedirectUris).toEqual(['a', 'b']);
    expect(loadAppConfig({ ...APP, EXT_REDIRECT_URIS: '' }).extRedirectUris).toEqual([]);
    expect(loadAppConfig({ ...APP, EXT_REDIRECT_URIS: undefined }).extRedirectUris).toEqual([]);
  });

  it('10. APP_ORIGIN 이 origin 과 다르면 ConfigError', () => {
    for (const origin of ['http://localhost:3000/', 'http://localhost:3000/x', 'localhost:3000', '', undefined]) {
      expect(() => loadAppConfig({ ...APP, APP_ORIGIN: origin })).toThrow(ConfigError);
    }
  });

  it('10. 운영에서 http APP_ORIGIN → ConfigError, https 는 통과', () => {
    expect(() => loadAppConfig({ ...APP, NODE_ENV: 'production', APP_ORIGIN: 'http://inbound.example.com' })).toThrow(
      ConfigError,
    );
    expect(loadAppConfig({ ...APP, NODE_ENV: 'production', APP_ORIGIN: 'https://inbound.example.com' }).appOrigin).toBe(
      'https://inbound.example.com',
    );
  });

  it('10. ALLOWED_EMAIL_DOMAIN 에 @·공백이 있거나 비면 ConfigError', () => {
    for (const domain of ['@x.com', 'x .com', ' x.com', '', undefined]) {
      expect(() => loadAppConfig({ ...APP, ALLOWED_EMAIL_DOMAIN: domain })).toThrow(ConfigError);
    }
  });

  it.each([
    ['1', true],
    ['', false],
    ['true', false],
    [undefined, false],
  ] as const)('10. EXT_AUTH_RELAY=%s → %s', (value, expected) => {
    expect(loadAppConfig({ ...APP, EXT_AUTH_RELAY: value }).extAuthRelay).toBe(expected);
  });
});

describe('loadDbConfig', () => {
  it('11. DATABASE_URL 없음 → ConfigError', () => {
    expect(() => loadDbConfig({})).toThrow(ConfigError);
    expect(() => loadDbConfig({ DATABASE_URL: '' })).toThrow(ConfigError);
  });

  it('11. DATABASE_URL 있음 → { url, testUrl: null }', () => {
    const url = 'postgres://postgres:postgres@localhost:54329/inbound_dev';
    expect(loadDbConfig({ DATABASE_URL: url })).toStrictEqual({ url, testUrl: null });
  });

  it('11. DATABASE_URL_TEST 가 있으면 testUrl, 빈 값이면 null', () => {
    const url = 'postgres://postgres:postgres@localhost:54329/inbound_dev';
    const testUrl = 'postgres://postgres:postgres@localhost:54329/inbound_test';
    expect(loadDbConfig({ DATABASE_URL: url, DATABASE_URL_TEST: testUrl })).toStrictEqual({ url, testUrl });
    expect(loadDbConfig({ DATABASE_URL: url, DATABASE_URL_TEST: '' })).toStrictEqual({ url, testUrl: null });
  });
});
