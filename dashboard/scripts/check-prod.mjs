// pnpm check:prod — 방금 만든 운영 빌드에 로컬 인증의 흔적이 없고, 로컬 인증 설정으로는 운영 서버가 열리지 않는지 본다
// (구조 문서 4-3). 배포 전마다 `pnpm build && pnpm check:prod` 로 돌린다. DB 와 네트워크는 쓰지 않는다.
// 찍는 것은 묶음 이름, 경로, 기대한 것과 받은 것뿐이다. 토큰, 키, 서버의 출력, 예외의 글은 찍지 않는다.
// 검사 도구를 검사 대상에서 떼어 두려고 lib/auth/dev-token.ts 를 쓰지 않고 로컬 토큰을 여기서 서명한다.

import { spawn } from 'node:child_process';
import { createPrivateKey, sign } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const FORBIDDEN_NEEDLES = [
  'dev-issuer',
  'BEGIN PRIVATE KEY',
  'BEGIN RSA PRIVATE KEY',
  'BEGIN EC PRIVATE KEY',
  'BEGIN ENCRYPTED PRIVATE KEY',
  'BEGIN OPENSSH PRIVATE KEY',
];

const ROOT = path.resolve(import.meta.dirname, '..');
const JWKS_FILE = '.dev/jwks.json';
const PRIVATE_KEY_FILE = '.dev/private.pem';

const TSX_TIMEOUT_MS = 30_000;
const SERVER_START_TIMEOUT_MS = 20_000;
const SERVER_STOP_TIMEOUT_MS = 5_000;
const REQUEST_TIMEOUT_MS = 5_000;

const APP_ORIGIN = 'https://app.example.com';
const EMAIL_DOMAIN = 'clinicbridge.co.kr';
const LOCAL_WEB_CLIENT_ID = 'local-web'; // lib/config.ts 와 같은 값. 검사의 토큰은 이 aud 로 나간다.
const CHECK_EMAIL = `check-prod@${EMAIL_DOMAIN}`;
const EXT_REDIRECT_URI = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth';
const CODE_VERIFIER = 'v'.repeat(43);
const CODE_CHALLENGE = 'c'.repeat(43);
const STATE = 's'.repeat(20);

const LOCAL_AUTH = {
  AUTH_ISSUER: 'http://localhost:3000/dev-issuer',
  AUTH_JWKS_FILE: JWKS_FILE,
  DEV_JWT_PRIVATE_KEY_FILE: PRIVATE_KEY_FILE,
};
const FAKE_COGNITO = {
  COGNITO_REGION: 'ap-northeast-2',
  COGNITO_USER_POOL_ID: 'ap-northeast-2_CheckProd1',
  COGNITO_DOMAIN: 'check.invalid',
  COGNITO_WEB_CLIENT_ID: 'webcheck',
  COGNITO_EXT_CLIENT_ID: 'extcheck',
};
const COGNITO_ISSUER = 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_CheckProd1';

const SERVER_ENV = {
  APP_ORIGIN,
  ALLOWED_EMAIL_DOMAIN: EMAIL_DOMAIN,
  EXT_REDIRECT_URIS: EXT_REDIRECT_URI,
  DATABASE_URL: 'postgres://invalid.invalid/none',
  NEXT_TELEMETRY_DISABLED: '1',
};

/** rootDir 아래 모든 파일을 글자로 읽어 needles 를 찾는다. 폴더가 없으면 던진다. */
export async function findForbidden(rootDir, needles) {
  const found = [];
  for (const file of await listFiles(rootDir)) {
    const text = await readFile(file, 'utf8');
    for (const needle of needles) {
      if (text.includes(needle)) found.push({ file, needle });
    }
  }
  return found;
}

async function listFiles(rootDir) {
  const entries = await readdir(rootDir, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name));
}

