// background.js 의 이음매 시험: 새 저장소 열쇠, MBX.sw, 끝에서 읽는 파일, 메시지·알람 뒤의 hook, 로그인 만료 배지.
// 이음매가 있어도 로그인한 적 없는 상태의 배지와 Slack 동작은 그대로인지 함께 본다.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { makeEnv, OPTIONS_SENDER, baseSettings, heartbeat, badgeReport, becomeOwner, readySystemItem } = require('./swenv.js');

const EXPIRED = { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 };
const OFF = baseSettings({ slackEnabled: false, slackWebhookUrl: '' });
const TITLE_DEFAULT = 'Meta Inbox Helper';
const TITLE_LOGIN = 'Meta Inbox Helper · 로그인 필요';
const TITLE_BOTH = 'Meta Inbox Helper · 로그인 필요 · Slack 알림 확인 필요';
const last = (arr) => arr[arr.length - 1];

// Slack 주소가 빈 채로 알림이 생기게 해 "설정 필요" 오류를 만든다.
async function makeNotConfigured(env) {
  await becomeOwner(env, 5);
  await env.send(badgeReport('A1', 0, true), env.tabSender(5));
  await env.send(badgeReport('A1', 1), env.tabSender(5));
  assert.equal(env.store().lastError.code, 'NOT_CONFIGURED');
}

test('new storage keys get their defaults and existing values are kept', async () => {
  const env = makeEnv({});
  await env.settle();
  const st = env.store();
  assert.deepEqual(st.auth, { state: 'out' });
  assert.deepEqual(st.inboundQueue, []);
  assert.deepEqual(st.inboundState, {
    attempts: 0, nextTryAt: 0, lastOkAt: 0, lastFailAt: 0, lastFailCode: null, sentNamed: 0, sentUnnamed: 0,
    dropped: 0, rejected: 0, clockSkewMs: 0, seen: { date: '', keys: [] }, lastBeatAt: 0, lastBeatOkAt: 0
  });
  assert.deepEqual(st.inboundLedger, { entries: [], pending: [] });
  assert.deepEqual(st.priceCache, { items: [], fetchedAt: 0 });
  assert.deepEqual(st.uiPrefs, { sidebarOpen: false });

  const kept = makeEnv({ auth: EXPIRED, uiPrefs: { sidebarOpen: true } });
  await kept.settle();
  assert.deepEqual(kept.store().auth, EXPIRED);
  assert.deepEqual(kept.store().uiPrefs, { sidebarOpen: true });
});

test('never logged in: the badge follows Slack alone and nothing calls the server', async () => {
  const env = makeEnv({ settings: baseSettings({ slackWebhookUrl: '' }) });
  await env.settle();
  await makeNotConfigured(env);
  assert.ok(env.badgeTexts.includes('!'), 'badge: ' + env.badgeTexts.join(','));
  await env.setSettings({ slackEnabled: false });
  assert.equal(last(env.badgeTexts), '');
  assert.deepEqual(env.titles, [TITLE_DEFAULT]);
  assert.equal(env.calls.length, 0);
  assert.ok(env.urls.every((u) => u.startsWith('https://hooks.slack.com/')), 'urls: ' + env.urls.join(','));
});

test('an expired login shows "!" and the login title without recording an error', async () => {
  const env = makeEnv({ settings: OFF, auth: EXPIRED });
  await env.settle();
  assert.equal(last(env.badgeTexts), '!');
  assert.equal(last(env.titles), TITLE_LOGIN);
  assert.ok(!env.store().lastError, 'lastError stays empty');
});

test('the badge and the title follow auth when it changes', async () => {
  const env = makeEnv({ settings: OFF, auth: EXPIRED });
  await env.settle();
  await env.setLocal({ auth: { state: 'out' } });
  assert.equal(last(env.badgeTexts), '');
  assert.equal(last(env.titles), TITLE_DEFAULT);
  await env.setLocal({ auth: EXPIRED });
  assert.equal(last(env.badgeTexts), '!');
  assert.equal(last(env.titles), TITLE_LOGIN);

  // 둘 중 하나가 던져도 다른 하나는 그대로 나간다.
  const { setBadgeText, setTitle } = env.chrome.action;
  env.chrome.action.setBadgeText = () => { throw new Error('badge'); };
  await env.setLocal({ auth: { state: 'out' } });
  assert.equal(last(env.titles), TITLE_DEFAULT);
  Object.assign(env.chrome.action, { setBadgeText, setTitle: () => { throw new Error('title'); } });
  await env.setLocal({ auth: EXPIRED });
  assert.equal(last(env.badgeTexts), '!');
  env.chrome.action.setTitle = setTitle;
});

