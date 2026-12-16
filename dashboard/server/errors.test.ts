import { describe, expect, it } from 'vitest';
import { ConfigError } from '@/lib/config';
import { AppError, DEFAULT_MESSAGES, ERROR_STATUS, appError, rateLimited, toErrorBody } from './errors';

describe('ERROR_STATUS', () => {
  it('16. 구조 문서 5장의 오류 표와 객체째로 같다', () => {
    expect(ERROR_STATUS).toStrictEqual({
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
    });
  });

  it('16. 기본 글이 code 마다 있다', () => {
    expect(DEFAULT_MESSAGES).toStrictEqual({
      VALIDATION: '입력값을 확인해 주세요.',
      UNAUTHENTICATED: '로그인이 필요합니다.',
      TOKEN_EXPIRED: '로그인이 만료되었습니다.',
      REFRESH_INVALID: '다시 로그인해 주세요.',
      FORBIDDEN: '접근 권한이 없습니다.',
      NOT_FOUND: '찾을 수 없습니다.',
      DUPLICATE: '이미 있는 항목입니다.',
      CONFIRM_NEEDS_DATETIME: '요청을 처리할 수 없습니다.',
      CONFIRM_NEEDS_NEW_DATETIME: '요청을 처리할 수 없습니다.',
      VISIT_NEEDS_DATE: '요청을 처리할 수 없습니다.',
      ITEMS_LOCKED_CANCELLED: '요청을 처리할 수 없습니다.',
      CHANNEL_REQUIRED: '요청을 처리할 수 없습니다.',
      RATE_LIMITED: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
      AI_UNAVAILABLE: 'AI 읽기를 지금 사용할 수 없습니다.',
      INTERNAL: '서버 오류가 발생했습니다.',
    });
  });
});

describe('appError', () => {
  it('17. 표에서 status 와 기본 글을 채운다', () => {
    const err = appError('FORBIDDEN');
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('FORBIDDEN');
    expect(err.status).toBe(403);
    expect(err.message).toBe('접근 권한이 없습니다.');
    expect(err.fields).toBeUndefined();
  });

  it('17. 글과 fields 를 넘기면 그대로 쓴다', () => {
    const err = appError('VALIDATION', '이름을 확인해 주세요.', { name: '필수' });
    expect(err.status).toBe(400);
    expect(err.message).toBe('이름을 확인해 주세요.');
    expect(err.fields).toEqual({ name: '필수' });
  });
});

describe('rateLimited', () => {
  it.each([
    [12.2, 13],
    [30, 30],
    [0, 1],
    [-5, 1],
    [NaN, 60],
    [Infinity, 60],
    [-Infinity, 60],
  ])('%s초 → retryAfterSec %i', (sec, expected) => {
    expect(rateLimited(sec)).toMatchObject({ code: 'RATE_LIMITED', status: 429, retryAfterSec: expected });
  });
});

describe('toErrorBody', () => {
  it('18. AppError 는 그대로 옮긴다', () => {
    expect(toErrorBody(new AppError('VALIDATION', 400, 'x', { name: '필수' }))).toStrictEqual({
      status: 400,
      body: { error: { code: 'VALIDATION', message: 'x', fields: { name: '필수' } } },
    });
  });

  it('18. fields 가 없으면 키를 만들지 않는다', () => {
    const { body } = toErrorBody(appError('NOT_FOUND'));
    expect(body).toStrictEqual({ error: { code: 'NOT_FOUND', message: '찾을 수 없습니다.' } });
    expect(body.error).not.toHaveProperty('fields');
  });

  it.each([
    ['Error', new Error('secret detail')],
    ['ConfigError', new ConfigError('AUTH_MODE secret detail')],
    ['code 가 붙은 Error(pg 오류 모양)', Object.assign(new Error('secret detail'), { code: '23505', status: 409 })],
    ['문자열', 'secret detail'],
    ['undefined', undefined],
  ])('19. %s → 500 INTERNAL, 원래 글과 fields 가 없다', (_name, err) => {
    const result = toErrorBody(err);
    expect(result).toStrictEqual({
      status: 500,
      body: { error: { code: 'INTERNAL', message: '서버 오류가 발생했습니다.' } },
    });
    expect(JSON.stringify(result.body)).not.toContain('secret detail');
    expect(result.body.error).not.toHaveProperty('fields');
  });
});
