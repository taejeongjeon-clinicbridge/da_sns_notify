import { describe, expect, it } from 'vitest';
import { COMMA_PRICE_GUIDE, dedupeAgainst, parsePriceLines } from './price-import';

describe('가격표 붙여넣기 해석', () => {
  it('BOM과 CRLF가 있는 여러 줄의 탭, 쉼표, 짧은 형식을 읽는다', () => {
    expect(parsePriceLines(
      '\uFEFF레이저, 100000, IPL, , 레이저관리, 2026-12\r\n\r\n관리\t12,000\t 진정, 붉음\t\r\n'
      + '상담,0\r\n필링\t65000\r\n보습,40000,2027-01\r\n',
    )).toEqual({
      rows: [
        { name: '레이저', price: 100_000, keywords: ['IPL', '레이저관리'], eventMonth: '2026-12' },
        { name: '관리', price: 12_000, keywords: ['진정', '붉음'], eventMonth: null },
        { name: '상담', price: 0, keywords: [], eventMonth: null },
        { name: '필링', price: 65_000, keywords: [], eventMonth: null },
        { name: '보습', price: 40_000, keywords: [], eventMonth: '2027-01' },
      ],
      lines: [1, 3, 4, 5, 6],
      invalid: [],
    });
  });

  it('누락된 가격과 잘못된 가격 및 월에 원래 줄 번호를 남긴다', () => {
    const { rows, lines, invalid } = parsePriceLines(
      '상담,\n\n관리,1,000\n레이저,800,IPL,2026-13\n주사\t1000\t\t2027/02\n'
      + '보습,1500,2026-1\n필링\t1000\t별칭\t2027-02\t추가\n기본,2000',
    );
    expect(rows.map((row) => row.name)).toEqual(['기본']);
    expect(lines).toEqual([8]);
    expect(invalid.map(({ line }) => line)).toEqual([1, 3, 4, 5, 6, 7]);
    expect(invalid[1]?.reason).toBe(COMMA_PRICE_GUIDE);
    expect(invalid[2]?.reason).toContain('YYYY-MM');
  });

  it('오류 행도 500행 입력 한도에 포함한다', () => {
    const { rows, invalid } = parsePriceLines(['누락', ...Array(500).fill('상담,0')].join('\n'));
    expect(rows).toHaveLength(499);
    expect(invalid.map(({ line }) => line)).toEqual([1, 501]);
  });

  it('기존 항목과 붙여넣기에서 먼저 온 같은 이름과 월의 행을 유지한다', () => {
    const { rows } = parsePriceLines(
      'Laser,1000\nLaser,2000,2026-12\nLaser,3000,2026-12\nLaser,4000,2027-01\nlaser,5000',
    );
    expect(dedupeAgainst(rows, [{ name: 'Laser', eventMonth: null }])).toEqual({
      fresh: [rows[1], rows[3], rows[4]],
      skipped: [{ index: 0, reason: 'DUPLICATE' }, { index: 2, reason: 'DUPLICATE' }],
    });
  });
});
