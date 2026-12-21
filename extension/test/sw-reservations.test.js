const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { SERVER_BASE_URL, SERVER_PATHS, PARSE_TIMEOUT_MS } = require('../lib/serverconfig.js');
const { makeEnv, OPTIONS_SENDER, fakeJwt } = require('./swenv.js');

const API = SERVER_BASE_URL + SERVER_PATHS.reservations;
const LIST = SERVER_BASE_URL + SERVER_PATHS.reservationsByThread;
const PARSE = SERVER_BASE_URL + SERVER_PATHS.reservationParse;
const REFRESH = SERVER_BASE_URL + SERVER_PATHS.authRefresh;
const ID = '9c2d6d80-5b47-4098-8d4d-44c077f02bdc';
const AT = '2026-12-19T16:10:00.000Z';
const FIELDS = {
  name: '예약 시험', nationality: '', birthDate: null, phone: '', gender: 'unknown', consultRequired: 'unknown',
  interpreterRequired: 'unknown', concerns: '',
  preferred: Array.from({ length: 3 }, () => ({ date: null, at: null, raw: '' })),
  referral: { category: 'unknown', raw: '' }
};
const INPUT = {
  ...FIELDS, id: ID, assetId: 'A& 1', threadId: 'T+/?#한', source: 'inbox_paste',
  channel: 'wec', rawText: '시험 원문', items: [], confirmedAt: null, memo: ''
};
const RESERVATION = {
  ...INPUT, status: 'reviewing', threadCustomerName: null, visitDate: null, cancelReason: null, amount: null,
  autoVisited: false, everConfirmed: false, everVisited: false, registeredAt: AT, registeredDate: '2026-12-20',
  bookingDate: null, createdBy: { id: 'staff-a', name: null }, updatedAt: AT
};
const PARSED = { fields: FIELDS, flags: { phone: '확인하세요.' }, formLike: true, freeText: false, itemsDraft: [] };
const LIST_MSG = { type: 'RESV_LIST', assetId: INPUT.assetId, threadId: INPUT.threadId };
const REJECTED = { ok: false, code: 'REJECTED' };

function signedIn(person = 'a', revision = 1) {
  const email = person + '@clinicbridge.co.kr';
  return {
    state: 'in', idToken: fakeJwt({ sub: person, email, revision }), refreshToken: 'test-refresh-' + person,
    expiresAt: Date.now() + 3600000, email, role: 'counselor',
  };
}

async function setup(initial, options) {
  const env = makeEnv(initial, options);
  await env.settle();
  return { env, send: (msg) => env.send(msg, env.tabSender(1)) };
}

test('reservation messages are content-only and all reservation requests run outside the serial queue', async () => {
  const { env, send } = await setup({});
  const apiTypes = [
    'RESV_LIST', 'RESV_SEARCH_WEB', 'RESV_LINK_WEB', 'RESV_DETAIL', 'RESV_DELETE', 'RESV_PARSE', 'RESV_CREATE', 'RESV_STATUS', 'RESV_SET_CONFIRMED_AT',
    'RESV_SET_FIELDS', 'RESV_SET_ITEMS'
  ];
  const unqueuedTypes = vm.runInContext('UNQUEUED_TYPES', env.ctx);
  assert.deepEqual(unqueuedTypes.filter((type) => type.startsWith('RESV_')), apiTypes);
  for (const type of ['GET_UI_PREFS', 'SET_UI_PREFS', ...apiTypes, 'OPEN_WEB']) {
    assert.equal(env.ctx.MBX.isAllowed(type, 'content'), true, type);
    assert.ok(Object.hasOwn(env.ctx.MBX.sw.handlers, type), type);
    assert.deepEqual(await env.send({ type }, OPTIONS_SENDER), REJECTED);
    assert.deepEqual(await env.send({ type }, { ...env.tabSender(1), id: 'other-extension' }), REJECTED);
  }
  assert.deepEqual(await send({ type: 'GET_UI_PREFS' }), { ok: true, sidebarOpen: false });
  assert.deepEqual(await env.send({ type: 'GET_UI_PREFS' }, { ...OPTIONS_SENDER, tab: env.tabSender(1).tab }), REJECTED);
});