async function main() {
  if (!existsSync(path.join(ROOT, '.next/BUILD_ID'))) {
    console.error('먼저 pnpm build');
    return false;
  }
  if (![PRIVATE_KEY_FILE, JWKS_FILE].every((file) => existsSync(path.join(ROOT, file)))) {
    console.error('먼저 pnpm dev:keys');
    return false;
  }

  killChildrenOnExit();

  let failures = 0;
  /** 기대한 것과 받은 것이 글자 그대로 같아야 통과다. hint 는 실패했을 때만 덧붙인다. */
  const report = (what, expected, received, hint) => {
    if (received === expected) {
      console.log(`ok    ${what}: ${expected}`);
    } else {
      failures += 1;
      console.error(`FAIL  ${what}: 기대 ${expected}, 받음 ${received}${hint ? `. ${hint}` : ''}`);
    }
  };

  const groups = [
    ['A 빌드 결과물', checkBuildOutput],
    ['B 설정 읽기', checkConfig],
    ['C 운영 서버', checkServer],
  ];
  for (const [name, run] of groups) {
    console.log(`[${name}]`);
    try {
      await run(report);
    } catch (err) {
      // 예외의 글에는 파일 내용이 들 수 있다.
      report(name, '끝까지 돎', `예외 ${err?.code ?? err?.name}`);
    }
  }

  if (failures > 0) {
    console.error(`check:prod 실패 ${failures}건`);
    return false;
  }
  console.log('check:prod OK');
  return true;
}

// ── A. 빌드 결과물 훑기 ─────────────────────────────────────────────

async function checkBuildOutput(report) {
  for (const dir of ['.next/server', '.next/static']) {
    const { length: count } = await listFiles(path.join(ROOT, dir));
    // 빈 폴더에는 금지한 말도 없다. 볼 것이 없었던 것은 통과가 아니다.
    report(`A ${dir} 파일`, '있음', count > 0 ? '있음' : '0개');

    const found = await findForbidden(path.join(ROOT, dir), FORBIDDEN_NEEDLES);
    if (found.length === 0) report(`A ${dir} 금지한 말`, '없음', '없음');
    for (const { file, needle } of found) report(`A ${path.relative(ROOT, file)}`, '없음', `'${needle}'`);
  }
}

// ── B. 설정 읽기 ───────────────────────────────────────────────────

const PRINT_ISSUER =
  "import('./lib/config.ts').then((m) => { const c = m.loadAuthConfig(); console.log(c.issuer); })";

async function checkConfig(report) {
  const refused = 'exit 0 이 아님';
  const refusal = ({ code }) => {
    if (code === null) return '끝나지 않음'; // 시간이 넘어 죽인 것은 거절이 아니다.
    return code === 0 ? 'exit 0' : refused;
  };

  const local = await readIssuer({ AUTH_MODE: 'local', ...LOCAL_AUTH });
  report('B AUTH_MODE=local', refused, refusal(local));

  const noPool = await readIssuer({ AUTH_MODE: 'cognito', ...FAKE_COGNITO, COGNITO_USER_POOL_ID: '' });
  report('B AUTH_MODE=cognito, COGNITO_USER_POOL_ID 빈 값', refused, refusal(noPool));

  const cognito = await readIssuer({ AUTH_MODE: 'cognito', ...FAKE_COGNITO, AUTH_ISSUER: LOCAL_AUTH.AUTH_ISSUER });
  const issuer = cognito.stdout === COGNITO_ISSUER ? COGNITO_ISSUER : '다른 issuer';
  report('B AUTH_MODE=cognito, AUTH_ISSUER 도 있음', `exit 0, ${COGNITO_ISSUER}`, `exit ${cognito.code}, ${issuer}`);
}

const readIssuer = (env) => runTsx(PRINT_ISSUER, env);

