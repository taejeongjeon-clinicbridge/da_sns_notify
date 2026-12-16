// swenv.js(service worker 시험 환경)의 가짜가 약속대로 도는지 본다. 뒤의 배선 시험이 모두 이 환경 위에서 돈다.
// background.js 가 바뀌어도 통과하도록, 목록이 비었는지가 아니라 여기서 넣은 값이 들어갔는지만 본다.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { makeEnv, EXT_ID, OPTIONS_SENDER, fakeJwt, baseSettings, heartbeat, badgeReport, becomeOwner, readySystemItem } = require('./swenv.js');

const P = 'https://inbound.invalid';
const SLACK_URL = 'https://hooks.slack.com/services/T/B/X';
const last = (arr) => arr[arr.length - 1];
const twoRoutes = () => ({
  [P + '/api/']: () => ({ status: 200, json: { a: 1 } }),
  [P + '/api/x']: (url, init) => ({ status: 201, json: { u: url, m: init.method }, headers: { 'Retry-After': '7' } })
});

test('makeEnv without options runs the real background.js', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const st = await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER);
  assert.equal(st.assetId, 'A1');
  assert.equal(st.webhookSet, true);
  assert.equal(env.ctx.MBX.HOLD_MS, 5000);
  assert.deepEqual(env.routes, {});

  // send 는 리스너의 반환값을 본다. 늦게 답하면서 true 를 돌려주지 않으면 실제 Chrome 처럼 답을 받지 못한다.
  const router = `chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'SYNC') { sendResponse('now'); return false; }
    Promise.resolve().then(() => sendResponse('later'));
    if (msg.type === 'ASYNC') return true;
  });`;
  const own = makeEnv({}, { overrideFiles: { 'lib/deepl.js': router } }); // background.js 보다 먼저 걸려 첫 리스너가 된다
  await own.settle();
  assert.equal(await own.send({ type: 'SYNC' }, OPTIONS_SENDER), 'now');
  assert.equal(await own.send({ type: 'ASYNC' }, OPTIONS_SENDER), 'later');
  await assert.rejects(own.send({ type: 'FORGOT' }, OPTIONS_SENDER), /message port closed/);
});

test('a routed fetch answers from the longest matching prefix and is recorded in calls only', async () => {
  const routes = twoRoutes();
  const env = makeEnv({ settings: baseSettings() }, { routes });
  await env.settle();
  const before = [env.urls.length, env.fetches.length];
  const res = await env.ctx.fetch(P + '/api/x?q=1', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"k":2}', credentials: 'omit', signal: new AbortController().signal
  });
  assert.equal(res.status, 201);
  assert.equal(res.ok, true);
  assert.equal(res.headers.get('retry-after'), '7');
  assert.equal(res.headers.get('x'), null);
  assert.deepEqual(await res.json(), { u: P + '/api/x?q=1', m: 'POST' });
  assert.deepEqual(last(env.calls), {
    url: P + '/api/x?q=1', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: { k: 2 }, credentials: 'omit', hasSignal: true
  });

  // init 없이 부르면 기본값으로 기록하고, 짧은 앞부분의 핸들러가 받는다.
  assert.deepEqual(await (await env.ctx.fetch(P + '/api/y')).json(), { a: 1 });
  assert.deepEqual(last(env.calls), { url: P + '/api/y', method: 'GET', headers: {}, body: null, credentials: undefined, hasSignal: false });

  // 도중에 바꾼 핸들러가 다음 호출부터 쓰인다.
  assert.equal(env.routes, routes);
  env.routes[P + '/api/y'] = () => ({ status: 202, json: {} });
  assert.equal((await env.ctx.fetch(P + '/api/y')).status, 202);

  assert.deepEqual([env.urls.length, env.fetches.length], before);
});

