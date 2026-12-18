import { NextResponse } from 'next/server';
import { z } from 'zod';
import { findExtension, forgetExtension } from '@/server/handlers/extension-session';
import { issueTemporarySession, TEMP_TTL } from '@/lib/auth/temporary';
import { temporaryAccess } from '@/lib/config';
import { appError } from '@/server/errors';
import { publicRoute, readJsonObject } from '@/server/http';

const input = z.strictObject({
  action: z.enum(['refresh', 'logout']),
  refreshToken: z.string().regex(/^remember-ext\.[a-f0-9]{64}$/),
});

export const POST = publicRoute(async req => {
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.get('origin') ?? '')) throw appError('FORBIDDEN');
  const parsed = input.safeParse(await readJsonObject(req));
  const settings = temporaryAccess();
  if (!settings || !parsed.success) throw appError('REFRESH_INVALID');
  const { action, refreshToken } = parsed.data;
  if (action === 'logout') {
    await forgetExtension(refreshToken, settings);
    return new NextResponse(null, { status: 204 });
  }
  if (!await findExtension(refreshToken, settings)) throw appError('REFRESH_INVALID');
  return NextResponse.json({
    idToken: issueTemporarySession(settings, 'bearer'), expiresIn: TEMP_TTL, role: settings.role,
  }, { headers: { 'Cache-Control': 'no-store' } });
});
