import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { PRICE_FILE_MAX_BYTES, readPriceFile } from './price-file';

const readCsv = (contents: string) => readPriceFile(new File([contents], 'prices.csv'));

describe('가격표 CSV', () => {
  it('BOM, 빈 줄, 인용된 쉼표와 큰따옴표, 여러 줄에 걸친 칸을 처리한다', async () => {
    const preview = await readCsv(
      '\uFEFF\r\n시술명,가격,찾는 말,적용 월\r\n'
      + '"레이저, 1회","120,000","laser,""토닝""\r\nspecial",2027-01\r\n'
      + '\r\n파일 원문 노출 금지,,-,-\r\n진료,0',
    );
    expect(preview).toEqual({
      rows: [
        { name: '레이저, 1회', price: 120_000, keywords: ['laser', '"토닝"\r\nspecial'], eventMonth: '2027-01' },
        { name: '진료', price: 0, keywords: [], eventMonth: null },
      ],
      invalid: [{ line: 6, reason: expect.stringContaining('가격') }],
    });
    expect(JSON.stringify(preview)).not.toContain('파일 원문 노출 금지');
  });

  it('닫히지 않은 인용부호와 잘못된 UTF-8을 파일 오류로 돌려준다', async () => {
    await expect(readCsv('"닫히지 않은 칸,100')).rejects.toThrow(/큰따옴표/);
    const invalid = new File([new Uint8Array([0xc3, 0x28])], 'prices.csv');
    await expect(readPriceFile(invalid)).rejects.toThrow(/UTF-8/);
  });

  it('헤더와 빈 줄을 제외하고 500행까지 허용한다', async () => {
    const contents = '시술명,가격,찾는 말,적용 월\n\n' + '시술,0\n'.repeat(500);
    await expect(readCsv(contents)).resolves.toMatchObject({ rows: expect.any(Array), invalid: [] });
    expect((await readCsv(contents)).rows).toHaveLength(500);
    await expect(readCsv(contents + '추가,100')).rejects.toThrow(/500행/);
  });

  it('파일 크기가 정확히 상한일 때만 허용한다', async () => {
    const line = 'Laser,0\n';
    const exact = line + ' '.repeat(PRICE_FILE_MAX_BYTES - line.length);
    expect((await readCsv(exact)).rows).toHaveLength(1);
    await expect(readCsv(exact + ' ')).rejects.toThrow(/1,048,576/);
  });
});

describe('가격표 엑셀', () => {
  it('첫 시트의 값과 원래 행 번호를 읽고 수식의 저장된 계산값을 거절한다', async () => {
    const book = new ExcelJS.Workbook();
    const first = book.addWorksheet('첫 시트');
    book.addWorksheet('나머지').addRow(['다른 시트 시술', 120]);
    first.getRow(2).values = ['시술명', '가격', '찾는 말', '적용 월'];
    first.getRow(4).values = ['레이저', 120_000, 'laser, pico', '2027-01'];
    first.getCell('B4').numFmt = 'yyyy-mm-dd';
    first.getRow(6).values = ['계산 시술', { formula: '1+1', result: 2 }];
    first.getRow(7).values = ['월이 숫자인 시술', 200, '', 46388];
    first.getRow(8).values = ['무료 시술', '0'];
    const file = new File([new Uint8Array(await book.xlsx.writeBuffer())], 'prices.XLSX');

    expect(await readPriceFile(file)).toEqual({
      rows: [
        { name: '레이저', price: 120_000, keywords: ['laser', 'pico'], eventMonth: '2027-01' },
        { name: '무료 시술', price: 0, keywords: [], eventMonth: null },
      ],
      invalid: [
        { line: 6, reason: expect.stringContaining('수식') },
        { line: 7, reason: expect.stringContaining('적용 월') },
      ],
    });
  });

  it('엑셀도 입력 행을 500개까지 허용하고 501개부터 거절한다', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('첫 시트');
    for (let index = 0; index < 500; index += 1) sheet.addRow(['시술', 0]);
    const file = async () => new File([new Uint8Array(await book.xlsx.writeBuffer())], 'prices.xlsx');
    expect((await readPriceFile(await file())).rows).toHaveLength(500);
    sheet.addRow(['다음 시술', 300]);
    await expect(readPriceFile(await file())).rejects.toThrow(/500행/);
  });

  it('깨진 파일과 압축 해제 한도를 넘는 파일을 거절한다', async () => {
    await expect(readPriceFile(new File(['텍스트'], 'prices.xlsx'))).rejects.toThrow(/엑셀 파일을 읽을 수 없습니다/);
    const zip = new JSZip();
    zip.file('xl/sharedStrings.xml', 'x'.repeat(8 * 1024 * 1024 + 1));
    const compressed = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    expect(compressed.length).toBeLessThan(PRICE_FILE_MAX_BYTES);
    await expect(readPriceFile(new File([new Uint8Array(compressed)], 'prices.xlsx'))).rejects.toThrow(/압축/);
  });
});
