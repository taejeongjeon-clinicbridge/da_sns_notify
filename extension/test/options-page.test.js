// 설정 화면의 "로그인·기록" 메뉴, 서버 칩, 시작하기 6단계·다섯 곳(구조 문서 2.5).
// 파일의 글자를 읽는 정적 시험이고, 배선(시험 8)만 가짜 DOM에서 실제 options.html 과 스크립트를 돌려 본다.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { install } = require('./fakedom.js');
const H = require('../options/helpers.js');

const read = (name) => fs.readFileSync(path.join(__dirname, '../options', name), 'utf8');
const html = read('options.html');
const js = read('options.js');
const css = read('options.css');

const count = (s, sub) => s.split(sub).length - 1;
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);
const at = (sub) => {
  const i = html.indexOf(sub);
  assert.ok(i >= 0, 'missing in options.html: ' + sub);
  return i;
};
// id 를 가진 요소의 여는 태그 전체('<' 부터 '>' 까지). class 가 id 앞에 있어도 본다.
const tagOf = (id) => {
  const i = at('id="' + id + '"');
  return html.slice(html.lastIndexOf('<', i), html.indexOf('>', i) + 1);
};
const isHidden = (id) => / hidden[ >]/.test(tagOf(id));
// 제목의 id 로 찾은 카드 하나의 HTML(제목부터 카드의 끝까지)
const cardOf = (headingId) => html.slice(at('id="' + headingId + '"'), html.indexOf('</section>', at('id="' + headingId + '"')));

// fakedom.js 에는 dataset 이 없다. data-* 속성을 읽고 쓰는 것만 흉내 낸다.
function addDataset(proto) {
  if ('dataset' in proto) return;
  const attr = (k) => 'data-' + String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  Object.defineProperty(proto, 'dataset', {
    get() {
      const el = this;
      return new Proxy({}, {
        get: (_, k) => { const v = el.getAttribute(attr(k)); return v === null ? undefined : v; },
        set: (_, k, v) => { el.setAttribute(attr(k), v); return true; },
        deleteProperty: (_, k) => { el.removeAttribute(attr(k)); return true; }
      });
    }
  });
}

// options.html 의 <body> 를 그대로 읽어 가짜 요소로 만든다.
function buildBody(doc) {
  const src = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('<script'));
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9]+)((?:\s+[a-zA-Z-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  const stack = [doc.body];
  for (const [, close, tag, attrs, selfClose, text] of src.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (text) { if (text.trim()) top.appendChild(doc.createTextNode(text)); continue; }
    if (!tag) continue; // 주석
    if (close) { stack.pop(); continue; }
    const el = doc.createElement(tag);
    for (const [, k, v] of attrs.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) el.setAttribute(k, v === undefined ? '' : v);
    top.appendChild(el);
    if (!selfClose && !/^(input|br|img|hr)$/i.test(tag)) stack.push(el);
  }
}

// 실제 options.html 과 그 스크립트를 가짜 chrome 과 함께 돌린다. 응답은 reply 를 바꿔 정한다(Error 면 reject).
async function openPage({ status, server, access = true }) {
  let soon = null; // refreshSoon 이 건 타이머
  const g = {
    console: { debug() {} }, URL, Blob, navigator: {}, location: { hash: '#server' }, history: { pushState() {}, replaceState() {} },
    setTimeout: (f, ms) => { if (ms === 250) soon = f; return 1; }, clearTimeout() {}, setInterval() {}
  };
  g.self = g;
  const { doc } = install(g);
  doc.defaultView.scrollTo = () => {};
  addDataset(Object.getPrototypeOf(doc.body));
  buildBody(doc);
  const byId = {};
  doc.querySelectorAll('[id]').forEach((el) => { byId[el.id] = el; });
  doc.getElementById = (id) => byId[id] || null;

  const reply = { GET_STATUS: status, GET_SERVER_STATUS: server };
  const sent = [];      // 보낸 메시지 종류
  const requested = []; // [권한 허용]이 요청한 주소
  const listeners = [];
  g.chrome = {
    runtime: {
      id: 'x', getManifest: () => ({ version: '0' }),
      sendMessage: (m) => { sent.push(m.type); const r = reply[m.type]; return r instanceof Error ? Promise.reject(r) : Promise.resolve(r); }
    },
    storage: {
      local: { get: async () => ({}), set: async () => {} }, session: { get: async () => ({}), remove: async () => {} },
      onChanged: { addListener: (f) => listeners.push(f) }
    },
    permissions: { contains: async () => access, request: async (q) => { requested.push([...q.origins]); return true; } }
  };
  vm.createContext(g);
  all(html, /<script src="([^"]*)">/g).forEach((src) => vm.runInContext(read(src), g, { filename: src }));

  const settle = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  };
  await settle();
  return {
    doc, byId, reply, sent, requested, settle,
    text: (id) => byId[id].textContent,
    chip: (id) => byId[id].querySelector('.v').textContent,
    // 저장소의 변경 알림. 다시 읽기를 걸었으면 true
    change: (key) => { soon = null; listeners.forEach((f) => f({ [key]: {} }, 'local')); return soon !== null; },
    // 걸려 있는 다시 읽기를 지금 돌린다
    refresh: async () => { const f = soon; soon = null; assert.ok(f, 'no refresh is scheduled'); f(); await settle(); }
  };
}

