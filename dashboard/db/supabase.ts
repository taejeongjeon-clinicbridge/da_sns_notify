export const SUPABASE_SCHEMA = 'sns_notify';

export function getSupabaseConnection(connectionString: string): { transactionPooler: boolean } | null {
  if (!URL.canParse(connectionString)) return null;
  const url = new URL(connectionString);
  const host = (url.searchParams.get('host') ?? url.hostname).toLowerCase().replace(/\.$/, '');
  const isDirectHost = host.startsWith('db.') && host.endsWith('.supabase.co');
  if (!isDirectHost && !host.endsWith('.pooler.supabase.com')) return null;

  return { transactionPooler: (url.searchParams.get('port') ?? url.port) === '6543' };
}