test('a fetch that matches no route keeps the old behaviour for Slack and DeepL and fails for any other address', async () => {
  const env = makeEnv({ settings: baseSettings() }, { routes: twoRoutes() });
  await env.settle();
  const calls = env.calls.length;
  const post = () => env.ctx.fetch(SLACK_URL, { method: 'POST', body: '{"text":"t"}' });
  assert.equal((await post()).status, 200);
  assert.equal(last(env.urls), SLACK_URL);
  assert.deepEqual(last(env.fetches), { text: 't' });
  env.setFetchStatus(0);
  await assert.rejects(post(), TypeError);
  assert.equal(env.calls.length, calls);

  // 경로를 정하지 않은 서버 요청은 성공하지 않고 calls 에 남는다. routes 를 안 준 시험의 "보내지 않았다"가 빈 검사가 되지 않는다.
  const bare = makeEnv({ settings: baseSettings() });
  await bare.settle();
  for (const url of ['https://api.deepl.com/v2/usage', 'https://api-free.deepl.com/v2/usage']) {
    assert.equal((await bare.ctx.fetch(url, {})).status, 200);
    assert.equal(last(bare.urls), url);
  }
  const before = [bare.urls.length, bare.fetches.length, bare.calls.length];
  for (const url of [P + '/api/me', 'https://hooks.slack.com.invalid/x']) {
    await assert.rejects(bare.ctx.fetch(url, { method: 'POST', body: '{"k":1}' }), TypeError);
    assert.deepEqual(last(bare.calls), { url, method: 'POST', headers: {}, body: { k: 1 }, credentials: undefined, hasSignal: false });
  }
  assert.deepEqual([bare.urls.length, bare.fetches.length, bare.calls.length], [before[0], before[1], before[2] + 2]);
});

