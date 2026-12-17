import type { z } from 'zod';
import type { Translation, translationSchema } from '@/domain/schemas/translate';
import { deepLFreeKey } from '@/lib/config';

type Failure = Extract<Translation, { ok: false }>;
type Usage = { ok: true; used: number; limit: number };

async function deepL<T>(path: 'translate' | 'usage', read: (data: unknown) => T, body?: object): Promise<T | Failure> {
  try {
    const res = await fetch('https://api-free.deepl.com/v2/' + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { Authorization: 'DeepL-Auth-Key ' + deepLFreeKey(), 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store',
    });
    if (!res.ok) return { ok: false, code: res.status === 456 ? 'QUOTA' : res.status === 403 ? 'BAD_KEY' : 'RETRY' };
    return read(await res.json());
  } catch {
    return { ok: false, code: 'RETRY' };
  }
}

export function translate(input: z.infer<typeof translationSchema>): Promise<Translation> {
  return deepL<Translation>('translate', data => {
    const first = (data as { translations?: { text: string; detected_source_language: string }[] }).translations?.[0];
    if (typeof first?.text !== 'string' || typeof first.detected_source_language !== 'string') {
      return { ok: false, code: 'RETRY' };
    }
    return { ok: true, text: first.text, detectedLang: first.detected_source_language };
  }, {
    text: [input.text], target_lang: input.targetLang,
    ...(input.purpose === 'send' ? { source_lang: 'KO' } : {}),
  });
}

export function translationUsage() {
  return deepL<Usage>('usage', data => {
    const { character_count: used, character_limit: limit } = data as Record<string, number>;
    if (!Number.isFinite(used) || !Number.isFinite(limit)) throw new Error('Invalid usage');
    return { ok: true, used, limit };
  });
}
