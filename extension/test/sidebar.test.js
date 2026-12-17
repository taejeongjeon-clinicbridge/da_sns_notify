const test = require('node:test');
const assert = require('node:assert/strict');
const { install, dispatch, FakeEvent } = require('./fakedom.js');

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
  let respondPrefs;
  let respondAuth;
  global.MBX = Object.assign({}, require('../lib/sidebarstate.js'), require('../content/selectors.js'), require('../content/inject.js'));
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
        return Promise.resolve({ ok: true, auth: options.auth || 'in' });
      }
      if (type === 'RESV_LIST') return new Promise(resolve => { loads.push({ ...payload, resolve }); });
      return Promise.resolve({ ok: false });
    }
  };
  delete require.cache[require.resolve('../content/sidebar.js')];
  require('../content/sidebar.js');
  const sidebar = global.MBX.sidebar;
  sidebar.refreshContext();
  return {
    sidebar, route, shadow, sends, handlers, loads,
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
  assert.match(env.body().textContent, /1건/);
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