test('route handlers can fail in every way, and a routed fetch refuses what the real fetch refuses', async () => {
  const env = makeEnv({ settings: baseSettings() }, {
    routes: {
      [P + '/throw']: () => { throw new Error('boom'); },
      [P + '/down']: () => ({ status: 0 }),
      [P + '/nothing']: () => undefined,
      [P + '/empty']: async () => ({ status: 204 }),
      [P + '/fail']: () => ({ status: 500, json: { error: { code: 'INTERNAL' } } }),
      [P + '/ok']: () => ({ status: 200, json: { a: 1 } }),
      [P + '/hang']: () => new Promise(() => {}),
      [P + '/listens']: (url, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('own')))),
      [P + '/hang-body']: () => ({ status: 200, json: new Promise(() => {}) }),
      [P + '/late-body']: () => ({ status: 200, json: new Promise((r) => setTimeout(r, 5, { a: 2 })) })
    }
  });
  await env.settle();
  await assert.rejects(env.ctx.fetch(P + '/throw'), /boom/);
  await assert.rejects(env.ctx.fetch(P + '/down'), TypeError);
  await assert.rejects(env.ctx.fetch(P + '/nothing'), TypeError);
  const empty = await env.ctx.fetch(P + '/empty');
  assert.equal(empty.status, 204);
  assert.equal(empty.ok, true);
  await assert.rejects(empty.json(), SyntaxError);
  const fail = await env.ctx.fetch(P + '/fail');
  assert.equal(fail.ok, false);
  assert.deepEqual(await fail.json(), { error: { code: 'INTERNAL' } });

  // 같은 호출을 Node 의 실제 fetch 와 견준다. data: 주소라 네트워크로 나가지 않는다.
  const outcome = (run) => Promise.resolve().then(run).catch((e) => e.name);
  const abortedSignal = () => { const c = new AbortController(); c.abort(); return c.signal; };
  const sameAsReal = [
    ['GET with a body', (f) => f({ body: 'null' }), 'TypeError'],
    ['GET with an empty body', (f) => f({ body: '' }), 'TypeError'],
    ['lower-case get with a body', (f) => f({ method: 'get', body: 'null' }), 'TypeError'],
    ['HEAD with a body', (f) => f({ method: 'HEAD', body: 'null' }), 'TypeError'],
    ['GET with a body and an aborted signal', (f) => f({ body: 'null', signal: abortedSignal() }), 'TypeError'],
    ['GET with body: null', async (f) => (await f({ body: null })).json(), { a: 1 }],
    ['signal already aborted', (f) => f({ signal: abortedSignal() }), 'AbortError'],
    ['aborted while waiting', (f) => { const c = new AbortController(); const p = f({ signal: c.signal }); c.abort(); return p; }, 'AbortError'],
    ['text', async (f) => (await f()).text(), '{"a":1}'],
    ['json twice', async (f) => { const r = await f(); await r.json(); return r.json(); }, 'TypeError'],
    ['text then json', async (f) => { const r = await f(); await r.text(); return r.json(); }, 'TypeError'],
    ['json while text is being read', async (f) => { const r = await f(); r.text(); return r.json(); }, 'TypeError']
  ];
  for (const [name, run, expected] of sameAsReal) {
    assert.deepEqual(await outcome(() => run((init) => fetch('data:application/json,{"a":1}', init))), expected, 'real fetch: ' + name);
    assert.deepEqual(await outcome(() => run((init) => env.ctx.fetch(P + '/ok', init))), expected, 'routed fetch: ' + name);
  }
  // 보내기 전에 거절된 요청은 calls 에 남지 않는다.
  assert.equal(env.calls.filter((c) => c.url === P + '/ok').length, 6);

  // 응답이 늦는 동안, 또는 머리만 오고 본문이 멈춘 동안 signal 이 취소되면 그때 AbortError 로 끝난다.
  for (const [path, read] of [['/hang'], ['/listens'], ['/hang-body', 'json'], ['/hang-body', 'text']]) {
    const c = new AbortController();
    const res = env.ctx.fetch(P + path, { signal: c.signal });
    let state = 'waiting';
    (read ? (await res)[read]() : res).then(() => { state = 'ok'; }, (e) => { state = e.name; });
    await env.settle();
    assert.equal(state, 'waiting', path);
    c.abort();
    await env.settle();
    assert.equal(state, 'AbortError', path);
  }
  const c = new AbortController();
  const unread = await env.ctx.fetch(P + '/ok', { signal: c.signal });
  c.abort();
  await assert.rejects(unread.json(), { name: 'AbortError' });
  assert.deepEqual(await (await env.ctx.fetch(P + '/late-body')).json(), { a: 2 });
});

test('chrome.identity: redirect URL and the scripted login window', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const { identity } = env.chrome;
  assert.equal(identity.getRedirectURL('auth'), 'https://extid.chromiumapp.org/auth');
  assert.equal(identity.getRedirectURL(), 'https://extid.chromiumapp.org/');
  const details = { url: 'u', interactive: true };
  await assert.rejects(identity.launchWebAuthFlow(details), /did not approve/);
  assert.deepEqual(last(env.authFlows), { url: 'u', interactive: true });
  env.setAuthFlow((d) => d.url + '#back');
  assert.equal(await identity.launchWebAuthFlow(details), 'u#back');
  env.setAuthFlow(() => { throw new Error('closed'); });
  await assert.rejects(identity.launchWebAuthFlow(details), /closed/);
});

test('action titles and opened tabs are recorded', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  env.chrome.action.setTitle({ title: 'x' });
  assert.equal(env.titles[env.titles.length - 1], 'x');
  assert.deepEqual(await env.chrome.tabs.create({ url: 'u' }), { id: 1 });
  assert.deepEqual(last(env.tabsCreated), { url: 'u' });
});