test('list encodes both query keys, parse uses 65 seconds and writes send their contracted bodies', async () => {
  let createStatus = 201;
  const { env, send } = await setup({ auth: signedIn() }, {
    timers: true,
    routes: {
      [API]: (url) => ({ status: url === API ? createStatus : 200, json: { reservation: RESERVATION } }),
      [LIST]: () => ({ status: 200, json: { reservations: [RESERVATION] } }),
      [PARSE]: () => ({ status: 200, json: PARSED })
    }
  });

  assert.deepEqual(await send(LIST_MSG), { ok: true, reservations: [RESERVATION] });
  const listCall = env.calls.at(-1);
  assert.equal(listCall.url, LIST + '?assetId=A%26+1&threadId=T%2B%2F%3F%23%ED%95%9C');
  assert.equal(listCall.method, 'GET');
  assert.equal(listCall.body, null);

  const text = '시험 원문';
  const source = 'inbox_bubble';
  assert.deepEqual(await send({ type: 'RESV_PARSE', text, source, origin: 'ignored' }), { ok: true, ...PARSED });
  const parseCall = env.calls.at(-1);
  assert.deepEqual([parseCall.url, parseCall.method, parseCall.body], [PARSE, 'POST', { text, source }]);
  assert.equal(env.timers.at(-1).ms, PARSE_TIMEOUT_MS);
  assert.equal(env.timers.at(-1).ms, 65000);
  assert.equal(env.timers.at(-1).cleared, true);

  assert.deepEqual(await send({ type: 'RESV_CREATE', input: INPUT }), { ok: true, reservation: RESERVATION, existing: false });
  const createCall = env.calls.at(-1);
  assert.deepEqual([createCall.url, createCall.method, createCall.body], [API, 'POST', INPUT]);
  createStatus = 200;
  assert.deepEqual(await send({ type: 'RESV_CREATE', input: INPUT }), { ok: true, reservation: RESERVATION, existing: true });

  const changes = [
    [{ type: 'RESV_STATUS', to: 'confirmed', confirmedAt: AT }, '/status', 'POST', { to: 'confirmed', confirmedAt: AT }],
    [{ type: 'RESV_STATUS', to: 'visited' }, '/status', 'POST', { to: 'visited' }],
    [{ type: 'RESV_SET_CONFIRMED_AT', confirmedAt: null }, '', 'PATCH', { confirmedAt: null }],
    [{ type: 'RESV_SET_FIELDS', patch: FIELDS }, '', 'PATCH', FIELDS],
    [{ type: 'RESV_SET_ITEMS', items: [] }, '/items', 'PUT', { items: [] }],
  ];
  for (const [msg, suffix, method, body] of changes) {
    assert.deepEqual(await send({ ...msg, id: ID }), { ok: true, reservation: RESERVATION });
    const call = env.calls.at(-1);
    assert.deepEqual([call.url, call.method, call.body], [API + '/' + ID + suffix, method, body]);
  }
  assert.deepEqual(await send({ type: 'RESV_SET_FIELDS', id: ID, patch: { name: '시험', rawText: '원문' } }), REJECTED);
  assert.deepEqual(await send({ type: 'RESV_SET_CONFIRMED_AT', id: ID + '/items', confirmedAt: AT }), REJECTED);
  assert.deepEqual(await send({ type: 'RESV_CREATE', input: { ...INPUT, origin: 'inbox' } }), REJECTED);
  assert.equal(env.calls.length, 9);
  assert.ok(env.calls.every((call) => call.headers.Authorization === 'Bearer ' + signedIn().idToken));
});

