import { afterEach, expect, it, vi } from 'vitest';
import { translate, translationUsage } from './translate';
import { translationSchema } from '@/domain/schemas/translate';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('번역할 글만 보내고 응답에 키와 원문을 담지 않는다', async () => {
  vi.stubEnv('DEEPL_API_KEY_FREE', 'test:fx');
  const send = vi.fn().mockResolvedValue(Response.json({ translations: [{ text: 'Hi', detected_source_language: 'KO' }] }));
  vi.stubGlobal('fetch', send);
  expect(await translate({ text: '안녕', targetLang: 'EN-US', purpose: 'send' })).toEqual({ ok: true, text: 'Hi', detectedLang: 'KO' });
  expect(send.mock.calls[0][0]).toBe('https://api-free.deepl.com/v2/translate');
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ text: ['안녕'], target_lang: 'EN-US', source_lang: 'KO' });
});

it('한도 초과와 잘못된 입력을 구별한다', async () => {
  vi.stubEnv('DEEPL_API_KEY_FREE', 'test:fx');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 456 })));
  expect(await translationUsage()).toEqual({ ok: false, code: 'QUOTA' });
  expect(translationSchema.safeParse({ text: 'x'.repeat(5001), purpose: 'send', targetLang: 'JA' }).success).toBe(false);
});
