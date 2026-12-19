const test = require('node:test');
const assert = require('node:assert/strict');
const { blankFields, newForm, toCreateInput, toPatchInput } = require('../lib/resvform.js');

const ID = '00000000-0000-4000-8000-000000000001';
const CONTEXT = { assetId: 'account', threadId: 'thread' };

function makeForm(channel = 'instagram_direct') {
  const form = newForm({ id: ID, source: 'inbox_paste', text: ' Original text\n', channel });
  form.fields.name = '  Patient Name  ';
  return form;
}

test('blank fields and forms do not share editable data', () => {
  const fields = blankFields();
  fields.preferred[0].raw = 'first';
  fields.referral.raw = 'friend';
  assert.deepEqual(fields.preferred[1], { date: null, time: null, raw: '' });
  assert.deepEqual(blankFields().preferred[0], { date: null, time: null, raw: '' });
  assert.deepEqual(blankFields().referral, { category: 'unknown', raw: '' });

  const first = makeForm();
  first.flags.name = 'Subject needs review';
  first.items.push({});
  const second = makeForm();
  assert.deepEqual(second.flags, {});
  assert.deepEqual(second.items, []);
  assert.equal(second.busy, false);
  assert.equal(second.error, null);
});

test('create converts KST times to ISO and keeps a preferred date without time', () => {
  const form = makeForm();
  form.confirmedAtInput = '2026-12-20T01:10';
  form.fields.preferred[0] = { date: '2026-12-20', time: '01:10', raw: 'Dec 20 at 1:10' };
  form.fields.preferred[1] = { date: '2026-12-21', time: null, raw: 'Dec 21' };
  const result = toCreateInput(form, CONTEXT);
  assert.equal(result.ok, true);
  assert.equal(result.input.confirmedAt, '2026-12-19T16:10:00.000Z');
  assert.deepEqual(result.input.preferred, [
    { date: '2026-12-20', at: '2026-12-19T16:10:00.000Z', raw: 'Dec 20 at 1:10' },
    { date: '2026-12-21', at: null, raw: 'Dec 21' },
    { date: null, at: null, raw: '' }
  ]);
  assert.equal(form.fields.preferred[0].time, '01:10');
});

test('invalid dates, invalid times and times without dates produce field errors', () => {
  const form = makeForm();
  form.fields.birthDate = '1995-02-29';
  form.fields.preferred[0].date = '2026-02-30';
  form.fields.preferred[1] = { date: '2026-12-20', time: '24:00', raw: '' };
  form.fields.preferred[2].time = '14:00';
  form.confirmedAtInput = '2026-12-20T10:60';
  const result = toCreateInput(form, CONTEXT);
  assert.equal(result.ok, false);
  assert.ok(result.error.message);
  assert.deepEqual(Object.keys(result.error.fields).sort(), [
    'birthDate', 'confirmedAt', 'preferred1', 'preferred2', 'preferred3'
  ]);
});

test('create includes only accepted fields, preserves original text and reuses the UUID', () => {
  const form = makeForm();
  form.fields.status = 'confirmed';
  form.fields.amount = 100;
  form.fields.referral.extra = true;
  form.fields.preferred[0].extra = true;
  const expectedInput = {
    id: ID,
    source: 'inbox_paste',
    channel: 'instagram_direct',
    assetId: 'account',
    threadId: 'thread',
    name: 'Patient Name',
    nameKo: '',
    concernsKo: '',
    visitKind: '',
    companion: '',
    treatmentHistory: '',
    budget: '',
    nationality: '',
    birthDate: null,
    phone: '',
    gender: 'unknown',
    consultRequired: 'unknown',
    interpreterRequired: 'unknown',
    concerns: '',
    preferred: Array.from({ length: 3 }, () => ({ date: null, at: null, raw: '' })),
    referral: { category: 'unknown', raw: '' },
    confirmedAt: null,
    memo: '',
    rawText: ' Original text\n',
    items: []
  };
  assert.deepEqual(toCreateInput(form, CONTEXT), { ok: true, input: expectedInput });
  assert.deepEqual(toCreateInput(form, { ...CONTEXT, threadCustomerName: ' Customer ', status: 'visited' }), {
    ok: true, input: { ...expectedInput, threadCustomerName: 'Customer' }
  });
  form.fields.name = 'New Name';
  assert.equal(toCreateInput(form, CONTEXT).input.id, ID);
});

test('create reports empty names, missing channel or thread, and 20,001 characters to the screen', () => {
  const form = makeForm('all');
  form.fields.name = '   ';
  form.rawText = 'a'.repeat(20001);
  const result = toCreateInput(form, { assetId: 'account' });
  assert.equal(result.ok, false);
  assert.deepEqual(result.error.fields, {
    name: '이름을 넣으세요.',
    channel: '채널을 고르세요.',
    threadId: '수신함에서 등록하려면 계정과 대화 번호가 필요합니다.',
    rawText: '글이 너무 깁니다. 20,000자까지 읽습니다.'
  });
});

test('patch includes only editable reservation fields and complete nested values', () => {
  const form = makeForm('wec');
  form.items = [{ name: 'Service', unitPrice: 1, qty: 1, eventMonth: null, custom: true, priceItemId: null }];
  form.fields.referral = { category: 'friend', raw: 'Friend', extra: true };
  form.fields.preferred[0] = { date: '2028-02-29', time: '', raw: 'Feb 29' };
  form.flags.name = 'Subject needs review';
  form.memo = ' Keep newlines\n';
  form.rawText = 'a'.repeat(20001);
  assert.deepEqual(toPatchInput(form), {
    ok: true,
    input: {
      name: 'Patient Name',
      nameKo: '',
      concernsKo: '',
      visitKind: '',
      companion: '',
      treatmentHistory: '',
      budget: '',
      nationality: '',
      birthDate: null,
      phone: '',
      gender: 'unknown',
      consultRequired: 'unknown',
      interpreterRequired: 'unknown',
      concerns: '',
      preferred: [
        { date: '2028-02-29', at: null, raw: 'Feb 29' },
        { date: null, at: null, raw: '' },
        { date: null, at: null, raw: '' }
      ],
      referral: { category: 'friend', raw: 'Friend' },
      channel: 'wec',
      confirmedAt: null,
      memo: ' Keep newlines\n'
    }
  });
});

test('동반 예약은 반복된 이름이나 구분선으로 고객별 원문을 나눈다', () => {
  const { splitReservationForms } = require('../lib/resvform.js');
  const first = '- Full name (as shown on passport): Jamie\n- Companion: Sam';
  const second = '- Full name: Sam';
  assert.deepEqual(splitReservationForms(first + '\n\n' + second), [first, second]);
  assert.deepEqual(splitReservationForms('Jamie\n---\nSam'), ['Jamie', 'Sam']);
});
