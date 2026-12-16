// service worker 시험 환경. chrome API를 흉내 낸 vm 컨텍스트에서 실제 background.js 와 lib 파일을 돌린다.
// 이름이 .test.js 로 끝나지 않아 시험 글롭에 잡히지 않는다. 둘째 인자를 안 줘도 가짜는 실제처럼 엄격하다:
// 저장소는 나중 차례에 답하고, Slack·DeepL 밖의 주소는 네트워크 오류이며, 답할 리스너가 없는 메시지는 reject 된다.
const assert = require('node:assert');
const { webcrypto } = require('node:crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const EXT = path.join(__dirname, '..');
const EXT_ID = 'extid';
const SLACK_OR_DEEPL = /^https:\/\/(hooks\.slack\.com|api(-free)?\.deepl\.com)\//;
const STORAGE_DELAY_MS = 1;
const SETTLE_LIMIT_MS = 3000;
const OPTIONS_SENDER = { id: EXT_ID, url: 'chrome-extension://' + EXT_ID + '/options/options.html' };

// opts.routes: { 주소 앞부분: (url, init) => ({ status, json, headers? }) }. json 이 Promise 면 응답 머리가 먼저 오고 본문은 그것이 끝날 때 온다
//   (끝나지 않는 Promise 면 본문이 멈춘 응답이다). 맞는 키가 없으면 Slack·DeepL 주소는 setFetchStatus·setFetchJson 을 따르고, 그 밖의 주소는 네트워크 오류다.
// opts.overrideFiles: { 파일 경로: 대신 실행할 글자, 또는 파일이 없는 것을 흉내 내는 null }
// opts.timers: true 면 setTimeout 을 timers 에 모아 runTimers 로 돌린다.
function makeEnv(initial, opts) {
  const { routes = {}, overrideFiles = {}, timers: keepTimers } = opts || {};
  let store = JSON.parse(JSON.stringify(initial || {}));
  const writes = [];
  const badgeTexts = [];
  const fetches = [];
  let fetchStatus = 200;
  let fetchJson = {};
  const urls = [];
  const denied = new Set(); // 사이트 액세스가 꺼진 origin 패턴
  let session = {};
  let optionsOpened = 0;
  const calls = []; // Slack·DeepL 로 가지 않은 fetch. urls·fetches 에는 넣지 않는다
  const titles = [];
  const tabsCreated = [];
  const accessLevels = [];
  const authFlows = [];
  let authFlow = () => { throw new Error('The user did not approve access.'); };
  const timers = [];
  let lastTimerId = 0;
  let storagePending = 0; // 아직 답하지 않은 저장소 호출과 아직 알리지 않은 변경
  let storageHalted = false; // settle 이 한도를 넘겨 던졌다
  const L = { msg: [], changed: [], connect: [], removed: [], startup: [], installed: [], alarm: [] };
  const ev = (arr) => ({ addListener: (f) => arr.push(f) });
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const afterStorage = (schedule, fn) => { storagePending++; schedule(() => { storagePending--; if (!storageHalted) fn(); }); };
  // 저장소는 부른 순서대로 바로 읽고 쓰되 답은 나중 차례에 준다. 실제처럼 그 사이에 다른 코드가 끼어든다.
  const answerLater = (v) => new Promise((resolve) => afterStorage((f) => setTimeout(f, STORAGE_DELAY_MS), () => resolve(v)));
  const chrome = {
    runtime: {
      id: EXT_ID, onMessage: ev(L.msg), onConnect: ev(L.connect), onStartup: ev(L.startup), onInstalled: ev(L.installed),
      openOptionsPage() { optionsOpened++; return Promise.resolve(); }
    },
    storage: {
      local: {
        setAccessLevel: async ({ accessLevel }) => { accessLevels.push(accessLevel); },
        get: async (keys) => { const o = {}; (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (k in store) o[k] = clone(store[k]); }); return answerLater(o); },
        set: async (patch) => {
          const changes = {};
          Object.keys(patch).forEach((k) => { changes[k] = { oldValue: clone(store[k]), newValue: clone(patch[k]) }; store[k] = clone(patch[k]); });
          writes.push(Object.keys(patch));
          afterStorage(setImmediate, () => L.changed.forEach((f) => f(changes, 'local')));
          return answerLater();
        }
      },
      onChanged: ev(L.changed),
      session: {
        get: async (keys) => { const o = {}; (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (k in session) o[k] = clone(session[k]); }); return answerLater(o); },
        set: async (patch) => { Object.assign(session, clone(patch)); return answerLater(); },
        remove: async (k) => { delete session[k]; return answerLater(); }
      }
    },
    permissions: { contains: async ({ origins }) => origins.every((o) => !denied.has(o)) },
    tabs: { onRemoved: ev(L.removed), create: (props) => { tabsCreated.push(props); return Promise.resolve({ id: 1 }); } },
    alarms: { get: () => Promise.resolve({}), create() {}, onAlarm: ev(L.alarm) },
    action: { setBadgeText: ({ text }) => badgeTexts.push(text), setTitle: ({ title }) => titles.push(title) },
    identity: {
      getRedirectURL: (p) => 'https://' + EXT_ID + '.chromiumapp.org/' + (p || ''),
      launchWebAuthFlow: async (details) => { authFlows.push(details); return authFlow(details); }
    }
  };

  // p 를 기다리되, signal 이 취소되면(이미 취소됐으면 바로) 그 까닭으로 reject 한다. 까닭은 따로 안 주면 AbortError 다.
  const orAbort = (p, signal) => new Promise((resolve, reject) => {
    p.then(resolve, reject);
    if (!signal) return;
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
  });

  // 실제 fetch 가 거절하는 것은 여기서도 거절한다. 보내기 전에 거절된 요청은 나간 것이 아니므로 calls 에 넣지 않는다.
  async function routedFetch(handler, url, init) {
    const { method = 'GET', headers, body = null, credentials, signal } = init || {};
    if (body !== null && /^(GET|HEAD)$/i.test(method)) throw new TypeError('Request with GET/HEAD method cannot have body.');
    if (signal && signal.aborted) throw signal.reason;
    calls.push({ url, method, headers: Object.assign({}, headers), body: body ? JSON.parse(body) : null, credentials, hasSignal: !!signal });
    const r = await orAbort((async () => handler(url, init))(), signal);
    if (!r || r.status === 0) throw new TypeError('Failed to fetch');
    const resHeaders = new Map(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    let bodyRead = false;
    const readBody = async () => {
      if (bodyRead) throw new TypeError('Body is unusable: Body has already been read');
      bodyRead = true;
      return orAbort(Promise.resolve(r.json), signal);
    };
    return {
      status: r.status,
      ok: r.status >= 200 && r.status < 300,
      headers: { get: (name) => (resHeaders.has(name.toLowerCase()) ? resHeaders.get(name.toLowerCase()) : null) },
      json: async () => {
        const v = await readBody();
        if (v === undefined) throw new SyntaxError('Unexpected end of JSON input');
        return clone(v);
      },
      text: async () => { const v = await readBody(); return v === undefined ? '' : JSON.stringify(v); }
    };
  }

  // opts.timers 를 켰을 때만 ctx 에 들어간다.
  const keptTimers = {
    setTimeout: (fn, ms) => { timers.push({ id: ++lastTimerId, fn, ms, cleared: false }); return lastTimerId; },
    clearTimeout: (id) => { const t = timers.find((x) => x.id === id); if (t) t.cleared = true; }
  };
  const ctx = {
    chrome, console: { debug() {}, log() {} },
    setTimeout: () => 0, clearTimeout() {}, // 보류 해제 타이머 등은 돌리지 않는다
    ...(keepTimers === true ? keptTimers : {}),
    fetch: async (url, init) => {
      const route = Object.keys(routes).filter((k) => url.indexOf(k) === 0).sort((a, b) => b.length - a.length)[0];
      if (route !== undefined) return routedFetch(routes[route], url, init);
      if (!SLACK_OR_DEEPL.test(url)) return routedFetch(() => ({ status: 0 }), url, init);
      urls.push(url);
      fetches.push(init.body ? JSON.parse(init.body) : null);
      if (fetchStatus === 0) throw new TypeError('Failed to fetch');
      return { status: fetchStatus, ok: fetchStatus === 200, headers: { get: () => null }, json: async () => clone(fetchJson) };
    },
    crypto: {
      randomUUID: () => 'id-' + Math.random().toString(36).slice(2),
      getRandomValues: (a) => webcrypto.getRandomValues(a),
      subtle: { digest: (alg, data) => webcrypto.subtle.digest(alg, data) }
    },
    TextEncoder, TextDecoder, btoa, atob, URLSearchParams,
    AbortController, URL, Promise, Date, Math, JSON, Object, Array, Number, String, Set, Map
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  const readScript = (f) => {
    if (!Object.hasOwn(overrideFiles, f)) return fs.readFileSync(path.join(EXT, f), 'utf8');
    if (overrideFiles[f] === null) throw new Error('missing ' + f);
    return overrideFiles[f];
  };
  ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(readScript(f), ctx, { filename: f }));
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  // 이어지는 저장소 호출이 30ms 를 넘겨도 끝까지 기다린다. 한도를 넘기면 던지고, 끝없는 저장소 호출이
  // 시험 프로세스를 붙잡지 않게 이 환경의 저장소는 더 답하지 않는다.
  async function settle() {
    const deadline = Date.now() + SETTLE_LIMIT_MS;
    do {
      if (Date.now() > deadline) {
        storageHalted = true;
        throw new Error('settle: storage is still busy after ' + SETTLE_LIMIT_MS + 'ms. Does the code under test read or write storage in an endless loop?');
      }
      await new Promise((r) => setTimeout(r, 30));
    } while (storagePending > 0);
  }
  const tabSender = (tabId) => ({ id: EXT_ID, tab: { id: tabId, url: 'https://business.facebook.com/latest/inbox/wec' } });
  async function send(msg, sender) {
    // 실제 Chrome 은 리스너가 true 를 돌려주지 않으면 그 자리에서 통로를 닫는다(이미 답했으면 그 답이 간다).
    const res = await new Promise((resolve, reject) => {
      const keepOpen = L.msg[0](msg, sender, resolve);
      if (keepOpen !== true) reject(new Error('The message port closed before a response was received.'));
    });
    await settle();
    return res;
  }
  async function setSettings(patch) {
    const s = Object.assign({}, store.settings, patch);
    await chrome.storage.local.set({ settings: s });
    await settle();
  }
  const setFetchStatus = (st) => { fetchStatus = st; };
  const setFetchJson = (j) => { fetchJson = j; };
  const deny = (origin) => denied.add(origin);
  const setAuthFlow = (fn) => { authFlow = fn; };
  // 고르는 것은 처음에 한 번이다. 도는 도중에 새로 걸린 타이머는 남고, 앞 타이머가 지운 뒤 타이머는 돌지 않는다.
  async function runTimers(pred) {
    for (const t of timers.filter((x) => !pred || pred(x))) {
      timers.splice(timers.indexOf(t), 1);
      if (!t.cleared) t.fn();
    }
    await settle();
  }
  async function fireAlarm(name) {
    L.alarm.forEach((f) => f({ name: name || 'mbx-tick' }));
    await settle();
  }
  async function setLocal(patch) {
    await chrome.storage.local.set(patch);
    await settle();
  }
  return {
    store: () => store, writes, badgeTexts, fetches, urls, send, tabSender, settle, setSettings, setFetchStatus, setFetchJson, deny,
    session: () => session, optionsOpened: () => optionsOpened,
    ctx, chrome, calls, routes, titles, tabsCreated, accessLevels, authFlows, setAuthFlow, timers, runTimers, fireAlarm, setLocal
  };
}

