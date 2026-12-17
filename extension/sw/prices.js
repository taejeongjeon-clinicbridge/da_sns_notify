(function (root) {
  const sw = root.sw;
  if (!sw) return;

  const CACHE_TTL_MS = 10 * 60 * 1000;
  const pendingLists = new Map();
  const monthOf = (value) => typeof value === 'string' && value.length === 7 &&
    /^20\d{2}-(?:0[1-9]|1[0-2])$/.test(value);
  const validMonth = (value) => value === null || monthOf(value);
  const uuid = (value) => typeof value === 'string' && value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const validName = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
  const integerIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const failure = (code) => ({ ok: false, code });

  // 서버가 붙인 여분의 필드는 가격표나 화면 메시지에 옮기지 않는다.
  function readPrice(row) {
    if (!row) return null;
    const { id, name, price, keywords, eventMonth, updatedAt } = row;
    if (!uuid(id) || !validName(name) || !integerIn(price, 0, 1_000_000_000) ||
        !Array.isArray(keywords) || keywords.length > 50 || !keywords.every(validName) ||
        !validMonth(eventMonth) || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) return null;
    return { id, name, price, keywords, eventMonth, updatedAt };
  }

  function readMatch(row) {
    if (!row) return null;
    const { name, unitPrice, qty, eventMonth, custom, priceItemId } = row;
    if (!validName(name) || !integerIn(unitPrice, 0, 1_000_000_000) || qty !== 1 ||
        !validMonth(eventMonth) || custom !== false || !uuid(priceItemId)) return null;
    return { name, unitPrice, qty, eventMonth, custom, priceItemId };
  }

  async function requestItems(req, read, limit = Infinity) {
    if (!sw.server) return failure('SERVER_DOWN');
    const result = await sw.server.request(req);
    if (!result.ok) {
      if (result.status === 403 || result.code === 'FORBIDDEN') return failure('FORBIDDEN');
      if (['LOGIN_REQUIRED', 'PERMISSION_OFF'].includes(result.code)) return failure(result.code);
      return failure('SERVER_DOWN');
    }
    const rows = result.json && result.json.items;
    if (result.status !== 200 || !Array.isArray(rows) || rows.length > limit) return failure('SERVER_DOWN');
    const items = rows.map(read);
    return items.every(Boolean) ? { ok: true, items } : failure('SERVER_DOWN');
  }

  function keyFor(auth) { return sw.auth ? sw.auth.sessionKey(auth) : null; }

  function offersCache(auth, now) { return keyFor(auth) !== null && auth.expiresAt > now; }

  // 상태만 읽을 때는 만료된 캐시도 마지막 성공 시각으로 쓴다.
  function visibleCache(auth, cache, now) {
    return offersCache(auth, now) && cache && Array.isArray(cache.items) &&
      Number.isFinite(cache.fetchedAt) && cache.fetchedAt > 0 ? cache : null;
  }

  async function fetchList(sessionKey) {
    const path = root.SERVER_PATHS.priceItems;
    const result = await requestItems({ method: 'GET', path, sessionKey }, readPrice);
    return sw.runSerial(async function () {
      const { auth } = await sw.loadState(['auth']);
      if (keyFor(auth) !== sessionKey) return failure('LOGIN_REQUIRED');
      if (!result.ok) return result;
      const fetchedAt = Date.now();
      if (!offersCache(auth, fetchedAt)) return failure('LOGIN_REQUIRED');
      const priceCache = { items: result.items, fetchedAt };
      await sw.saveState({ priceCache });
      return { ok: true, ...priceCache };
    });
  }

  sw.handlers.PRICE_LIST = async function ({ force }) {
    if (force !== undefined && typeof force !== 'boolean') return failure('REJECTED');
    // 객체 안에 Promise를 담아 직렬 큐가 서버 응답을 기다리지 않도록 한다.
    const { answer } = await sw.runSerial(async function () {
      const { auth, priceCache } = await sw.loadState(['auth', 'priceCache']);
      const key = keyFor(auth);
      if (key === null) return { answer: failure('LOGIN_REQUIRED') };
      const now = Date.now();
      const cache = visibleCache(auth, priceCache, now);
      if (!force && cache && now - cache.fetchedAt >= 0 && now - cache.fetchedAt < CACHE_TTL_MS) {
        return { answer: { ok: true, items: cache.items, fetchedAt: cache.fetchedAt } };
      }
      if (!pendingLists.has(key)) {
        const request = fetchList(key).finally(function () { pendingLists.delete(key); });
        pendingLists.set(key, request);
      }
      return { answer: pendingLists.get(key) };
    });
    return answer;
  };

  sw.handlers.PRICE_MATCH = async function ({ concerns, bookingMonth }) {
    if (typeof concerns !== 'string' || concerns.length > 20_000 || !monthOf(bookingMonth)) return failure('REJECTED');
    const readAuth = async function () { return (await sw.loadState(['auth'])).auth; };
    const sessionKey = await sw.runSerial(async function () { return keyFor(await readAuth()); });
    if (sessionKey === null) return failure('LOGIN_REQUIRED');
    const path = root.SERVER_PATHS.priceMatch;
    const result = await requestItems({ method: 'POST', path, body: { concerns, bookingMonth }, sessionKey }, readMatch, 50);
    return sw.runSerial(async function () {
      const auth = await readAuth();
      if (keyFor(auth) !== sessionKey || (result.ok && !offersCache(auth, Date.now()))) return failure('LOGIN_REQUIRED');
      return result;
    });
  };

  sw.prices = { visibleCache };
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
