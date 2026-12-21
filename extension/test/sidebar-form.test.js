const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { install, FakeEvent } = require('./fakedom.js');

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

function parsed(fields = {}, options = {}) {
  return {
    ok: true,
    fields: { ...global.MBX.blankFields(), ...fields },
    flags: {},
    formLike: true,
    freeText: false,
    itemsDraft: [],
    ...options
  };
}

async function setup(path = 'all') {
  const { doc } = install(global);
  global.self = global;
  Object.defineProperty(global, 'crypto', { configurable: true, value: { randomUUID } });
  const route = { path, thread: 'A', dialog: false };
  Object.defineProperty(global, 'location', {
    configurable: true,
    get: () => ({
      pathname: '/latest/inbox/' + route.path,
      href: 'https://business.facebook.com/latest/inbox/' + route.path + '?asset_id=1&selected_item_id=' + route.thread
    })
  });
  const host = doc.body.appendChild(doc.createElement('mbx-root')).attachShadow({ mode: 'open' });
  const requests = [];
  const saves = [];
  const matches = [];
  const prices = [];
  const messages = {};
  const toasts = [];
  global.MBX = {
    ...require('../lib/sidebarstate.js'),
    ...require('../lib/resvform.js'),
    ...require('../lib/kst.js'),
    ...require('../lib/price-editor.js'),
    ...require('../content/selectors.js'),
    ...require('../content/inject.js'),
    util: {
      host: () => host,
      toast: text => { toasts.push(text); },
      onMessage: (type, callback) => { messages[type] = callback; },
      send(type, payload) {
        switch (type) {
          case 'GET_UI_PREFS': return Promise.resolve({ ok: true, sidebarOpen: true });
          case 'GET_SERVER_STATUS': return Promise.resolve({ ok: true, auth: 'in' });
          case 'RESV_LIST': return Promise.resolve({ ok: true, reservations: [] });
          case 'PRICE_LIST': return new Promise(resolve => { prices.push(resolve); });
          case 'PRICE_MATCH': return new Promise(resolve => { matches.push({ payload, resolve }); });
          case 'RESV_PARSE': return new Promise(resolve => { requests.push({ payload, resolve }); });
          case 'RESV_CREATE':
          case 'RESV_SET_FIELDS':
          case 'RESV_SET_ITEMS':
            return new Promise(resolve => { saves.push({ type, payload, resolve }); });
          default: return Promise.resolve({ ok: true });
        }
      }
    }
  };
  const confirms = [];
  global.window.confirm = text => { confirms.push(text); return true; };
  global.MBX.sel.blockedScreen = () => false;
  global.MBX.sel.dialogOpen = () => route.dialog;
  for (const file of ['sidebar-views.js', 'sidebar-items.js', 'sidebar-form.js', 'sidebar.js']) {
    const path = '../content/' + file;
    delete require.cache[require.resolve(path)];
    require(path);
  }

  const sidebar = global.MBX.sidebar;
  sidebar.refreshContext();
  await flush();

  function findButton(text) {
    const button = host.querySelectorAll('button').find(el => el.textContent === text);
    assert.ok(button, 'missing button ' + text);
    return button;
  }

  function press(text) { findButton(text).click(); }

  function field(name) {
    const control = host.querySelector('[name="' + name + '"]');
    assert.ok(control, 'missing field ' + name);
    return control;
  }

  function write(name, text) {
    const control = field(name);
    control.value = text;
    control.dispatchEvent(new FakeEvent(control.tagName === 'SELECT' ? 'change' : 'input'));
  }

  // 등록 화면의 정산은 기본으로 꺼져 있다. 시술을 함께 저장하려면 켠다.
  function includeSettlement() {
    const box = host.querySelectorAll('input').find(el => el.type === 'checkbox');
    assert.ok(box, 'missing settlement checkbox');
    box.checked = true;
    box.dispatchEvent(new FakeEvent('change'));
  }

  function paste(text) {
    press('+ 새 예약 자동 채우기');
    write('pasteText', text);
  }

  return {
    sidebar, route, host, requests, saves, matches, prices, messages, toasts, confirms, findButton, press, field, write, paste,
    includeSettlement,
    bubble: text => sidebar.registerBubble(sidebar.currentContext(), () => text),
    thread: () => sidebar.currentContext().thread,
    body: () => host.querySelector('.mbx-resv-body')
  };
}

