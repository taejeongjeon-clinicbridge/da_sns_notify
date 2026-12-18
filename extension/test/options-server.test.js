// 설정 화면의 로그인 카드 조작기(options/server.js). 가짜 요소로 확인한다.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../options/helpers.js');
const { createServerCard, createPriceCard } = require('../options/server.js');

const KEYS = ['expired', 'sub', 'boxIn', 'av', 'email', 'role', 'logout', 'boxOut', 'password', 'login', 'loginText', 'logoutExpired', 'result'];
const IN = { auth: 'in', email: 'a@clinicbridge.co.kr', role: 'counselor' };
const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도하세요.';
const FORBIDDEN_TEXT = '로그인 요청이 거절됐습니다. 확장 프로그램 설정을 확인하세요.';

test('server disclosure names automatic lookup identifiers and explicit AI reading actions', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'options', 'options.html'), 'utf8');
  const disclosure = html.match(/<section class="card" id="card-sends"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(disclosure, /사이드바가 열려 있으면.*계정과 대화 번호를 보냅니다/);
  assert.match(disclosure, /붙여 넣고 \[AI로 읽기\]를 누른 글/);
  assert.match(disclosure, /원문을 고친 뒤 \[다시 읽기\]를 누른 글/);
  assert.ok(disclosure.includes('<b>인입</b>: 계정, 채널, 목록에 보이는 이름(전화번호면 가리지 않은 번호), 감지 시각, 건수'));
});

// _writes: textContent 에 값을 넣은 횟수. 실제 화면에서는 같은 글을 넣어도 글 노드가 새로 생긴다.
const fe = () => ({
  hidden: false, disabled: false, className: '', _h: {}, _text: '', _writes: 0,
  get textContent() { return this._text; },
  set textContent(v) { this._text = v; this._writes++; },
  addEventListener(t, f) { this._h[t] = f; },
  click() { return this._h.click ? this._h.click() : undefined; }
});

function mk(send) {
  const els = {};
  KEYS.forEach((k) => { els[k] = fe(); });
  els.password.value = 'test-password';
  const changed = { n: 0 };
  const card = createServerCard({ els, send, H, onChanged: () => { changed.n++; } });
  return { els, changed, card };
}

const writes = (els) => KEYS.reduce((n, k) => n + els[k]._writes, 0);

function gate() {
  let open, fail;
  const promise = new Promise((res, rej) => { open = res; fail = rej; });
  return { promise, open, fail };
}

const tick = () => new Promise((r) => setImmediate(r));
const never = () => { throw new Error('send must not be called'); };

test('signed out: shows the login row only, with an enabled button and no result text', () => {
  const { els, card, changed } = mk(never);
  card.render({ auth: 'out' });
  assert.equal(els.boxIn.hidden, true);
  assert.equal(els.boxOut.hidden, false);
  assert.equal(els.expired.hidden, true);
  assert.equal(els.loginText.textContent, '로그인');
  assert.equal(els.login.disabled, false);
  assert.ok(els.sub.textContent.startsWith('웹과 같은 비밀번호로'));
  assert.equal(els.result.textContent, '');
  assert.equal(els.result.className, 'result');
  assert.equal(changed.n, 0);
});

test('signed in: shows the account row with email, role, avatar and an enabled logout button', () => {
  const { els, card } = mk(never);
  card.render(IN);
  assert.equal(els.boxIn.hidden, false);
  assert.equal(els.boxOut.hidden, true);
  assert.equal(els.expired.hidden, true);
  assert.equal(els.email.textContent, 'a@clinicbridge.co.kr');
  assert.equal(els.role.textContent, '상담사 · 예약 등록·수정·상태 변경·매출 입력');
  assert.equal(els.av.textContent, 'A');
  assert.equal(els.logout.textContent, '로그아웃');
  assert.equal(els.logout.disabled, false);
  assert.equal(els.sub.textContent, '로그인한 동안 인입 기록과 예약 등록을 씁니다.');
  // 같은 상태가 다시 와도 글을 다시 넣지 않는다(골라 둔 글이 풀리지 않고 스크린리더가 다시 읽지 않는다).
  const before = writes(els);
  card.render(Object.assign({}, IN));
  card.render(Object.assign({}, IN));
  assert.equal(writes(els), before);
  // 로그아웃되면 앞 사람의 이메일·역할이 요소에 남지 않는다.
  card.render({ auth: 'out' });
  assert.equal(els.email.textContent, '');
  assert.equal(els.role.textContent, '');
});

