// 환경 값을 읽는 유일한 곳(구조 문서 4-1, 4-3).
// import 될 때는 PRODUCTION_BUILD 하나 말고는 아무것도 읽지 않고, 함수를 부를 때마다 새로 읽는다. 결과를 기억해 두지 않는다.
// 오류 글에는 키 이름만 넣고 값은 넣지 않는다(DATABASE_URL 에는 비밀번호가 든다).

export type Env = Record<string, string | undefined>;

export function isDevelopment(): boolean {
  return process.env.NODE_ENV === 'development';
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export const LOCAL_WEB_CLIENT_ID = 'local-web';
export const LOCAL_EXT_CLIENT_ID = 'local-ext';

export interface AuthConfig {
  mode: 'local' | 'cognito' | 'supabase';
  issuer: string;
  jwksUri: string;
  webClientId: string;
  extClientId: string;
  cognito: { region: string; userPoolId: string; domain: string } | null;
  supabase?: { publishableKey: string };
  local: { jwksFile: string; privateKeyFile: string } | null;
}
export interface AppConfig {
  appOrigin: string;
  allowedEmailDomain: string;
  extRedirectUris: string[];
  extAuthRelay: boolean;
}
export interface DbConfig {
  url: string;
  testUrl: string | null;
}
export type AiConfig =
  | { provider: 'fake' }
  | { provider: 'anthropic'; apiKey: string; model: string; fallbackModel: string | null };

const REGION_RE = /^[a-z]{2}-[a-z]+-\d$/;
const POOL_SUFFIX_RE = /^[A-Za-z0-9]+$/;
const JOB_SECRET_MIN = 32;
// scheme, `/`, `:`, `@`, `?`, `#`, 공백이 없는 호스트 이름. 점이 하나 이상 있어야 한다.
const HOSTNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

// next build 가 이 글자를 'production' 으로 바꿔 넣는다. 그래서 운영 빌드는 실행할 때의 NODE_ENV 와 상관없이 운영이다.
// 이 파일이 import 될 때 읽는 유일한 값이다. 반드시 process.env.NODE_ENV 라고 그대로 적는다(env.NODE_ENV 는 바뀌지 않는다).
const PRODUCTION_BUILD = process.env.NODE_ENV === 'production';

export function isProduction(env: Env = process.env): boolean {
  return PRODUCTION_BUILD || env.NODE_ENV === 'production';
}

export function isLocalAuthEnabled(env: Env = process.env): boolean {
  return !isProduction(env) && env.AUTH_MODE === 'local';
}

export function localAdminEmail(): string | undefined {
  if (!isDevelopment() || !isLocalAuthEnabled() || process.env.LOCAL_AUTO_LOGIN !== '1') return;
  const { appOrigin, allowedEmailDomain } = loadAppConfig();
  if (new URL(appOrigin).hostname === '127.0.0.1') return `dev@${allowedEmailDomain}`;
}

export function loadAuthConfig(env: Env = process.env): AuthConfig {
  const mode = env.AUTH_MODE;
  if (isProduction(env) && mode !== 'supabase' && mode !== 'cognito') {
    throw new ConfigError('AUTH_MODE: 운영에서는 supabase 또는 cognito 여야 합니다.');
  }
  if (mode === 'supabase') return loadSupabaseAuth(env);
  if (mode === 'cognito') return loadCognitoAuth(env);
  if (isLocalAuthEnabled(env)) return loadLocalAuth(env);
  throw new ConfigError('AUTH_MODE: local, supabase, cognito 중 하나여야 합니다.');
}

export function loadAppConfig(env: Env = process.env): AppConfig {
  // trim 하지 않는다: 값이 정확히 origin 이어야 한다.
  const appOrigin = env.APP_ORIGIN ?? '';
  if (appOrigin === '') throw new ConfigError('APP_ORIGIN: 값이 필요합니다.');
  const origin = parseUrl(appOrigin, 'APP_ORIGIN');
  if (origin.origin !== appOrigin || (origin.protocol !== 'https:' && origin.protocol !== 'http:')) {
    throw new ConfigError('APP_ORIGIN: scheme 과 호스트(와 포트)만 있는 origin 이어야 합니다.');
  }
  if (isProduction(env) && origin.protocol !== 'https:') {
    throw new ConfigError('APP_ORIGIN: 운영에서는 https 여야 합니다.');
  }

  const domain = (env.ALLOWED_EMAIL_DOMAIN ?? '').toLowerCase();
  if (domain === '' || /[@\s]/.test(domain)) {
    throw new ConfigError('ALLOWED_EMAIL_DOMAIN: @ 와 공백이 없는 도메인이어야 합니다.');
  }

  const extRedirectUris = (env.EXT_REDIRECT_URIS ?? '')
    .split(',')
    .map((uri) => uri.trim())
    .filter((uri) => uri !== '');

  return {
    appOrigin,
    allowedEmailDomain: domain,
    extRedirectUris,
    extAuthRelay: env.EXT_AUTH_RELAY === '1',
  };
}

export function loadDbConfig(env: Env = process.env): DbConfig {
  return {
    url: required(env, 'DATABASE_URL'),
    testUrl: env.DATABASE_URL_TEST?.trim() || null,
  };
}

/** 매일의 작업을 부르는 쪽과 나눠 가진 비밀값. 운영에서는 짧은 값을 받지 않는다. */
export function loadJobSecret(env: Env = process.env): string {
  const secret = required(env, 'JOB_SECRET');
  if (isProduction(env) && secret.length < JOB_SECRET_MIN) {
    throw new ConfigError(`JOB_SECRET: 운영에서는 ${JOB_SECRET_MIN}자 이상이어야 합니다.`);
  }
  return secret;
}

export function loadCronSecret(env: Env = process.env): string {
  const secret = required(env, 'CRON_SECRET');
  if (secret.length < JOB_SECRET_MIN) {
    throw new ConfigError(`CRON_SECRET: ${JOB_SECRET_MIN}자 이상이어야 합니다.`);
  }
  return secret;
}

/** 외부 매출 조회 전용 키. 작업용 비밀값과 나눠 쓴다. */
export function loadRevenueApiKey(env: Env = process.env): string {
  const key = required(env, 'REVENUE_API_KEY');
  if (key.length < JOB_SECRET_MIN) {
    throw new ConfigError(`REVENUE_API_KEY: ${JOB_SECRET_MIN}자 이상이어야 합니다.`);
  }
  return key;
}

export function loadAiConfig(env: Env = process.env): AiConfig {
  const provider = env.AI_PROVIDER;
  if (provider === 'anthropic') {
    return {
      provider,
      apiKey: required(env, 'ANTHROPIC_API_KEY'),
      model: required(env, 'AI_MODEL'),
      fallbackModel: env.AI_FALLBACK_MODEL?.trim() || null,
    };
  }
  if (isProduction(env)) throw new ConfigError('AI_PROVIDER: 운영에서는 anthropic 이어야 합니다.');
  if (provider === 'fake') return { provider };
  throw new ConfigError('AI_PROVIDER: fake 또는 anthropic 이어야 합니다.');
}

function loadSupabaseAuth(env: Env): AuthConfig {
  const base = required(env, 'SUPABASE_URL');
  const url = parseUrl(base, 'SUPABASE_URL');
  if (url.protocol !== 'https:' || (url.origin !== base && `${url.origin}/` !== base)) {
    throw new ConfigError('SUPABASE_URL: https 프로젝트 주소여야 합니다.');
  }
  const publishableKey = required(env, 'SUPABASE_PUBLISHABLE_KEY');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) {
    throw new ConfigError('SUPABASE_PUBLISHABLE_KEY: Supabase의 게시 가능 키가 필요합니다.');
  }

  const issuer = `${url.origin}/auth/v1`;
  return {
    mode: 'supabase',
    issuer,
    jwksUri: jwksUriOf(issuer),
    webClientId: 'authenticated',
    extClientId: 'authenticated',
    cognito: null,
    supabase: { publishableKey },
    local: null,
  };
}