test('bubble text adds to the paste draft without reading and form choices preserve or replace its identity', async () => {
  const env = await setup();
  env.paste('first  ');
  env.bubble('second');
  assert.equal(env.field('pasteText').value, 'first\nsecond');
  assert.equal(env.requests.length, 0);
  env.press('예약 파싱');
  env.requests[0].resolve(parsed({ name: 'Jin' }));
  await flush();
  const form = env.thread().form;

  env.bubble('unused');
  env.press('그대로 두기');
  assert.equal(env.thread().form, form);
  assert.equal(form.rawText, 'first\nsecond');
  assert.equal(env.requests.length, 1);

  env.bubble('third');
  env.press('원문에 이어 붙여 다시 읽기');
  assert.equal(env.thread().form.id, form.id);
  assert.deepEqual(env.requests[1].payload, { text: 'first\nsecond\nthird', source: 'inbox_paste' });
  env.bubble('ignored while busy');
  assert.equal(env.thread().pendingBubble, null);
  env.requests[1].resolve(parsed());
  await flush();

  env.bubble('replacement');
  env.press('이 말풍선으로 새로 읽기');
  assert.notEqual(env.thread().form.id, form.id);
  assert.deepEqual(env.requests[2].payload, { text: 'replacement', source: 'inbox_bubble' });
  env.press('취소');
  env.bubble('latest');
  env.requests[2].resolve(parsed({ name: 'Old' }));
  env.requests[3].resolve(parsed({ name: 'New' }));
  await flush();
  assert.equal(env.field('name').value, 'New');

  const locked = env.thread().form;
  locked.existing = { pendingItems: [] };
  env.bubble('ignored while saving items');
  assert.equal(env.thread().pendingBubble, null);
  assert.equal(env.requests.length, 4);
});

test('unavailable reservation contexts are rejected before reading the selected bubble', async () => {
  const env = await setup();
  const previous = env.sidebar.currentContext();
  const read = () => { assert.fail('read bubble in an unavailable context'); };
  env.route.thread = 'B';
  env.sidebar.registerBubble(previous, read);
  env.route.dialog = true;
  env.sidebar.registerBubble(env.sidebar.currentContext(), read);
  env.route.dialog = false;
  env.route.path = 'unsupported';
  env.sidebar.registerBubble(env.sidebar.currentContext(), read);
  env.route.path = 'all';
  env.messages.RESV_AUTH_CHANGED({ auth: 'out' });
  env.sidebar.registerBubble(env.sidebar.currentContext(), read);
  assert.match(env.toasts.at(-1), /설정에서 로그인하세요/);
  assert.equal(env.requests.length, 0);
});

test('pasting only updates the draft; explicit reading validates text and shows failures with the original', async () => {
  const env = await setup('instagram_direct');
  env.paste('  ');
  assert.match(env.body().textContent, /지금 열린 대화.*인스타그램/);
  assert.equal(env.requests.length, 0);
  env.press('예약 파싱');
  assert.match(env.host.textContent, /읽을 글을 붙여 넣으세요/);
  env.write('pasteText', '가'.repeat(20001));
  env.press('예약 파싱');
  assert.match(env.host.textContent, /20,000자까지 읽습니다/);
  assert.equal(env.requests.length, 0);

  const text = ' 앞뒤 공백과\n원문을 유지 ';
  env.write('pasteText', text);
  env.press('예약 파싱');
  assert.equal(env.requests.length, 1);
  assert.deepEqual(env.requests[0].payload, { text, source: 'inbox_paste' });
  assert.match(env.body().textContent, /AI가 붙여 넣은 글을 읽는 중/);
  env.requests[0].resolve({ ok: false, status: 503 });
  await flush();
  assert.match(env.body().textContent, /서버에 연결하지 못했습니다/);
  assert.equal(env.field('rawText').value, text);

  env.press('예약 파싱');
  env.requests[1].resolve({ ok: false, status: 429, retryAfterSec: 7 });
  await flush();
  assert.match(env.body().textContent, /7초 뒤/);
  assert.equal(env.requests.length, 2);
  assert.equal(env.field('rawText').value, text);
  assert.equal(env.thread().form.channel, 'instagram_direct');
});

