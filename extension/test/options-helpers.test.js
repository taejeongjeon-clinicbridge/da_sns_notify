// 설정 화면 순수 함수(options/helpers.js).
const test = require('node:test');
const assert = require('node:assert');
const H = require('../options/helpers.js');
const slack = require('../lib/slack.js');

test('sectionFromHash: known hashes map to menus, empty or unknown → start', () => {
  assert.equal(H.sectionFromHash('#slack'), 'slack');
  assert.equal(H.sectionFromHash('quick'), 'quick');
  assert.equal(H.sectionFromHash('#help'), 'help');
  assert.equal(H.sectionFromHash(''), 'start');
  assert.equal(H.sectionFromHash('#nope'), 'start');
  assert.equal(H.sectionFromHash(undefined), 'start');
});

test('previewLenChoices keeps a stored custom value so opening the page does not rewrite it', () => {
  assert.ok(H.previewLenChoices(100).includes(100));
  const c = H.previewLenChoices(123);
  assert.ok(c.includes(123));
  assert.deepEqual(c, [...c].sort((a, b) => a - b));
  assert.ok(!H.previewLenChoices(0).includes(0)); // 0 은 buildSlackPayload 에서 100 으로 취급되므로 선택지가 아니다
  assert.ok(!H.previewLenChoices(5000).includes(5000));
});

test('filterQuickReplies matches title, text and tags case-insensitively and keeps original index', () => {
  const items = [
    { id: 'a', title: 'Booking', text: 'form', tags: ['예약'] },
    { id: 'b', title: '위치', text: '홍대입구역', tags: [] },
    { id: 'c', title: '시간', text: 'hours', tags: ['안내'] }
  ];
  assert.deepEqual(H.filterQuickReplies(items, '').map((x) => x.index), [0, 1, 2]);
  assert.deepEqual(H.filterQuickReplies(items, 'book').map((x) => x.item.id), ['a']);
  assert.deepEqual(H.filterQuickReplies(items, '홍대').map((x) => x.index), [1]);
  assert.deepEqual(H.filterQuickReplies(items, '안내').map((x) => x.index), [2]);
});

test('moveById and stepById reorder by id without touching the input', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(H.moveById(items, 'a', 'c').map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(H.moveById(items, 'c', 'a').map((x) => x.id), ['c', 'a', 'b']);
  assert.equal(H.moveById(items, 'a', 'a'), null);
  assert.equal(H.moveById(items, 'x', 'a'), null);
  assert.deepEqual(H.stepById(items, 'b', -1).map((x) => x.id), ['b', 'a', 'c']);
  assert.equal(H.stepById(items, 'a', -1), null);
  assert.equal(H.stepById(items, 'c', 1), null);
  assert.deepEqual(items.map((x) => x.id), ['a', 'b', 'c']);
});

test('isDirty compares the editor with the saved item; tags compare after parsing', () => {
  const saved = { id: 'a', title: 't', text: 'x', tags: ['p', 'q'] };
  assert.equal(H.isDirty({ title: 't', text: 'x', tags: 'p, q' }, saved), false);
  assert.equal(H.isDirty({ title: 't', text: 'x', tags: 'p,q,' }, saved), false);
  assert.equal(H.isDirty({ title: 't2', text: 'x', tags: 'p, q' }, saved), true);
  assert.equal(H.isDirty({ title: '', text: '', tags: '' }, null), false);
  assert.equal(H.isDirty({ title: '', text: 'a', tags: '' }, null), true);
  assert.equal(H.isDirty(null, saved), false);
});

test('secret masks never contain the secret', () => {
  const url = 'https://hooks.slack.com/services/T000/B000/abcdef';
  assert.ok(!H.maskedWebhook(url).includes('T000'));
  assert.equal(H.maskedWebhook(''), '');
  assert.ok(!H.maskedKey('secret-key:fx').includes('secret'));
  assert.ok(H.maskedKey('k:fx').endsWith('(:fx)'));
});

test('missingOrigins lists only patterns not reported true', () => {
  const O = ['a/*', 'b/*', 'c/*'];
  assert.deepEqual(H.missingOrigins({ 'a/*': true, 'b/*': false }, O), ['b/*', 'c/*']);
  assert.deepEqual(H.missingOrigins(null, O), O);
  assert.equal(H.hostOf('https://hooks.slack.com/*'), 'hooks.slack.com');
});

test('lastSendText and usageInfo', () => {
  const now = new Date(2026, 10, 13, 15, 0, 0).getTime();
  assert.equal(H.lastSendText(null, now).tone, 'gray');
  assert.equal(H.lastSendText({ at: now - 1000, outcome: 'ok', status: 200 }, now).tone, 'green');
  const r = H.lastSendText({ at: now - 1000, outcome: 'retry', status: 0 }, now);
  assert.equal(r.tone, 'red');
  assert.match(r.text, /네트워크 오류/);
  assert.equal(H.usageInfo(0, 0), null);
  assert.deepEqual(H.usageInfo(250000, 500000).pct, 50);
  assert.equal(H.usageInfo(600, 500).pct, 100);
  assert.equal(H.fmtAgo(now - 12000, now), '12초 전');
  assert.match(H.fmtTime(now - 1000, now), /^오늘 /);
});