// 서명 없는 표시용 토큰
const fakeJwt = (payload) => 'eyJhbGciOiJub25lIn0.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.sig';
const baseSettings = (o) => Object.assign({
  slackEnabled: true, slackWebhookUrl: 'https://hooks.slack.com/services/T/B/X', assetId: 'A1', accountName: '',
  slackPreviewMaxLen: 100, slackMaskPhone: false
}, o);
const heartbeat = (o) => Object.assign({ type: 'HEARTBEAT', asset_id: 'A1', path: '/latest/inbox/wec' }, o);
const badgeReport = (asset, wec, initial) => ({
  type: 'BADGE_STATE', asset_id: asset, badges: { instagram_direct: 0, wec }, initial: !!initial, userActionRecent: false, at: Date.now()
});

async function becomeOwner(env, tabId, asset) {
  await env.send(heartbeat({ ok: true, asset_id: asset || 'A1' }), env.tabSender(tabId));
  assert.equal(env.store().watcherState.ownerTabId, tabId);
}

const readySystemItem = (id, text) => ({
  id, type: 'system', channel: '', count: 0, kind: 'new', manualHint: false, sender: null, preview: null, time: null,
  text, createdAt: Date.now(), status: 'ready', holdUntil: null, attempts: 0, nextTryAt: 0
});

module.exports = { makeEnv, EXT_ID, OPTIONS_SENDER, fakeJwt, baseSettings, heartbeat, badgeReport, becomeOwner, readySystemItem };