test('the context has the real crypto and text globals that the login code uses', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  const run = (code) => vm.runInContext(code, env.ctx);
  const random = run('crypto.getRandomValues(new Uint8Array(32))');
  assert.equal(random.length, 32);
  assert.ok(random.some((b) => b !== 0), 'random bytes were filled in');
  const digest = await run("crypto.subtle.digest('SHA-256', new Uint8Array(['a', 'b', 'c'].map((c) => c.charCodeAt(0))))");
  assert.equal(Buffer.from(digest).toString('hex'), createHash('sha256').update('abc').digest('hex'));
  for (const name of ['TextEncoder', 'TextDecoder', 'btoa', 'atob', 'URLSearchParams']) assert.equal(run('typeof ' + name), 'function', name);
  assert.match(run('crypto.randomUUID()'), /^id-/);

  // lib/authstate.js 는 토큰을 읽지 못하면 오류 없이 기본값을 준다. 전역이 빠져 그 기본값이 나오는 일이 없는지 실제 파일로 본다.
  env.ctx.importScripts('lib/authstate.js', 'lib/pkce.js');
  const token = fakeJwt({ email: '김@x', name: '김', 'cognito:groups': ['admin'] });
  assert.deepEqual(env.ctx.MBX.claimsForDisplay(token), { email: '김@x', name: '김', role: 'admin' });
  const verifier = env.ctx.MBX.makeVerifier((n) => run('(n) => crypto.getRandomValues(new Uint8Array(n))')(n));
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await env.ctx.MBX.challengeOf(verifier, (bytes) => run("(b) => crypto.subtle.digest('SHA-256', b)")(bytes)),
    createHash('sha256').update(verifier).digest('base64url'));
});

test('overrideFiles replaces a script or makes it fail to load', async () => {
  const env = makeEnv({}, { overrideFiles: { 'lib/deepl.js': 'self.MBX.__mark = 7;' } });
  await env.settle();
  assert.equal(env.ctx.MBX.__mark, 7);
  assert.equal(env.ctx.MBX.HOLD_MS, 5000, 'the other scripts still load from disk');
  assert.throws(() => makeEnv({}, { overrideFiles: { 'lib/owner.js': null } }), /missing lib\/owner\.js/);
});

test('timers do nothing by default and run on demand with timers: true', async () => {
  const plain = makeEnv({ settings: baseSettings() });
  await plain.settle();
  assert.equal(plain.ctx.setTimeout(() => {}, 5), 0);
  assert.equal(plain.timers.length, 0);

  const env = makeEnv({ settings: baseSettings() }, { timers: true });
  await env.settle();
  const ran = [];
  const a = env.ctx.setTimeout(() => ran.push('a'), 10);
  const b = env.ctx.setTimeout(() => ran.push('b'), 20);
  assert.ok(a >= 1);
  assert.equal(b, a + 1);
  env.ctx.clearTimeout(a);
  const find = (id) => env.timers.find((t) => t.id === id);
  assert.equal(find(a).cleared, true);
  assert.equal(find(b).cleared, false);
  await env.runTimers((t) => t.ms <= 20);
  assert.deepEqual(ran, ['b']);
  assert.equal(find(a), undefined);
  assert.equal(find(b), undefined);

  // 고르지 않은 것과 도는 도중에 새로 걸린 것은 남는다. 인자가 없으면 건 순서대로 전부 돈다.
  let nested;
  env.ctx.setTimeout(() => { ran.push('c'); nested = env.ctx.setTimeout(() => ran.push('e'), 777); }, 777);
  const d = env.ctx.setTimeout(() => ran.push('d'), 778);
  await env.runTimers((t) => t.ms === 777);
  assert.deepEqual(ran, ['b', 'c']);
  assert.ok(find(d) && find(nested));
  await env.runTimers();
  assert.deepEqual(ran, ['b', 'c', 'd', 'e']);

  // 앞 타이머가 지운 타이머는 같은 차례에 골랐어도 돌지 않는다.
  let late;
  env.ctx.setTimeout(() => { ran.push('f'); env.ctx.clearTimeout(late); }, 779);
  late = env.ctx.setTimeout(() => ran.push('g'), 779);
  await env.runTimers((t) => t.ms === 779);
  assert.deepEqual(ran, ['b', 'c', 'd', 'e', 'f']);
});