const completeRequests = () => new Promise(resolve => setImmediate(resolve));

async function draft(env, itemsDraft = []) {
  env.paste('처음 받은 글');
  env.press('예약 파싱');
  env.requests[0].resolve(parsed({ name: 'First Name' }, { itemsDraft }));
  await flush();
  const { id, rawText } = env.thread().form;
  return {
    id, rawText, name: 'First Name', assetId: '1', threadId: 'A',
    channel: 'instagram_direct', status: 'reviewing', amount: null
  };
}

test('a lost create response retries the same UUID and edits an existing reservation only on request', async () => {
  const env = await setup('instagram_direct');
  const saved = await draft(env);
  env.press('검토중으로 등록');
  assert.equal(env.findButton('검토중으로 등록').disabled, true);
  assert.equal(env.findButton('다시 읽기').disabled, true);
  env.press('검토중으로 등록');
  env.press('다시 읽기');
  assert.equal(env.saves.length, 1);
  assert.equal(env.requests.length, 1);
  env.saves[0].resolve({ ok: false, code: 'SERVER_DOWN' });
  await completeRequests();
  assert.match(env.host.textContent, /예약을 저장하지 못했습니다/);
  assert.equal(env.field('name').value, 'First Name');

  env.write('name', 'Second Name');
  env.write('rawText', '덧붙인 글');
  env.press('검토중으로 등록');
  assert.equal(env.saves[1].payload.input.id, env.saves[0].payload.input.id);
  assert.equal(env.saves[1].payload.input.name, 'Second Name');
  env.saves[1].resolve({ ok: true, reservation: saved, existing: true });
  await completeRequests();
  assert.equal(env.saves.length, 2);
  assert.match(env.host.textContent, /지금 입력한 내용은 아직 반영되지 않았습니다/);
  const rawNotice = env.body().querySelectorAll('.mbx-resv-form-hint').find(el =>
    el.textContent === '기존 예약의 원문은 처음 저장한 내용이 유지됩니다.');
  assert.equal(rawNotice.hidden, false);
  assert.equal(env.field('name').value, 'Second Name');
  assert.equal(env.field('rawText').value, '덧붙인 글');

  env.press('이번 내용으로 고치기');
  const fields = env.saves[2];
  assert.equal(fields.type, 'RESV_SET_FIELDS');
  assert.equal(fields.payload.id, saved.id);
  assert.equal(fields.payload.patch.name, 'Second Name');
  for (const key of ['rawText', 'status', 'amount', 'items', 'flags', 'source', 'threadId']) {
    assert.equal(Object.hasOwn(fields.payload.patch, key), false);
  }
  assert.equal(env.saves.length, 3);
  const patched = { ...saved, name: 'Second Name' };
  fields.resolve({ ok: true, reservation: patched });
  await completeRequests();
  // 정산을 함께 저장하지 않았으므로 시술 저장 요청 없이 끝난다.
  assert.equal(env.saves.length, 3);
  assert.equal(env.thread().form, null);
  assert.match(env.host.textContent, /예약 정보를 저장했습니다/);
});

test('save validation displays field errors and preserves the original draft', async () => {
  const env = await setup('instagram_direct');
  const saved = await draft(env);
  env.write('name', ' ');
  env.press('검토중으로 등록');
  assert.equal(env.saves.length, 0);
  assert.equal(env.field('name').getAttribute('aria-invalid'), 'true');
  env.write('name', 'First Name');
  env.press('검토중으로 등록');
  env.saves[0].resolve({
    ok: false, status: 429, retryAfterSec: 7, fields: { name: '이름을 확인하세요.' }
  });
  await completeRequests();
  assert.match(env.host.textContent, /7초 뒤 다시 시도하세요/);
  assert.match(env.body().textContent, /이름을 확인하세요/);
  assert.equal(env.field('rawText').value, saved.rawText);
  assert.equal(env.thread().form.id, saved.id);
});

