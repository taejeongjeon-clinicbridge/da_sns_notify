import { describe, expect, it } from 'vitest';
import { RAW_KEYS, type RawForm } from '../../domain/parse-post';
import { FORMS } from '../../test/fixtures/forms';
import { fakeFormParser } from './fake';

describe('fakeFormParser', () => {
  const cases = FORMS.map((fixture, index) => ({ ...fixture, number: index + 1 }));

  it.each(cases.filter(({ fakeReads }) => fakeReads))('$number. $title 항목을 그대로 읽는다', async ({ text, raw }) => {
    const output = await fakeFormParser.parse(text, { signal: new AbortController().signal });
    if (raw.layout === 'several') {
      expect(output).toMatchObject({ people: [{ name: raw.name }, { name: 'DANIEL MULLER' }] });
    } else expect(output).toEqual(raw);
  });

  it.each(cases.filter(({ fakeReads }) => !fakeReads))('$number. $title 읽을 수 있는 항목만 옮긴다', async ({ text, raw }) => {
    const output = await fakeFormParser.parse(text, { signal: new AbortController().signal }) as RawForm;
    expect(output).not.toEqual(raw);
    for (const key of RAW_KEYS) {
      if (output[key] !== null && output[key] !== 'unknown') {
        expect(output[key]).toBe(raw[key]);
      }
    }
  });
});
