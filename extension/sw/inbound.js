(function (root) {
  // 이름 후보와 배지 이벤트를 대기열과 이름 미확인 기록에 쌓아 서버로 보내고, 감지 신호를 보낸다(구조 문서 7-6).
  // 이름과 계정은 로그에 남기지 않는다.
  const sw = root.sw;
  if (!sw) return;
  const Q = root.inboundq;
  const U = root.unnamed;

  const BEAT_INTERVAL_MS = 300000;
  const CHANNELS = ['instagram_direct', 'wec'];
  // 수신함 주소의 '/latest/inbox/' 뒤 낱말이 보여 주는 채널
  const CHANNELS_BY_WORD = { instagram_direct: ['instagram_direct'], wec: ['wec'], all: CHANNELS };

  function num(v) { return Number.isFinite(v) ? v : 0; }

  // 서버는 uuid 만 받는다. 다른 모양으로 대신하지 않는다.
  function newId() { return crypto.randomUUID(); }

  // 인입의 열쇠를 읽고 쓰는 곳은 여기뿐이다. 직렬 큐 안에서만 부른다.
  // fn 은 ({ queue, state, ledger }, auth) 를 받아 같은 모양을 돌려준다. auth 는 'out' | 'in' | 'expired'. 바뀐 쪽만 저장한다.
  async function update(fn) {
    const st = await sw.loadState(['auth', 'inboundQueue', 'inboundState', 'inboundLedger']);
    const cur = Object.assign(Q.readInbound(st), { ledger: U.readLedger(st.inboundLedger) });
    const next = fn(cur, root.authStatus(st.auth, Date.now()));
    const patch = {};
    if (next.queue !== cur.queue) patch.inboundQueue = next.queue;
    if (next.state !== cur.state) patch.inboundState = next.state;
    if (next.ledger !== cur.ledger) patch.inboundLedger = next.ledger;
    if (Object.keys(patch).length) await sw.saveState(patch);
  }

  function withState(cur, patch) { return Object.assign({}, cur, { state: Object.assign({}, cur.state, patch) }); }

  // ---- 모으기 ----
  // 아래 둘은 background.js 의 처리 안에서 불린다(이미 직렬 큐 안이다). fetch, sw.server, sw.auth, runSerial 을 부르면 Slack 이 밀리거나 멈춘다.
  // 로그인한 적 없거나 로그아웃한 브라우저는 보낼 곳이 없으므로 쌓지 않는다.

  // 이름 있는 인입은 Slack 을 끈 브라우저도 쌓는다. 이름 미확인은 Slack 알림을 보내는 브라우저만 센다.
  async function onCandidate({ assetId, channel, sender, at }) {
    const name = sender.trim();
    const countsUnnamed = await sw.slackReady();
    await update(function (cur, auth) {
      if (auth === 'out') return cur;
      const now = Date.now();
      const next = Q.enqueue(cur, { kind: 'named', assetId, channel, name, detectedAt: at }, now, newId);
      if (!countsUnnamed) return next;
      // 오늘 이미 넣은 이름이어도 배지의 건수에서는 빼야 한다.
      return Object.assign({}, next, { ledger: U.onCandidate(next.ledger, { assetId, channel, name }, now) });
    });
  }

  // ev 에는 계정이 없어 부르는 쪽이 알림 대상 계정을 함께 넘긴다.
  async function onBadge(ev, assetId) {
    if (!(await sw.slackReady())) return;
    await update(function (cur, auth) {
      if (auth === 'out') return cur;
      return Object.assign({}, cur, { ledger: U.onBadge(cur.ledger, Object.assign({}, ev, { assetId }), Date.now(), newId) });
    });
  }

  // ---- 마감 ----

  // 이름을 기다리는 시간이 끝난 기록의 남은 건수를 대기열로 옮긴다. 로그인과 상관없이 한다(로그아웃해도 기록의 이름은 지워져야 한다).
  function closeEntries() {
    return update(function (cur) {
      const now = Date.now();
      const { ledger, items } = U.closeDue(cur.ledger, now);
      const box = items.reduce(function (b, item) { return Q.enqueue(b, item, now, newId); }, cur);
      return Object.assign({}, box, { ledger });
    });
  }

  // 직렬 큐 밖에서 부른다. service worker 는 아무 때나 꺼지므로 타이머 대신 메시지, 알람, 시작 때마다 확인한다.
  function closeSafely() {
    return sw.runSerial(closeEntries).catch(function () { console.debug('inbound close failed'); });
  }

  // ---- 서버의 답 ----

  // 서버 시각을 읽을 수 없으면 적어 둔 차이를 그대로 둔다.
  function withServerTime(cur, r, now) {
    const at = Date.parse(r.json ? r.json.serverTime : '');
    return Number.isFinite(at) ? withState(cur, { clockSkewMs: at - now }) : cur;
  }

  // ---- 보내기 ----
  // 서버를 기다리는 동안 직렬 큐를 잡지 않는다. 큐 안에서 고르고, 큐 밖에서 보내고, 큐 안에서 저장소를 다시 읽어 답을 반영한다.

  // 지금이 마지막 실패보다 앞이면 PC 시계가 뒤로 간 것이다. 그때의 nextTryAt 은 믿지 않는다.
  function isWaiting(state, now) { return now < num(state.nextTryAt) && now >= num(state.lastFailAt); }

  // 직렬 큐 안에서 부른다. 지금 보낼 묶음을 돌려준다(보낼 것이 없거나 보낼 때가 아니면 빈 배열).
  async function takeBatch() {
    let batch = [];
    await update(function (cur, auth) {
      const now = Date.now();
      const next = Q.dropExpired(cur, now); // 로그아웃한 브라우저에도 이름이 남지 않게 먼저 한다
      if (auth === 'in' && !isWaiting(next.state, now)) batch = Q.pickBatch(next.queue);
      return next;
    });
    return batch;
  }

  // 직렬 큐 안에서 부른다. 묶음을 모두 처리했으면 true.
  // LOGIN_REQUIRED 는 로그아웃만이 아니라 기다리는 사이 다른 사람이 로그인한 것일 수도 있어 다른 실패와 똑같이 다룬다.
  async function settleBatch(batch, r, now) {
    let done = false;
    await update(function (cur) {
      const box = withServerTime(cur, r, now);
      const results = r.ok && r.json ? r.json.results : null;
      const next = Array.isArray(results) && results.length === batch.length
        ? Q.applyResults(box, batch, results, now)
        : Q.applyFailure(box, { code: r.ok ? 'SERVER_DOWN' : r.code, retryAfterSec: r.retryAfterSec }, now);
      done = next.state.attempts === 0;
      return next;
    });
    return done;
  }

  async function sendAll() {
    for (;;) {
      const batch = await sw.runSerial(takeBatch);
      if (!batch.length) return;
      const r = await sw.server.request({ method: 'POST', path: root.SERVER_PATHS.inboundBatch, body: { items: batch } });
      const now = Date.now();
      const done = await sw.runSerial(function () { return settleBatch(batch, r, now); });
      if (!done) return;
    }
  }

  let flushing = null; // 진행 중인 보내기의 Promise

  // 직렬 큐 밖에서만 부른다. 한 번에 하나다. 진행 중이면 같은 Promise 를 돌려준다. reject 하지 않는다.
  function flushInbound() {
    if (!flushing) {
      flushing = sendAll()
        .catch(function () { console.debug('inbound send failed'); })
        .finally(function () { flushing = null; });
    }
    return flushing;
  }

  // 직렬 큐 안에서 부른다. 로그인했으면 앞의 실패로 늘어난 기다림을 버린다.
  function forgetWait() {
    return update(function (cur, auth) {
      const { attempts, nextTryAt } = cur.state;
      if (auth !== 'in' || (!num(attempts) && !num(nextTryAt))) return cur;
      return withState(cur, { attempts: 0, nextTryAt: 0 });
    });
  }

  // ---- 감지 신호 ----

  // 지금 열려 있는 수신함 탭이 보여 주는 채널. 저장소만 읽는다(직렬 큐 안에서 불러도 된다).
  async function channelsOpen(now) {
    const open = new Set();
    (await sw.liveInboxPaths(now)).forEach(function (path) {
      const m = /^\/latest\/inbox\/([^/]+)/.exec(path);
      if (m && Object.hasOwn(CHANNELS_BY_WORD, m[1])) CHANNELS_BY_WORD[m[1]].forEach(function (c) { open.add(c); });
    });
    return CHANNELS.filter(function (c) { return open.has(c); });
  }

  // 직렬 큐 안에서 부른다. 보낼 때면 시도한 시각을 적고 본문을, 아니면 null 을 돌려준다.
  // 보내기 전에 적으므로 서버가 죽어도 5분에 한 번만 시도한다.
  async function takeBeat() {
    const now = Date.now();
    const settings = await sw.readFullSettings();
    const assetId = typeof settings.assetId === 'string' ? settings.assetId.trim() : '';
    if (!assetId || !(await sw.slackReady())) return null;
    const { watcherState } = await sw.loadState(['watcherState']);
    if (now - num(watcherState && watcherState.lastHeartbeat) > root.OWNER_TIMEOUT_MS) return null;
    const body = { assetId, channelsOpen: await channelsOpen(now) };
    let due = false;
    await update(function (cur, auth) {
      const since = now - num(cur.state.lastBeatAt);
      due = auth === 'in' && (since >= BEAT_INTERVAL_MS || since < 0); // 0보다 작으면 PC 시계가 뒤로 간 것이다
      return due ? withState(cur, { lastBeatAt: now }) : cur;
    });
    return due ? body : null;
  }

  // 직렬 큐 안에서 부른다. 서버 연결이나 사이트 액세스가 복구되면 기다림을 끝내고 true 를 돌려준다.
  // attempts 는 남긴다. 신호는 받는데 묶음만 계속 실패하는 서버라면 5분에 한 번만 다시 시도하게 된다.
  async function settleBeat(r, now) {
    let isBack = false;
    await update(function (cur) {
      if (!r.ok) return r.code === 'SERVER_DOWN' ? withState(cur, { lastFailAt: now, lastFailCode: r.code }) : cur;
      isBack = ['SERVER_DOWN', 'PERMISSION_OFF'].includes(cur.state.lastFailCode);
      const next = withState(withServerTime(cur, r, now), { lastBeatOkAt: now });
      return isBack ? withState(next, { lastFailCode: null, nextTryAt: 0 }) : next;
    });
    return isBack;
  }

  // 실패한 신호는 보관하지 않는다.
  async function beat() {
    const body = await sw.runSerial(takeBeat);
    if (!body) return;
    const r = await sw.server.request({ method: 'POST', path: root.SERVER_PATHS.inboundHeartbeat, body });
    const now = Date.now();
    const isBack = await sw.runSerial(function () { return settleBeat(r, now); });
    if (isBack) await flushInbound();
  }

  // ---- 걸어 두기 ----
  // 둘 다 직렬 큐 밖에서 불린다.

  async function closeAndSend() {
    await closeSafely();
    await flushInbound();
  }

  async function onHandled(type) {
    if (type === 'AUTH_LOGIN') await sw.runSerial(forgetWait).catch(function () { console.debug('inbound wait reset failed'); });
    await closeAndSend();
  }

  // 보내기가 서버를 기다리는 동안에도 신호는 나간다.
  function onTick() {
    closeAndSend();
    beat().catch(function () { console.debug('inbound heartbeat failed'); });
  }

  sw.inbound = { onCandidate, onBadge, flushInbound, channelsOpen };
  sw.onHandled.push(onHandled);
  sw.onTick.push(onTick);
  closeSafely();
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
