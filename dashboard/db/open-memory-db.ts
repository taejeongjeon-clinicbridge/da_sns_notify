import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite, types } from '@electric-sql/pglite';

export async function openMemoryDb(): Promise<PGlite> {
  const dir = path.join(process.cwd(), 'db', 'migrations');
  const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const db = await PGlite.create({
    dataDir: 'memory://',
    parsers: {
      [types.INT8]: Number,
      [types.DATE]: (value) => value,
    },
    serializers: {
      // pg와 동일하게 저장소 코드에서 JSON.stringify 한 값은 그대로 전송한다.
      [types.JSONB]: (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value),
    },
  });
  try {
    await db.transaction(async (tx) => {
      for (const name of files) {
        await tx.exec(await readFile(path.join(dir, name), 'utf8'));
      }
    });
    return db;
  } catch (error) {
    await db.close().catch(() => {});
    throw error;
  }
}
