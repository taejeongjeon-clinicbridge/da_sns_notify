(function (root) {
  // 로그인 토큰을 바꾸고 저장하는 곳이다. 서버를 기다리는 동안에는 직렬 큐를 잡지 않고, 저장소를 읽고 쓸 때만 짧게 쓴다.
  // 토큰과 이메일은 로그에 남기지 않는다.
  const sw = root.sw;
  if (!sw) return;

  let inflight = null; // 진행 중인 갱신의 Promise
  let loggingIn = null; // 진행 중인 로그인의 Promise
  let session = 0; // 새 로그인, 로그아웃, 만료 때 바뀐다. 진행 중인 요청의 로그인 수명을 가른다.
  let epoch = 0; // 로그아웃할 때마다 1 오른다. 로그인하는 동안 달라졌으면 그 로그인은 저장하지 않는다

  function failure(code) { return { ok: false, code }; }
  function isLoggedIn(auth) { return root.authStatus(auth, Date.now()) === 'in'; }

  function sessionKey(auth) { return isLoggedIn(auth) ? session + ':' + root.loginKey(auth) : null; }

  // 아래 둘은 직렬 큐 안에서만 부른다.
  async function readAuth() { return (await sw.loadState(['auth'])).auth; }
  function writeAuth(auth) { return sw.saveState({ auth }); }

  // 저장하지 않고 버리는 갱신 토큰을 서버에서 폐기한다. 큐 밖에서 부른다. 한 번만 보내고, 실패해도 던지지 않는다.
  async function revoke(token) {
    if (typeof token !== 'string' || token === '') return;
    try {
      await sw.server.raw({
        method: 'POST', timeoutMs: root.LOGOUT_TIMEOUT_MS,
        path: token.startsWith('remember-ext.') ? root.SERVER_PATHS.passwordSession : root.SERVER_PATHS.authLogout,
        body: token.startsWith('remember-ext.') ? { action: 'logout', refreshToken: token } : { refreshToken: token }
      });
    } catch (e) { console.debug('token revoke failed'); }
  }

  // 갱신의 응답 r 을 저장소에 반영한다. 직렬 큐 안에서 부른다. sent 는 요청에 쓴 갱신 토큰이다.
  // { result, unused } 를 돌려준다. unused 는 응답으로 왔지만 쓰지 않아 폐기할 갱신 토큰이다(없으면 undefined).
  async function settleRefresh(sent, key, r) {
    const auth = await readAuth();
    if (!r.ok && r.code !== 'REFRESH_INVALID') {
      return { result: failure(r.code === 'PERMISSION_OFF' ? 'PERMISSION_OFF' : 'SERVER_DOWN') };
    }
    // 응답을 기다리는 사이에 로그아웃했거나 다시 로그인했으면 이 응답은 지난 로그인의 것이다.
    const loggedIn = isLoggedIn(auth);
    if (!loggedIn || sessionKey(auth) !== key || auth.refreshToken !== sent) {
      return { result: loggedIn ? { ok: true } : failure('LOGIN_REQUIRED'), unused: r.json ? r.json.refreshToken : undefined };
    }
    const now = Date.now();
    if (!r.ok) {
      // auth.state 가 'expired' 가 되는 곳은 여기뿐이다.
      const { email, name, role } = auth;
      await writeAuth({ state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email, name, role, updatedAt: now });
      session++;
      return { result: failure('LOGIN_REQUIRED') };
    }
    const next = root.applyTokens(auth, r.json, now);
    if (!next) return { result: failure('SERVER_DOWN') };
    await writeAuth(next);
    return { result: { ok: true } };
  }

  async function refresh() {
    const { auth, key } = await sw.runSerial(async function () {
      const auth = await readAuth();
      return { auth, key: sessionKey(auth) };
    });
    if (key === null) return failure('LOGIN_REQUIRED');
    const sent = auth.refreshToken;
    const password = auth.method === 'password';
    const r = await sw.server.raw({
      method: 'POST', path: password ? root.SERVER_PATHS.passwordSession : root.SERVER_PATHS.authRefresh,
      body: password ? { action: 'refresh', refreshToken: sent } : { refreshToken: sent }
    });
    const { result, unused } = await sw.runSerial(function () { return settleRefresh(sent, key, r); });
    revoke(unused); // 기다리지 않는다
    return result;
  }

  // 갱신은 한 번에 하나다. 진행 중이면 같은 Promise 를 돌려준다. reject 하지 않는다.
  function refreshOnce() {
    if (!inflight) {
      inflight = refresh()
        .catch(function () { console.debug('token refresh failed'); return failure('SERVER_DOWN'); })
        .finally(function () { inflight = null; });
    }
    return inflight;
  }

  // 1분 알람마다 부른다. 실패하면 다음 알람에 다시 한다.
  async function tickRefresh(now) {
    try {
      const auth = await sw.runSerial(readAuth);
      if (root.needsRefresh(auth, now)) await refreshOnce();
    } catch (e) { console.debug('refresh check failed'); }
  }

  // ---- 로그인 ----

  // 로그인 창을 여는 곳은 여기뿐이다.
  function launchFlow(url) { return chrome.identity.launchWebAuthFlow({ url: url, interactive: true }); }

  // 확인할 수 없으면 허용으로 본다.
  async function accessIsOn() {
    try { return (await chrome.permissions.contains({ origins: [root.SERVER_ORIGIN_PATTERN] })) !== false; } catch (e) { return true; }
  }

  // 로그인 창을 열어 토큰 요청의 본문 { code, codeVerifier, redirectUri } 를 만든다. 돌아온 주소가 이 로그인의 답이 아니면 null.
  async function askForCode() {
    const rand = function (n) { return crypto.getRandomValues(new Uint8Array(n)); };
    const codeVerifier = root.makeVerifier(rand);
    const state = root.makeVerifier(rand);
    const codeChallenge = await root.challengeOf(codeVerifier, function (b) { return crypto.subtle.digest('SHA-256', b); });
    const redirectUri = chrome.identity.getRedirectURL(root.AUTH_REDIRECT_PATH);
    const back = await launchFlow(root.buildStartUrl(root.SERVER_BASE_URL, { redirectUri, codeChallenge, state }));
    // parseRedirect 는 어디로 돌아왔는지 보지 않는다. 앞부분만 견주면 '…/authEVIL?code=…' 도 지나가므로 '?'·'#' 앞까지가 똑같은지 본다.
    if (typeof back !== 'string' || back.split(/[?#]/)[0] !== redirectUri) return null;
    const parsed = root.parseRedirect(back, state);
    return parsed.ok ? { code: parsed.code, codeVerifier, redirectUri } : null;
  }

  function exchangeFailure(r) {
    if (['FORBIDDEN', 'SERVER_DOWN', 'PERMISSION_OFF'].includes(r.code)) return failure(r.code);
    return failure(r.status >= 500 ? 'SERVER_DOWN' : 'LOGIN_FAILED');
  }

  async function passwordLogin(password) {
    if (typeof password !== 'string' || !password.length || password.length > 512) return failure('PASSWORD_REQUIRED');
    const startEpoch = epoch;
    if (!(await accessIsOn())) return failure('PERMISSION_OFF');
    const response = await sw.server.raw({ method: 'POST', path: root.SERVER_PATHS.authPassword, body: { password } });
    if (!response.ok) {
      if (response.status === 401) return failure('INVALID_PASSWORD');
      if (response.status === 429) return failure('RATE_LIMITED');
      if (response.status === 404) return failure('PASSWORD_UNAVAILABLE');
      return exchangeFailure(response);
    }
    const { idToken, refreshToken, expiresIn, role } = response.json || {};
    if (typeof refreshToken !== 'string' || !refreshToken.startsWith('remember-ext.')) return failure('LOGIN_FAILED');
    if (typeof idToken !== 'string' || !idToken.startsWith('temp-ext.') ||
        !Number.isFinite(expiresIn) || expiresIn <= 0 || !['admin', 'counselor'].includes(role)) return failure('LOGIN_FAILED');
    const result = await sw.runSerial(async () => {
      if (epoch !== startEpoch) return failure('LOGIN_FAILED');
      const now = Date.now();
      const auth = { state: 'in', method: 'password', idToken, refreshToken, expiresAt: now + expiresIn * 1000,
        email: '비밀번호 접속', name: '임시 접속', role, updatedAt: now };
      await sw.saveState({ auth, priceCache: { items: [], fetchedAt: 0 } });
      session++;
      return { ok: true, email: auth.email, role };
    });
    if (!result.ok) revoke(refreshToken);
    return result;
  }

  async function login() {
    const startEpoch = epoch;
    if (!(await accessIsOn())) return failure('PERMISSION_OFF');
    // 창을 열기 전에 서버가 답하는지 본다. 연결만 받고 답하지 않는 서버면 Chrome 은 창을 보이지 않은 채 끝없이 기다린다.
    const health = await sw.server.raw({ method: 'GET', path: root.SERVER_PATHS.health });
    if (!health.ok) return failure(health.code === 'PERMISSION_OFF' ? 'PERMISSION_OFF' : 'SERVER_DOWN');
    const body = await askForCode();
    if (!body) return failure('LOGIN_FAILED');
    const r = await sw.server.raw({ method: 'POST', path: root.SERVER_PATHS.authToken, body });
    if (!r.ok) return exchangeFailure(r);
    // 저장된 auth 를 넘기지 않는다. 응답에 갱신 토큰이 없을 때 앞 계정의 것을 이어 쓰게 된다.
    const next = root.applyTokens({ state: 'out' }, r.json, Date.now());
    if (!next) return failure('LOGIN_FAILED');
    const saved = await sw.runSerial(async function () {
      if (epoch !== startEpoch) return false;
      await sw.saveState({ auth: next, priceCache: { items: [], fetchedAt: 0 } });
      session++;
      return true;
    });
    if (!saved) {
      revoke(next.refreshToken); // 기다리지 않는다
      return failure('LOGIN_FAILED');
    }
    return { ok: true, email: next.email, role: next.role };
  }

  // 로그인은 한 번에 하나다. 진행 중이면 창을 새로 열지 않고 같은 Promise 를 돌려준다. reject 하지 않는다.
  // 사용자가 창을 닫은 것과 다른 오류를 가르지 않는다.
  function loginOnce(message) {
    if (!loggingIn) {
      loggingIn = (message.provider === 'google' ? login() : passwordLogin(message.password))
        .catch(function () { console.debug('login failed'); return failure('LOGIN_FAILED'); })
        .finally(function () { loggingIn = null; });
    }
    return loggingIn;
  }

  // ---- 로그아웃 ----

  // 이 기기에서 먼저 로그아웃하고 서버에 알린다. 서버의 답은 보지 않는다. 저장하지 못하면 reject 한다(로그아웃된 것이 아니다).
  async function logout() {
    epoch++;
    const token = await sw.runSerial(async function () {
      const auth = await readAuth();
      await sw.saveState({ auth: { state: 'out' }, priceCache: { items: [], fetchedAt: 0 } });
      session++;
      return auth && auth.refreshToken;
    });
    await revoke(token);
    return { ok: true };
  }

  // ---- 서버 상태 ----

  function numberOrZero(v) { return Number.isFinite(v) ? v : 0; }

  // 직렬 큐 안에서 돈다. 토큰과 만료 시각은 넣지 않는다.
  async function serverStatus() {
    const now = Date.now();
    const st = await sw.loadState(['auth', 'inboundQueue', 'inboundState', 'priceCache']);
    const auth = root.authStatus(st.auth, now);
    const known = auth !== 'out';
    const price = sw.prices && sw.prices.visibleCache(st.auth, st.priceCache, now);
    const queue = Array.isArray(st.inboundQueue) ? st.inboundQueue : [];
    const queuedAt = queue.map(function (item) { return item && item.createdAt; }).filter(Number.isFinite);
    const inbound = st.inboundState || {};
    const lastOkAt = numberOrZero(inbound.lastOkAt);
    const failing = numberOrZero(inbound.lastFailAt) > lastOkAt && typeof inbound.lastFailCode === 'string';
    // lib/kst.js 를 읽지 못했으면 오늘 보낸 수만 0 으로 하고 나머지는 답한다
    const sentToday = typeof root.kstDateOf === 'function' && inbound.sentDate === root.kstDateOf(now);
    return {
      ok: true,
      auth,
      email: known && typeof st.auth.email === 'string' ? st.auth.email : null,
      role: known ? (st.auth.role === 'admin' ? 'admin' : 'counselor') : null,
      queued: queue.length,
      oldestQueuedAt: queuedAt.length ? Math.min(...queuedAt) : null,
      sentNamed: sentToday ? numberOrZero(inbound.sentNamed) : 0,
      sentUnnamed: sentToday ? numberOrZero(inbound.sentUnnamed) : 0,
      dropped: numberOrZero(inbound.dropped),
      rejected: numberOrZero(inbound.rejected),
      clockSkewMs: numberOrZero(inbound.clockSkewMs),
      lastOkAt,
      lastFailCode: failing ? inbound.lastFailCode : null,
      lastBeatOkAt: numberOrZero(inbound.lastBeatOkAt),
      channelsOpen: sw.inbound ? await sw.inbound.channelsOpen(now) : [], // 인입 파일을 읽지 못해도 로그인 상태는 답한다
      permission: await accessIsOn(),
      priceCount: price ? price.items.length : 0,
      priceFetchedAt: price ? price.fetchedAt : 0
    };
  }

  sw.handlers.AUTH_LOGIN = loginOnce;
  sw.handlers.AUTH_LOGOUT = logout;
  sw.handlers.GET_SERVER_STATUS = serverStatus;
  sw.auth = { refreshOnce, sessionKey };
  sw.onTick.push(tickRefresh);
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
