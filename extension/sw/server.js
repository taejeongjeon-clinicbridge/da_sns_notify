(function (root) {
  // 우리 서버를 부르는 유일한 곳이다. 두 함수 모두 직렬 큐 밖에서만 부르고, 어떤 경우에도 reject 하지 않는다.
  // 토큰·주소·본문은 로그에 남기지 않는다.
  const sw = root.sw;
  if (!sw) return;

  function failure(code, status) { return { ok: false, code, status }; }

  // 확인할 수 없으면 허용으로 본다.
  async function accessIsOff() {
    try { return (await chrome.permissions.contains({ origins: [root.SERVER_ORIGIN_PATTERN] })) === false; } catch (e) { return false; }
  }

  function buildInit(req, signal) {
    const init = { method: req.method, headers: {}, credentials: 'omit', redirect: 'error', signal };
    if (req.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(req.body);
    }
    if (req.token) init.headers.Authorization = 'Bearer ' + req.token;
    return init;
  }

  // 응답이 없으면 null, 있으면 { res, json }. 본문을 읽지 못했으면 json 은 undefined 다.
  // 타이머는 본문까지 읽은 뒤에 지운다. 머리만 오고 멈춘 본문도 한도가 끊어야 부른 쪽이 풀린다.
  async function exchange(req) {
    const ctrl = new AbortController();
    const init = buildInit(req, ctrl.signal);
    const timer = setTimeout(function () { ctrl.abort(); }, req.timeoutMs || root.SERVER_TIMEOUT_MS);
    try {
      let res;
      try { res = await fetch(root.SERVER_BASE_URL + req.path, init); } catch (e) { return null; }
      if (res.status === 204) return { res, json: null };
      let json;
      try { json = await res.json(); } catch (e) { /* 본문 없음 */ }
      return { res, json };
    } finally {
      clearTimeout(timer);
    }
  }

  function serverFailure(error, res) {
    const out = failure(error.code, res.status);
    if (typeof error.message === 'string') out.message = error.message;
    if (error.fields && typeof error.fields === 'object') out.fields = error.fields;
    const retryAfter = res.status === 429 && res.headers.get('Retry-After');
    if (retryAfter && /^\d+$/.test(retryAfter)) out.retryAfterSec = Number(retryAfter);
    return out;
  }

  async function send(req) {
    if (!root.SERVER_BASE_URL) return failure('SERVER_DOWN', 0); // lib/serverconfig.js 를 읽지 못했다
    const answer = await exchange(req);
    if (!answer) {
      if (await accessIsOff()) return Object.assign(failure('PERMISSION_OFF', 0), { message: root.PERMISSION_OFF.message });
      return failure('SERVER_DOWN', 0);
    }
    const { res, json } = answer;
    const error = json && json.error;
    if (error && error.code !== undefined) {
      // 쓸 수 없는 code 는 내보내지 않는다. 2xx 여도 서버가 오류라고 한 것이니 성공으로 보지 않는다.
      return error.code && typeof error.code === 'string' ? serverFailure(error, res) : failure('SERVER_DOWN', res.status);
    }
    if (res.status >= 200 && res.status < 300 && json !== undefined) return { ok: true, status: res.status, json };
    return failure('SERVER_DOWN', res.status);
  }

  // 보내도 되는 auth, 아니면 null
  function readLogin(sessionKey) {
    return sw.runSerial(async function () {
      const { auth } = await sw.loadState(['auth']);
      if (root.authStatus(auth, Date.now()) !== 'in') return null;
      if (sessionKey !== undefined && (!sw.auth || sw.auth.sessionKey(auth) !== sessionKey)) return null;
      return auth;
    });
  }

  async function refresh() {
    if (!sw.auth || !sw.auth.refreshOnce) return { ok: false, code: 'LOGIN_REQUIRED' };
    return sw.auth.refreshOnce();
  }

  // 처음 읽은 사람의 토큰으로만 보낸다. 기다리는 사이 다른 사람이 로그인했으면 보내지 않는다.
  async function sendWithLogin(req) {
    const sendAs = function (auth) { return raw(Object.assign({}, req, { token: auth.idToken })); };

    let auth = await readLogin(req.sessionKey);
    if (!auth) return failure('LOGIN_REQUIRED', 0);
    const who = root.loginKey(auth);
    const readSameLogin = async function () {
      const latest = await readLogin(req.sessionKey);
      return latest && root.loginKey(latest) === who ? latest : null;
    };

    if (root.needsRefresh(auth, Date.now())) {
      const early = await refresh();
      if (!early.ok) return failure(early.code, 0);
      auth = await readSameLogin();
      if (!auth) return failure('LOGIN_REQUIRED', 0);
    }
    const first = await sendAs(auth);
    if (first.status !== 401) return first;

    const sent = auth.idToken;
    auth = await readSameLogin();
    if (auth && auth.idToken === sent) { // 다르면 기다리는 사이 다른 호출이 이미 갱신한 것이다
      const renewed = await refresh();
      if (!renewed.ok) return failure(renewed.code, 401);
      auth = await readSameLogin();
    }
    if (!auth) return failure('LOGIN_REQUIRED', 401);
    const second = await sendAs(auth);
    return second.status === 401 ? failure('LOGIN_REQUIRED', 401) : second;
  }

  // 두 함수의 겉. path 를 먼저 보고(주소에 그대로 이어 붙이므로 '/api/'로 시작하지 않으면 다른 호스트가 될 수 있다), 던져진 것은 모두 삼킨다.
  function guarded(fn) {
    return async function (req) {
      try {
        if (!/^\/api\//.test(req.path)) {
          console.debug('server call with a bad path');
          return Object.assign(failure('BAD_PATH', 0), { message: 'path must start with /api/' });
        }
        return await fn(req);
      } catch (e) {
        console.debug('server call failed');
        return failure('SERVER_DOWN', 0);
      }
    };
  }

  const raw = guarded(send);
  const request = guarded(sendWithLogin);
  sw.server = { raw, request };
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
