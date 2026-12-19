const test = require('node:test');
const assert = require('node:assert/strict');
const { install, dispatch, FakeEvent } = require('./fakedom.js');
const kst = require('../lib/kst.js');

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

function setup(options = {}) {
  const { doc } = install(global);
  global.self = global;
  const route = { path: '/latest/inbox/all', asset: '1', thread: 'A', blocked: false, dialog: false };
  Object.defineProperty(global, 'location', {
    configurable: true,
    get: () => ({
      pathname: route.path,
      href: 'https://business.facebook.com' + route.path + '?' + new URLSearchParams({
        ...(route.asset ? { asset_id: route.asset } : {}),
        ...(route.thread ? { selected_item_id: route.thread } : {})
      })
    })
  });

  const host = doc.createElement('mbx-root');
  doc.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const sends = [];
  const handlers = {};
  const loads = [];
  const changes = [];
  let respondPrefs;
  let respondAuth;
  global.MBX = Object.assign({}, require('../lib/sidebarstate.js'), require('../lib/resvform.js'), require('../lib/price-editor.js'), kst,
    require('../content/selectors.js'), require('../content/inject.js'));
  global.MBX.sel.blockedScreen = () => route.blocked;
  global.MBX.sel.dialogOpen = () => route.dialog;
  global.MBX.util = {
    host: () => shadow,
    onMessage: (type, fn) => { handlers[type] = fn; },
    send(type, payload) {
      sends.push({ type, ...payload });
      if (type === 'GET_UI_PREFS') {
        if (options.delayPrefs) return new Promise(resolve => { respondPrefs = resolve; });
        return Promise.resolve({ ok: true, sidebarOpen: true });
      }
      if (type === 'GET_SERVER_STATUS') {
        if (options.delayAuth) return new Promise(resolve => { respondAuth = resolve; });
        return Promise.resolve({ ok: true, auth: options.auth || 'in', ...(options.role ? { role: options.role } : {}) });
      }
      if (type === 'RESV_LIST') return new Promise(resolve => { loads.push({ ...payload, resolve }); });
      if (['RESV_STATUS', 'RESV_SET_CONFIRMED_AT', 'RESV_DELETE', 'RESV_CREATE', 'RESV_SET_FIELDS', 'RESV_SET_ITEMS'].includes(type)) {
        return new Promise(resolve => { changes.push({ type, payload, resolve }); });
      }
      return Promise.resolve({ ok: false });
    }
  };
  delete require.cache[require.resolve('../content/sidebar-views.js')];
  require('../content/sidebar-views.js');
  delete require.cache[require.resolve('../content/sidebar-items.js')];
  require('../content/sidebar-items.js');
  delete require.cache[require.resolve('../content/sidebar-form.js')];
  require('../content/sidebar-form.js');
  delete require.cache[require.resolve('../content/sidebar.js')];
  require('../content/sidebar.js');
  const sidebar = global.MBX.sidebar;
  sidebar.refreshContext();
  return {
    sidebar, route, shadow, sends, handlers, loads, changes,
    prefs: open => respondPrefs({ ok: true, sidebarOpen: open }),
    auth: auth => respondAuth({ ok: true, auth }),
    listed: () => loads.map(load => [load.assetId, load.threadId]),
    panel: () => shadow.querySelector('.mbx-resv-panel'),
    body: () => shadow.querySelector('.mbx-resv-body'),
    edge: () => shadow.querySelector('.mbx-resv-edge')
  };
}

test('opening and switching load once; DOM changes and switching while folded send nothing', async () => {
  const env = setup();
  const { sidebar, route, loads } = env;
  await flush();
  assert.deepEqual(env.listed(), [['1', 'A']]);
  const body = env.body();
  const loading = body.firstChild;
  body.ownerDocument.body.appendChild(body.ownerDocument.createElement('div'));
  sidebar.refreshContext();
  sidebar.refreshContext();
  assert.equal(body.firstChild, loading);
  assert.equal(loads.length, 1);

  route.thread = 'B';
  sidebar.refreshContext();
  assert.deepEqual(env.listed(), [['1', 'A'], ['1', 'B']]);
  loads[1].resolve({ ok: true, reservations: [{ id: 'b' }] });
  await flush();
  loads[0].resolve({ ok: true, reservations: [{ id: 'a1' }, { id: 'a2' }] });
  await flush();
  assert.equal(env.body().querySelectorAll('.mbx-resv-card').length, 1);
  assert.equal(sidebar.toolbarState().count, 1);

  env.panel().querySelector('[aria-label="사이드바 접기"]').click();
  assert.equal(env.edge().hidden, false);
  assert.equal(sidebar.toolbarState().count, 1);
  route.thread = 'C';
  sidebar.refreshContext();
  assert.equal(loads.length, 2);
  assert.equal(sidebar.toolbarState().count, null);
  env.edge().click();
  assert.deepEqual(env.listed(), [['1', 'A'], ['1', 'B'], ['1', 'C']]);
});

