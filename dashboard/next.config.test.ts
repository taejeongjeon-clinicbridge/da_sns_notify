import { describe, expect, it } from 'vitest';
import config from './next.config';

describe('next.config', () => {
  it('모든 경로에 보안 헤더 5개를 정확히 단다', async () => {
    const entries = await config.headers!();
    const global = entries.find((entry) => entry.source === '/:path*');
    const headers = Object.fromEntries(global?.headers.map(({ key, value }) => [key, value]) ?? []);

    expect(headers).toEqual({
      'Strict-Transport-Security': 'max-age=63072000',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
  });

  it('X-Powered-By 헤더를 끈다', () => {
    expect(config.poweredByHeader).toBe(false);
  });
});