test('alarm, storage and message helpers', async () => {
  const env = makeEnv({ settings: baseSettings() });
  await env.settle();
  env.writes.length = 0;
  await env.fireAlarm();
  assert.ok(env.writes.some((keys) => keys.includes('watcherState')));
  const writes = env.writes.length;
  await env.fireAlarm('other');
  assert.equal(env.writes.length, writes);
  await env.setLocal({ uiPrefs: { sidebarOpen: true } });
  assert.equal(env.store().uiPrefs.sidebarOpen, true);
  await becomeOwner(env, 5);

  // 저장소의 답은 나중 차례에 온다. 그래서 조금 늦게 시작한 읽고-쓰기가 끼어들고, 직렬 큐를 빠뜨린 코드는 하나를 잃는다.
  const { local, session } = env.chrome.storage;
  const microtasks = async () => { for (let i = 0; i < 50; i++) await null; };
  for (const [name, call] of [
    ['local.get', () => local.get('n')], ['local.set', () => local.set({ n: 0 })],
    ['session.get', () => session.get('n')], ['session.set', () => session.set({ n: 0 })], ['session.remove', () => session.remove('n')]
  ]) {
    let answered = false;
    const p = call().then(() => { answered = true; });
    await microtasks();
    assert.equal(answered, false, name);
    await p;
  }
  const addOne = async () => { const { n } = await local.get('n'); await local.set({ n: n + 1 }); };
  const addTwice = async (run) => {
    await local.set({ n: 0 });
    const first = run(addOne);
    await microtasks();
    await Promise.all([first, run(addOne)]);
    return env.store().n;
  };
  assert.equal(await addTwice((f) => f()), 1);
  assert.equal(await addTwice(env.ctx.MBX.createSerialQueue()), 2);

  // settle 은 이어지는 저장소 호출과 그 변경 알림이 끝날 때까지 기다린다.
  await env.settle();
  let notified = 0;
  env.chrome.storage.onChanged.addListener((changes) => { if (changes.n) notified++; });
  const chain = (async () => { for (let i = 0; i < 40; i++) await addOne(); })();
  await env.settle();
  assert.equal(notified, 40);
  await chain;

  // 저장소를 끝없이 쓰는 코드에서는 한도(3초)를 넘기면 던지고 그 환경의 저장소를 멈춘다. 한도가 없어지면 6초에 실패한다.
  const busy = makeEnv({});
  let looping = true;
  let rounds = 0;
  (async () => { while (looping) { await busy.chrome.storage.local.set({ n: rounds }); rounds++; } })();
  let guard;
  const tooLong = new Promise((r) => { guard = setTimeout(r, 6000, 'settle has no limit'); });
  try {
    assert.match(await Promise.race([busy.settle().catch((e) => e.message), tooLong]), /storage is still busy/);
    const stoppedAt = rounds;
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(rounds > 0 && rounds === stoppedAt, 'the loop no longer gets answers');
  } finally {
    looping = false;
    clearTimeout(guard);
  }

  assert.deepEqual(JSON.parse(Buffer.from(fakeJwt({ email: '김@x' }).split('.')[1], 'base64url').toString('utf8')), { email: '김@x' });
  assert.equal(readySystemItem('q1', 'x').status, 'ready');
  assert.equal(readySystemItem('q1', 'x').text, 'x');
  assert.deepEqual(heartbeat({ ok: true }), { type: 'HEARTBEAT', asset_id: 'A1', path: '/latest/inbox/wec', ok: true });
  const report = badgeReport('A1', 3, 1);
  assert.deepEqual([report.type, report.asset_id, report.badges, report.initial], ['BADGE_STATE', 'A1', { instagram_direct: 0, wec: 3 }, true]);
  assert.equal(OPTIONS_SENDER.id, EXT_ID);
});