test('unsupported paths, missing identifiers, security screens and signed-out users prevent lookup', async () => {
  const env = setup({ auth: 'out' });
  const { sidebar, route, loads, handlers } = env;
  await flush();
  assert.match(env.body().textContent, /로그인이 필요합니다/);
  env.body().querySelector('button').click();
  assert.deepEqual(env.sends.at(-1), { type: 'OPEN_OPTIONS', section: 'server' });
  assert.equal(loads.length, 0);

  route.thread = null;
  handlers.RESV_AUTH_CHANGED({ auth: 'in', identityChanged: true });
  assert.match(env.body().textContent, /대화를 선택하면 예약이 보입니다/);
  route.thread = 'A';
  route.asset = null;
  sidebar.refreshContext();
  assert.equal(loads.length, 0);
  route.asset = '1';
  for (const path of ['/latest/inbox/messenger', '/latest/home']) {
    route.path = path;
    sidebar.refreshContext();
    assert.equal(sidebar.toolbarState().visible, false);
    assert.equal(env.panel().hidden, true);
    assert.equal(loads.length, 0);
  }

  route.path = '/latest/inbox/wec';
  route.blocked = true;
  sidebar.refreshContext();
  assert.equal(env.panel(), null);
  assert.equal(env.edge(), null);
  assert.equal(loads.length, 0);

  route.blocked = false;
  sidebar.refreshContext();
  assert.equal(loads.length, 1);
  route.blocked = true;
  loads[0].resolve({ ok: true, reservations: [{ id: 'late' }] });
  await flush();
  assert.equal(env.panel(), null);
  assert.equal(env.edge(), null);
});

test('a Meta dialog hides the sidebar and edge only, preserving input and shielding its events', async () => {
  const env = setup();
  await flush();
  env.loads[0].resolve({ ok: true, reservations: [] });
  await flush();
  const { sidebar, route, shadow } = env;
  const body = env.body();
  const input = body.appendChild(body.ownerDocument.createElement('textarea'));
  input.value = '쓰던 글';
  const thread = sidebar.currentContext().thread;
  thread.paste = { text: input.value };
  const events = [];
  shadow.addEventListener('keydown', () => events.push('keydown'));
  shadow.addEventListener('click', () => events.push('click'));
  dispatch(input, new FakeEvent('keydown', { key: 'a' }));
  input.click();
  assert.deepEqual(events, []);

  route.dialog = true;
  sidebar.refreshContext();
  assert.equal(env.panel().hidden, true);
  assert.equal(env.edge().hidden, true);
  assert.equal(sidebar.toolbarState().visible, true);
  route.dialog = false;
  sidebar.refreshContext();
  assert.equal(env.panel().hidden, false);
  assert.equal(env.body().querySelector('textarea'), input);
  assert.equal(input.value, '쓰던 글');
  assert.equal(sidebar.currentContext().thread.paste.text, '쓰던 글');
  assert.equal(env.loads.length, 1);
});

test('a late preference cannot overwrite a click and zero remains visible when folded', async () => {
  const env = setup({ delayPrefs: true });
  await flush();
  assert.equal(env.sidebar.toolbarState().open, false);
  assert.equal(env.edge().querySelector('.mbx-resv-count').hidden, true);
  env.edge().click();
  env.prefs(false);
  await flush();
  assert.equal(env.sidebar.toolbarState().open, true);
  assert.equal(env.loads.length, 1);
  env.loads[0].resolve({ ok: true, reservations: [] });
  await flush();
  env.sidebar.toggle();
  assert.equal(env.edge().querySelector('.mbx-resv-count').textContent, '0');
  assert.deepEqual(env.sends.filter(m => m.type === 'SET_UI_PREFS').map(m => m.sidebarOpen), [true, false]);
});

test('expiry conceals reservations but keeps drafts, and logout discards late responses', async () => {
  const env = setup();
  await flush();
  env.loads[0].resolve({ ok: true, reservations: [{ id: 'private' }] });
  await flush();

  const previous = env.sidebar.currentContext();
  previous.thread.paste = { text: '쓰던 글' };
  env.handlers.RESV_AUTH_CHANGED({ auth: 'expired', identityChanged: false });
  assert.match(env.body().textContent, /로그인이 만료됐습니다/);
  assert.equal(env.sidebar.toolbarState().count, null);
  assert.equal(env.sidebar.currentContext().thread.paste.text, '쓰던 글');
  assert.equal(env.sidebar.isCurrentSession(previous), false);

  env.handlers.RESV_AUTH_CHANGED({ auth: 'in', identityChanged: false });
  assert.equal(env.loads.length, 2);
  env.handlers.RESV_AUTH_CHANGED({ auth: 'out', identityChanged: true });
  env.loads[1].resolve({ ok: true, reservations: [{ id: 'late' }] });
  await flush();
  assert.equal(env.sidebar.currentContext().thread.paste, null);
  assert.equal(env.sidebar.toolbarState().count, null);
  assert.match(env.body().textContent, /로그인이 필요합니다/);
});

test('a newer auth event takes priority over the initial status response', async () => {
  const env = setup({ delayAuth: true });
  await flush();
  env.handlers.RESV_AUTH_CHANGED({ auth: 'out', identityChanged: true });
  env.auth('in');
  await flush();
  assert.equal(env.loads.length, 0);
  assert.match(env.body().textContent, /로그인이 필요합니다/);
});