test('with a Slack error and an expired login, "!" stays until both are gone', async () => {
  const env = makeEnv({ settings: baseSettings({ slackWebhookUrl: '' }), auth: EXPIRED });
  await env.settle();
  await makeNotConfigured(env);
  assert.equal(last(env.titles), TITLE_BOTH);
  // Slack 오류만 남으면 풍선말은 전과 같다. 나중에 만료돼도 둘 다 적는다
  await env.setLocal({ auth: { state: 'out' } });
  assert.equal(last(env.badgeTexts), '!');
  assert.equal(last(env.titles), TITLE_DEFAULT);
  await env.setLocal({ auth: EXPIRED });
  assert.equal(last(env.badgeTexts), '!');
  assert.equal(last(env.titles), TITLE_BOTH);
  await env.setSettings({ slackEnabled: false });
  assert.equal(env.store().lastError, null);
  assert.equal(last(env.badgeTexts), '!');
  assert.equal(last(env.titles), TITLE_LOGIN);
  await env.setLocal({ auth: { state: 'out' } });
  assert.equal(last(env.badgeTexts), '');
});

test('the title is set only when it changes', async () => {
  const env = makeEnv({ settings: baseSettings({ slackWebhookUrl: '' }), auth: EXPIRED });
  await env.settle();
  await makeNotConfigured(env);
  await env.setSettings({ slackEnabled: false });
  await env.setLocal({ auth: { state: 'out' } });
  assert.deepEqual(env.titles, [TITLE_LOGIN, TITLE_BOTH, TITLE_LOGIN, TITLE_DEFAULT]);
});

test('OPEN_OPTIONS accepts the server section', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  await env.send({ type: 'OPEN_OPTIONS', section: 'server' }, env.tabSender(1));
  assert.equal(env.session().pendingOptionsSection, 'server');
  await env.send({ type: 'OPEN_OPTIONS', section: 'account' }, env.tabSender(1));
  assert.equal(env.session().pendingOptionsSection, 'start');
});

test('MBX.sw exposes the shared functions and the same handlers object the router uses', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const sw = env.ctx.MBX.sw;
  assert.ok(sw.handlers && typeof sw.handlers === 'object');
  for (const name of ['runSerial', 'loadState', 'saveState', 'readFullSettings', 'slackReady', 'liveInboxPaths']) {
    assert.equal(typeof sw[name], 'function', name);
  }
  assert.ok(Array.isArray(sw.onTick), 'onTick');
  assert.ok(Array.isArray(sw.onHandled), 'onHandled');
  sw.handlers.GET_QUICK_REPLIES = async () => ({ ok: true, marker: 1 });
  const res = await env.send({ type: 'GET_QUICK_REPLIES' }, OPTIONS_SENDER);
  assert.equal(res.marker, 1);
});

test('onHandled runs after every handled message, also a failed one, but not after a rejected one', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const sw = env.ctx.MBX.sw;
  const seen = [];
  sw.onHandled.push((t) => { seen.push(t); });
  await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER);
  assert.deepEqual(seen, ['GET_STATUS']);
  const rejected = await env.send({ type: 'SEND_TEST_SLACK' }, env.tabSender(1));
  assert.equal(rejected.code, 'REJECTED');
  assert.equal(seen.length, 1);
  sw.handlers.GET_STATUS = async () => { throw new Error('x'); };
  assert.deepEqual(await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER), { ok: false, code: 'INTERNAL' });
  assert.equal(seen.length, 2);
});

test('onTick runs on the one-minute alarm only', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const ticks = [];
  env.ctx.MBX.sw.onTick.push((n) => { ticks.push(n); });
  await env.fireAlarm();
  assert.equal(ticks.length, 1);
  assert.equal(typeof ticks[0], 'number');
  await env.fireAlarm('other');
  assert.equal(ticks.length, 1);
});