test('options page: every new id is there exactly once', () => {
  [
    'chip-server', 'nav-server-badge', 'sec-server', 'h-server', 'card-login', 'h-login', 'login-expired', 'login-sub',
    'acct-in', 'acct-av', 'acct-email', 'acct-role', 'btn-logout', 'btn-logout-expired', 'acct-out', 'btn-login', 'btn-login-text', 'login-result',
    'step-login', 'st-login',
    'st-server-send', 'st-inbound-queue', 'card-inbound', 'h-inbound', 'inbound-down', 'card-sends', 'h-sends', 'sends-host'
  ].forEach((id) => assert.equal(count(html, 'id="' + id + '"'), 1, id));
});

test('options page: the menu and the panels follow the order of SECTIONS', () => {
  assert.deepEqual(all(html, /data-nav="([^"]*)"/g), H.SECTIONS);
  assert.deepEqual(all(html, /data-section="([^"]*)"/g), H.SECTIONS);
  H.SECTIONS.forEach((s) => {
    at('id="sec-' + s + '"');
    at('id="h-' + s + '"');
  });
});

test('options page: the new panel sits between quick messages and help, and its card stays hidden until the first status reply', () => {
  assert.ok(at('id="sec-quick"') < at('id="sec-server"'));
  assert.ok(at('id="sec-server"') < at('id="sec-help"'));
  assert.ok(isHidden('sec-server'));
  at('<span>로그인·기록</span>');
  at('<h1 id="h-server" tabindex="-1">로그인·기록</h1>');
  assert.ok(at('id="sec-server"') < at('id="card-login"') && at('id="card-login"') < at('id="sec-help"'));
  assert.ok(isHidden('card-login'));
  assert.equal(count(js, "$('card-login').hidden = false"), 1);
});

test('options page: the server chip comes after the translate chip and opens the new menu', () => {
  assert.ok(at('id="chip-translate"') < at('id="chip-server"'));
  assert.ok(at('id="chip-server"') < at('</header>'));
  assert.ok(tagOf('chip-server').includes('data-go="server"'));
  const chip = html.slice(at('id="chip-server"'), html.indexOf('</button>', at('id="chip-server"')));
  assert.ok(chip.includes('<span class="k">서버</span>'));
});

test('options page: getting started has six steps and the last one is the Google login', () => {
  assert.deepEqual(all(html, /<li class="step" id="([^"]*)"/g), ['step-permissions', 'step-webhook', 'step-account', 'step-deepl', 'step-slackTest', 'step-login']);
  const step = html.slice(at('id="step-login"'), html.indexOf('</li>', at('id="step-login"')));
  assert.ok(step.includes('<b>Google 로그인</b>'));
  assert.ok(step.includes('data-go="server">로그인하기</button>'));
  at('0 / 6 완료');
  assert.equal(count(html, '0 / 5 완료'), 0);
  at('위에서부터 차례로 끝내면 알림, 번역, 인입 기록, 예약 등록이 모두 동작합니다.');
});

