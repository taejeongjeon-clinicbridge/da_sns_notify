import { z } from 'zod';

export const languages = {
  KO: '한국어', 'EN-US': '영어 (미국)', 'EN-GB': '영어 (영국)', JA: '일본어',
  'ZH-HANS': '중국어 (간체)', 'ZH-HANT': '중국어 (번체)', ES: '스페인어', FR: '프랑스어',
  DE: '독일어', RU: '러시아어', VI: '베트남어', TH: '태국어', ID: '인도네시아어',
  AR: '아랍어', 'PT-BR': '포르투갈어 (브라질)',
};

export const translationSchema = z.strictObject({
  text: z.string().max(5000).refine(value => value.trim().length > 0),
  targetLang: z.enum(Object.keys(languages) as (keyof typeof languages)[]),
  purpose: z.enum(['send', 'bubble']),
});
export type Translation = { ok: true; text: string; detectedLang: string }
  | { ok: false; code: 'QUOTA' | 'BAD_KEY' | 'RETRY' };