test('retry and successful mutations replace stale lookups without loading another conversation', async () => {
  const env = setup();
  const { sidebar, route, loads } = env;
  await flush();
  loads[0].resolve({ ok: false, status: 503 });
  await flush();
  env.body().querySelector('button').click();
  assert.equal(loads.length, 2);

  const previous = sidebar.currentContext();
  sidebar.applyReservation(previous, { id: 'new' });
  assert.equal(sidebar.toolbarState().count, 1);
  assert.equal(loads.length, 3);
  loads[1].resolve({ ok: true, reservations: [] });
  await flush();
  assert.equal(sidebar.toolbarState().count, 1);

  route.thread = 'B';
  sidebar.refreshContext();
  assert.equal(loads.length, 4);
  sidebar.applyReservation(previous, { id: 'another' });
  assert.equal(loads.length, 4);
  assert.equal(sidebar.toolbarState().count, null);
  route.thread = 'A';
  sidebar.refreshContext();
  assert.equal(loads.length, 5);
  assert.equal(sidebar.toolbarState().count, 2);
});

test('list navigation and folding are separate controls', async () => {
  const env = setup();
  await flush();
  env.loads[0].resolve({ ok: true, reservations: [{ id: 'saved' }] });
  await flush();
  const { sidebar } = env;
  const { thread } = sidebar.currentContext();
  thread.view = 'detail';
  thread.detailId = 'saved';
  sidebar.render();
  env.panel().querySelector('[aria-label="예약 목록으로 돌아가기"]').click();
  assert.equal(thread.view, 'list');
  assert.equal(sidebar.toolbarState().open, true);
  thread.view = 'detail';
  sidebar.render();
  env.panel().querySelector('[aria-label="사이드바 접기"]').click();
  assert.equal(sidebar.toolbarState().open, false);
  assert.equal(thread.view, 'detail');
});

const FUTURE = '2099-12-19T16:10:00.000Z';
const PAST = '2001-12-19T16:10:00.000Z';
const CARD_ID = '33cba170-09f4-4660-ba3d-8daa46bd0215';

function reservation(overrides = {}) {
  return {
    id: CARD_ID, name: 'Sample Customer', status: 'reviewing',
    preferred: [], confirmedAt: null, visitDate: null, amount: null,
    registeredDate: '2026-12-17', ...overrides
  };
}

async function loadCard(item, options) {
  const env = setup(options);
  await flush();
  env.loads[0].resolve({ ok: true, reservations: [item] });
  await flush();
  env.button = label => env.body().querySelectorAll('button').find(button => button.textContent === label) || null;
  env.press = label => {
    const button = env.button(label);
    assert.ok(button, 'missing button ' + label);
    button.click();
  };
  env.submitDate = () => env.body().querySelector('.mbx-resv-card-note .mbx-resv-primary').click();
  env.dateInputs = () => [
    env.body().querySelector('[aria-label="예약 날짜"]'),
    env.body().querySelector('[aria-label="예약 시각"]')
  ];
  env.enterDate = (day, time) => {
    const [date, clock] = env.dateInputs();
    date.value = day;
    clock.value = time;
    dispatch(clock, new FakeEvent('input'));
  };
  return env;
}

test('detail and list open their web paths and a missing detail returns to the list', async () => {
  const env = await loadCard(reservation());
  const press = label => env.body().querySelectorAll('button').find(button => button.textContent === label).click();
  press('대시보드에서 열기 ↗');
  env.body().querySelector('.mbx-resv-card-open').click();
  assert.match(env.body().textContent, /Sample Customer/);
  press('웹에서 열기');
  assert.deepEqual(env.sends.filter(message => message.type === 'OPEN_WEB'), [
    { type: 'OPEN_WEB', path: '/reservations' },
    { type: 'OPEN_WEB', path: '/reservations?focus=' + CARD_ID }
  ]);
  assert.equal(env.changes.length, 0);
  env.sidebar.lookup('1', 'A');
  env.loads[1].resolve({ ok: true, reservations: [] });
  await flush();
  assert.equal(env.sidebar.currentContext().thread.detailId, null);
  assert.match(env.body().textContent, /등록된 예약이 없습니다/);
});

test('opening a card sends no status request, and a confirmation asks first and sends once', async () => {
  const item = reservation({ confirmedAt: FUTURE, amount: 100000, updatedAt: 'u1' });
  const env = await loadCard(item);
  env.body().querySelector('.mbx-resv-card-open').click();
  assert.equal(env.sidebar.currentContext().thread.detailId, CARD_ID);
  assert.equal(env.changes.length, 0);
  env.panel().querySelector('[aria-label="예약 목록으로 돌아가기"]').click();

  env.press('예약 확정');
  assert.equal(env.changes.length, 0);
  assert.match(env.body().textContent, /정산 금액 100,000원으로 예약을 확정할까요/);
  env.submitDate();
  env.submitDate();
  assert.equal(env.changes.length, 1);
  assert.deepEqual(env.changes[0].payload, { id: CARD_ID, to: 'confirmed', confirmedAt: FUTURE });
  assert.equal(env.body().querySelector('.mbx-resv-card-open').disabled, true);
  env.changes[0].resolve({ ok: true, reservation: { ...item, status: 'confirmed', updatedAt: 'u2' } });
  await flush();
  assert.match(env.body().textContent, /예약을 확정했습니다/);
  assert.ok(env.button('방문완료'));
  assert.equal(env.loads.length, 2);
});