test('options page: site access names and asks for five places', () => {
  assert.equal(count(html, '네 곳'), 0);
  assert.equal(count(js, '네 곳'), 0);
  assert.equal(count(html, '다섯 곳'), 2);
  assert.ok(js.includes('다섯 곳이 모두 허용되어 있습니다.'));
  assert.equal(count(js, 'MBX.HOST_ORIGINS'), 0);
  assert.equal(count(js, 'MBX.siteOrigins()'), 4);
});

test('options page: scripts load in dependency order', () => {
  assert.deepEqual(all(html, /<script src="([^"]*)">/g), [
    '../lib/constants.js', '../lib/settings.js', '../lib/quickreplies.js', '../lib/slack.js', '../lib/serverconfig.js',
    '../lib/status.js', 'helpers.js', 'server.js', 'options.js'
  ]);
});

test('options page: login data comes only from the status reply and the card is wired to it', async () => {
  [['options.js', js], ['helpers.js', read('helpers.js')], ['server.js', read('server.js')]].forEach(([name, src]) => {
    ['fetch(', 'XMLHttpRequest', 'idToken', 'refreshToken', 'launchWebAuthFlow'].forEach((word) => {
      assert.ok(!src.includes(word), name + ' must not contain ' + word);
    });
  });
  assert.doesNotMatch(js, /storage\.local\.get\([^)]*auth/);
  assert.ok(!js.includes('changes.auth.newValue'));
  [
    "'GET_SERVER_STATUS'", 'H.withServer(', 'MBX.serverStatus(', 'H.loginRowText(', 'H.loginStepText(', 'createServerCard(',
    'await chrome.permissions.contains(', 'MBX.SERVER_ORIGIN_PATTERN, allowed)',
    "focused.closest('[hidden]')", 'loginFocusBack = true; refreshSoon();',
    'expired:', 'sub:', 'boxIn:', 'av:', 'email:', 'role:', 'logout:', 'boxOut:', 'login:', 'loginText:', 'logoutExpired:', 'result:'
  ].forEach((part) => assert.ok(js.includes(part), 'missing in options.js: ' + part));
  assert.ok(!js.includes('MBX.startSteps(st).filter('));

  // ---- 배선: 실제 화면을 돌려 본다 ----
  const SERVER = 'https://inbound.invalid/*';
  const permissions = {
    'https://business.facebook.com/*': true, 'https://hooks.slack.com/*': true, 'https://api.deepl.com/*': true, 'https://api-free.deepl.com/*': true
  };
  const status = { assetId: '1', permissions, slackEnabled: true, webhookSet: true, slackTestOkAt: 1, deepl: { hasKey: true }, detect: {} };
  const IN = { ok: true, auth: 'in', email: 'a@b', role: 'admin', permission: true };
  const OUT = { ok: true, auth: 'out', permission: true };

  // 로그인됨
  let p = await openPage({ status, server: IN });
  assert.equal(p.chip('chip-server'), '로그인됨');
  assert.equal(p.byId['nav-server-badge'].hidden, true);
  assert.equal(p.text('st-login'), 'a@b');
  assert.equal(p.text('acct-email'), 'a@b');
  assert.equal(p.byId['acct-in'].hidden, false);
  assert.equal(p.byId['card-login'].hidden, false);
  assert.equal(p.byId['setup-done'].hidden, false);
  assert.equal(p.byId['step-login'].querySelector('.desc').textContent, 'a@b · 관리자');

  // 변경 알림을 받으면 다시 읽는다 → 로그인 안 됨
  p.reply.GET_SERVER_STATUS = OUT;
  ['auth', 'inboundState'].forEach((key) => assert.ok(p.change(key), key));
  await p.refresh();
  assert.equal(p.chip('chip-server'), '로그인 필요');
  assert.equal(p.byId['nav-server-badge'].hidden, false);
  assert.equal(p.text('prog-text'), '5 / 6 완료');

  // 누른 버튼이 꺼져 focus 가 body 로 떨어졌을 때. from 에 focus 가 있던 채로 누르고, 끝난 뒤 focus 가 간 곳을 돌려준다.
  const press = async (button, type, reply, server, from = p.doc.body) => {
    p.reply[type] = reply;
    p.reply.GET_SERVER_STATUS = server;
    p.doc.activeElement = from;
    const before = p.sent.length;
    p.byId[button].click();
    await p.settle();
    assert.equal(p.sent[before], type);
    await p.refresh();
    return p.doc.activeElement.id;
  };
  // 실패하면 다시 누를 버튼으로, 성공하면 제목으로 간다
  assert.equal(await press('btn-login', 'AUTH_LOGIN', { ok: false, code: 'FORBIDDEN' }, OUT), 'btn-login');
  assert.equal(p.text('login-result'), '회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.');
  assert.equal(await press('btn-login', 'AUTH_LOGIN', { ok: true }, IN), 'h-server');
  assert.equal(await press('btn-logout', 'AUTH_LOGOUT', { ok: false }, IN), 'btn-logout');
  assert.equal(await press('btn-logout', 'AUTH_LOGOUT', { ok: true }, OUT), 'h-server');
  // 답이 아주 빠르면 브라우저가 focus 를 떼기 전이라, 누른 버튼이 숨겨진 채 focus 를 쥐고 있다
  assert.equal(await press('btn-login', 'AUTH_LOGIN', { ok: true }, IN, p.byId['btn-login']), 'h-server');
  assert.equal(await press('btn-logout', 'AUTH_LOGOUT', { ok: true }, OUT, p.byId['btn-logout']), 'h-server');
  assert.equal(await press('btn-logout', 'AUTH_LOGOUT', { ok: true }, OUT, null), 'h-server');
  // 한 번만 돌려준다
  p.doc.activeElement = p.doc.body;
  p.change('auth');
  await p.refresh();
  assert.equal(p.doc.activeElement, p.doc.body);
  // 사용자가 옮긴 focus 는 빼앗지 않는다
  assert.equal(await press('btn-login', 'AUTH_LOGIN', { ok: true }, IN, p.byId['chip-slack']), 'chip-slack');

  // 만료됨: 안내가 보이고, 다시 로그인하지 않고도 로그아웃할 수 있다
  p = await openPage({ status, server: Object.assign({}, IN, { auth: 'expired' }) });
  assert.equal(p.byId['login-expired'].hidden, false);
  assert.equal(p.byId['btn-logout-expired'].hidden, false);
  assert.equal(await press('btn-logout-expired', 'AUTH_LOGOUT', { ok: true }, OUT, p.byId['btn-logout-expired']), 'h-server');
  assert.equal(p.byId['btn-logout-expired'].hidden, true);

  // 로그인했는데 서버 주소의 사이트 액세스만 꺼짐: 고칠 곳인 시작하기에만 점이 붙는다
  p = await openPage({ status, server: Object.assign({}, IN, { permission: false }) });
  assert.equal(p.chip('chip-server'), '권한 필요');
  assert.equal(p.byId['chip-server'].getAttribute('data-go'), 'start');
  assert.equal(p.byId['nav-server-badge'].hidden, true);
  assert.equal(p.byId['nav-start-badge'].hidden, false);

  // 서버 상태를 읽지 못했고 서버 주소의 사이트 액세스가 꺼짐
  for (const server of [{ ok: false, code: 'INTERNAL' }, new Error('x'), undefined]) {
    p = await openPage({ status, server, access: false });
    assert.equal(p.chip('chip-server'), '확인 불가');
    assert.equal(p.chip('chip-slack'), '테스트 필요');
    assert.equal(p.text('st-login'), '확인 불가');
    assert.equal(p.byId['step-login'].querySelector('.desc').textContent, '로그인 상태를 확인하지 못했습니다.');
    assert.equal(p.text('prog-text'), '4 / 6 완료');
    p.byId['btn-grant'].click();
    assert.deepEqual(p.requested, [[SERVER]]);
  }

  // GET_STATUS 가 실패해도 카드는 보이고 칩은 그대로다
  for (const failed of [new Error('x'), { ok: false }]) {
    p = await openPage({ status: failed, server: IN });
    assert.equal(p.byId['card-login'].hidden, false);
    assert.equal(p.chip('chip-slack'), '확인 중');
  }
});

