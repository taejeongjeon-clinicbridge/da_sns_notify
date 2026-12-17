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
  const messages = {};
  global.MBX = {
    ...require('../lib/sidebarstate.js'),
    ...require('../lib/resvform.js'),
    ...require('../lib/kst.js'),
    ...require('../content/selectors.js'),
    ...require('../content/inject.js'),
    util: {
      host: () => host,
      onMessage: (type, callback) => { messages[type] = callback; },
      send(type, payload) {
        switch (type) {
          case 'GET_UI_PREFS': return Promise.resolve({ ok: true, sidebarOpen: true });
          case 'GET_SERVER_STATUS': return Promise.resolve({ ok: true, auth: 'in' });
          case 'RESV_LIST': return Promise.resolve({ ok: true, reservations: [] });
          case 'RESV_PARSE': return new Promise(resolve => { requests.push({ payload, resolve }); });
          default: return Promise.resolve({ ok: true });
        }
      }
    }
  };
  global.MBX.sel.blockedScreen = () => false;
  global.MBX.sel.dialogOpen = () => route.dialog;
  for (const file of ['sidebar-views.js', 'sidebar-form.js', 'sidebar.js']) {
    const path = '../content/' + file;
    delete require.cache[require.resolve(path)];
    require(path);
  }

  const sidebar = global.MBX.sidebar;
  sidebar.refreshContext();
  await flush();

  function press(text) {
    const button = host.querySelectorAll('button').find(el => el.textContent === text);
    assert.ok(button, 'missing button ' + text);
    button.click();
  }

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

  function paste(text) {
    press('글 붙여 넣어 등록');
    write('pasteText', text);
  }

  return {
    sidebar, route, host, requests, messages, press, field, write, paste,
    thread: () => sidebar.currentContext().thread,
    body: () => host.querySelector('.mbx-resv-body')
  };
}

test('pasting only updates the draft; explicit reading validates text and shows failures with the original', async () => {
  const env = await setup('instagram_direct');
  env.paste('  ');
  assert.match(env.body().textContent, /지금 열린 대화.*인스타그램/);
  assert.equal(env.requests.length, 0);
  env.press('AI로 읽기');
  assert.match(env.host.textContent, /읽을 글을 붙여 넣으세요/);
  env.write('pasteText', '가'.repeat(20001));
  env.press('AI로 읽기');
  assert.match(env.host.textContent, /20,000자까지 읽습니다/);
  assert.equal(env.requests.length, 0);

  const text = ' 앞뒤 공백과\n원문을 유지 ';
  env.write('pasteText', text);
  env.press('AI로 읽기');
  assert.equal(env.requests.length, 1);
  assert.deepEqual(env.requests[0].payload, { text, source: 'inbox_paste' });
  assert.match(env.body().textContent, /AI가 붙여 넣은 글을 읽는 중/);
  env.requests[0].resolve({ ok: false, status: 503 });
  await flush();
  assert.match(env.body().textContent, /서버에 연결하지 못했습니다/);
  assert.equal(env.field('rawText').value, text);

  env.press('다시 읽기');
  env.requests[1].resolve({ ok: false, status: 429, retryAfterSec: 7 });
  await flush();
  assert.match(env.body().textContent, /7초 뒤/);
  assert.equal(env.requests.length, 2);
  assert.equal(env.field('rawText').value, text);
  assert.equal(env.thread().form.channel, 'instagram_direct');
});

test('a parse stays with its original thread across navigation and a Meta dialog', async () => {
  const env = await setup();
  env.paste('대화 A 원문');
  env.press('AI로 읽기');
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
  env.press('AI로 읽기');
  const first = env.thread().form.id;
  env.press('취소');
  env.paste('새 원문');
  env.press('AI로 읽기');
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
  env.press('AI로 읽기');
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
  env.write('confirmedAtInput', '2026-12-22T14:30');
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
  assert.equal(env.field('confirmedAtInput').value, '2026-12-22T14:30');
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
