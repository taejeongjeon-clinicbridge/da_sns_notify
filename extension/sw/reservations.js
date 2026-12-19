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

  sw.handlers.RESV_LIST = function ({ assetId, threadId }) {
    if (!filled(assetId) || !filled(threadId)) return rejected();
    const query = new URLSearchParams({ assetId, threadId });
    const path = root.SERVER_PATHS.reservationsByThread + '?' + query.toString();
    return request({ method: 'GET', path }, function ({ reservations }, status) {
      return status === 200 && Array.isArray(reservations) && reservations.every(isReservation) && { reservations };
    });
  };

  sw.handlers.RESV_PARSE = function ({ text, source }) {
    if (!isString(text) || !['inbox_bubble', 'inbox_paste'].includes(source)) return rejected();
    const path = root.SERVER_PATHS.reservationParse;
    const timeoutMs = root.PARSE_TIMEOUT_MS;
    return request({ method: 'POST', path, body: { text, source }, timeoutMs }, function (json, status) {
      const { fields, flags, formLike, freeText, itemsDraft } = json;
      return status === 200 && isFields(fields) && record(flags) && Object.values(flags).every(isString) &&
        boolean(formLike) && boolean(freeText) && Array.isArray(itemsDraft) && itemsDraft.every(isItem) &&
        { fields, flags, formLike, freeText, itemsDraft };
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