/** 소스를 tsx 로 한 줄 돌린다. 시간이 넘어 죽이면 code 가 null 이다. */
async function runTsx(source, env) {
  const child = startChild('pnpm', ['exec', 'tsx', '-e', source], {
    // pnpm 은 기본값으로 의존이 어긋나면 먼저 설치한다. 검사가 NODE_ENV=production 으로 설치를 부르지 않게 한다.
    env: { pnpm_config_verify_deps_before_run: 'false', ...env },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let stdout = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    stdout += chunk;
  });
  const timer = setTimeout(() => killTree(child), TSX_TIMEOUT_MS);
  try {
    const [code] = await once(child, 'close');
    return { code, stdout: stdout.trim() };
  } finally {
    clearTimeout(timer);
  }
}

// ── C. 운영 서버를 띄워 두드리기 ──────────────────────────────────────

/** 로컬 토큰을 소스의 검증기에 바로 넣는다. 통하면 aud 를 찍고 끝난다. */
const VERIFY_TOKEN =
  "import('./lib/auth/verifier.ts').then((m) => m.verifyIdToken(process.env.CHECK_TOKEN)).then((c) => console.log(c.aud))";

async function checkServer(report) {
  const token = signLocalIdToken();
  const bearer = { authorization: `Bearer ${token}` };
  const sendToken = (expected) => [
    { path: '/api/me', note: '로컬 토큰', headers: bearer, ...expected },
    { path: '/api/me', note: '로컬 토큰 쿠키', headers: { cookie: `mbx_id=${token}` }, ...expected },
  ];
  const origin = { origin: APP_ORIGIN };
  const json = { 'content-type': 'application/json' };
  const extStart = { redirect_uri: EXT_REDIRECT_URI, code_challenge: CODE_CHALLENGE, state: STATE };
  const devLogin = {
    method: 'POST',
    path: '/api/dev/login',
    headers: { ...origin, ...json },
    body: JSON.stringify({ email: CHECK_EMAIL, role: 'admin' }),
    status: 404,
  };

  // 대조: C2 의 401 은 토큰이 망가져도 나온다. 이 토큰이 로컬 설정에서는 통하는지 먼저 본다.
  // 운영 빌드는 로컬 설정으로 열리지 않으므로(C3) 빌드가 아니라 소스의 검증기로 본다.
  const control = await runTsx(VERIFY_TOKEN, { NODE_ENV: 'test', AUTH_MODE: 'local', ...LOCAL_AUTH, CHECK_TOKEN: token });
  report(
    'C0 대조 로컬 설정의 검증기에 로컬 토큰',
    '통함',
    control.code === 0 && control.stdout === LOCAL_WEB_CLIENT_ID ? '통함' : '안 통함',
    '대조 실패: 검사의 토큰이 로컬 설정에서도 통하지 않아 C2 의 401 을 믿을 수 없다. .dev/ 의 키 짝과 client id(aud)를 확인',
  );

  // 설정이 틀려 닫힌다. /api/me 는 토큰이 없어도 500 이어야 한다: 설정이 열렸다면 401 이다.
  await probeServer('C1 AUTH_MODE=local', { AUTH_MODE: 'local', ...LOCAL_AUTH }, report, [
    { path: '/api/health', status: 200 },
    devLogin,
    { path: '/api/me', note: '로컬 토큰', headers: bearer, status: 500, code: 'INTERNAL' },
    { path: '/api/me', note: '토큰 없음', status: 500, code: 'INTERNAL' },
    { method: 'POST', path: '/api/auth/refresh', headers: origin, status: 500 },
    {
      method: 'POST',
      path: '/api/auth/extension/token',
      headers: json,
      body: JSON.stringify({ code: 'x', codeVerifier: CODE_VERIFIER, redirectUri: EXT_REDIRECT_URI }),
      status: 500,
    },
    {
      method: 'POST',
      path: '/api/auth/extension/start',
      headers: origin,
      body: new URLSearchParams({ ...extStart, email: CHECK_EMAIL, role: 'admin' }),
      status: 404,
    },
    { path: '/api/auth/extension/start', query: extStart, status: 500 },
  ]);

  // 설정은 맞고, 로컬 값이 남아 있어도 읽지 않는다.
  // 웹 client id 를 로컬 토큰의 aud 와 같게 둔다. 다르면 로컬 발급자를 받는 빌드도 aud 에서 401 이 나와 닫힌 것처럼 보인다.
  const cognito = { AUTH_MODE: 'cognito', ...FAKE_COGNITO, COGNITO_WEB_CLIENT_ID: LOCAL_WEB_CLIENT_ID, ...LOCAL_AUTH };
  await probeServer('C2 AUTH_MODE=cognito', cognito, report, [
    devLogin,
    ...sendToken({ status: 401, code: 'UNAUTHENTICATED' }),
    { path: '/api/auth/login', status: 302, locationPrefix: `https://${FAKE_COGNITO.COGNITO_DOMAIN}/oauth2/authorize?` },
    { path: '/api/auth/callback', note: '쿠키 없음', status: 302, location: `${APP_ORIGIN}/login?error=state` },
  ]);

  // 리디렉션만 검사한다. 테스트용 프로젝트로 실제 요청을 보내지 않는다.
  const supabase = {
    AUTH_MODE: 'supabase',
    SUPABASE_URL: 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
  };
  const authorize = supabase.SUPABASE_URL + '/auth/v1/authorize?';
  await probeServer('C2 Supabase', supabase, report, [
    devLogin,
    { path: '/api/auth/login', status: 302, locationPrefix: authorize },
    { path: '/api/auth/extension/start', query: extStart, status: 302, locationPrefix: authorize },
    { path: '/api/auth/callback', note: '쿠키 없음', status: 302, location: `${APP_ORIGIN}/login?error=state` },
    { path: '/api/jobs/auto-visit', status: 401 },
    { path: '/api/external/revenue', status: 401 },
  ]);

  // 같은 빌드를 다른 NODE_ENV 로 띄워도 로컬 인증이 열리지 않는다(next start 는 이미 있는 NODE_ENV 를 덮지 않는다).
  // 회사 도메인을 다르게 둔다: 같으면 열려 있어도 가짜 DB 주소 때문에 500 이 나와 닫힌 것과 구별되지 않는다(다르면 403).
  for (const NODE_ENV of ['development', 'staging', 'test']) {
    await probeServer(
      `C3 NODE_ENV=${NODE_ENV} AUTH_MODE=local`,
      { NODE_ENV, AUTH_MODE: 'local', ...LOCAL_AUTH, ALLOWED_EMAIL_DOMAIN: 'other.example' },
      report,
      [devLogin, ...sendToken({ status: 500, code: 'INTERNAL' })],
    );
  }
}