test('scheduling needs a settlement, fills the first preference, and blank or date-only input stays local', async () => {
  const unsettled = await loadCard(reservation({ preferred: [{ at: FUTURE, date: '2099-12-20' }] }));
  assert.ok(!unsettled.button('예약 확정'));
  assert.match(unsettled.body().textContent, /정산 후 예약을 확정/);
  assert.equal(unsettled.body().querySelector('[aria-label="예약 날짜"]'), null);
  assert.equal(unsettled.changes.length, 0);

  const item = reservation({ amount: 0, preferred: [{ at: FUTURE, date: '2099-12-20' }], updatedAt: 'u1' });
  const env = await loadCard(item);
  env.press('예약 확정');
  assert.deepEqual(env.dateInputs().map(input => input.value), ['2099-12-20', '01:10']);
  assert.ok(env.button('1순위 2099-12-20 01:10'));
  assert.equal(env.changes.length, 0);
  env.submitDate();
  assert.equal(env.changes[0].type, 'RESV_STATUS');
  assert.deepEqual(env.changes[0].payload, { id: CARD_ID, to: 'confirmed', confirmedAt: FUTURE });
  env.changes[0].resolve({ ok: false, status: 422, message: '일시를 확인하세요.' });
  await flush();
  assert.deepEqual(env.dateInputs().map(input => input.value), ['2099-12-20', '01:10']);
  assert.match(env.body().textContent, /일시를 확인하세요/);
  env.submitDate();
  env.changes[1].resolve({ ok: true, reservation: { ...item, status: 'confirmed', confirmedAt: FUTURE, updatedAt: 'u2' } });
  await flush();
  assert.ok(env.button('방문완료'));
  assert.ok(!env.button('예약 확정'));

  const dateOnly = await loadCard(reservation({ amount: 0, preferred: [{ at: null, date: '2099-12-20' }] }));
  dateOnly.press('예약 확정');
  assert.deepEqual(dateOnly.dateInputs().map(input => input.value), ['2099-12-20', '']);
  dateOnly.submitDate();
  assert.equal(dateOnly.changes.length, 0);
  assert.match(dateOnly.body().textContent, /예약 날짜와 시간을 확인하세요/);
});

test('a visit sends the confirmed Korean date and a cancellation sends its optional reason', async () => {
  const item = reservation({ status: 'confirmed', confirmedAt: FUTURE, amount: 1 });
  const env = await loadCard(item);
  env.press('방문완료');
  assert.match(env.body().textContent, /이 예약 일시로 방문완료 처리할까요/);
  env.submitDate();
  assert.deepEqual(env.changes[0].payload, { id: CARD_ID, to: 'visited', visitDate: '2099-12-20' });
  // 서버가 정한 방문일이 예약일과 다르면 서버 값을 보인다.
  env.changes[0].resolve({ ok: true, reservation: { ...item, status: 'visited', visitDate: '2099-12-22' } });
  await flush();
  assert.equal(env.sidebar.toolbarState().count, 0);
  assert.equal(env.body().querySelectorAll('.mbx-resv-card').length, 0);
  pressEditor(env, '방문 1');
  assert.match(env.body().textContent, /12\/22 방문/);
  assert.equal(env.button('예약 취소'), null);

  const reviewing = reservation({ amount: 1 });
  for (const [reason, expected] of [['no_show', 'no_show'], ['', null]]) {
    const other = await loadCard(reviewing);
    other.press('예약 취소');
    const select = other.body().querySelector('select');
    select.value = reason;
    dispatch(select, new FakeEvent('change'));
    other.submitDate();
    assert.deepEqual(other.changes[0].payload, { id: CARD_ID, to: 'cancelled', cancelReason: expected });
  }
});

test('404, disconnection and list failure preserve the last card and in-progress time', async () => {
  const item = reservation({ status: 'confirmed', confirmedAt: FUTURE, amount: 1 });
  const env = await loadCard(item);
  env.press('일정 변경');
  assert.deepEqual(env.dateInputs().map(input => input.value), ['2099-12-20', '01:10']);
  env.enterDate('2099-12-21', '14:20');
  for (const error of [{ ok: false, status: 404 }, { ok: false, code: 'DISCONNECTED' }]) {
    env.submitDate();
    assert.deepEqual(env.changes.at(-1).payload, { id: CARD_ID, confirmedAt: '2099-12-21T05:20:00.000Z' });
    env.changes.at(-1).resolve(error);
    await flush();
    assert.deepEqual(env.dateInputs().map(input => input.value), ['2099-12-21', '14:20']);
  }
  assert.match(env.body().textContent, /예약을 변경하지 못했습니다/);
  env.sidebar.lookup('1', 'A');
  env.loads[1].resolve({ ok: false, status: 503 });
  await flush();
  assert.match(env.body().textContent, /예약을 불러오지 못했습니다/);
  assert.deepEqual(env.dateInputs().map(input => input.value), ['2099-12-21', '14:20']);
});

