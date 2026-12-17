import { beforeAll, expect, it } from 'vitest';
import { EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
let POST: RouteFn;
beforeAll(async () => {
  ({ POST } = await import('./route'));
});

function upload(body: FormData) {
  return POST(new Request('http://localhost:3000/api/price-items/parse-file', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.tokensFor({ groups: ['admin'] }).idToken}` },
    body,
  }), EMPTY_SEGMENT);
}

it('관리자가 미리보기를 받아도 가격표의 행은 그대로다', async () => {
  const db = getTestDb();
  const readPrices = () => db.selectFrom('price_items').selectAll().execute();
  const before = await readPrices();
  const form = new FormData();
  form.set('file', new File(['피코,10000\n잘못된 행,abc'], 'prices.csv'));

  const res = await upload(form);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    rows: [{ name: '피코', price: 10_000, keywords: [], eventMonth: null }],
    invalid: [{ line: 2, reason: expect.stringContaining('가격') }],
  });
  expect(await readPrices()).toEqual(before);
});

it('파일이 없거나 두 개 이상이거나 다른 필드나 지원하지 않는 파일이 있으면 거절한다', async () => {
  const file = new File(['피코,10000'], 'prices.csv');
  const empty = new FormData();
  const multiple = new FormData();
  multiple.append('file', file);
  multiple.append('file', file);
  const extra = new FormData();
  extra.append('file', file);
  extra.append('extra', 'memo');
  const wrongExtension = new FormData();
  wrongExtension.set('file', new File(['피코,10000'], 'prices.tsv'));

  for (const form of [empty, multiple, extra, wrongExtension]) {
    const res = await upload(form);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'VALIDATION' } });
  }
});