test('a parse stays with its original thread across navigation and a Meta dialog', async () => {
  const env = await setup();
  env.paste('대화 A 원문');
  env.press('예약 파싱');
  env.route.thread = 'B';
  env.sidebar.refreshContext();
  await flush();
  env.paste('대화 B 초안');
  env.route.dialog = true;
  env.sidebar.refreshContext();
  assert.equal(env.host.querySelector('.mbx-resv-panel').hidden, true);

  env.requests[0].resolve(parsed({ name: '대화 A 고객' }));
  await flush();
  env.route.dialog = false;
  env.sidebar.refreshContext();
  assert.equal(env.host.querySelector('.mbx-resv-panel').hidden, false);
  assert.equal(env.field('pasteText').value, '대화 B 초안');
  assert.equal(env.thread().form, null);

  env.route.thread = 'A';
  env.sidebar.refreshContext();
  assert.equal(env.field('name').value, '대화 A 고객');
  assert.equal(env.field('rawText').value, '대화 A 원문');
});

test('cancel, a new form and logout invalidate prior read responses', async () => {
  const env = await setup();
  env.paste('첫 원문');
  env.press('예약 파싱');
  const first = env.thread().form.id;
  env.press('취소');
  env.paste('새 원문');
  env.press('예약 파싱');
  assert.notEqual(env.thread().form.id, first);

  env.requests[0].resolve(parsed({ name: '취소된 응답' }));
  await flush();
  assert.match(env.body().textContent, /읽는 중/);
  assert.equal(env.thread().form.rawText, '새 원문');

  env.messages.RESV_AUTH_CHANGED({ auth: 'out', identityChanged: true });
  env.requests[1].resolve(parsed({ name: '이전 사용자의 응답' }));
  await flush();
  assert.match(env.body().textContent, /로그인이 필요합니다/);
  assert.equal(env.thread().form, null);
});

test('date-only preferences, flags and literal raw text render; rereading preserves manual fields and id', async () => {
  const env = await setup();
  const raw = '<img src=x onerror=example()>';
  env.paste(raw);
  env.press('예약 파싱');
  env.requests[0].resolve(parsed({
    preferred: [
      { date: '2026-12-20', at: null, raw: '12월 20일' },
      { date: '2026-12-20', at: '2026-12-19T16:10:00.000Z', raw: '12월 20일 1시 10분' }
    ]
  }, { formLike: false, flags: { preferred1: '시각 확인 필요' } }));
  await flush();
  assert.equal(env.body().querySelector('img'), null);
  assert.equal(env.field('rawText').value, raw);
  assert.equal(env.field('preferred1Date').value, '2026-12-20');
  assert.equal(env.field('preferred1Time').value, '');
  assert.equal(env.field('preferred2Time').value, '01:10');
  assert.match(env.body().textContent, /시각 확인 필요/);
  assert.match(env.body().textContent, /칸을 직접 채워 저장/);

  const id = env.thread().form.id;
  env.write('name', '직접 쓴 이름');
  env.write('memo', '직접 쓴 메모');
  env.write('registeredAtInput', '2026-12-22T14:30');
  env.write('channel', 'wec');
  env.write('rawText', raw + '\n추가 글');
  env.press('다시 읽기');
  env.requests[1].resolve({ ok: false, status: 429 });
  await flush();
  assert.equal(env.field('name').value, '직접 쓴 이름');
  assert.equal(env.field('rawText').value, raw + '\n추가 글');

  env.press('다시 읽기');
  assert.deepEqual(env.requests[2].payload, { text: raw + '\n추가 글', source: 'inbox_paste' });
  env.requests[2].resolve(parsed({ name: '다시 읽은 이름' }));
  await flush();
  assert.equal(env.field('name').value, '다시 읽은 이름');
  assert.equal(env.field('memo').value, '직접 쓴 메모');
  assert.equal(env.field('registeredAtInput').value, '2026-12-22T14:30');
  assert.equal(env.field('channel').value, 'wec');
  assert.equal(env.thread().form.id, id);
  assert.doesNotMatch(env.body().textContent, /시각 확인 필요/);
});

