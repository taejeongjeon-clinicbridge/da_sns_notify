import { SUPABASE_CA } from './supabase-ca';

export const SUPABASE_SCHEMA = 'sns_notify';

export function getSupabaseConnection(connectionString: string): { transactionPooler: boolean } | null {
  if (!URL.canParse(connectionString)) return null;
  const url = new URL(connectionString);
  const host = (url.searchParams.get('host') ?? url.hostname).toLowerCase().replace(/\.$/, '');
  const isDirectHost = host.startsWith('db.') && host.endsWith('.supabase.co');
  if (!isDirectHost && !host.endsWith('.pooler.supabase.com')) return null;

  return { transactionPooler: (url.searchParams.get('port') ?? url.port) === '6543' };
}

// pg는 URL 안의 SSL 옵션으로 별도 ssl 객체를 덮어쓴다. Supabase에는 동일한 검증 정책을 강제한다.
export function postgresOptions(connectionString: string) {
  if (!getSupabaseConnection(connectionString)) return { connectionString };
  const url = new URL(connectionString);
  for (const key of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslpassword']) {
    url.searchParams.delete(key);
  }
  return {
    connectionString: url.href,
    ssl: { ca: SUPABASE_CA, rejectUnauthorized: true },
  };
}