test('forwards server error details and rejects successful HTTP responses with incomplete bodies', async () => {
  let response;
  const { send } = await setup({ auth: signedIn() }, {
    routes: { [API]: () => response, [REFRESH]: () => ({ status: 401, json: { error: { code: 'REFRESH_INVALID' } } }) }
  });
  const parseMsg = { type: 'RESV_PARSE', text: '시험 원문', source: 'inbox_paste' };
  for (const [status, code, message, fields, retryAfterSec] of [
    [429, 'RATE_LIMITED', '잠시 후 다시 시도하세요.', undefined, 61],
    [503, 'AI_UNAVAILABLE', '지금은 글을 읽을 수 없습니다.'],
    [400, 'VALIDATION', '입력을 확인하세요.', { text: '글이 너무 깁니다.' }]
  ]) {
    response = { status, json: { error: { code, message, fields } }, headers: { 'Retry-After': '61' } };
    const expected = { ok: false, code, message, status };
    if (fields) expected.fields = fields;
    if (retryAfterSec) expected.retryAfterSec = retryAfterSec;
    assert.deepEqual(await send(parseMsg), expected);
  }

  for (const [msg, status, json] of [
    [LIST_MSG, 200, undefined],
    [LIST_MSG, 200, { reservations: [{ id: ID }] }],
    [parseMsg, 200, { ...PARSED, freeText: 'false' }],
    [{ type: 'RESV_CREATE', input: INPUT }, 201, { reservation: [] }],
    [{ type: 'RESV_STATUS', id: ID, to: 'visited' }, 204, null]
  ]) {
    response = { status, json };
    assert.deepEqual(await send(msg), { ok: false, code: 'SERVER_DOWN', status });
  }

  response = { status: 401, json: { error: { code: 'TOKEN_EXPIRED', message: '토큰 만료' } } };
  assert.deepEqual(await send(LIST_MSG), { ok: false, code: 'LOGIN_REQUIRED', status: 401 });
});

test('a stalled reservation fetch does not block queued messages', async () => {
  let resolveFetch;
  let signalStarted;
  const started = new Promise((resolve) => { signalStarted = resolve; });
  const { env, send } = await setup({ auth: signedIn() }, {
    routes: {
      [LIST]: () => new Promise((resolve) => { resolveFetch = resolve; signalStarted(); })
    }
  });
  const reservationReply = send(LIST_MSG);
  const serialReply = started.then(() => send({ type: 'GET_QUICK_REPLIES' }));
  let timer;
  try {
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('queued too long'), 1000); });
    assert.deepEqual(await Promise.race([serialReply, timeout]), { version: 1, items: [] });
  } finally {
    clearTimeout(timer);
    if (resolveFetch) resolveFetch({ status: 200, json: { reservations: [] } });
  }
  assert.deepEqual(await reservationReply, { ok: true, reservations: [] });
  assert.equal(env.calls.length, 1);
});

test('signed-out and expired states make no reservation fetch, and the auth port only sends public changes', async () => {
  const expired = { state: 'expired', email: signedIn().email };
  const { env, send } = await setup({ auth: { state: 'out' } }, {
    routes: { [LIST]: () => ({ status: 200, json: { reservations: [RESERVATION] } }) }
  });
  const messages = [];
  env.ctx.captureAuth = (msg) => messages.push(msg);
  vm.runInContext("ports.set({ postMessage: captureAuth }, { path: '', tabId: 1, role: null })", env.ctx);
  assert.deepEqual(await send(LIST_MSG), { ok: false, code: 'LOGIN_REQUIRED', status: 0 });
  assert.equal(env.calls.length, 0);

  await env.setLocal({ auth: signedIn() });
  const reply = await send(LIST_MSG);
  assert.deepEqual(reply, { ok: true, reservations: [RESERVATION] });
  const status = await send({ type: 'GET_SERVER_STATUS' });
  assert.equal(status.auth, 'in');
  assert.ok(!/idToken|refreshToken|test-refresh/.test(JSON.stringify([status, reply])));
  await env.setLocal({ auth: signedIn('a', 2) });
  assert.equal(messages.length, 1);
  await env.setLocal({ auth: expired });
  assert.deepEqual(await send(LIST_MSG), { ok: false, code: 'LOGIN_REQUIRED', status: 0 });
  assert.equal(env.calls.length, 1);
  await env.setLocal({ auth: signedIn('a', 3) });
  await env.setLocal({ auth: signedIn('b') });
  await env.setLocal({ auth: { state: 'out' } });
  assert.deepEqual(messages, [
    { type: 'RESV_AUTH_CHANGED', auth: 'in', identityChanged: true },
    { type: 'RESV_AUTH_CHANGED', auth: 'expired', identityChanged: false },
    { type: 'RESV_AUTH_CHANGED', auth: 'in', identityChanged: false },
    { type: 'RESV_AUTH_CHANGED', auth: 'in', identityChanged: true },
    { type: 'RESV_AUTH_CHANGED', auth: 'out', identityChanged: true }
  ]);
});

