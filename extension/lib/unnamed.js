(function (root) {
  const C = (typeof module !== 'undefined' && module.exports) ? require('./constants.js') : root;
  // 항목 하나에 담을 수 있는 건수. 서버의 한도와 같다.
  const ITEM_COUNT_MAX = 500;

  // 배지가 알린 건수 가운데 이름을 보지 못한 것을 센다(기획서 5-2).
  // ledger = { entries: [{ id, assetId, channel, count, names, at, closeAt }], pending: [{ assetId, channel, name, at }] }
  // entries 는 배지 이벤트의 기록, pending 은 배지보다 먼저 온 이름이다. 둘 다 오래된 것이 앞이다. 입력을 바꾸지 않는다.
  function readLedger(v) {
    const isRecord = function (x) { return x != null && typeof x === 'object' && !Array.isArray(x); };
    const { entries, pending } = v || {};
    return {
      entries: Array.isArray(entries) ? entries.filter(function (e) { return isRecord(e) && Array.isArray(e.names); }) : [],
      pending: Array.isArray(pending) ? pending.filter(isRecord) : []
    };
  }

  function sameInbox(a, b) { return a.assetId === b.assetId && a.channel === b.channel; }

  function freshPending(ledger, now) {
    return ledger.pending.filter(function (p) { return now - p.at <= C.HOLD_MS; });
  }

  function onBadge(ledger, ev, now, newId) {
    // 자리 비운 사이의 건수는 누구인지 알 수 없다. 이름을 받지 않고 바로 마감한다.
    const away = ev.kind === 'away';
    const names = [];
    const pending = [];
    freshPending(ledger, now).forEach(function (p) {
      if (!away && sameInbox(p, ev) && names.length < ev.count) names.push(p.name);
      else pending.push(p);
    });
    const entry = {
      id: newId(), assetId: ev.assetId, channel: ev.channel, count: ev.count, names: names,
      at: now, closeAt: away ? now : now + C.HOLD_MS + C.SUPPLEMENT_WINDOW_MS
    };
    return { entries: ledger.entries.concat(entry), pending: pending };
  }

  // 후보 메시지가 아니라 이름을 센다. 미리보기가 바뀔 때마다, 같은 목록이 보이는 탭마다 같은 고객의 후보가 또 온다.
  // 배지는 읽지 않은 대화 수라 한 고객이 여러 번 써도 1만 오른다.
  function onCandidate(ledger, c, now) {
    const entries = ledger.entries.slice();
    const pending = freshPending(ledger, now);
    const i = entries.findIndex(function (e) {
      return sameInbox(e, c) && e.closeAt > now && e.names.length < e.count && !e.names.includes(c.name);
    });
    if (i >= 0) {
      entries[i] = Object.assign({}, entries[i], { names: entries[i].names.concat(c.name) });
      return { entries: entries, pending: pending };
    }
    const others = pending.filter(function (p) { return !(sameInbox(p, c) && p.name === c.name); });
    return { entries: entries, pending: others.concat({ assetId: c.assetId, channel: c.channel, name: c.name, at: now }) };
  }

  // 바뀐 것이 없으면 ledger 는 받은 객체 그대로다(부르는 쪽은 이것으로 저장할지를 정한다).
  function closeDue(ledger, now) {
    const items = [];
    const entries = ledger.entries.filter(function (e) {
      if (!(e.closeAt <= now)) return true;
      for (let left = e.count - e.names.length; left > 0; left -= ITEM_COUNT_MAX) {
        items.push({ kind: 'unnamed', assetId: e.assetId, channel: e.channel, count: Math.min(left, ITEM_COUNT_MAX), detectedAt: e.at });
      }
      return false;
    });
    const pending = freshPending(ledger, now);
    const changed = entries.length !== ledger.entries.length || pending.length !== ledger.pending.length;
    return { ledger: changed ? { entries: entries, pending: pending } : ledger, items: items };
  }

  // MBX 바로 아래에 두지 않는다: onBadge, onCandidate 는 흔한 이름이다.
  root.unnamed = { readLedger: readLedger, onBadge: onBadge, onCandidate: onCandidate, closeDue: closeDue };
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