test('a reservation changed elsewhere closes an open action instead of sending it', async () => {
  const item = reservation({ confirmedAt: FUTURE, amount: 1, updatedAt: 'u1' });
  const env = await loadCard(item);
  env.press('예약 확정');
  env.sidebar.lookup('1', 'A');
  env.loads[1].resolve({ ok: true, reservations: [{ ...item, amount: 2, updatedAt: 'u2' }] });
  await flush();
  assert.match(env.body().textContent, /예약이 변경됐습니다. 내용을 확인한 뒤 다시 선택하세요/);
  assert.equal(env.body().querySelector('.mbx-resv-card-note .mbx-resv-primary'), null);
  assert.equal(env.changes.length, 0);

  // 창을 연 뒤 다른 저장으로 예약이 바뀌면 누르는 순간에 막는다.
  const second = await loadCard(item);
  second.press('예약 확정');
  second.sidebar.applyReservation(second.sidebar.currentContext(), { ...item, updatedAt: 'u3' });
  second.submitDate();
  assert.equal(second.changes.length, 0);
  assert.match(second.body().textContent, /예약이 변경됐습니다/);
});

test('changing a time reports an immediate automatic visit separately from a plain change', async () => {
  const item = reservation({ status: 'confirmed', confirmedAt: FUTURE, amount: 1 });
  for (const { day, time, reply, notice } of [
    { day: '2099-12-21', time: '14:20', reply: {}, notice: /예약 일시를 변경했습니다/ },
    {
      day: '2001-12-20', time: '01:10',
      reply: { status: 'visited', autoVisited: true, visitDate: '2001-12-20', confirmedAt: PAST },
      notice: /지난 예약이라 방문완료 처리했습니다/
    }
  ]) {
    const env = await loadCard(item);
    env.press('일정 변경');
    env.enterDate(day, time);
    env.submitDate();
    assert.equal(env.changes[0].type, 'RESV_SET_CONFIRMED_AT');
    env.changes[0].resolve({ ok: true, reservation: { ...item, ...reply } });
    await flush();
    assert.match(env.body().textContent, notice);
    assert.equal(env.button('방문완료') === null, reply.status === 'visited');
  }
});

test('a status response after switching updates only the original conversation', async () => {
  const item = reservation({ amount: 1 });
  const env = await loadCard(item);
  env.press('예약 취소');
  env.submitDate();
  env.route.thread = 'B';
  env.sidebar.refreshContext();
  env.loads[1].resolve({ ok: true, reservations: [reservation({ name: 'Other Customer', amount: 1 })] });
  await flush();
  env.changes[0].resolve({ ok: true, reservation: { ...item, status: 'cancelled' } });
  await flush();
  assert.match(env.body().textContent, /Other Customer/);
  assert.doesNotMatch(env.body().textContent, /취소됨/);
  assert.equal(env.loads.length, 2);
  env.route.thread = 'A';
  env.sidebar.refreshContext();
  assert.match(env.panel().textContent, /취소 1/);
  assert.equal(env.body().querySelectorAll('.mbx-resv-card').length, 0);
  assert.equal(env.loads.length, 3);
});

test('only an administrator sees delete in the detail, and deleting returns to the list', async () => {
  const counselor = await loadCard(reservation({ amount: 1 }));
  counselor.body().querySelector('.mbx-resv-card-open').click();
  assert.equal(counselor.button('삭제'), null);

  const env = await loadCard(reservation({ amount: 1 }), { role: 'admin' });
  assert.ok(env.button('삭제'));
  env.body().querySelector('.mbx-resv-card-open').click();
  env.press('삭제');
  assert.match(env.body().textContent, /삭제하면 복구할 수 없습니다/);
  env.submitDate();
  assert.equal(env.changes[0].type, 'RESV_DELETE');
  assert.deepEqual(env.changes[0].payload, { id: CARD_ID });
  env.changes[0].resolve({ ok: true });
  await flush();
  assert.equal(env.sidebar.currentContext().thread.view, 'list');
  assert.match(env.body().textContent, /예약을 삭제했습니다/);
});

const completeSaves = () => new Promise(resolve => setImmediate(resolve));

async function openSaveDraft(env) {
  await flush();
  const thread = env.sidebar.currentContext().thread;
  const form = global.MBX.newForm({
    id: '314cd2fb-a77f-43bc-9e27-52758fcdb5d5', source: 'inbox_paste',
    text: '고객이 보낸 글', channel: 'instagram_direct'
  });
  form.fields.name = 'New Name';
  form.items = [{ name: '시술', qty: 2, unitPrice: 30000, eventMonth: null, custom: true, priceItemId: null }];
  form.includeSettlement = true;
  thread.form = form;
  thread.view = 'form';
  env.sidebar.render();
  return {
    thread, form,
    saved: { id: form.id, assetId: '1', threadId: 'A', status: 'reviewing', name: 'Old Name', amount: null }
  };
}

function pressSaveButton(env, text) {
  const button = env.shadow.querySelectorAll('button').find(el => el.textContent === text);
  assert.ok(button, 'missing button ' + text);
  button.click();
}