test('expired asks to log in again; no status yet or a null status disables login', () => {
  const { els, card } = mk(never);
  const unavailable = () => {
    assert.equal(els.login.disabled, true);
    assert.ok(els.sub.textContent.startsWith('로그인 기능을 불러오지 못했습니다.'));
  };
  unavailable(); // 만든 직후. render 를 부르기 전이다
  card.render({ auth: 'expired', email: 'a@x' });
  assert.equal(els.expired.hidden, false);
  assert.equal(els.loginText.textContent, '다시 로그인');
  assert.equal(els.boxOut.hidden, false);
  assert.equal(els.login.disabled, false);
  card.render(null);
  unavailable();
  assert.equal(els.expired.hidden, true);
});

test('login click: sends AUTH_LOGIN once while busy, then reports the change', async () => {
  const g = gate();
  const sent = [];
  const { els, card, changed } = mk((m) => { sent.push(m); return g.promise; });
  card.render({ auth: 'out' });
  els.login.click();
  assert.equal(els.loginText.textContent, '로그인 중…');
  assert.equal(els.login.disabled, true);
  assert.deepEqual(sent, [{ type: 'AUTH_LOGIN', password: 'test-password' }]);
  assert.equal(els.password.value, '');
  els.login.click();
  els.logout.click(); // 로그인하는 동안에는 로그아웃도 보내지 않는다
  assert.equal(sent.length, 1);
  assert.equal(changed.n, 0);
  g.open({ ok: true, email: 'a@clinicbridge.co.kr', role: 'counselor' });
  await tick();
  assert.equal(changed.n, 1);
  assert.equal(els.login.disabled, false);
  assert.equal(els.result.textContent, '');
  assert.equal(els.result.className, 'result');
});

test('login failure: shows the text for the code and lets the user press again', async () => {
  const a = mk(async () => ({ ok: false, code: 'FORBIDDEN' }));
  a.card.render({ auth: 'out' });
  a.els.login.click();
  await tick();
  assert.equal(a.els.result.textContent, FORBIDDEN_TEXT);
  assert.equal(a.els.result.className, 'result error');
  assert.equal(a.els.loginText.textContent, '로그인');
  assert.equal(a.changed.n, 1);

  const b = mk(async () => ({ ok: false, code: 'LOGIN_FAILED' }));
  b.card.render({ auth: 'out' });
  b.els.login.click();
  await tick();
  assert.ok(b.els.result.textContent.startsWith('로그인을 끝내지 못했습니다.'));

  const g = gate();
  const c = mk(() => g.promise);
  c.card.render({ auth: 'out' });
  c.els.login.click();
  g.fail(new Error('no receiver'));
  await tick();
  assert.equal(c.els.result.textContent, '로그인하지 못했습니다. 다시 시도하세요.');
  assert.equal(c.els.result.className, 'result error');
  assert.equal(c.els.login.disabled, false);
  assert.equal(c.changed.n, 1);
  // 다시 누르면 앞의 실패 글을 바로 지운다.
  c.els.login.click();
  assert.equal(c.els.result.textContent, '');
  assert.equal(c.els.result.className, 'result');
  await tick();

  // PERMISSION_OFF 글은 권한이 켜진 상태가 오면 지운다. 누르기 전에 받아 둔 permission: true 는 낡은 값이라 글을 지우지 않는다.
  const d = mk(async () => ({ ok: false, code: 'PERMISSION_OFF' }));
  const permissionText = H.loginErrorText('PERMISSION_OFF');
  d.card.render({ auth: 'out', permission: true });
  d.els.login.click();
  await tick();
  assert.equal(d.els.result.textContent, permissionText);
  assert.equal(d.els.result.className, 'result error');
  d.card.render({ auth: 'out', permission: false });
  assert.equal(d.els.result.textContent, permissionText);
  d.card.render(null);
  d.card.render({ auth: 'out' }); // permission 을 모르면 남긴다
  assert.equal(d.els.result.textContent, permissionText);
  d.card.render({ auth: 'out', permission: true });
  assert.equal(d.els.result.textContent, '');
  assert.equal(d.els.result.className, 'result');

  // 다른 code 의 글은 권한과 상관없이 남는다.
  b.card.render({ auth: 'out', permission: true });
  assert.equal(b.els.result.textContent, H.loginErrorText('LOGIN_FAILED'));
  assert.equal(b.els.result.className, 'result error');
});

