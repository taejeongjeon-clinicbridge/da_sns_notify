import { crc32 } from 'node:zlib';
import { parse as parseCsv, type Info } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { PRICE_IMPORT_MAX_ROWS, priceRowErrorReason } from '@/domain/price-import';
import { priceRowSchema, type PriceRow } from '@/domain/schemas/price';

export const PRICE_FILE_MAX_BYTES = 1_048_576;
export const PRICE_FILE_SIZE_MESSAGE = '파일은 1MiB(1,048,576바이트)까지 올릴 수 있습니다.';

const MAX_XLSX_UNCOMPRESSED_BYTES = 8 * 1024 * 1024;
const HEADER = ['시술명', '가격', '찾는 말', '적용 월'];
const PRICE_INTEGER = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;
const PRICE_WORKBOOK_ENTRY = /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/;

export interface PriceFilePreview {
  rows: PriceRow[];
  invalid: { line: number; reason: string }[];
}

export class PriceFileError extends Error {}

function cellText(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function blank(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

function parseRow(cells: unknown[]): PriceRow | string {
  if (cells.length > 4) return '시술명, 가격, 찾는 말, 적용 월 순서로 네 칸까지 적으세요.';
  const [name, amount, keywords, eventMonth] = cells;
  const price = typeof amount === 'string' && PRICE_INTEGER.test(amount)
    ? Number(amount.replaceAll(',', ''))
    : amount;
  if (typeof price !== 'number' || !Number.isInteger(price)) return '가격은 0 이상인 정수로 적으세요.';
  if (!blank(keywords) && typeof keywords !== 'string') return '찾는 말은 텍스트로 적으세요.';

  const result = priceRowSchema.safeParse({
    name,
    price,
    keywords: typeof keywords === 'string' ? keywords.split(',') : [],
    eventMonth: blank(eventMonth) ? null : eventMonth,
  });
  return result.success ? result.data : priceRowErrorReason(result.error.issues[0]?.path[0]);
}

function collectPriceRows() {
  const preview: PriceFilePreview = { rows: [], invalid: [] };
  let first = true;
  let count = 0;

  return {
    preview,
    add(line: number, raw: unknown[], hasFormula = false) {
      const cells = raw.map(cellText);
      while (cells.length && blank(cells.at(-1))) cells.pop();
      if (!cells.length) return;
      const header = first && cells.length === HEADER.length && HEADER.every((label, index) => cells[index] === label);
      first = false;
      if (header) return;

      count += 1;
      if (count > PRICE_IMPORT_MAX_ROWS) {
        throw new PriceFileError('파일 하나에 최대 500행까지 넣을 수 있습니다.');
      }
      const row = hasFormula ? '수식이 든 셀은 값을 직접 입력해 주세요.' : parseRow(cells);
      if (typeof row === 'string') preview.invalid.push({ line, reason: row });
      else preview.rows.push(row);
    },
  };
}

function readCsv(bytes: Buffer): PriceFilePreview {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new PriceFileError('CSV를 UTF-8 형식으로 저장한 뒤 다시 올려 주세요.');
  }
  if (text.includes('\0')) throw new PriceFileError('CSV를 UTF-8 형식으로 저장한 뒤 다시 올려 주세요.');

  const normalized = Buffer.from(text);
  const rows = collectPriceRows();
  let line = 1;
  let offset = 0;
  try {
    parseCsv(normalized, {
      record_delimiter: ['\r\n', '\n', '\r'],
      relax_column_count: true,
      on_record: (record, info) => {
        rows.add(line, record);
        // 따옴표 안 개행도 실제 파일 줄 번호에 포함한다. CRLF는 한 줄이다.
        const end = (info as typeof info & Pick<Info, 'bytes'>).bytes;
        for (; offset < end; offset += 1) {
          const byte = normalized[offset];
          if (byte === 10 || (byte === 13 && normalized[offset + 1] !== 10)) line += 1;
        }
        return null;
      },
    });
  } catch (err) {
    if (err instanceof PriceFileError) throw err;
    throw new PriceFileError('CSV 파일의 쉼표와 큰따옴표 형식을 확인해 주세요.');
  }
  return rows.preview;
}

function openZip(bytes: Buffer): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true, strictFileNames: true }, (err, zip) => {
      if (err) reject(err);
      else resolve(zip);
    });
  });
}