test('options page: expired notice, login row, first visibility and styles', () => {
  at('<b>로그인이 만료됐습니다.</b> 다시 로그인할 때까지 인입 전송과 예약 등록이 멈춥니다. Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다.');
  assert.ok(at('id="st-error"') < at('<dt>로그인</dt><dd id="st-login">'));
  assert.ok(isHidden('login-expired'));
  assert.ok(isHidden('acct-in'));
  assert.ok(!isHidden('acct-out'));
  assert.ok(tagOf('btn-login').includes('class="btn pri lg gbtn"'));
  ['.acct {', '.gbtn {', '.btn.lg {'].forEach((rule) => assert.ok(css.includes(rule), rule));
  // 좁은 창에서 메뉴 줄이 안에서만 가로로 밀린다. 둘 중 하나라도 빠지면 페이지 전체가 넓어진다.
  ['nav { min-width: 0; }', 'nav .badge { position: relative; }'].forEach((rule) => assert.ok(css.includes(rule), rule));
  // 키보드로 옮긴 메뉴가 다 보이게 한다. 가장 넓은 메뉴보다 커야 한다.
  assert.ok(css.includes('nav ul { scroll-padding-inline: 120px; }'));
});

test('options page: the inbound card draws every row of the model and shows the notice only while the server is down', async () => {
  const ids = all(html, /id="(ib-[^"]*)"/g);
  assert.deepEqual(ids, Object.keys(H.inboundCardModel({ server: null }, 0).rows).map((k) => 'ib-' + k));
  assert.deepEqual(
    [...cardOf('h-inbound').matchAll(/<dt>([^<]*)<\/dt><dd id="([^"]*)">-<\/dd>/g)].map((m) => m[1] + ' ' + m[2]),
    ['서버 연결 ib-conn', '보내지 못한 인입 ib-queue', '오늘 보낸 인입 ib-sent', '이 브라우저의 역할 ib-role', '감지 신호 ib-beat']
  );
  assert.ok(isHidden('inbound-down'));
  assert.ok(tagOf('inbound-down').includes('class="alert w"'));

  const status = { assetId: '1', permissions: {}, slackEnabled: true, webhookSet: true, slackTestOkAt: 1, deepl: {}, detect: {} };
  const server = {
    ok: true, auth: 'in', email: 'a@b', role: 'admin', permission: true, queued: 2, oldestQueuedAt: null, sentNamed: 3, sentUnnamed: 1,
    dropped: 0, rejected: 0, clockSkewMs: 0, lastOkAt: 0, lastBeatOkAt: 0, lastFailCode: 'SERVER_DOWN', channelsOpen: ['wec']
  };
  const p = await openPage({ status, server });
  const note = (id) => { const s = p.byId[id].querySelector('span small'); return s ? s.textContent : ''; };
  const WAITING = '72시간이 지나면 버립니다. 늦게 보내도 감지한 날짜로 들어갑니다.';
  assert.equal(p.byId['inbound-down'].hidden, false);
  assert.equal(p.byId['inbound-down'].parentElement.getAttribute('role'), 'status');
  assert.equal(p.text('ib-conn'), '연결 안 됨 · 마지막 성공 없음');
  assert.ok(p.byId['ib-conn'].querySelector('.tone-red.txt'));
  assert.equal(p.byId['ib-conn'].querySelector('small'), null);
  assert.equal(p.text('ib-queue'), '2건 보관 중' + WAITING);
  assert.equal(note('ib-queue'), WAITING);
  assert.equal(p.text('ib-sent'), '이름 있는 인입 3건 · 이름 미확인 1건같은 고객은 서버가 하루 1건으로 합칩니다.');
  assert.equal(p.text('ib-role'), '알림 담당이름 있는 인입, 이름 미확인 인입, 감지 신호를 모두 보냅니다.');
  assert.equal(p.text('ib-beat'), '아직 보낸 적 없음열린 채널: 왓츠앱');
  assert.equal(p.text('st-server-send'), '아직 보낸 적 없음 · 지금 연결 안 됨');
  assert.ok(p.byId['st-server-send'].querySelector('.tone-red.txt'));
  assert.equal(p.text('st-inbound-queue'), '2건 보관 중');
  assert.equal(p.text('sends-host'), 'inbound.invalid');

  const connectionText = p.byId['ib-conn'].querySelector('.tone-red.txt');
  assert.ok(p.change('inboundState'));
  await p.refresh();
  assert.equal(p.byId['ib-conn'].querySelector('.tone-red.txt'), connectionText);

  // 서버가 돌아와 모두 나갔다
  p.reply.GET_SERVER_STATUS = Object.assign({}, server, { queued: 0, lastFailCode: null });
  assert.ok(p.change('inboundState'));
  await p.refresh();
  assert.equal(p.byId['inbound-down'].hidden, true);
  assert.equal(p.text('ib-conn'), '정상 · 마지막 전송 없음');
  assert.equal(p.text('ib-queue'), '없음');
  assert.equal(note('ib-queue'), '');
});

