(function (root) {
  // 이름 후보와 배지 이벤트를 서버로 보낼 대기열과 이름 미확인 기록에 쌓는다(구조 문서 7-6). 이름과 계정은 로그에 남기지 않는다.
  const sw = root.sw;
  if (!sw) return;
  const Q = root.inboundq;
  const U = root.unnamed;

  // 서버는 uuid 만 받는다. 다른 모양으로 대신하지 않는다.
  function newId() { return crypto.randomUUID(); }

  // 저장소를 만지는 일은 여기뿐이다. 직렬 큐 안에서만 부른다.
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

  sw.inbound = { onCandidate, onBadge };
  sw.onHandled.push(closeSafely);
  sw.onTick.push(closeSafely);
  closeSafely();
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