function openEntry(zip: ZipFile, entry: Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err) reject(err);
      else resolve(stream);
    });
  });
}

async function readBoundedWorkbook(bytes: Buffer): Promise<Buffer> {
  const zip = await openZip(bytes);
  const workbookZip = new JSZip();
  const names = new Set<string>();
  let size = 0;

  async function readEntry(entry: Entry): Promise<void> {
    const keep = PRICE_WORKBOOK_ENTRY.test(entry.fileName);
    const chunks: Buffer[] = [];
    let checksum = 0;
    for await (const chunk of await openEntry(zip, entry)) {
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += data.length;
      if (size > MAX_XLSX_UNCOMPRESSED_BYTES) {
        throw new PriceFileError('엑셀 파일의 압축을 풀면 8MiB를 넘습니다. 파일을 나눠 올려 주세요.');
      }
      checksum = crc32(data, checksum);
      if (keep) chunks.push(data);
    }
    if (checksum !== entry.crc32) throw new Error('ZIP checksum mismatch');
    if (keep) {
      if (names.has(entry.fileName)) throw new Error('Duplicate workbook entry');
      names.add(entry.fileName);
      workbookZip.file(entry.fileName, Buffer.concat(chunks));
    }
  }

  try {
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.once('end', resolve);
      zip.on('entry', (entry: Entry) => {
        void readEntry(entry).then(() => zip.readEntry()).catch(reject);
      });
      zip.readEntry();
    });
    if (!names.has('xl/workbook.xml') || !names.has('xl/_rels/workbook.xml.rels')) throw new Error('Missing workbook');
    // ExcelJS에는 크기와 내용 검사를 거친 셀 데이터만 넘긴다. 표시 서식은 가져오지 않는다.
    return await workbookZip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  } finally {
    zip.close();
  }
}

function createPriceWorkbook() {
  const workbook = new ExcelJS.Workbook();
  // 셀을 읽을 때 필요 없는 이름 범위가 거대한 셀 표로 펼쳐지는 일을 막는다.
  const model = Object.getOwnPropertyDescriptor(ExcelJS.Workbook.prototype, 'model');
  if (!model?.set) throw new Error('Missing workbook model setter');
  const setModel = model.set;
  Object.defineProperty(workbook, 'model', {
    ...model,
    set(value: ExcelJS.Workbook['model']) {
      setModel.call(workbook, { ...value, definedNames: [] });
    },
  });
  return workbook;
}

async function readXlsx(bytes: Buffer): Promise<PriceFilePreview> {
  try {
    const workbook = createPriceWorkbook();
    await workbook.xlsx.load(Uint8Array.from(await readBoundedWorkbook(bytes)).buffer, {
      ignoreNodes: ['mergeCells', 'cols', 'hyperlinks', 'drawing', 'conditionalFormatting', 'dataValidations'],
    });
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error('Missing worksheet');

    const rows = collectPriceRows();
    sheet.eachRow((row, line) => {
      const cells: unknown[] = [];
      let hasFormula = false;
      row.eachCell((cell, column) => {
        hasFormula ||= cell.type === ExcelJS.ValueType.Formula;
        const value = cell.value;
        cells[column - 1] = value && typeof value === 'object' && 'richText' in value
          ? value.richText.map(({ text }) => text).join('')
          : value;
      });
      rows.add(line, cells, hasFormula);
    });
    return rows.preview;
  } catch (err) {
    if (err instanceof PriceFileError) throw err;
    throw new PriceFileError('엑셀 파일을 읽을 수 없습니다. 정상적인 .xlsx 파일인지 확인해 주세요.');
  }
}

export async function readPriceFile(file: File): Promise<PriceFilePreview> {
  if (file.size > PRICE_FILE_MAX_BYTES) throw new PriceFileError(PRICE_FILE_SIZE_MESSAGE);
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (extension !== '.csv' && extension !== '.xlsx') {
    throw new PriceFileError('.xlsx 또는 .csv 파일을 선택해 주세요.');
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await file.arrayBuffer());
  } catch {
    throw new PriceFileError('파일을 읽을 수 없습니다. 다시 선택해 주세요.');
  }
  return extension === '.xlsx' ? readXlsx(bytes) : readCsv(bytes);
}