test('logout click: sends AUTH_LOGOUT once while busy, then reports the change', async () => {
  const g = gate();
  const sent = [];
  const { els, card, changed } = mk((m) => { sent.push(m); return g.promise; });
  card.render(IN);
  els.logout.click();
  assert.equal(els.logout.textContent, '로그아웃하는 중…');
  assert.equal(els.logout.disabled, true);
  els.logout.click();
  els.login.click();
  assert.deepEqual(sent, [{ type: 'AUTH_LOGOUT' }]);
  g.open({ ok: true });
  await tick();
  assert.equal(changed.n, 1);
  assert.equal(els.logout.disabled, false);
  assert.equal(els.result.textContent, '');
  assert.equal(els.result.className, 'result');
});

test('logout failure: the text survives status refreshes until the account is really signed out', async () => {
  const a = mk(async () => ({ ok: false, code: 'REJECTED' }));
  const failed = (els) => {
    assert.equal(els.result.textContent, LOGOUT_FAILED);
    assert.equal(els.result.className, 'result error');
  };
  a.card.render(IN);
  a.els.logout.click();
  await tick();
  failed(a.els);
  assert.equal(a.els.logout.disabled, false);
  assert.equal(a.changed.n, 1);
  a.card.render(IN);
  failed(a.els);
  a.card.render(IN);
  failed(a.els);
  a.card.render(null);
  failed(a.els);
  a.card.render({ auth: 'out' });
  assert.equal(a.els.result.textContent, '');
  assert.equal(a.els.result.className, 'result');

  const b = mk(() => Promise.reject(new Error('no receiver')));
  b.card.render(IN);
  b.els.logout.click();
  await tick();
  failed(b.els);
  assert.equal(b.els.logout.disabled, false);
  assert.equal(b.changed.n, 1);
  const before = writes(b.els);
  b.card.render(IN);
  failed(b.els);
  assert.equal(writes(b.els), before);
  b.card.render({ auth: 'expired' }); // 이미 로그인이 풀렸으므로 로그아웃 실패 글이 맞지 않는다
  assert.equal(b.els.result.textContent, '');
  assert.equal(b.els.result.className, 'result');

  // 만료된 상태에서 누른 로그아웃의 실패 글은 만료인 동안 남고, 로그아웃되면 지워진다
  const d = mk(async () => ({ ok: false, code: 'INTERNAL' }));
  d.card.render(IN);
  assert.equal(d.els.logoutExpired.hidden, true);
  d.card.render({ auth: 'expired', email: 'a@x' });
  assert.equal(d.els.logoutExpired.hidden, false);
  d.els.logoutExpired.click();
  assert.equal(d.els.logoutExpired.disabled, true);
  await tick();
  d.card.render({ auth: 'expired', email: 'a@x' });
  failed(d.els);
  d.card.render({ auth: 'out' });
  assert.equal(d.els.result.textContent, '');
  assert.equal(d.els.logoutExpired.hidden, true);

  // 응답보다 먼저 로그아웃된 상태가 왔으면 실패 글을 아예 보이지 않는다.
  const g = gate();
  const c = mk(() => g.promise);
  c.card.render(IN);
  c.els.logout.click();
  c.card.render({ auth: 'out' });
  g.fail(new Error('worker stopped'));
  await tick();
  assert.equal(c.changed.n, 1);
  assert.equal(c.els.result.textContent, '');
  assert.equal(c.els.result.className, 'result');
});

