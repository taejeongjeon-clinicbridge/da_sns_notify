import { randomBytes } from 'node:crypto';
import { getDb } from '@/db/client';
import type { temporaryAccess } from '@/lib/config';
import { temporarySignature } from '@/lib/auth/temporary';

type Settings = NonNullable<ReturnType<typeof temporaryAccess>>;

function digest(token: string, settings: Settings) {
  return temporarySignature(token, settings).toString('hex');
}

export async function rememberExtension(settings: Settings) {
  const token = 'remember-ext.' + randomBytes(32).toString('hex');
  await getDb().insertInto('extension_sessions').values({ token_hash: digest(token, settings) }).execute();
  return token;
}

export async function findExtension(token: string, settings: Settings) {
  return getDb().selectFrom('extension_sessions').select('token_hash')
    .where('token_hash', '=', digest(token, settings)).executeTakeFirst();
}

export async function forgetExtension(token: string, settings: Settings) {
  await getDb().deleteFrom('extension_sessions').where('token_hash', '=', digest(token, settings)).execute();
}
