// API 오류 형식(구조 문서 5장): { error: { code, message, fields? } }.
// AppError 가 아닌 오류의 글은 응답에 넣지 않는다(Postgres 오류 글에는 이름·전화번호가 든 행이 들어간다).

export type ErrorCode =
  | 'VALIDATION'
  | 'UNAUTHENTICATED'
  | 'TOKEN_EXPIRED'
  | 'REFRESH_INVALID'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'DUPLICATE'
  | 'CONFIRM_NEEDS_DATETIME'
  | 'CONFIRM_NEEDS_NEW_DATETIME'
  | 'VISIT_NEEDS_DATE'
  | 'ITEMS_LOCKED_CANCELLED'
  | 'CHANNEL_REQUIRED'
  | 'RATE_LIMITED'
  | 'AI_UNAVAILABLE'
  | 'INTERNAL';

export const ERROR_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  REFRESH_INVALID: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  CONFIRM_NEEDS_DATETIME: 422,
  CONFIRM_NEEDS_NEW_DATETIME: 422,
  VISIT_NEEDS_DATE: 422,
  ITEMS_LOCKED_CANCELLED: 422,
  CHANNEL_REQUIRED: 422,
  RATE_LIMITED: 429,
  AI_UNAVAILABLE: 503,
  INTERNAL: 500,
};

const UNPROCESSABLE = '요청을 처리할 수 없습니다.';

export const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION: '입력값을 확인해 주세요.',
  UNAUTHENTICATED: '로그인이 필요합니다.',
  TOKEN_EXPIRED: '로그인이 만료되었습니다.',
  REFRESH_INVALID: '다시 로그인해 주세요.',
  FORBIDDEN: '접근 권한이 없습니다.',
  NOT_FOUND: '찾을 수 없습니다.',
  DUPLICATE: '이미 있는 항목입니다.',
  CONFIRM_NEEDS_DATETIME: UNPROCESSABLE,
  CONFIRM_NEEDS_NEW_DATETIME: UNPROCESSABLE,
  VISIT_NEEDS_DATE: UNPROCESSABLE,
  ITEMS_LOCKED_CANCELLED: UNPROCESSABLE,
  CHANNEL_REQUIRED: UNPROCESSABLE,
  RATE_LIMITED: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
  AI_UNAVAILABLE: 'AI 읽기를 지금 사용할 수 없습니다.',
  INTERNAL: '서버 오류가 발생했습니다.',
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  /** 있으면 server/http.ts 가 Retry-After 헤더로 낸다. */
  readonly retryAfterSec?: number;

  constructor(
    code: ErrorCode,
    status: number,
    message: string,
    fields?: Record<string, string>,
    retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    if (fields !== undefined) this.fields = fields;
    if (retryAfterSec !== undefined) this.retryAfterSec = retryAfterSec;
  }
}

/** status 와 기본 글을 표에서 채운다. */
export function appError(code: ErrorCode, message?: string, fields?: Record<string, string>): AppError {
  return new AppError(code, ERROR_STATUS[code], message ?? DEFAULT_MESSAGES[code], fields);
}

const DEFAULT_RETRY_AFTER_SEC = 60;

/** 429 와 Retry-After. 초는 올림하고 1 이상이다(0 이면 바로 다시 부른다). 유한한 수가 아니면 60초다. */
export function rateLimited(retryAfterSec: number): AppError {
  const seconds = Number.isFinite(retryAfterSec) ? Math.max(1, Math.ceil(retryAfterSec)) : DEFAULT_RETRY_AFTER_SEC;
  return new AppError('RATE_LIMITED', ERROR_STATUS.RATE_LIMITED, DEFAULT_MESSAGES.RATE_LIMITED, undefined, seconds);
}

export interface ErrorBody {
  error: { code: ErrorCode; message: string; fields?: Record<string, string> };
}

export function toErrorBody(err: unknown): { status: number; body: ErrorBody } {
  // instanceof 로만 가린다. code·status 가 붙은 다른 오류(pg 오류 등)를 AppError 로 보지 않는다.
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(err.fields !== undefined ? { fields: err.fields } : {}),
        },
      },
    };
  }
  return { status: 500, body: { error: { code: 'INTERNAL', message: DEFAULT_MESSAGES.INTERNAL } } };
}