test('only the two reservation web paths can open tabs', async () => {
  const { env, send } = await setup({});
  for (const path of ['/reservations', '/reservations?focus=' + ID]) {
    assert.deepEqual(await send({ type: 'OPEN_WEB', path }), { ok: true });
  }
  for (const path of [
    'https://external.example/reservations', SERVER_BASE_URL + '/reservations', '//external.example/reservations',
    '/reservations/', '/reservations\\', '/%72eservations', '/reservations#', '/reservations\n',
    '/reservations?focus=bad-id', '/reservations?focus=' + ID + '\n', '/reservations?focus=' + ID + '#',
    '/reservations?focus=' + ID + '&other=1', '/reservations?focus=' + ID + '&focus=' + ID
  ]) {
    assert.deepEqual(await send({ type: 'OPEN_WEB', path }), REJECTED, path);
  }
  assert.deepEqual(env.tabsCreated, [
    { url: SERVER_BASE_URL + '/reservations' }, { url: SERVER_BASE_URL + '/reservations?focus=' + ID },
  ]);
});

test('settings read old shapes as closed, save only the boolean, and recover after a failed write', async () => {
  const { env, send } = await setup({ uiPrefs: { sidebarOpen: 'true', previousSetting: true }, auth: signedIn() }, {
    routes: { [LIST]: () => ({ status: 200, json: { reservations: [] } }) }
  });
  assert.deepEqual(await send({ type: 'GET_UI_PREFS' }), { ok: true, sidebarOpen: false });
  assert.deepEqual(await send({ type: 'SET_UI_PREFS', sidebarOpen: 'true' }), REJECTED);
  assert.deepEqual(await send({ type: 'SET_UI_PREFS', sidebarOpen: true, other: 'discarded' }), { ok: true, sidebarOpen: true });
  assert.deepEqual(env.store().uiPrefs, { sidebarOpen: true });

  const set = env.chrome.storage.local.set;
  env.chrome.storage.local.set = async (patch) => {
    if ('uiPrefs' in patch) throw new Error('unavailable storage');
    return set(patch);
  };
  assert.deepEqual(await send({ type: 'SET_UI_PREFS', sidebarOpen: false }), { ok: false, code: 'INTERNAL' });
  assert.deepEqual(await send(LIST_MSG), { ok: true, reservations: [] });
  assert.deepEqual(await send({ type: 'GET_UI_PREFS' }), { ok: true, sidebarOpen: true });
});

test('web reservations require explicit linking, follow dashboard changes and stay scoped to user and conversation', async () => {
  let web = { ...RESERVATION, source: 'web', assetId: null, threadId: null, phone: '+81 12345678' };
  let userId = 'one';
  const { env, send } = await setup({auth: signedIn()}, {routes: {
    [LIST]: () => ({status:200, json:{ reservations:[] }}),
    [SERVER_BASE_URL + SERVER_PATHS.me]: () => ({ status:200, json:{ user:{ id:userId } }}),
    [API + '/list']: () => ({status:200, json:{ rows:[web, RESERVATION], total:2 }}),
    [API + '/' + ID]: () => ({status:200, json:{ reservation:web, audit:[] }})
  }});
  const search = {type:'RESV_SEARCH_WEB', q:'예약', channel:'wec'};
  assert.deepEqual(await send({...search, q:'  '}), REJECTED);
  const candidates = await send(search);
  assert.equal(candidates.rows.length, 1);
  assert.equal(candidates.rows[0].phoneEnd, '5678');
  assert.equal(candidates.rows[0].phone, undefined);
  assert.deepEqual((await send(LIST_MSG)).reservations, []);
  const bind = {...LIST_MSG, type:'RESV_LINK_WEB', channel:'wec', id:ID, remove:false};
  assert.deepEqual(await send({...bind, channel:'instagram_direct'}), REJECTED);
  assert.deepEqual(await send(bind), {ok:true});
  assert.deepEqual(await send(bind), {ok:true});
  assert.deepEqual((await send(LIST_MSG)).reservations, [web]);
  assert.deepEqual((await send({...LIST_MSG, threadId:'else'})).reservations, []);
  assert.equal((await send({...bind, threadId:'else'})).code, 'ALREADY_LINKED');
  userId = 'two';
  assert.deepEqual((await send(LIST_MSG)).reservations, []);
  userId = 'one';
  web = {...web, status:'visited'};
  assert.deepEqual((await send(LIST_MSG)).reservations, [web]);
  assert.deepEqual(await send({...bind, remove:true}), {ok:true});
  assert.deepEqual((await send(LIST_MSG)).reservations, []);
  assert.equal(env.calls.some(c => c.method === 'DELETE' || c.method === 'PATCH'), false);
});