test('the bubble form sends only the supplied text and retains its source on reread', async () => {
  const env = await setup('wec');
  const thread = env.thread();
  const form = global.MBX.newForm({
    id: randomUUID(), source: 'inbox_bubble', text: '선택한 말풍선', channel: 'wec'
  });
  thread.form = form;
  thread.view = 'form';
  env.sidebar.startRead(thread, form, form.rawText);
  assert.match(env.body().textContent, /AI가 이 말풍선의 글을 읽는 중/);
  assert.deepEqual(env.requests[0].payload, { text: '선택한 말풍선', source: 'inbox_bubble' });
  env.requests[0].resolve(parsed());
  await flush();
  assert.equal(env.body().querySelector('[name="channel"]'), null);
  env.write('rawText', '보충한 원문');
  env.press('다시 읽기');
  assert.deepEqual(env.requests[1].payload, { text: '보충한 원문', source: 'inbox_bubble' });
  env.requests[1].resolve(parsed());
  await flush();
});

const MATCH_BUTTON = '희망 시술로 다시 찾기 (전체 교체)';

function eventItem(overrides = {}) {
  return {
    name: '토닝', qty: 1, unitPrice: 81000, custom: false,
    priceItemId: randomUUID(), eventMonth: '2026-12', ...overrides
  };
}

test('registration edits a copy of the draft, rejects out-of-range values, and submits zero explicitly', async () => {
  const env = await setup('instagram_direct');
  const original = eventItem();
  await draft(env, [original]);
  env.includeSettlement();
  env.prices[0]({ ok: false });
  await completeRequests();
  assert.match(env.body().textContent, /가격표를 받지 못했습니다/);
  env.write('itemUnit0', '40000');
  env.write('itemQty0', '2');
  assert.match(env.body().textContent, /80,000원/);
  env.write('itemQty0', '1000');
  env.press('검토중으로 등록');
  assert.equal(env.saves.length, 0);
  assert.match(env.body().textContent, /1~999/);
  env.host.querySelector('[aria-label="1번째 시술 빼기"]').click();
  assert.match(env.body().textContent, /금액 미입력/);
  env.press('직접 항목');
  env.write('itemName0', '결제 없음');
  env.press('검토중으로 등록');
  assert.deepEqual(env.saves[0].payload.input.items, [{
    name: '결제 없음', unitPrice: 0, qty: 1, eventMonth: null, priceItemId: null, custom: true
  }]);
  assert.equal(original.unitPrice, 81000);
  assert.equal(original.qty, 1);
});

test('the price picker shows only the booking month and changing dates preserves a prior event price', async () => {
  const env = await setup('instagram_direct');
  await draft(env);
  env.write('preferred1Date', '2026-12-02');
  const rows = [
    { id: randomUUID(), name: '토닝', price: 99000, eventMonth: null },
    { id: randomUUID(), name: '토닝', price: 50000, eventMonth: '2026-12' },
    { id: randomUUID(), name: '필링', price: 12000, eventMonth: '2027-01' }
  ];
  env.prices[0]({ ok: true, items: rows });
  await completeRequests();
  env.write('priceSearch', '필링');
  env.press('넣기');
  assert.match(env.body().textContent, /다른 달 이벤트 가격만/);
  env.write('priceSearch', '없는 시술');
  env.press('넣기');
  assert.match(env.body().textContent, /가격표에 없는 시술/);
  env.write('priceSearch', '토닝');
  env.press('넣기');
  env.write('preferred1Date', '2027-01-02');
  assert.equal(env.thread().form.items[0].priceItemId, rows[1].id);
  assert.equal(env.thread().form.items[0].unitPrice, 50000);
  env.write('concerns', '필링도 관심 있음');
  env.press(MATCH_BUTTON);
  assert.deepEqual(env.matches[0].payload, { concerns: '필링도 관심 있음', bookingMonth: '2027-01' });
  env.matches[0].resolve({ ok: true, items: [eventItem({ name: '필링', eventMonth: '2027-01' })] });
  await completeRequests();
  assert.deepEqual(env.thread().form.items.map(item => item.name), ['필링']);
});

