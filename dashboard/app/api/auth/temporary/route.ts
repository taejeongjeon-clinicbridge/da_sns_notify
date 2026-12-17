import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setSessionCookies, clearSessionCookies } from '@/lib/auth/cookies';
import { createTemporarySession, TEMP_TTL } from '@/lib/auth/temporary';
import { loadAppConfig, temporaryAccess } from '@/lib/config';
import { appError, rateLimited } from '@/server/errors';
import { assertSameOrigin, publicRoute, readJsonObject } from '@/server/http';

const input = z.strictObject({ password: z.string().min(1).max(512) });
let attempts = 0;
let resetAt = 0;
let active = 0;

export const POST = publicRoute(async req => {
  const settings = temporaryAccess();
  if (!settings) throw appError('NOT_FOUND');
  assertSameOrigin(req, loadAppConfig().appOrigin);
  const now = Date.now();
  if (now >= resetAt) {
    attempts = 0;
    resetAt = now + 60_000;
  }
  if (attempts >= 10 || active >= 2) throw rateLimited((resetAt - now) / 1000);
  const parsed = input.safeParse(await readJsonObject(req));
  if (!parsed.success) throw appError('VALIDATION');
  attempts++;
  active++;
  try {
    const token = await createTemporarySession(parsed.data.password, settings);
    if (!token) throw appError('UNAUTHENTICATED');
    const res = new NextResponse(null, { status: 204 });
    clearSessionCookies(res);
    setSessionCookies(res, { idToken: token, expiresIn: TEMP_TTL });
    return res;
  } finally {
    active--;
  }
});
