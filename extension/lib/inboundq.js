// 서버로 보낼 인입의 대기열 규칙(구조 문서 7-6). 순수 함수.
// box = { queue, state } = 저장소의 { inboundQueue, inboundState }. 입력을 바꾸지 않는다.
// 바뀐 것이 없으면 받은 box를, queue와 state도 바뀐 쪽만 새로 만들어 돌려준다(부르는 쪽이 바뀐 쪽만 저장한다).
(function (root) {
  const K = (typeof module !== 'undefined' && module.exports) ? require('../lib/kst.js') : root;

  const INBOUND_TTL_MS = 259200000;
  const INBOUND_QUEUE_MAX = 2000;
  const INBOUND_BATCH_MAX = 100;
  const INBOUND_RETRY_MAX_MS = 3600000;
  const INBOUND_RETRY_DELAYS_MS = [30000, 120000, 600000, 1800000, INBOUND_RETRY_MAX_MS];
  const FINAL_STATUSES = ['accepted', 'duplicate', 'rejected']; // 서버가 이렇게 답한 항목만 지운다

  function num(v) {
    return Number.isFinite(v) ? v : 0;
  }

  function withBox(box, queue, state) {
    return Object.assign({}, box, { queue, state });
  }

  function readInbound(st) {
    const { inboundQueue: queue, inboundState: state } = st || {};
    return {
      queue: Array.isArray(queue) ? queue : [],
      state: state && typeof state === 'object' && !Array.isArray(state) ? state : {},
    };
  }

  // 날짜로 읽을 수 없는 시각은 지금으로 본다. 빈 날짜가 열쇠가 되면 모든 날의 그 이름이 한 건이 된다.
  function detectedAtOf(item, now) {
    return K.kstDateOf(item.detectedAt) ? item.detectedAt : now;
  }

  function seenKey(item, date) {
    return [date, item.assetId, item.channel, item.name].join('|');
  }

  // 그날 적어 둔 열쇠. 다른 날의 것이면 없는 것으로 본다.
  function keysOn(state, date) {
    const seen = state.seen;
    return seen && seen.date === date && Array.isArray(seen.keys) ? seen.keys : [];
  }

  function seenToday(state, item, now) {
    const today = K.kstDateOf(now);
    return item.kind === 'named'
      && K.kstDateOf(detectedAtOf(item, now)) === today
      && keysOn(state, today).includes(seenKey(item, today));
  }

  // 오늘 감지한 이름만 적는다. PC 시계가 서버보다 빠르면(clockSkewMs < 0) 서버는 그 시각을 당겨 전날로 넣을 수 있다.
  // 그것까지 적으면 다음 날 그 이름이 하루 종일 막히므로, 당긴 시각도 오늘일 때만 적는다.
  function remembers(state, item, detectedAt, today) {
    const serverAt = detectedAt + Math.min(0, num(state.clockSkewMs));
    return item.kind === 'named' && K.kstDateOf(detectedAt) === today && K.kstDateOf(serverAt) === today;
  }

  function enqueue(box, item, now, newId) {
    if (seenToday(box.state, item, now)) return box;
    const detectedAt = detectedAtOf(item, now);
    const today = K.kstDateOf(now);
    let queue = box.queue.concat([Object.assign({ id: newId() }, item, { detectedAt, createdAt: now })]);
    let state = box.state;
    if (remembers(state, item, detectedAt, today)) {
      const keys = keysOn(state, today).concat([seenKey(item, today)]);
      state = Object.assign({}, state, { seen: { date: today, keys } });
    }
    const over = queue.length - INBOUND_QUEUE_MAX;
    if (over > 0) {
      queue = queue.slice(over);
      state = Object.assign({}, state, { dropped: num(state.dropped) + over });
    }
    return withBox(box, queue, state);
  }

  function dropExpired(box, now) {
    let { queue, state } = box;
    const kept = queue.filter((it) => now - num(it.createdAt) <= INBOUND_TTL_MS);
    if (kept.length < queue.length) {
      state = Object.assign({}, state, { dropped: num(state.dropped) + queue.length - kept.length });
      queue = kept;
    }
    // 로그아웃한 브라우저에 어제의 고객 이름이 남지 않게 한다.
    const seen = state.seen;
    if (seen && seen.date !== K.kstDateOf(now) && seen.keys && seen.keys.length) {
      state = Object.assign({}, state, { seen: { date: '', keys: [] } });
    }
    return queue === box.queue && state === box.state ? box : withBox(box, queue, state);
  }

  // 서버는 모르는 열쇠가 든 항목을 버리므로(INVALID) 보낼 것만 하나씩 적는다.
  function pickBatch(queue) {
    return queue.slice(0, INBOUND_BATCH_MAX).map((it) => {
      const detectedAt = new Date(num(it.detectedAt));
      const out = {
        id: it.id,
        kind: it.kind,
        assetId: it.assetId,
        channel: it.channel,
        detectedAt: (Number.isNaN(detectedAt.getTime()) ? new Date(0) : detectedAt).toISOString(),
      };
      if (it.kind === 'named') out.name = it.name;
      else out.count = it.count;
      return out;
    });
  }

  function applyFailure(box, { code, retryAfterSec }, now) {
    const previousAttempts = box.state.attempts;
    const attempts = Number.isInteger(previousAttempts) && previousAttempts >= 0 ? previousAttempts + 1 : 1;
    const delay = INBOUND_RETRY_DELAYS_MS[Math.min(attempts, INBOUND_RETRY_DELAYS_MS.length) - 1];
    const retryAfterMs = Math.min(num(retryAfterSec) * 1000, INBOUND_RETRY_MAX_MS);
    return withBox(box, box.queue, Object.assign({}, box.state, {
      attempts,
      nextTryAt: now + Math.max(delay, retryAfterMs),
      lastFailAt: now,
      lastFailCode: code,
    }));
  }

  // results[i]는 batch[i]의 답이다. 보내는 사이 대기열이 바뀌므로 지울 항목은 자리가 아니라 id로 찾는다.
  function applyResults(box, batch, results, now) {
    const statusOf = (i) => (results[i] ? results[i].status : undefined);
    const countOf = (status, kind) => batch.filter((it, i) => statusOf(i) === status && (!kind || it.kind === kind)).length;
    const doneIds = new Set(batch.filter((it, i) => FINAL_STATUSES.includes(statusOf(i))).map((it) => it.id));

    const today = K.kstDateOf(now);
    const sameDay = box.state.sentDate === today;
    const state = Object.assign({}, box.state, {
      sentDate: today,
      sentNamed: (sameDay ? num(box.state.sentNamed) : 0) + countOf('accepted', 'named'),
      sentUnnamed: (sameDay ? num(box.state.sentUnnamed) : 0) + countOf('accepted', 'unnamed'),
      rejected: num(box.state.rejected) + countOf('rejected'),
    });
    const queue = doneIds.size ? box.queue.filter((it) => !doneIds.has(it.id)) : box.queue;
    const next = withBox(box, queue, state);

    const allDone = batch.every((it) => doneIds.has(it.id));
    if (!allDone) return applyFailure(next, { code: 'ITEM_RETRY' }, now);
    return withBox(next, queue, Object.assign({}, state, { attempts: 0, nextTryAt: 0, lastOkAt: now }));
  }

  root.inboundq = {
    INBOUND_TTL_MS,
    INBOUND_QUEUE_MAX,
    INBOUND_BATCH_MAX,
    INBOUND_RETRY_DELAYS_MS,
    readInbound,
    seenToday,
    enqueue,
    dropExpired,
    pickBatch,
    applyFailure,
    applyResults,
  };
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