test('match failures, changes during a match, navigation and logout discard stale drafts', async () => {
  const env = await setup('instagram_direct');
  const original = eventItem();
  await draft(env, [original]);
  env.press(MATCH_BUTTON);
  assert.equal(env.confirms.length, 1);
  env.matches[0].resolve({ ok: false });
  await completeRequests();
  assert.match(env.body().textContent, /희망 시술을 찾지 못했습니다/);
  env.press(MATCH_BUTTON);
  env.write('itemUnit0', '72000');
  env.matches[1].resolve({ ok: true, items: [] });
  await completeRequests();
  assert.equal(env.thread().form.items[0].unitPrice, '72000');
  env.press(MATCH_BUTTON);
  env.route.thread = 'B';
  env.sidebar.refreshContext();
  env.route.thread = 'A';
  env.sidebar.refreshContext();
  env.matches[2].resolve({ ok: true, items: [] });
  await completeRequests();
  assert.equal(env.thread().form.items[0].unitPrice, '72000');
  env.press(MATCH_BUTTON);
  env.messages.RESV_AUTH_CHANGED({ auth: 'out', identityChanged: true });
  env.matches[3].resolve({ ok: true, items: [original] });
  await completeRequests();
  assert.equal(env.thread().form, null);
});

test('reading again matches the confirmed month first and retains edited rows on failure', async () => {
  const env = await setup('instagram_direct');
  const original = eventItem();
  await draft(env, [original]);
  // 등록 화면에는 확정 일시 칸이 없다. 모델에 남은 값이 있을 때의 재매칭 경로를 직접 확인한다.
  env.thread().form.confirmedAtInput = '2027-01-02T11:00';
  env.press('다시 읽기');
  env.requests[1].resolve(parsed({
    concerns: '필링', preferred: [{ date: '2026-12-15', at: null, raw: '' }]
  }, { itemsDraft: [] }));
  await completeRequests();
  assert.deepEqual(env.matches[0].payload, { concerns: '필링', bookingMonth: '2027-01' });
  env.matches[0].resolve({ ok: false });
  await completeRequests();
  assert.deepEqual(env.thread().form.items, [original]);
  assert.match(env.body().textContent, /시술 목록을 유지했습니다/);
});

test('the existing UUID flow reapplies the edited price snapshot', async () => {
  const env = await setup('instagram_direct');
  const original = eventItem();
  const saved = await draft(env, [original]);
  env.includeSettlement();
  env.press('검토중으로 등록');
  env.saves[0].resolve({ ok: true, reservation: saved, existing: true });
  await completeRequests();
  env.write('itemUnit0', '50000');
  env.write('itemQty0', '2');
  env.press('이번 내용으로 고치기');
  env.saves[1].resolve({ ok: true, reservation: saved });
  await completeRequests();
  assert.deepEqual(env.saves[2].payload, {
    id: saved.id, items: [{ ...original, unitPrice: 50000, qty: 2 }]
  });
  env.saves[2].resolve({ ok: true, reservation: { ...saved, amount: 100000 } });
  await completeRequests();
  assert.equal(env.thread().form, null);
  assert.match(env.host.textContent, /이번 내용을 저장했습니다/);
});

test('동반자 두 명의 원문과 수정한 공통 정보가 한 번에 저장된다', async () => {
  const env = await setup('wec');
  env.paste('Name: Jamie\nName: Sam');
  env.write('threadCustomerName', 'original');
  env.press('예약 파싱');
  assert.deepEqual(env.requests[0].payload, { text: 'Name: Jamie\nName: Sam', source: 'inbox_paste' });
  env.requests[0].resolve(parsed({ name: 'Jamie' }, {
    rawText: 'Name: Jamie',
    additional: [parsed({ name: 'Sam' }, { rawText: 'Name: Sam' })]
  }));
  await flush();
  assert.equal(env.requests.length, 1);
  assert.equal(env.field('threadCustomerName').value, 'original');
  env.write('threadCustomerName', 'corrected');
  env.write('registeredAtInput', '2026-12-14T00:15');
  env.press('2. Sam');
  assert.equal(env.field('threadCustomerName').value, 'corrected');
  env.press('2명 함께 등록');
  assert.equal(env.saves.length, 1);
  const inputs = env.saves[0].payload.input;
  assert.deepEqual(inputs.map(row => row.name), ['Jamie', 'Sam']);
  assert.deepEqual(inputs.map(row => row.rawText), ['Name: Jamie', 'Name: Sam']);
  for (const row of inputs) {
    assert.equal(row.registeredAt, '2026-12-13T15:15:00.000Z');
    assert.equal(row.threadCustomerName, 'corrected');
  }
});
