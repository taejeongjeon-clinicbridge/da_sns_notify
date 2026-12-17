import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { temporaryAccess } from '../config';

type Settings = NonNullable<ReturnType<typeof temporaryAccess>>;
export const TEMP_TTL = 8 * 60 * 60;

export function passwordHash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key));
  });
}

function signature(data: string, settings: Settings) {
  return createHmac('sha256', Buffer.from(settings.signingKey, 'hex'))
    .update([settings.role, settings.hash, data].join('.')).digest();
}

export async function createTemporarySession(password: string, settings: Settings) {
  const actual = await passwordHash(password, settings.salt);
  if (!timingSafeEqual(actual, Buffer.from(settings.hash, 'hex'))) return null;
  const data = ['temp', Math.floor(Date.now() / 1000) + TEMP_TTL, randomBytes(16).toString('hex')].join('.');
  return data + '.' + signature(data, settings).toString('hex');
}

export function validTemporarySession(token: string, settings: Settings) {
  const parts = /^(temp\.(\d{10})\.[0-9a-f]{32})\.([0-9a-f]{64})$/.exec(token);
  return !!parts && Number(parts[2]) > Date.now() / 1000 &&
    timingSafeEqual(signature(parts[1], settings), Buffer.from(parts[3], 'hex'));
}