/** 빌드를 next start 로 하나 띄워 probes 를 차례로 보내고 반드시 끈다. */
async function probeServer(name, env, report, probes) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  // pnpm 을 거치지 않는다: 이 프로세스가 곧 서버라서 이것을 죽이면 서버가 꺼진다.
  const child = startChild(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], {
    env: { ...SERVER_ENV, ...env },
    stdio: 'ignore',
  });
  let closed;
  try {
    const state = await waitUntilHealthy(child, base);
    report(`${name} 서버 켜기`, '켜짐', state);
    if (state === '켜짐') {
      for (const probe of probes) {
        const label = `${name} ${probe.method ?? 'GET'} ${probe.path}${probe.note ? ` (${probe.note})` : ''}`;
        report(label, expectationOf(probe), await send(base, probe));
      }
    }
  } finally {
    killTree(child);
    closed = await waitUntilClosed(port);
  }
  report(`${name} 서버 끄기`, '포트 닫힘', closed ? '포트 닫힘' : '포트 열림');
}

function expectationOf({ status, code, location, locationPrefix }) {
  return [status, code, location, locationPrefix].filter((part) => part !== undefined).join(' ');
}

/** 받은 것을 expectationOf 와 같은 모양으로 적는다. 다른 Location 과 본문은 그대로 찍지 않는다. */
async function send(base, { method, path: pathname, query, headers, body, code, location, locationPrefix }) {
  const url = new URL(pathname, base);
  url.search = new URLSearchParams(query).toString();
  let res;
  let text;
  try {
    res = await fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    text = await res.text();
  } catch (err) {
    return err.name === 'TimeoutError' ? `${REQUEST_TIMEOUT_MS / 1000}초 안에 응답 없음` : '연결 실패';
  }

  const received = [res.status];
  if (code !== undefined) received.push(errorCodeOf(text));
  const target = res.headers.get('location') ?? '';
  if (location !== undefined) received.push(target === location ? location : '다른 Location');
  if (locationPrefix !== undefined) received.push(target.startsWith(locationPrefix) ? locationPrefix : '다른 Location');
  return received.join(' ');
}

