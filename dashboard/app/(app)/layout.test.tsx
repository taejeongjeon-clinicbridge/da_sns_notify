import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { identityFromToken } from '@/lib/auth/identity';
import { appError } from '@/server/errors';
import AppLayout from './layout';

vi.mock('@/components/app-nav', () => ({ AppNav: () => null }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'token' }) }) }));
vi.mock('@/lib/auth/identity', () => ({ identityFromToken: vi.fn() }));
vi.mock('@/components/logout-button', () => ({ LogoutButton: () => null }));
vi.mock('@/components/session-refresh', () => ({ SessionRefresh: () => null }));

describe('AppLayout', () => {
  it('1. 로그인 확인이 AppError 가 아닌 오류로 실패하면 고정 글만 던진다(원래 글과 cause 가 없다)', async () => {
    // log.debugError 가 운영이 아닐 때 stack 을 찍는다. 여기서는 던진 것만 본다.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(identityFromToken).mockRejectedValueOnce(new Error('duplicate key Emily Carter'));

    const thrown: unknown = await AppLayout({ children: 'secret' }).catch((err: unknown) => err);
    consoleError.mockRestore();

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe('layout identity');
    expect((thrown as Error).cause).toBeUndefined();
  });

  it('2. 권한을 확인한 뒤 children 과 역할 이름을 그린다', async () => {
    vi.mocked(identityFromToken).mockResolvedValueOnce({
      userId: 'u',
      sub: 's',
      email: 'a@b',
      name: null,
      role: 'admin',
      via: 'cookie',
    });

    const html = renderToStaticMarkup(await AppLayout({ children: <i>secret</i> }));

    expect(html).toContain('<i>secret</i>');
    expect(html).toContain('관리자');

    for (const code of ['UNAUTHENTICATED', 'FORBIDDEN'] as const) {
      vi.mocked(identityFromToken).mockRejectedValueOnce(appError(code));
      expect(renderToStaticMarkup(await AppLayout({ children: <i>secret</i> }))).not.toContain('secret');
    }
  });
});