test('sample Slack preview follows preview length and phone mask settings', () => {
  const now = Date.now();
  const masked = H.splitSlackPreview(slack.buildSlackPayload(H.sampleSlackItem(now), { slackPreviewMaxLen: 20, slackMaskPhone: true, accountName: '' }, now));
  assert.match(masked.head, /\[Instagram\] 새 메시지/);
  assert.ok(masked.lines.some((l) => /^보낸 사람: .*\*/.test(l) && l.endsWith('5678')));
  assert.ok(masked.lines.some((l) => l.startsWith('내용: ') && l.endsWith('...')));
  const plain = H.splitSlackPreview(slack.buildSlackPayload(H.sampleSlackItem(now), { slackPreviewMaxLen: 1000, slackMaskPhone: false, accountName: '상담' }, now));
  assert.match(plain.head, /^\[상담\]/);
  assert.ok(plain.lines.some((l) => l === '보낸 사람: +82 10-1234-5678'));
  assert.ok(!plain.lines.some((l) => l.endsWith('...')));
});

// ---- 로그인·기록 ----
const SUB_IN = '로그인한 동안 인입 기록과 예약 등록을 씁니다.';
const SUB_OUT = '회사 Google 계정(@clinicbridge.co.kr)으로 로그인합니다. 로그인하지 않아도 Slack 알림, 번역, 빠른 메시지는 그대로 동작하고, 인입 전송과 예약 등록만 멈춥니다.';
const SUB_NONE = '로그인 기능을 불러오지 못했습니다. 확장 프로그램을 다시 로드한 뒤 이 화면을 새로고침하세요.';
const ROLE_COUNSELOR = '상담사 · 예약 등록·수정·상태 변경·매출 입력';
const ROLE_ADMIN = '관리자 · 예약 등록·수정·상태 변경·매출 입력·예약 삭제';

test('the server menu sits between quick replies and help, under the id "server"', () => {
  assert.deepEqual(H.SECTIONS, ['start', 'slack', 'translate', 'quick', 'server', 'help']);
  assert.equal(H.SECTION_NAMES.server, '로그인·기록');
  assert.equal(H.sectionFromHash('#server'), 'server');
  assert.equal(H.isSection('account'), false);
  assert.equal(H.sectionFromHash('#account'), 'start');
});

test('hostOf drops http as well as https', () => {
  assert.equal(H.hostOf('http://localhost/*'), 'localhost');
  assert.equal(H.hostOf('https://inbound.invalid/*'), 'inbound.invalid');
  assert.equal(H.hostOf('https://hooks.slack.com/*'), 'hooks.slack.com');
});

test('withServer adds the server reply and its site access to a copy of the status', () => {
  const st = { assetId: 'A1', permissions: { a: true } };
  const sv = { auth: 'in', permission: false };
  const r = H.withServer(st, sv, 'P');
  assert.deepEqual(r.server, sv);
  assert.deepEqual(r.permissions, { a: true, P: false });
  assert.equal(r.assetId, 'A1');
  assert.equal(st.server, undefined);
  assert.deepEqual(Object.keys(st.permissions), ['a']);
  assert.equal(H.withServer(st, { auth: 'in', permission: true }, 'P').permissions.P, true);
  assert.equal(H.withServer(st, { auth: 'in' }, 'P').permissions.P, false); // permission 이 없는 응답은 허용이 아니다
  const unread = H.withServer(st, null, 'P', false);
  assert.equal(unread.server, null);
  assert.equal(unread.permissions.P, false);
  assert.equal(H.withServer(st, null, 'P', true).permissions.P, true);
  assert.equal(H.withServer(st, null, 'P').permissions.P, true);
  assert.equal(H.withServer(st, sv, 'P', true).permissions.P, false); // 서버 응답이 있으면 allowed 를 보지 않는다
  assert.equal(H.withServer(st, { auth: 'in', permission: true }, 'P', false).permissions.P, true);
  assert.deepEqual(H.withServer(st, sv, null).permissions, { a: true });
  assert.deepEqual(H.withServer({ assetId: 'A1' }, sv, 'P').permissions, { P: false });
});