test('creation displays the server card immediately and refreshes its list', async () => {
  const env = setup();
  const { thread, saved } = await openSaveDraft(env);
  pressSaveButton(env, '검토중으로 등록');
  env.changes[0].resolve({ ok: true, existing: false, reservation: saved });
  await completeSaves();
  assert.equal(thread.form, null);
  assert.deepEqual(thread.list.items, [saved]);
  assert.match(env.body().textContent, /검토중 예약을 만들었습니다/);
  assert.match(env.body().textContent, /Old Name/);
  assert.equal(env.loads.length, 2);
  env.loads[0].resolve({ ok: true, reservations: [] });
  await flush();
  assert.deepEqual(thread.list.items, [saved]);
});

test('partial reapplication retries only the same items and keeps the patched card on cancel', async () => {
  const env = setup();
  const { thread, form, saved } = await openSaveDraft(env);
  pressSaveButton(env, '검토중으로 등록');
  env.changes[0].resolve({ ok: true, existing: true, reservation: saved });
  await completeSaves();
  pressSaveButton(env, '이번 내용으로 고치기');
  env.changes[1].resolve({ ok: false, status: 503 });
  await completeSaves();
  assert.equal(env.changes.length, 2);
  assert.equal(env.shadow.querySelector('[name="name"]').disabled, false);

  pressSaveButton(env, '이번 내용으로 고치기');
  const patched = { ...saved, name: 'New Name' };
  env.changes[2].resolve({ ok: true, reservation: patched });
  await completeSaves();
  assert.equal(thread.list.items[0], patched);
  assert.equal(env.changes[3].type, 'RESV_SET_ITEMS');
  assert.deepEqual(env.changes[3].payload, { id: form.id, items: form.items });
  env.changes[3].resolve({ ok: false, code: 'DISCONNECTED' });
  await completeSaves();
  assert.match(env.shadow.textContent, /예약 항목은 저장했습니다. 시술·금액을 저장하지 못했습니다/);
  assert.equal(env.shadow.querySelector('[name="name"]').disabled, true);

  pressSaveButton(env, '정산 다시 저장');
  assert.equal(env.changes[4].type, 'RESV_SET_ITEMS');
  assert.deepEqual(env.changes[4].payload, env.changes[3].payload);
  env.changes[4].resolve({
    ok: false, status: 422, code: 'ITEMS_LOCKED_CANCELLED', message: '취소된 예약의 시술·금액은 고칠 수 없습니다.'
  });
  await completeSaves();
  assert.match(env.shadow.textContent, /취소된 예약의 시술·금액은 고칠 수 없습니다/);
  assert.doesNotMatch(env.shadow.textContent, /이번 내용을 저장했습니다/);
  pressSaveButton(env, '취소');
  assert.equal(thread.form, null);
  assert.match(env.body().textContent, /New Name/);
});

test('a reapplication stays in its starting thread and discards responses after a user change', async () => {
  const env = setup();
  const { thread, saved } = await openSaveDraft(env);
  pressSaveButton(env, '검토중으로 등록');
  env.changes[0].resolve({ ok: true, existing: true, reservation: saved });
  await completeSaves();
  pressSaveButton(env, '이번 내용으로 고치기');
  env.route.thread = 'B';
  const other = env.sidebar.refreshContext().thread;
  const patched = { ...saved, name: 'New Name' };
  env.changes[1].resolve({ ok: true, reservation: patched });
  await completeSaves();
  assert.equal(env.changes[2].type, 'RESV_SET_ITEMS');
  assert.deepEqual(other.list.items, []);
  assert.equal(other.form, null);
  assert.equal(thread.list.items[0], patched);

  env.handlers.RESV_AUTH_CHANGED({ auth: 'in', identityChanged: true });
  env.changes[2].resolve({ ok: true, reservation: { ...patched, amount: 60000 } });
  await completeSaves();
  env.route.thread = 'A';
  const newThread = env.sidebar.refreshContext().thread;
  assert.notEqual(newThread, thread);
  assert.equal(newThread.form, null);
  assert.deepEqual(newThread.list.items, []);
  assert.doesNotMatch(env.body().textContent, /이번 내용을 저장했습니다/);
});

function pricedReservation(overrides = {}) {
  return reservation({
    assetId: '1', threadId: 'A', status: 'visited', bookingDate: '2026-12-15',
    confirmedAt: '2026-11-27T00:00:00.000Z', preferred: [{ date: '2026-10-15' }],
    concerns: '토닝', amount: 75000,
    items: [{
      priceItemId: '0eac00aa-a3fc-4798-95b4-b956e8285c20', name: '지난 토닝',
      eventMonth: '2026-12', unitPrice: 75000, qty: 1, custom: false
    }],
    ...overrides
  });
}

function pressEditor(env, label) {
  const button = env.panel().querySelectorAll('button').find(item => item.textContent === label);
  assert.ok(button, 'missing button ' + label);
  button.click();
  return button;
}

function editPrice(env, field, value) {
  const input = env.body().querySelector('[name="' + field + '"]');
  assert.ok(input, 'missing field ' + field);
  input.value = value;
  dispatch(input, new FakeEvent('input'));
}

