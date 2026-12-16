(function (root) {
  // 로그인 토큰을 바꾸고 저장하는 곳이다. 서버를 기다리는 동안에는 직렬 큐를 잡지 않고, 저장소를 읽고 쓸 때만 짧게 쓴다.
  // 토큰과 이메일은 로그에 남기지 않는다.
  const sw = root.sw;
  if (!sw) return;

  let inflight = null; // 진행 중인 갱신의 Promise

  function failure(code) { return { ok: false, code }; }
  function isLoggedIn(auth) { return root.authStatus(auth, Date.now()) === 'in'; }

  // 아래 둘은 직렬 큐 안에서만 부른다.
  async function readAuth() { return (await sw.loadState(['auth'])).auth; }
  function writeAuth(auth) { return sw.saveState({ auth }); }

  // 저장하지 않고 버리는 갱신 토큰을 서버에서 폐기한다. 큐 밖에서 부른다. 한 번만 보내고, 실패해도 던지지 않는다.
  async function revoke(token) {
    if (typeof token !== 'string' || token === '') return;
    try {
      await sw.server.raw({
        method: 'POST', path: root.SERVER_PATHS.authLogout, body: { refreshToken: token }, timeoutMs: root.LOGOUT_TIMEOUT_MS
      });
    } catch (e) { console.debug('token revoke failed'); }
  }

  // 갱신의 응답 r 을 저장소에 반영한다. 직렬 큐 안에서 부른다. sent 는 요청에 쓴 갱신 토큰이다.
  // { result, unused } 를 돌려준다. unused 는 응답으로 왔지만 쓰지 않아 폐기할 갱신 토큰이다(없으면 undefined).
  async function settleRefresh(sent, r) {
    const auth = await readAuth();
    if (!r.ok && r.code !== 'REFRESH_INVALID') {
      return { result: failure(r.code === 'PERMISSION_OFF' ? 'PERMISSION_OFF' : 'SERVER_DOWN') };
    }
    // 응답을 기다리는 사이에 로그아웃했거나 다시 로그인했으면 이 응답은 지난 로그인의 것이다.
    const loggedIn = isLoggedIn(auth);
    if (!loggedIn || auth.refreshToken !== sent) {
      return { result: loggedIn ? { ok: true } : failure('LOGIN_REQUIRED'), unused: r.json ? r.json.refreshToken : undefined };
    }
    const now = Date.now();
    if (!r.ok) {
      // auth.state 가 'expired' 가 되는 곳은 여기뿐이다.
      const { email, name, role } = auth;
      await writeAuth({ state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email, name, role, updatedAt: now });
      return { result: failure('LOGIN_REQUIRED') };
    }
    const next = root.applyTokens(auth, r.json, now);
    if (!next) return { result: failure('SERVER_DOWN') };
    await writeAuth(next);
    return { result: { ok: true } };
  }

  async function refresh() {
    const auth = await sw.runSerial(readAuth);
    if (!isLoggedIn(auth)) return failure('LOGIN_REQUIRED');
    const sent = auth.refreshToken;
    const r = await sw.server.raw({ method: 'POST', path: root.SERVER_PATHS.authRefresh, body: { refreshToken: sent } });
    const { result, unused } = await sw.runSerial(function () { return settleRefresh(sent, r); });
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

  sw.auth = { refreshOnce };
  sw.onTick.push(tickRefresh);
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
