(function (root) {
  const sw = root.sw;
  if (!sw) return;

  const fieldKeys = ['name', 'nationality', 'birthDate', 'phone', 'gender', 'consultRequired',
    'interpreterRequired', 'concerns', 'preferred', 'referral', 'nameKo', 'concernsKo',
    'visitKind', 'treatmentHistory', 'budget', 'companion'];
  const patchKeys = [...fieldKeys, 'channel', 'confirmedAt', 'memo', 'registeredAt', 'threadCustomerName'];
  const createKeys = [...patchKeys, 'id', 'source', 'assetId', 'threadId', 'rawText', 'items'];
  const statuses = ['reviewing', 'confirmed', 'visited', 'cancelled'];
  const webPath = '/reservations';
  const webFocusPrefix = webPath + '?focus=';

  const isString = (value) => typeof value === 'string';
  const nullableString = (value) => value === null || isString(value);
  const boolean = (value) => typeof value === 'boolean';
  const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const filled = (value) => isString(value) && value.trim() !== '';
  const onlyKeys = (value, keys) => record(value) && Object.keys(value).every((key) => keys.includes(key));
  const uuid = (value) => isString(value) && value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const rejected = () => ({ ok: false, code: 'REJECTED' });

  function isFields(fields) {
    return record(fields) && ['name', 'nationality', 'phone', 'gender', 'consultRequired',
      'interpreterRequired', 'concerns'].every((key) => isString(fields[key])) &&
      nullableString(fields.birthDate) && Array.isArray(fields.preferred) && fields.preferred.length === 3 &&
      fields.preferred.every((date) => record(date) && nullableString(date.date) && nullableString(date.at) && isString(date.raw)) &&
      record(fields.referral) && isString(fields.referral.category) && isString(fields.referral.raw);
  }

  function isItem(item) {
    return record(item) && isString(item.name) && Number.isFinite(item.unitPrice) && Number.isInteger(item.qty) &&
      nullableString(item.eventMonth) && boolean(item.custom) && nullableString(item.priceItemId);
  }

  function isReservation(reservation) {
    return isFields(reservation) && uuid(reservation.id) && statuses.includes(reservation.status) &&
      ['inbox_bubble', 'inbox_paste', 'web'].includes(reservation.source) &&
      ['instagram_direct', 'wec'].includes(reservation.channel) &&
      ['assetId', 'threadId', 'threadCustomerName', 'confirmedAt', 'visitDate', 'cancelReason', 'bookingDate']
        .every((key) => nullableString(reservation[key])) &&
      ['registeredAt', 'registeredDate', 'updatedAt', 'memo', 'rawText'].every((key) => isString(reservation[key])) &&
      ['autoVisited', 'everConfirmed', 'everVisited'].every((key) => boolean(reservation[key])) &&
      (reservation.amount === null || Number.isFinite(reservation.amount)) &&
      Array.isArray(reservation.items) && reservation.items.every(isItem) &&
      record(reservation.createdBy) && isString(reservation.createdBy.id) && nullableString(reservation.createdBy.name);
  }

  // 공통 서버 호출이 로그인과 갱신을 처리한다. 성공 본문의 구조가 계약과 다르면 저장·조회 성공으로 알리지 않는다.
  async function request(req, readBody) {
    if (!sw.server) return { ok: false, code: 'SERVER_DOWN', status: 0 };
    const result = await sw.server.request(req);
    if (!result.ok) return result;
    const data = record(result.json) && readBody(result.json, result.status);
    if (!data) return { ok: false, code: 'SERVER_DOWN', status: result.status };
    return { ok: true, ...data };
  }

  function readReservation(json, status) {
    return status === 200 && isReservation(json.reservation) && { reservation: json.reservation };
  }

  function change(id, method, suffix, body) {
    if (!uuid(id)) return rejected();
    const path = root.SERVER_PATHS.reservations + '/' + id + suffix;
    return request({ method, path, body }, readReservation);
  }

  sw.handlers.GET_UI_PREFS = async function () {
    const { uiPrefs } = await sw.loadState(['uiPrefs']);
    return { ok: true, sidebarOpen: record(uiPrefs) && uiPrefs.sidebarOpen === true };
  };

  sw.handlers.SET_UI_PREFS = async function ({ sidebarOpen }) {
    if (!boolean(sidebarOpen)) return rejected();
    await sw.saveState({ uiPrefs: { sidebarOpen } });
    return { ok: true, sidebarOpen };
  };

  // 웹 예약의 원본은 그대로 두고 이 브라우저에 대화와 예약 ID의 연결만 보관한다.
  const webOnly = r => r.source === 'web' && r.assetId === null && r.threadId === null;
  const linkChannel = value => ['instagram_direct', 'wec'].includes(value);
  const linkSession = async () => sw.auth.sessionKey((await sw.loadState(['auth'])).auth);
  async function owner(sessionKey) {
    return request({ method: 'GET', path: root.SERVER_PATHS.me, sessionKey }, (json, status) =>
      status === 200 && filled(json.user?.id) && { userId: json.user.id });
  }
  async function webDetail(id, sessionKey) {
    return request({ method: 'GET', path: root.SERVER_PATHS.reservations + '/' + id, sessionKey },
      (json, status) => readReservation(json, status) && json.reservation.id === id && { reservation: json.reservation });
  }

  sw.handlers.RESV_SEARCH_WEB = async function ({ q, channel, page = 1 }) {
    if (!filled(q) || q.length > 200 || !linkChannel(channel) || !Number.isInteger(page) || page < 1) return rejected();
    const body = { from: '2000-01-01', to: '2099-12-31', basis: 'registered', tab: 'all', channel, q: q.trim(), page };
    return request({ method: 'POST', path: root.SERVER_PATHS.reservations + '/list', body }, (json, status) => {
      if (status !== 200 || !Array.isArray(json.rows) || !json.rows.every(isReservation)) return false;
      const rows = json.rows.filter(r => webOnly(r) && r.channel === channel).map(r => ({
        id: r.id, name: r.nameKo || r.name, nickname: r.threadCustomerName,
        date: r.bookingDate || r.registeredDate, status: r.status, phoneEnd: r.phone.replace(/\D/g, '').slice(-4)
      }));
      return { rows, more: json.total > page * 20 };
    });
  };

  sw.handlers.RESV_LINK_WEB = async function ({ assetId, threadId, channel, id, remove }) {
    if (!filled(assetId) || !filled(threadId) || !uuid(id) || !linkChannel(channel) || !boolean(remove)) return rejected();
    const sessionKey = await linkSession();
    if (!sessionKey) return { ok: false, code: 'LOGIN_REQUIRED' };
    const user = await owner(sessionKey);
    if (!user.ok) return user;
    if (!remove) {
      const detail = await webDetail(id, sessionKey);
      if (!detail.ok) return detail;
      if (!webOnly(detail.reservation) || detail.reservation.channel !== channel) return rejected();
    }
    return sw.runSerial(async () => {
      if (sessionKey !== await linkSession()) return rejected();
      const { webLinks = [], webLinkExclusions = [] } = await sw.loadState(['webLinks', 'webLinkExclusions']);
      const existing = webLinks.find(l => l.userId === user.userId && l.id === id);
      if (existing && (existing.assetId !== assetId || existing.threadId !== threadId)) {
        return { ok: false, code: 'ALREADY_LINKED' };
      }
      const next = webLinks.filter(l => l !== existing);
      if (!remove) next.push({ userId: user.userId, assetId, threadId, channel, id });
      const exclusions = webLinkExclusions.filter(l => !(l.userId === user.userId && l.assetId === assetId &&
        l.threadId === threadId && l.id === id));
      if (remove) exclusions.push({ userId: user.userId, assetId, threadId, id });
      await sw.saveState({ webLinks: next, webLinkExclusions: exclusions });
      return { ok: true };
    });
  };

  // 검색 API는 부분 일치다. 메신저 닉네임과 채널을 다시 대조한 뒤에만 합친다.
  const nicknameKey = value => isString(value) ? value.trim().replace(/^@/, '').toLowerCase() : '';
  async function nicknameMatches(channel, nickname, sessionKey, assetId, threadId) {
    const q = nicknameKey(nickname);
    const matches = new Map();
    for (let page = 1; page <= 5; page++) {
      const body = { from: '2000-01-01', to: '2099-12-31', basis: 'registered', tab: 'all', channel, q, page };
      const result = await request({ method: 'POST', path: root.SERVER_PATHS.reservations + '/list', body, sessionKey },
        (json, status) => status === 200 && Array.isArray(json.rows) && json.rows.every(isReservation) &&
          Number.isInteger(json.total) && { rows: json.rows, total: json.total });
      if (!result.ok) return { warning: '닉네임으로 웹 예약을 확인하지 못했습니다.' };
      for (const row of result.rows) {
        if (row.channel !== channel || nicknameKey(row.threadCustomerName) !== q) continue;
        matches.set(row.id, row);
      }
      if (result.total <= page * 20) {
        const rows = [...matches.values()];
        const web = rows.filter(webOnly);
        if (!web.length) return { rows: [] };
        const otherThread = rows.some(r => !webOnly(r) && (r.assetId !== assetId || r.threadId !== threadId));
        const customers = new Set(rows.map(r => r.name.trim().toLowerCase()));
        const births = new Set(rows.map(r => r.birthDate).filter(Boolean));
        if (otherThread || customers.size > 1 || births.size > 1) break;
        return { rows: web };
      }
    }
    return { warning: '같은 닉네임의 예약을 구분하기 어렵습니다. 웹 예약 연결에서 고객을 확인하세요.' };
  }

  sw.handlers.RESV_LIST = async function ({ assetId, threadId, nickname, channel }) {
    if (!filled(assetId) || !filled(threadId)) return rejected();
    const query = new URLSearchParams({ assetId, threadId });
    const path = root.SERVER_PATHS.reservationsByThread + '?' + query.toString();
    const sessionKey = await linkSession();
    const result = await request({ method: 'GET', path, sessionKey }, function ({ reservations }, status) {
      return status === 200 && Array.isArray(reservations) && reservations.every(isReservation) && { reservations };
    });
    if (!result.ok) return result;
    const { webLinks = [] } = await sw.loadState(['webLinks']);
    const here = l => l.assetId === assetId && l.threadId === threadId && uuid(l.id);
    const links = webLinks.filter(here);
    const auto = linkChannel(channel) && filled(nickname) && nickname.length <= 200 && nicknameKey(nickname);
    if (!auto && !links.length) return result;
    const user = await owner(sessionKey);
    if (!user.ok) return user;
    const owned = links.filter(l => l.userId === user.userId);
    if (auto) {
      const found = await nicknameMatches(channel, nickname, sessionKey, assetId, threadId);
      if (found.warning) result.matchWarning = found.warning;
      if (found.rows?.length) {
        // 여러 탭이 같은 닉네임을 동시에 검색해도 한 예약은 한 대화에만 묶는다.
        await sw.runSerial(async () => {
          if (sessionKey !== await linkSession()) return;
          const state = await sw.loadState(['webLinks', 'webLinkExclusions']);
          const next = [...(state.webLinks || [])];
          const excluded = (state.webLinkExclusions || []).filter(l => here(l) && l.userId === user.userId);
          for (const row of found.rows) {
            if (excluded.some(l => l.id === row.id)) continue;
            const previous = next.find(l => l.userId === user.userId && l.id === row.id);
            if (previous) {
              if (!here(previous)) result.matchWarning = '같은 닉네임의 예약이 다른 대화에 연결되어 있습니다.';
              continue;
            }
            if (result.reservations.some(old => old.id === row.id)) continue;
            next.push({ userId: user.userId, assetId, threadId, channel, id: row.id, automatic: true });
            result.reservations.push({ ...row, nicknameMatched: true });
          }
          if (next.length !== (state.webLinks || []).length) await sw.saveState({ webLinks: next });
        });
      }
    }
    const details = await Promise.all(owned.map(l => webDetail(l.id, sessionKey)));
    for (const [i, response] of details.entries()) {
      if (!response.ok) {
        if (response.status === 404) continue;
        return response;
      }
      const r = response.reservation;
      if (webOnly(r) && r.channel === owned[i].channel && !result.reservations.some(old => old.id === r.id)) {
        result.reservations.push(owned[i].automatic ? { ...r, nicknameMatched: true } : r);
      }
    }
    return result;
  };

  sw.handlers.RESV_PARSE = function ({ text, source }) {
    if (!isString(text) || !['inbox_bubble', 'inbox_paste'].includes(source)) return rejected();
    const path = root.SERVER_PATHS.reservationParse;
    const timeoutMs = root.PARSE_TIMEOUT_MS;
    return request({ method: 'POST', path, body: { text, source }, timeoutMs }, function (json, status) {
      function person(value) {
        if (!record(value)) return false;
        const { fields, flags, formLike, freeText, itemsDraft, rawText } = value;
        return isFields(fields) && record(flags) && Object.values(flags).every(isString) &&
          boolean(formLike) && boolean(freeText) && Array.isArray(itemsDraft) && itemsDraft.every(isItem) &&
          (rawText === undefined || isString(rawText)) &&
          { fields, flags, formLike, freeText, itemsDraft, ...(rawText && { rawText }) };
      }
      const first = status === 200 && person(json);
      if (!first || json.additional === undefined) return first;
      if (!Array.isArray(json.additional) || json.additional.length > 19 || !first.rawText) return false;
      const additional = json.additional.map(person);
      return additional.every(p => p && p.rawText) && { ...first, additional };
    });
  };

  sw.handlers.RESV_CREATE = function ({ input }) {
    if (Array.isArray(input)) {
      if (input.length < 2 || input.length > 20 || !input.every(r => onlyKeys(r, createKeys) && uuid(r.id))) return rejected();
      return request({ method: 'POST', path: root.SERVER_PATHS.reservations + '/batch', body: { reservations: input } },
        function ({ reservations }, status) {
          return (status === 200 || status === 201) && Array.isArray(reservations) &&
            reservations.length === input.length && reservations.every((r, i) => isReservation(r) &&
              r.id === input[i].id && r.threadId === input[i].threadId && r.assetId === input[i].assetId) &&
            { reservations, existing: status === 200 };
        });
    }
    if (!onlyKeys(input, createKeys) || !uuid(input.id)) return rejected();
    return request({ method: 'POST', path: root.SERVER_PATHS.reservations, body: input }, function ({ reservation }, status) {
      return (status === 200 || status === 201) && isReservation(reservation) && { reservation, existing: status === 200 };
    });
  };

  sw.handlers.RESV_DETAIL = function ({ id }) {
    if (!uuid(id)) return rejected();
    return request({ method: 'GET', path: root.SERVER_PATHS.reservations + '/' + id }, (json, status) =>
      readReservation(json, status) && json.reservation.id === id && Array.isArray(json.audit) &&
      { reservation: json.reservation, audit: json.audit });
  };

  sw.handlers.RESV_DELETE = async function ({ id }) {
    if (!uuid(id)) return rejected();
    const { auth } = await sw.loadState(['auth']);
    if (auth?.role !== 'admin') return rejected();
    const result = await sw.server.request({ method: 'DELETE', path: root.SERVER_PATHS.reservations + '/' + id });
    if (!result.ok) return result;
    return result.status === 204 ? { ok: true } : rejected();
  };

  sw.handlers.RESV_STATUS = function ({ id, to, confirmedAt, visitDate, cancelReason }) {
    if (!statuses.includes(to)) return rejected();
    const body = { to };
    if (confirmedAt !== undefined) body.confirmedAt = confirmedAt;
    if (to === 'visited' && visitDate !== undefined) body.visitDate = visitDate;
    if (to === 'cancelled' && cancelReason !== undefined) body.cancelReason = cancelReason;
    return change(id, 'POST', '/status', body);
  };

  sw.handlers.RESV_SET_CONFIRMED_AT = function ({ id, confirmedAt }) {
    if (!nullableString(confirmedAt)) return rejected();
    return change(id, 'PATCH', '', { confirmedAt });
  };

  sw.handlers.RESV_SET_FIELDS = function ({ id, patch }) {
    if (!onlyKeys(patch, [...patchKeys, 'visitDate'])) return rejected();
    return change(id, 'PATCH', '', patch);
  };

  sw.handlers.RESV_SET_ITEMS = function ({ id, items }) {
    if (!Array.isArray(items)) return rejected();
    return change(id, 'PUT', '/items', { items });
  };

  sw.handlers.OPEN_WEB = async function ({ path }) {
    if (path !== webPath && !(isString(path) && path.startsWith(webFocusPrefix) && uuid(path.slice(webFocusPrefix.length)))) {
      return rejected();
    }
    if (!root.SERVER_BASE_URL) return { ok: false, code: 'SERVER_DOWN', status: 0 };
    await chrome.tabs.create({ url: root.SERVER_BASE_URL + path });
    return { ok: true };
  };
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