test('options page: the inbound cards follow the login card and the current status has the two server rows', () => {
  const order = ['sec-server', 'card-login', 'card-inbound', 'card-sends', 'sec-help'].map((id) => at('id="' + id + '"'));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(cardOf('h-inbound').includes('<b>서버에 연결하지 못했습니다.</b> 인입은 보관했다가 연결되면 보냅니다. Slack 알림과 번역은 그대로 동작합니다.'));
  assert.ok(cardOf('h-inbound').includes('새 문의를 감지하면 서버에 기록합니다. 10초마다 다시 읽습니다.'));
  const now = cardOf('h-now');
  const rows = ['<dt>로그인</dt><dd id="st-login">', '<dt>마지막 서버 전송</dt><dd id="st-server-send">', '<dt>보내지 못한 인입</dt><dd id="st-inbound-queue">'].map((s) => now.indexOf(s));
  assert.ok(rows[0] >= 0 && rows[0] < rows[1] && rows[1] < rows[2], String(rows));
  ['.alert.w {', '.kv dd small {'].forEach((rule) => assert.ok(css.includes(rule), rule));
});

test('options page: the sends card lists the three things that leave and no options file spells the server address', () => {
  const card = cardOf('h-sends');
  assert.deepEqual(all(card, /<li>(.*?)<\/li>/g), [
    '<b>인입</b>: 계정, 채널, 목록에 보이는 이름(전화번호면 가리지 않은 번호), 감지 시각, 건수',
    '<b>감지 신호</b>: 계정, 시각, 열려 있는 채널',
    '<b>예약</b>: 상담사가 [예약 등록]을 누른 말풍선의 글, 사이드바에 붙여 넣고 [AI로 읽기]를 누른 글, 사이드바에 직접 넣은 내용(상태, 확정 일시, 시술·금액 포함), 대화 번호, 계정, 채널',
  ]);
  assert.ok(card.includes('회사 서버(<span id="sends-host">-</span>)로 나가는 것은 아래 셋뿐입니다.'));
  assert.ok(card.includes('아래 셋뿐입니다. 로그인한 계정으로 보내므로 누가 보냈는지도 서버에 남습니다.</p>'));
  assert.ok(card.includes('미리보기 문구와 누르지 않은 말풍선의 글은 보내지 않습니다.'));
  ['options.html', 'options.js', 'helpers.js'].forEach((name) => assert.ok(!read(name).includes('inbound.invalid'), name));
});

test('options page: the operating notes and the help cover the inbound record', () => {
  const ops = cardOf('h-ops');
  assert.ok(ops.includes('알림 담당 브라우저는 한 대만 둡니다.'));
  assert.ok(ops.includes('한쪽만 열면 다른 채널 문의는 이름 없이 건수로만 잡힙니다.'));
  const faq = cardOf('h-faq');
  assert.equal(count(faq, '<details>'), 5);
  assert.ok(faq.includes('다시 열 때 읽지 않은 대화 수만큼만 이름 미확인으로 잡힙니다. 로그아웃한 동안의 문의는 기록하지 않습니다.'));
  ['먼저 아래 다섯 가지를 확인하세요.', '</svg>분석 화면의 인입이 실제보다 적습니다.</summary>', '</svg>보내지 못한 인입이 쌓여 있습니다.</summary>']
    .forEach((part) => assert.ok(faq.includes(part), part));
});
