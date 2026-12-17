import { describe, expect, it } from 'vitest';
import { priceBulkSchema, priceIdSchema, priceMatchSchema, pricePatchSchema, priceRowSchema } from './price';

const row = { name: '토닝', price: 50_000, keywords: ['레이저'], eventMonth: null };

describe('priceRowSchema', () => {
  it('trims names and keywords and accepts a zero common price', () => {
    expect(priceRowSchema.parse({ ...row, name: ' 토닝 ', price: 0, keywords: [' 레이저 ', '', '  '] }))
      .toEqual({ ...row, price: 0 });
  });

  it.each(['2000-01', '2099-12'])('accepts the maximum price in event month %s', (eventMonth) => {
    const maximum = { ...row, price: 1_000_000_000, eventMonth };
    expect(priceRowSchema.parse(maximum)).toEqual(maximum);
  });

  it.each([-1, 0.5, 1_000_000_001, '50000'])('rejects invalid price %s', (price) => {
    expect(priceRowSchema.safeParse({ ...row, price }).success).toBe(false);
  });

  it.each(['1999-12', '2100-01', '2026-00', '2026-13', '2026-1', '2026-01-01', ''])(
    'rejects invalid event month %s',
    (eventMonth) => {
      expect(priceRowSchema.safeParse({ ...row, eventMonth }).success).toBe(false);
    },
  );

  it('enforces name and keyword limits and rejects unknown fields', () => {
    expect(priceRowSchema.safeParse({ ...row, name: '  ' }).success).toBe(false);
    expect(priceRowSchema.safeParse({ ...row, name: 'a'.repeat(201) }).success).toBe(false);
    expect(priceRowSchema.safeParse({ ...row, keywords: ['a'.repeat(201)] }).success).toBe(false);
    expect(priceRowSchema.safeParse({ ...row, keywords: Array(51).fill('레이저') }).success).toBe(false);
    expect(priceRowSchema.safeParse({ ...row, keywords: Array(50).fill('레이저') }).success).toBe(true);
    expect(priceRowSchema.safeParse({ ...row, updatedBy: 'unknown' }).success).toBe(false);
  });
});

describe('price request schemas', () => {
  it('requires a known field in a patch and accepts explicit zero and null', () => {
    expect(pricePatchSchema.parse({ price: 0, eventMonth: null })).toEqual({ price: 0, eventMonth: null });
    expect(pricePatchSchema.safeParse({}).success).toBe(false);
    expect(pricePatchSchema.safeParse({ price: undefined }).success).toBe(false);
    expect(pricePatchSchema.safeParse({ price: 0, other: true }).success).toBe(false);
  });

  it('accepts exactly a UUID as a path identifier', () => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect(priceIdSchema.parse({ id })).toEqual({ id });
    expect(priceIdSchema.safeParse({ id: 'invalid' }).success).toBe(false);
    expect(priceIdSchema.safeParse({ id, other: true }).success).toBe(false);
  });

  it('allows 1 to 500 bulk rows for independent validation', () => {
    const rows = [row, null, { wrong: 1 }];
    expect(priceBulkSchema.parse({ rows })).toEqual({ rows });
    expect(priceBulkSchema.safeParse({ rows: Array(500).fill(row) }).success).toBe(true);
    expect(priceBulkSchema.safeParse({ rows: Array(501).fill(row) }).success).toBe(false);
    expect(priceBulkSchema.safeParse({ rows: [] }).success).toBe(false);
    expect(priceBulkSchema.safeParse({ rows, other: true }).success).toBe(false);
  });

  it('requires a valid month and allows a blank concerns string', () => {
    const bookingMonth = '2026-12';
    expect(priceMatchSchema.parse({ concerns: ' \t\n', bookingMonth })).toEqual({ concerns: '', bookingMonth });
    expect(priceMatchSchema.safeParse({ concerns: 'a'.repeat(20_000), bookingMonth }).success).toBe(true);
    expect(priceMatchSchema.safeParse({ concerns: ' '.repeat(20_001), bookingMonth }).success).toBe(false);
    expect(priceMatchSchema.safeParse({ concerns: '' }).success).toBe(false);
    expect(priceMatchSchema.safeParse({ concerns: '', bookingMonth: null }).success).toBe(false);
    expect(priceMatchSchema.safeParse({ concerns: '', bookingMonth, other: true }).success).toBe(false);
  });
});
