import type { RawForm } from '../../domain/parse-post';
import type { FormParser } from './form-parser';

const LABELS: [RegExp, Exclude<keyof RawForm, 'layout'>][] = [
  [/^(visit type|초진|방문 구분)/i, 'visitKind'],
  [/^(budget|희망 예산|예산)/i, 'budget'],
  [/^(treatment history|시술 이력|성형·시술 이력)/i, 'treatmentHistory'],
  [/^(companion|동행자|동반자)/i, 'companion'],
  [/^full name\b/i, 'name'],
  [/^nationality\b/i, 'nationality'],
  [/^date of birth\b/i, 'birthDate'],
  [/^phone\b/i, 'phone'],
  [/^gender\b/i, 'gender'],
  [/^consultation\b/i, 'consultRequired'],
  [/^interpreter\b/i, 'interpreterRequired'],
  [/^skin concerns\b/i, 'concerns'],
  [/^1st choice\b/i, 'preferred1'],
  [/^2nd choice\b/i, 'preferred2'],
  [/^3rd choice\b/i, 'preferred3'],
  [/^how did you hear\b/i, 'referral'],
];

function labelEnd(line: string): number {
  let depth = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === ':' && depth === 0) return index;
    if (char === '(') depth++;
    if (char === ')' && depth > 0) depth--;
  }
  return -1;
}

function option(value: string | null, choices: Record<string, string>): string {
  return choices[value?.charAt(0).toLowerCase() ?? ''] ?? 'unknown';
}

export function readLabelled(text: string): RawForm {
  const raw: RawForm = {
    layout: 'free',
    name: null,
    nationality: null,
    birthDate: null,
    phone: null,
    gender: 'unknown',
    consultRequired: 'unknown',
    interpreterRequired: 'unknown',
    concerns: null,
    preferred1: null,
    preferred2: null,
    preferred3: null,
    referral: null,
  };
  let firstName: string | null = null;
  const lines = text.replaceAll(/10\.\s+(?=how did you hear\b)/gi, '\n').split(/\r?\n/);
  for (const source of lines) {
    const line = source.trim().replace(/^-\s+/, '');
    const separator = labelEnd(line);
    if (separator === -1) continue;
    const label = line.slice(0, separator);
    const match = LABELS.find(([pattern]) => pattern.test(label));
    if (!match) continue;
    const [, key] = match;
    const value = line.slice(separator + 1).trim() || null;

    if (key === 'name' && value !== null) {
      if (firstName !== null && firstName !== value) return { ...raw, name: firstName, layout: 'several' };
      firstName = value;
    }

    raw.layout = 'form';
    switch (key) {
      case 'gender':
        raw[key] = option(value, { f: 'female', m: 'male' });
        break;
      case 'consultRequired':
      case 'interpreterRequired':
        raw[key] = option(value, { y: 'yes', n: 'no' });
        break;
      default:
        raw[key] = value;
    }
  }
  return raw;
}

export const fakeFormParser: FormParser = {
  async parse(text) {
    return readLabelled(text);
  },
};