test('refreshes do not end a pending login or hide its failure; onChanged errors are swallowed; no network or token words', async () => {
  const g = gate();
  const { els, card } = mk(() => g.promise);
  card.render({ auth: 'out' });
  els.login.click();
  card.render({ auth: 'out' });
  assert.equal(els.login.disabled, true);
  assert.equal(els.loginText.textContent, '로그인 중…');
  g.open({ ok: false, code: 'FORBIDDEN' });
  await tick();
  card.render({ auth: 'out' });
  assert.equal(els.result.textContent, FORBIDDEN_TEXT);
  assert.equal(els.result.className, 'result error');
  card.render(IN);
  assert.equal(els.result.textContent, '');
  assert.equal(els.result.className, 'result');

  // 만료된 뒤 다시 로그인하다 실패한 글도 새로고침에 남는다.
  const x = mk(async () => ({ ok: false, code: 'FORBIDDEN' }));
  x.card.render({ auth: 'expired' });
  x.els.login.click();
  await tick();
  x.card.render({ auth: 'expired' });
  assert.equal(x.els.result.textContent, FORBIDDEN_TEXT);
  assert.equal(x.els.result.className, 'result error');

  const unhandled = [];
  const onUnhandled = (e) => { unhandled.push(e); };
  process.on('unhandledRejection', onUnhandled);
  try {
    for (const onChanged of [() => { throw new Error('boom'); }, () => Promise.reject(new Error('boom'))]) {
      const e2 = {};
      KEYS.forEach((k) => { e2[k] = fe(); });
      const c2 = createServerCard({ els: e2, send: async () => ({ ok: true }), H, onChanged });
      c2.render({ auth: 'out' });
      e2.login.click();
      await tick();
      await tick();
      assert.equal(e2.login.disabled, false);
    }
    assert.deepEqual(unhandled, []);
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }

  const src = fs.readFileSync(path.join(__dirname, '..', 'options', 'server.js'), 'utf8');
  ['fetch(', 'chrome.', 'document.', 'idToken', 'refreshToken'].forEach((w) => {
    assert.ok(!src.includes(w), w);
  });
});

function priceCard(send, onChanged = () => {}) {
  const els = Object.fromEntries(['label', 'row', 'status', 'refresh', 'result'].map((key) => [key, fe()]));
  const card = createPriceCard({ els, send, fmtTime: (at) => String(at), onChanged });
  return { els, card };
}

const PRICE_STATUS = { ...IN, permission: true, priceCount: 2, priceFetchedAt: 100 };

test('price status uses only the initial server status and recognizes a fetched empty list', () => {
  const { els, card } = priceCard(never);
  assert.equal(els.row.hidden, true);
  card.render({ ...PRICE_STATUS, priceCount: 0, priceFetchedAt: 0 }, 200);
  assert.equal(els.status.textContent, '아직 가격표를 받지 않았습니다.');
  card.render({ ...PRICE_STATUS, priceCount: 0 }, 200);
  assert.equal(els.status.textContent, '시술 0개 · 마지막으로 받은 시각 100');
  assert.equal(els.row.hidden, false);
  assert.equal(els.refresh.disabled, false);
  assert.equal(els.refresh.textContent, '지금 다시 받기');
  card.render({ ...PRICE_STATUS, permission: false }, 200);
  assert.equal(els.refresh.disabled, true);
  card.render({ ...PRICE_STATUS, lastFailCode: 'SERVER_DOWN' }, 200);
  assert.equal(els.refresh.disabled, true);
  card.render({ auth: 'out' }, 200);
  assert.equal(els.row.hidden, true);
  assert.equal(els.status.textContent, '');
});

test('forced refresh keeps the old time on failure and applies the next server status after success', async () => {
  const g = gate();
  const sent = [];
  const { els, card } = priceCard(
    (msg) => { sent.push(msg); return sent.length === 1 ? g.promise : Promise.resolve({ ok: true, items: [], fetchedAt: 150 }); },
    () => {
      if (sent.length === 2) card.render({ ...PRICE_STATUS, priceCount: 0, priceFetchedAt: 150 }, 200);
    }
  );
  card.render(PRICE_STATUS, 200);
  const pending = els.refresh.click();
  assert.equal(els.refresh.disabled, true);
  assert.equal(els.refresh.textContent, '받는 중…');
  card.render(PRICE_STATUS, 200);
  els.refresh.click();
  assert.deepEqual(sent, [{ type: 'PRICE_LIST', force: true }]);
  g.open({ ok: false, code: 'FORBIDDEN' });
  await pending;
  assert.equal(els.status.textContent, '시술 2개 · 마지막으로 받은 시각 100');
  assert.match(els.result.textContent, /권한/);
  assert.equal(els.refresh.disabled, false);
  await els.refresh.click();
  assert.equal(els.status.textContent, '시술 0개 · 마지막으로 받은 시각 150');
  assert.equal(els.result.textContent, '');
});

test('a price error arriving after logout cannot put the old price state back', async () => {
  const g = gate();
  const { els, card } = priceCard(() => g.promise);
  card.render(PRICE_STATUS, 200);
  const pending = els.refresh.click();
  card.render({ auth: 'out' }, 201);
  g.open({ ok: false, code: 'LOGIN_REQUIRED' });
  await pending;
  assert.equal(els.label.hidden, true);
  assert.equal(els.result.textContent, '');
  assert.equal(els.refresh.disabled, true);
});
