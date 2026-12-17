import { z } from 'zod';
import {
  PRICE_FILE_MAX_BYTES,
  PRICE_FILE_SIZE_MESSAGE,
  PriceFileError,
  readPriceFile,
} from '@/lib/price-file';
import { appError } from '@/server/errors';
import { readMultipartForm, type Ctx } from '@/server/http';

const MULTIPART_OVERHEAD_BYTES = 16 * 1024;

export const priceFileSchema = z.strictObject({ file: z.file() });

export async function readPriceFileBody(req: Request): Promise<{ file: File }> {
  const form = await readMultipartForm(
    req,
    PRICE_FILE_MAX_BYTES + MULTIPART_OVERHEAD_BYTES,
    PRICE_FILE_SIZE_MESSAGE,
  );
  const file = form.get('file');
  if ([...form.keys()].length !== 1 || file === null || typeof file === 'string') {
    throw appError('VALIDATION', '파일 하나를 선택해 주세요.');
  }
  return { file };
}

export async function parsePriceFileHandler(_ctx: Ctx, { file }: z.infer<typeof priceFileSchema>) {
  try {
    return await readPriceFile(file);
  } catch (err) {
    if (err instanceof PriceFileError) throw appError('VALIDATION', err.message);
    throw err;
  }
}
