import { describe, expect, it } from 'vitest';
import { loginErrorMessage } from './messages';

const DOMAIN = 'clinicbridge.co.kr';

describe('loginErrorMessage', () => {
  it('1. state 는 요청이 만료됐다고 알린다', () => {
    expect(loginErrorMessage('state', DOMAIN)).toBe('로그인 요청이 만료되었습니다. 다시 시도해 주세요.');
  });

  it.each([
    ['denied', '회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.'],
    ['forbidden', '이 계정으로는 사용할 수 없습니다. 회사 계정(@clinicbridge.co.kr)으로 로그인해 주세요.'],
    ['failed', '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.'],
  ])('2. %s 의 글', (error, message) => {
    expect(loginErrorMessage(error, DOMAIN)).toBe(message);
  });

  it.each([undefined, '', '<script>', 'constructor', 'toString'])('3. 모르는 값(%s)은 null', (error) => {
    expect(loginErrorMessage(error, DOMAIN)).toBeNull();
  });
});