function loadCognitoAuth(env: Env): AuthConfig {
  const region = required(env, 'COGNITO_REGION');
  const userPoolId = required(env, 'COGNITO_USER_POOL_ID');
  const domain = required(env, 'COGNITO_DOMAIN');
  const webClientId = required(env, 'COGNITO_WEB_CLIENT_ID');
  const extClientId = required(env, 'COGNITO_EXT_CLIENT_ID');

  if (!REGION_RE.test(region)) {
    throw new ConfigError('COGNITO_REGION: 리전 이름 형식이 아닙니다.');
  }
  const prefix = `${region}_`;
  if (!userPoolId.startsWith(prefix) || !POOL_SUFFIX_RE.test(userPoolId.slice(prefix.length))) {
    throw new ConfigError('COGNITO_USER_POOL_ID: COGNITO_REGION 과 _ 로 시작하고 뒤는 영문자·숫자여야 합니다.');
  }
  if (!HOSTNAME_RE.test(domain)) {
    throw new ConfigError('COGNITO_DOMAIN: scheme 과 / 가 없는 호스트 이름이어야 합니다.');
  }

  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;
  return {
    mode: 'cognito',
    issuer,
    jwksUri: jwksUriOf(issuer),
    webClientId,
    extClientId,
    cognito: { region, userPoolId, domain },
    local: null,
  };
}