test('broken hooks (throwing, rejecting, never ending) do not hold back Slack', async () => {
  // 보낼 글은 settle 뒤에 넣는다. 처음 상태에 넣으면 시작할 때 이미 보내 버려 hook 과 상관없이 통과한다.
  async function envWithWaitingItem(label) {
    const env = makeEnv({ settings: baseSettings() });
    await env.settle();
    const sw = env.ctx.MBX.sw;
    const laterHooks = [];
    for (const name of ['onHandled', 'onTick']) {
      sw[name].push(() => { throw new Error('a'); }, () => Promise.reject(new Error('b')), () => new Promise(() => {}), () => { laterHooks.push(name); });
    }
    await env.setLocal({ slackQueue: [readySystemItem('q1', 'x')] });
    assert.equal(env.fetches.length, 0, label + ': the item is still waiting');
    return Object.assign(env, { laterHooks });
  }
  function assertSent(env, label) {
    assert.equal(env.fetches.length, 1, label + ': the waiting item was sent');
    assert.deepEqual(env.store().slackQueue, [], label + ': the queue is empty');
  }

  const onMessage = await envWithWaitingItem('message');
  const res = await onMessage.send({ type: 'GET_STATUS' }, OPTIONS_SENDER);
  assert.ok('queueLength' in res, 'message: the normal answer came back');
  assertSent(onMessage, 'message');
  assert.deepEqual(onMessage.laterHooks, ['onHandled'], 'message: the hook after the broken ones still runs');

  const onAlarm = await envWithWaitingItem('alarm');
  await onAlarm.fireAlarm();
  assertSent(onAlarm, 'alarm');
  assert.deepEqual(onAlarm.laterHooks, ['onTick'], 'alarm: the hook after the broken ones still runs');
});

test('an extra file that throws or is missing stops neither the other files nor the service worker', async () => {
  const env = makeEnv({ settings: baseSettings() }, { overrideFiles: { 'lib/serverconfig.js': 'throw new Error("boom")', 'lib/kst.js': null } });
  await env.settle();
  assert.equal(env.ctx.MBX.SERVER_BASE_URL, undefined);
  assert.equal(typeof env.ctx.MBX.kstDateOf, 'undefined');
  assert.equal(typeof env.ctx.MBX.makeVerifier, 'function');
  assert.equal(typeof env.ctx.MBX.authStatus, 'function');
  const st = await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER);
  assert.equal(st.assetId, 'A1');

  const whole = makeEnv({});
  await whole.settle();
  assert.equal(whole.ctx.MBX.SERVER_BASE_URL, 'https://inbound.invalid');
});

test('slackReady and liveInboxPaths answer from the settings and the live inbox tabs', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const sw = env.ctx.MBX.sw;
  assert.equal(await sw.slackReady(), true);
  await becomeOwner(env, 5);
  await env.send(heartbeat({ ok: true, asset_id: 'B2', path: '/latest/inbox/instagram_direct' }), env.tabSender(6));
  await env.send(heartbeat({ ok: true, path: '/latest/inbox/all' }), env.tabSender(7));
  await env.send(heartbeat({ ok: true, path: '/latest/settings' }), env.tabSender(8));
  assert.deepEqual((await sw.liveInboxPaths(Date.now())).slice().sort(), ['/latest/inbox/all', '/latest/inbox/wec']);
  assert.deepEqual(await sw.liveInboxPaths(Date.now() + 91000), []);
  await env.send(heartbeat({ ok: true, path: '/latest/inbox/all' }), env.tabSender(9));
  assert.deepEqual((await sw.liveInboxPaths(Date.now())).slice().sort(), ['/latest/inbox/all', '/latest/inbox/wec'], 'two tabs on one path count once');
  // 오래 소식이 없어도 연결(port)이 있으면 살아 있다. swenv 에는 port 를 여는 도구가 없어 background.js 의 ports 에 직접 넣는다.
  vm.runInContext("ports.set({}, { assetId: 'A1', path: '/latest/inbox/wec', tabId: 5, role: null })", env.ctx);
  assert.deepEqual(await sw.liveInboxPaths(Date.now() + 91000), ['/latest/inbox/wec']);
  await env.setSettings({ slackWebhookUrl: '' });
  assert.equal(await sw.slackReady(), false);
  await env.setSettings({ assetId: '' });
  assert.deepEqual(await sw.liveInboxPaths(Date.now()), []);
});