test('roleLabel, roleLine and loginStepText', () => {
  assert.equal(H.roleLabel('admin'), '관리자');
  assert.equal(H.roleLabel('counselor'), '상담사');
  assert.equal(H.roleLabel(undefined), '상담사');
  assert.equal(H.roleLine('counselor'), ROLE_COUNSELOR);
  assert.equal(H.roleLine('admin'), ROLE_ADMIN);
  assert.equal(H.loginStepText({ auth: 'in', email: 'a@clinicbridge.co.kr', role: 'counselor' }), 'a@clinicbridge.co.kr · 상담사');
  for (const server of [{ auth: 'out' }, { auth: 'expired', email: 'a@x' }]) {
    assert.equal(H.loginStepText(server), '인입 기록과 예약 등록에 필요합니다. 건너뛰어도 알림과 번역은 동작합니다.');
  }
  assert.equal(H.loginStepText(null), '로그인 상태를 확인하지 못했습니다.');
});

test('loginRowText: logged in, expired, logged out, unknown', () => {
  assert.deepEqual(H.loginRowText({ auth: 'in', email: 'a@clinicbridge.co.kr' }), { tone: 'green', text: 'a@clinicbridge.co.kr' });
  assert.deepEqual(H.loginRowText({ auth: 'expired', email: 'a@clinicbridge.co.kr' }), { tone: 'red', text: '만료됨 · 다시 로그인하세요' });
  assert.deepEqual(H.loginRowText({ auth: 'out' }), { tone: 'gray', text: '로그인 안 됨' });
  assert.deepEqual(H.loginRowText(null), { tone: 'gray', text: '확인 불가' });
});

test('loginCardModel: each login state, while busy, and when the server part did not load', () => {
  const admin = { auth: 'in', email: 'kim@clinicbridge.co.kr', role: 'admin' };
  const on = H.loginCardModel(admin, null);
  assert.deepEqual(on, {
    mode: 'in', showExpired: false, sub: SUB_IN, email: 'kim@clinicbridge.co.kr', roleLine: ROLE_ADMIN, avatar: 'K',
    loginLabel: 'Google로 로그인', loginDisabled: false, logoutLabel: '로그아웃', logoutDisabled: false
  });
  assert.deepEqual(Object.keys(on), ['mode', 'showExpired', 'sub', 'email', 'roleLine', 'avatar', 'loginLabel', 'loginDisabled', 'logoutLabel', 'logoutDisabled']);
  const leaving = H.loginCardModel(admin, 'logout');
  assert.equal(leaving.logoutLabel, '로그아웃하는 중…');
  assert.equal(leaving.logoutDisabled, true);
  assert.equal(leaving.loginDisabled, true);
  const out = H.loginCardModel({ auth: 'out' }, null);
  assert.equal(out.mode, 'out');
  assert.equal(out.showExpired, false);
  assert.equal(out.email, '');
  assert.equal(out.roleLine, '');
  assert.equal(out.avatar, '');
  assert.equal(out.loginLabel, 'Google로 로그인');
  assert.equal(out.loginDisabled, false);
  assert.equal(out.sub, SUB_OUT);
  assert.equal(H.loginCardModel({ auth: 'other' }, null).mode, 'out');
  const expired = H.loginCardModel({ auth: 'expired', email: 'a@x' }, null);
  assert.equal(expired.mode, 'expired');
  assert.equal(expired.showExpired, true);
  assert.equal(expired.loginLabel, 'Google로 다시 로그인');
  assert.equal(expired.email, '');
  assert.equal(expired.sub, SUB_OUT);
  const opening = H.loginCardModel({ auth: 'out' }, 'login');
  assert.equal(opening.loginLabel, '로그인 창을 여는 중…');
  assert.equal(opening.loginDisabled, true);
  assert.equal(opening.logoutDisabled, true);
  assert.equal(H.loginCardModel({ auth: 'expired' }, 'login').loginLabel, '로그인 창을 여는 중…');
  const none = H.loginCardModel(null, null);
  assert.equal(none.mode, 'unavailable');
  assert.equal(none.loginDisabled, true);
  assert.equal(none.sub, SUB_NONE);
  assert.equal(H.loginCardModel({ auth: 'in', email: '' }, null).avatar, '?');
});

test('loginErrorText: known codes have their own text, anything else the default', () => {
  assert.equal(H.loginErrorText('FORBIDDEN'), '회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.');
  assert.equal(H.loginErrorText('LOGIN_FAILED'), '로그인을 끝내지 못했습니다. 회사 Google 계정인지, 서버에 연결되는지 확인한 뒤 다시 시도하세요.');
  assert.equal(H.loginErrorText('SERVER_DOWN'), '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.');
  assert.equal(H.loginErrorText('PERMISSION_OFF'), '서버 주소의 사이트 액세스 권한이 꺼져 있습니다. 시작하기에서 허용하세요.');
  for (const code of ['REJECTED', undefined, 'INTERNAL', 'BAD_PATH', 'constructor']) {
    assert.equal(H.loginErrorText(code), '로그인하지 못했습니다. 다시 시도하세요.', String(code));
  }
});