test('detail preserves a deleted price row and uses the server booking month for a visited reservation', async () => {
  const item = pricedReservation();
  const env = await loadCard(item);
  pressEditor(env, '방문 1');
  env.body().querySelector('.mbx-resv-past button').click();
  pressEditor(env, '정산');
  await flush();
  assert.match(env.body().textContent, /2026년 12월 가격/);
  assert.match(env.body().textContent, /지난 토닝 · 12월 이벤트/);
  assert.equal(env.body().querySelector('[name="itemUnit0"]').value, 75000);
  pressEditor(env, '정산 저장');
  assert.equal(env.changes.length, 0);
  assert.equal(env.sidebar.currentContext().thread.view, 'detail');
});

test('detail saves one copy of the items, preserves the draft on failure, and uses the server amount in both views', async () => {
  const item = pricedReservation();
  const env = await loadCard(item);
  pressEditor(env, '방문 1');
  env.body().querySelector('.mbx-resv-past button').click();
  pressEditor(env, '정산');
  await flush();
  editPrice(env, 'itemUnit0', '39000');
  editPrice(env, 'itemQty0', '2');
  assert.equal(item.items[0].unitPrice, 75000);
  const save = pressEditor(env, '정산 저장');
  save.click();
  assert.equal(env.changes.length, 1);
  const items = [{ ...item.items[0], unitPrice: 39000, qty: 2 }];
  assert.deepEqual(env.changes[0].payload, { id: item.id, items });
  env.changes[0].resolve({ ok: false });
  await flush();
  assert.match(env.panel().textContent, /시술·금액을 저장하지 못했습니다/);
  assert.equal(env.body().querySelector('[name="itemUnit0"]').value, '39000');
  pressEditor(env, '정산 저장');
  const saved = { ...item, items, amount: 78000 };
  env.changes[1].resolve({ ok: true, reservation: saved });
  await flush();
  assert.match(env.body().textContent, /78,000원/);
  env.loads[1].resolve({ ok: true, reservations: [saved] });
  await flush();
  env.panel().querySelector('[aria-label="예약 목록으로 돌아가기"]').click();
  pressEditor(env, '방문 1');
  env.body().querySelector('.mbx-resv-past button').click();
  assert.match(env.body().textContent, /78,000원/);
});

test('cancelled reservations hide the editor and a concurrent cancellation offers a refresh', async () => {
  const item = pricedReservation();
  const env = await loadCard(item);
  pressEditor(env, '방문 1');
  env.body().querySelector('.mbx-resv-past button').click();
  pressEditor(env, '정산');
  await flush();
  editPrice(env, 'itemUnit0', '1');
  pressEditor(env, '정산 저장');
  env.changes[0].resolve({ ok: false, status: 422, code: 'ITEMS_LOCKED_CANCELLED' });
  await flush();
  assert.match(env.panel().textContent, /이 예약을 취소했습니다/);
  assert.equal(env.body().querySelector('[name="itemUnit0"]').value, '1');
  pressEditor(env, '예약 새로고침');
  env.loads[1].resolve({ ok: true, reservations: [{ ...item, status: 'cancelled' }] });
  await flush();
  assert.match(env.body().textContent, /취소/);
  assert.equal(env.panel().querySelectorAll('button').find(button => button.textContent === '정산'), undefined);
  assert.equal(env.changes.length, 1);
});

test('leaving detail editing writes nothing and ignores a response after changing conversations', async () => {
  const item = pricedReservation();
  const env = await loadCard(item);
  pressEditor(env, '방문 1');
  env.body().querySelector('.mbx-resv-past button').click();
  pressEditor(env, '정산');
  await flush();
  editPrice(env, 'itemUnit0', '1');
  pressEditor(env, '취소');
  assert.equal(env.changes.length, 0);
  pressEditor(env, '정산');
  await flush();
  editPrice(env, 'itemUnit0', '2');
  pressEditor(env, '정산 저장');
  env.route.thread = 'B';
  env.sidebar.refreshContext();
  env.loads[1].resolve({ ok: true, reservations: [] });
  env.changes[0].resolve({ ok: true, reservation: { ...item, amount: 2 } });
  await flush();
  assert.doesNotMatch(env.body().textContent, /Sample Customer/);
  env.route.thread = 'A';
  const thread = env.sidebar.refreshContext().thread;
  assert.equal(thread.list.items[0].amount, 75000);
  assert.equal(thread.itemsEdit.busy, false);
  assert.equal(env.changes.length, 1);
});

test('logout invalidates a pending detail save', async () => {
  const item = pricedReservation();
  const env = await loadCard(item);
  pressEditor(env, '방문 1');
  env.body().querySelector('.mbx-resv-past button').click();
  pressEditor(env, '정산');
  await flush();
  editPrice(env, 'itemUnit0', '1');
  pressEditor(env, '정산 저장');
  env.handlers.RESV_AUTH_CHANGED({ auth: 'out', identityChanged: true });
  env.changes[0].resolve({ ok: true, reservation: { ...item, amount: 1 } });
  await flush();
  assert.equal(env.sidebar.currentContext().thread.itemsEdit, null);
  assert.doesNotMatch(env.body().textContent, /Sample Customer/);
});