test('automatic matches require the full same-channel nickname and respect manual exclusions', async () => {
  const web = { ...RESERVATION, source: 'web', assetId: null, threadId: null, threadCustomerName: ' @Momo.Ko ' };
  const second = { ...web, status: 'visited', id: '1' + ID.slice(1) };
  let rows = [web, second,
    {...web, id: '2'+ID.slice(1), threadCustomerName: 'momo.ko2'},
    {...web, id: '3'+ID.slice(1), threadCustomerName: null, name:'momo.ko'},
    {...web, id: '4'+ID.slice(1), channel:'instagram_direct'}];
  const {env, send} = await setup({auth:signedIn()}, {routes:{
    [LIST]: () => ({status:200, json:{reservations:[]}}),
    [SERVER_BASE_URL+SERVER_PATHS.me]: () => ({status:200,json:{user:{id:'one'}}}),
    [API+'/list']: () => ({status:200,json:{rows,total:rows.length}}),
    [API+'/'+ID]: () => ({status:200,json:{reservation:web}}),
    [API+'/'+second.id]: () => ({status:200,json:{reservation:second}})
  }});
  const query = {...LIST_MSG,channel:'wec',nickname:'MoMo.Ko'};
  assert.equal((await send({...query,nickname:''})).reservations.length,0);
  const matched = await send(query);
  assert.equal(env.calls.at(-1).body.q, 'momo.ko');
  assert.deepEqual(matched.reservations.map(r=>r.id),[ID,second.id]);
  assert.ok(matched.reservations.every(r=>r.nicknameMatched));
  assert.deepEqual((await send(LIST_MSG)).reservations.map(r=>r.id),[ID,second.id]);
  assert.equal((await send({...query, threadId:'another'})).reservations.length,0);
  const unlink = {...LIST_MSG,type:'RESV_LINK_WEB',channel:'wec',remove:true};
  await send({...unlink,id:ID});
  assert.deepEqual((await send(query)).reservations.map(r=>r.id),[second.id]);
  await send({...unlink,id:second.id});
  assert.equal((await send(query)).reservations.length,0);
  await send({...unlink,id:ID,remove:false});
  assert.deepEqual((await send(query)).reservations,[web]);
  rows = [web, {...second, name:'another person'}];
  const conflict = await send(query);
  assert.ok(conflict.matchWarning);
  assert.deepEqual(conflict.reservations,[web]);
  assert.equal((await send({...query,threadId:'another'})).reservations.length,0);
});

test('동반 예약 응답의 사람별 원문과 항목을 모두 전달한다', async () => {
  const group = { ...PARSED, rawText: 'Jamie', additional: [
    { ...PARSED, fields: { ...FIELDS, name: 'Sam' }, rawText: 'Sam' }
  ] };
  const { send } = await setup({ auth: signedIn() }, {
    routes: { [PARSE]: () => ({ status: 200, json: group }) }
  });
  assert.deepEqual(await send({ type: 'RESV_PARSE', text: 'Jamie and Sam', source: 'inbox_paste' }), { ok: true, ...group });
});
