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
// 글자로 시작한다: 숫자뿐인 값(전화번호)이 code 로 적히지 않게(지휘 세션 판단, 작업 글의 정규식보다 앞선다).
const CODE_RE = /^[A-Z][A-Z0-9_]{0,39}$/;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
// 숫자 칸은 범위가 있는 정수만. 전화번호 같은 큰 수는 적히지 않는다.
const MAX_AMOUNT = 10_000_000;

const matches =
  (re: RegExp) =>
  (value: unknown): boolean =>
    typeof value === 'string' && re.test(value);
const integerIn =
  (min: number, max: number) =>
  (value: unknown): boolean =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const VALID: Record<LogKey, (value: unknown) => boolean> = {
  route: matches(ROUTE_RE),
  method: matches(METHOD_RE),
  status: integerIn(100, 599),
  ms: integerIn(0, MAX_AMOUNT),
  userId: matches(UUID_RE),
  code: matches(CODE_RE),
  count: integerIn(0, MAX_AMOUNT),
};

const UNPRINTABLE = '(debugError: 글로 바꿀 수 없는 값)';

/** stack(없으면 String(err)). 바꾸다 던지면 고정 글. debugError 는 던지지 않는다. */
function describeError(err: unknown): string {
  try {
    if (err instanceof Error && typeof err.stack === 'string') return err.stack;
    return String(err);
  } catch {
    return UNPRINTABLE;
  }
}

export function createLogger(
  sink: (level: Level, line: string) => void,
  now: () => Date = () => new Date(),
  env?: Env,
): Logger {
  const write = (level: Level, fields: Record<string, unknown>) => {
    const entry: Record<string, unknown> = { level, time: now().toISOString() };
    if (fields !== null && typeof fields === 'object') {
      for (const key of LOG_KEYS) {
        if (!Object.hasOwn(fields, key)) continue;
        // 한 번만 읽는다. 검사한 값과 적는 값이 같아야 한다(getter 가 두 번째에 다른 값을 줄 수 있다).
        const value = fields[key];
        if (VALID[key](value)) entry[key] = value;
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
      sink('error', describeError(err));
    },
  };
}

export const log: Logger = createLogger((level, line) => {
  if (level === 'info') console.log(line);
  else if (level === 'warn') console.warn(line);
  else console.error(line);
});