function errorCodeOf(text) {
  try {
    const { code } = JSON.parse(text).error;
    return /^[A-Z_]+$/.test(code) ? code : '(code 없음)';
  } catch {
    return '(code 없음)';
  }
}

/** .dev/ 의 키로 서명한, 로컬 설정에서라면 통하는 ID 토큰. */
function signLocalIdToken() {
  const [{ kid }] = JSON.parse(readFileSync(path.join(ROOT, JWKS_FILE), 'utf8')).keys;
  const key = createPrivateKey(readFileSync(path.join(ROOT, PRIVATE_KEY_FILE), 'utf8'));
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    iss: LOCAL_AUTH.AUTH_ISSUER,
    aud: LOCAL_WEB_CLIENT_ID,
    sub: 'check-prod',
    email: CHECK_EMAIL,
    email_verified: true,
    token_use: 'id',
    iat,
    exp: iat + 3600,
  };
  const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signingInput = `${base64url({ alg: 'RS256', typ: 'JWT', kid })}.${base64url(payload)}`;
  return `${signingInput}.${sign('sha256', Buffer.from(signingInput), key).toString('base64url')}`;
}

async function freePort() {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

async function waitUntilHealthy(child, base) {
  const deadline = Date.now() + SERVER_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!isRunning(child)) return '서버가 스스로 끝남';
    if ((await send(base, { path: '/api/health' })) === '200') return '켜짐';
    await sleep(100);
  }
  return `${SERVER_START_TIMEOUT_MS / 1000}초 안에 /api/health 200 없음`;
}

async function waitUntilClosed(port) {
  const deadline = Date.now() + SERVER_STOP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isRefused(port)) return true;
    await sleep(100);
  }
  return false;
}

function isRefused(port) {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', (err) => resolve(err.code === 'ECONNREFUSED'));
  });
}

// ── 자식 프로세스 ──────────────────────────────────────────────────

const children = new Set();

/**
 * .env.example 의 모든 키를 빈 값으로. 자식마다 이 위에 자기 값을 덮는다. 빈 값도 넘겨야 셸과 .env.local 의 값이
 * 섞이지 않는다(next start 는 환경에 없는 키만 .env.local 에서 채운다). .env.example 의 값은 쓰지 않는다.
 */
function blankConfigEnv() {
  const keys = Object.keys(parseEnv(readFileSync(path.join(ROOT, '.env.example'), 'utf8')));
  return Object.fromEntries(keys.map((key) => [key, '']));
}

/** 자기 프로세스 묶음으로 띄운다: pnpm → tsx → node 처럼 손자가 생겨도 묶음째 죽일 수 있다. */
function startChild(command, args, { env, stdio }) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...blankConfigEnv(), NODE_ENV: 'production', ...env },
    stdio,
    detached: true,
  });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}

function isRunning(child) {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

function killTree(child) {
  if (!isRunning(child)) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // 그 사이에 스스로 끝났다.
  }
}

/** 성공, 실패, 예외, Ctrl+C 어느 쪽으로 끝나도 자식을 남기지 않는다. */
function killChildrenOnExit() {
  process.on('exit', () => children.forEach(killTree));
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(signal, () => process.exit(code));
  }
}

// 링크를 거친 경로로 불러도 돌아야 한다. 조용히 아무것도 하지 않고 exit 0 이 되면 통과로 보인다.
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = (await main()) ? 0 : 1;
}
