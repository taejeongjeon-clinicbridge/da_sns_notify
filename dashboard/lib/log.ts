// 허용한 키만 JSON 한 줄로 적는 로그(구조 문서 4-3).
// 요청 본문·이름·이메일·전화번호·폼 글·토큰·쿠키·오류 글은 키가 없어 적을 수 없다.
// 키가 맞아도 값 모양이 다르면 버린다. 그래서 code 같은 칸에 이름이나 토큰을 넣어도 적히지 않는다.

import { type Env, isProduction } from './config';

export const LOG_KEYS = ['route', 'method', 'status', 'ms', 'userId', 'code', 'count'] as const;

type LogKey = (typeof LOG_KEYS)[number];
type Level = 'info' | 'warn' | 'error';

export interface Logger {
  info(fields: Record<string, unknown>): void;
  warn(fields: Record<string, unknown>): void;
  error(fields: Record<string, unknown>): void;
  /** 운영이 아닐 때만 stack 을 error sink 로 낸다. 허용 키 규칙의 유일한 예외다. */
  debugError(err: unknown): void;
}

const ROUTE_RE = /^\/[A-Za-z0-9/_.\-\[\]]{0,200}$/;
const METHOD_RE = /^[A-Z]{3,7}$/;
const CODE_RE = /^[A-Z0-9_]{1,40}$/;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const matches =
  (re: RegExp) =>
  (value: unknown): boolean =>
    typeof value === 'string' && re.test(value);
const isFiniteNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);

const VALID: Record<LogKey, (value: unknown) => boolean> = {
  route: matches(ROUTE_RE),
  method: matches(METHOD_RE),
  status: isFiniteNumber,
  ms: isFiniteNumber,
  userId: matches(UUID_RE),
  code: matches(CODE_RE),
  count: isFiniteNumber,
};

export function createLogger(
  sink: (level: Level, line: string) => void,
  now: () => Date = () => new Date(),
  env?: Env,
): Logger {
  const write = (level: Level, fields: Record<string, unknown>) => {
    const entry: Record<string, unknown> = { level, time: now().toISOString() };
    if (fields !== null && typeof fields === 'object') {
      for (const key of LOG_KEYS) {
        if (Object.hasOwn(fields, key) && VALID[key](fields[key])) entry[key] = fields[key];
      }
    }
    sink(level, JSON.stringify(entry));
  };

  return {
    info: (fields) => write('info', fields),
    warn: (fields) => write('warn', fields),
    error: (fields) => write('error', fields),
    debugError: (err) => {
      // env 는 부를 때 읽는다(log 는 import 시점에 만들어진다).
      if (isProduction(env)) return;
      sink('error', err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : String(err));
    },
  };
}

export const log: Logger = createLogger((level, line) => {
  if (level === 'info') console.log(line);
  else if (level === 'warn') console.warn(line);
  else console.error(line);
});