test('list calculator keeps the original request visible and returns to the card', async () => {
  const env = await loadCard(pricedReservation({ status: 'reviewing', confirmedAt: null, budget: '10만원' }));
  env.press('정산');
  await flush();
  assert.match(env.body().textContent, /희망 시술\s+토닝/);
  assert.match(env.body().textContent, /희망 예산 10만원/);
  pressEditor(env, '취소');
  assert.equal(env.sidebar.currentContext().thread.view, 'list');
  assert.ok(env.button('예약 확정'));
});

test('a selected message is copied only from the current message region and waits for explicit parsing', async () => {
  const env = await loadCard(reservation());
  const node = {};
  const doc = env.body().ownerDocument;
  doc.getSelection = () => ({ anchorNode: node, focusNode: node, toString: () => '선택한 글' });
  global.MBX.sel.messageRegion = () => ({ contains: target => target === node });
  env.press('+ 새 예약 자동 채우기');
  assert.equal(env.sidebar.currentContext().thread.paste.text, '선택한 글');
  assert.ok(!env.sends.some(m => m.type === 'RESV_PARSE'));
  pressEditor(env, '취소');
  global.MBX.sel.messageRegion = () => ({ contains: () => false });
  env.press('+ 새 예약 자동 채우기');
  assert.equal(env.sidebar.currentContext().thread.paste.text, '');
});

test('returning to the inbox reconciles visits and cancellations from other screens without counting twice', async () => {
  const item = reservation({ status: 'confirmed', confirmedAt: FUTURE, amount: 5, updatedAt: 'v1' });
  const env = await loadCard(item);
  const doc = env.body().ownerDocument;
  const resume = () => dispatch(doc, new FakeEvent('visibilitychange'));
  doc.hidden = true;
  resume();
  assert.equal(env.loads.length, 1);
  doc.hidden = false;
  resume();
  dispatch(doc.defaultView, new FakeEvent('focus'));
  assert.equal(env.loads.length, 2);
  const rows = [
    { ...item, status: 'visited', updatedAt: 'v2', autoVisited: true },
    { ...item, id: 'other', status: 'cancelled' }
  ];
  env.loads[1].resolve({ ok: true, reservations: rows });
  await flush();
  assert.match(env.panel().textContent, /재진 · 방문 1 · 취소 1/);
  assert.equal(env.sidebar.toolbarState().count, 0);
  pressEditor(env, '방문 1');
  resume();
  env.loads[2].resolve({ ok: true, reservations: rows });
  await flush();
  assert.equal(env.body().querySelector('.mbx-resv-past').hidden, false);
  resume();
  env.loads[3].resolve({ ok: true, reservations: [{ ...rows[0], status: 'cancelled' }, rows[1]] });
  await flush();
  assert.match(env.panel().textContent, /방문 0 · 취소 2/);
});

test('a background response cannot remove a pending confirmation or its selected time', async () => {
  const env = await loadCard(reservation({ amount: 1000 }));
  const doc = env.body().ownerDocument;
  dispatch(doc, new FakeEvent('visibilitychange'));
  env.press('예약 확정');
  env.enterDate('2099-12-21', '13:45');
  env.loads[1].resolve({ ok: true, reservations: [] });
  await flush();
  dispatch(doc, new FakeEvent('visibilitychange'));
  assert.equal(env.loads.length, 2);
  assert.deepEqual(env.dateInputs().map(field => field.value), ['2099-12-21', '13:45']);
});

test('dashboard changes while a reservation detail is open update the active card and counts on return', async () => {
  const item = reservation({amount:1});
  const env = await loadCard(item);
  const doc = env.body().ownerDocument;
  env.body().querySelector('.mbx-resv-card-open').click();
  dispatch(doc, new FakeEvent('visibilitychange'));
  env.loads[1].resolve({ok:true, reservations:[{...item,status:'confirmed',confirmedAt:FUTURE}]});
  await flush();
  assert.ok(env.button('방문완료'));
  dispatch(doc, new FakeEvent('visibilitychange'));
  env.loads[2].resolve({ok:true, reservations:[{...item,status:'cancelled'}]});
  await flush();
  assert.match(env.panel().textContent, /취소 1/);
  assert.equal(env.sidebar.toolbarState().count, 0);
});

test('a late same-channel nickname triggers a lookup and updates active cards and visit counts', async () => {
  const env = await loadCard(reservation());
  global.MBX.sel.threadCustomerName = (asset, thread, channel) => channel === 'wec' ? 'momo' : '';
  env.sidebar.currentContext().thread.nextNicknameCheck = 0;
  env.sidebar.refreshContext();
  assert.equal(env.loads[1].nickname, 'momo');
  assert.equal(env.loads[1].channel, 'wec');
  const web = reservation({source:'web',nicknameMatched:true});
  env.loads[1].resolve({ok:true,reservations:[web,{...web,id:'past',status:'visited'}]});
  await flush();
  assert.match(env.body().textContent, /닉네임 연결/);
  assert.match(env.panel().textContent, /방문 1/);
  assert.equal(env.sidebar.toolbarState().count,1);
});