function loadLocalAuth(env: Env): AuthConfig {
  const issuer = required(env, 'AUTH_ISSUER');
  const jwksFile = required(env, 'AUTH_JWKS_FILE');
  const privateKeyFile = required(env, 'DEV_JWT_PRIVATE_KEY_FILE');

  const url = parseUrl(issuer, 'AUTH_ISSUER');
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    issuer.endsWith('/') ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new ConfigError('AUTH_ISSUER: 끝에 / 와 쿼리가 없는 http 또는 https 주소여야 합니다.');
  }

  return {
    mode: 'local',
    issuer,
    jwksUri: jwksUriOf(issuer),
    webClientId: LOCAL_WEB_CLIENT_ID,
    extClientId: LOCAL_EXT_CLIENT_ID,
    cognito: null,
    local: { jwksFile, privateKeyFile },
  };
}

function jwksUriOf(issuer: string): string {
  return `${issuer}/.well-known/jwks.json`;
}

/** trim 한 값. 없거나 비면 키 이름만 든 ConfigError. */
function required(env: Env, key: string): string {
  const value = env[key]?.trim() ?? '';
  if (value === '') throw new ConfigError(`${key}: 값이 필요합니다.`);
  return value;
}

function parseUrl(value: string, key: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new ConfigError(`${key}: 올바른 URL 이 아닙니다.`);
  }
}

export function deepLFreeKey(env: Env = process.env): string {
  return required(env, 'DEEPL_API_KEY_FREE');
}

// 운영 서버에는 비밀번호 대신 검증용 해시와 독립적인 세션 서명 키만 둔다.
export function temporaryAccess(env: Env = process.env) {
  const config = env.TEMP_ACCESS_CONFIG;
  if (!config) return null;
  const [version, role, salt, hash, signingKey, ...rest] = config.split('.');
  if (version !== 'v1' || (role !== 'counselor' && role !== 'admin') || rest.length ||
      !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(hash) || !/^[a-f0-9]{64}$/.test(signingKey)) {
    throw new ConfigError('TEMP_ACCESS_CONFIG: 임시 접속 설정이 올바르지 않습니다.');
  }
  return { role: role as 'counselor' | 'admin', salt, hash, signingKey };
}
