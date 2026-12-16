// 설정 화면의 "로그인·기록" 메뉴, 서버 칩, 시작하기 6단계·다섯 곳(구조 문서 2.5). 파일의 글자를 읽는 정적 시험이다.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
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

test('options page: every new id is there exactly once', () => {
  [
    'chip-server', 'nav-server-badge', 'sec-server', 'h-server', 'card-login', 'h-login', 'login-expired', 'login-sub',
    'acct-in', 'acct-av', 'acct-email', 'acct-role', 'btn-logout', 'acct-out', 'btn-login', 'btn-login-text', 'login-result',
    'step-login', 'st-login'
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

test('options page: login data comes only from the status reply and the card is wired to it', () => {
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
    'document.activeElement === document.body', 'loginFocusBack = true; refreshSoon();',
    'expired:', 'sub:', 'boxIn:', 'av:', 'email:', 'role:', 'logout:', 'boxOut:', 'login:', 'loginText:', 'result:'
  ].forEach((part) => assert.ok(js.includes(part), 'missing in options.js: ' + part));
  assert.ok(!js.includes('MBX.startSteps(st).filter('));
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
});
