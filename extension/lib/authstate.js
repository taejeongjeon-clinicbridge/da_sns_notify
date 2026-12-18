(function (root) {
  const REFRESH_BEFORE_MS = 300000;

  function filled(v) {
    return typeof v === 'string' && v !== '';
  }

  // 접속 만료 여부는 서버의 갱신 결과를 따른다.
  function authStatus(auth, now) {
    if (!auth || typeof auth !== 'object') return 'out';
    if (auth.state === 'expired') return 'expired';
    if (auth.state === 'in' && filled(auth.idToken) && filled(auth.refreshToken) && Number.isFinite(auth.expiresAt)) return 'in';
    return 'out';
  }

  function needsRefresh(auth, now) {
    return authStatus(auth, now) === 'in' && auth.expiresAt - now <= REFRESH_BEFORE_MS;
  }

  function decodePayload(idToken) {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const bin = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }

  // 화면 표시용이다. 서명을 확인하지 않으므로 권한 판단에 쓰지 않는다.
  function claimsForDisplay(idToken) {
    let claims = null;
    try { claims = decodePayload(idToken); } catch (e) { /* 읽을 수 없는 토큰은 아래 기본값 */ }
    if (!claims || typeof claims !== 'object') return { email: '', name: null, role: 'counselor' };
    if (typeof claims.iss === 'string' && claims.iss.endsWith('/auth/v1') && claims.aud === 'authenticated') {
      const { user_metadata: profile, app_metadata: app } = claims;
      const name = [profile?.name, profile?.full_name].find(filled);
      return {
        email: typeof claims.email === 'string' ? claims.email : '',
        name: name ?? null,
        role: app?.role === 'admin' ? 'admin' : 'counselor',
      };
    }
    const groups = claims['cognito:groups'];
    return {
      email: typeof claims.email === 'string' ? claims.email : '',
      name: filled(claims.name) ? claims.name : null,
      role: Array.isArray(groups) && groups.includes('admin') ? 'admin' : 'counselor',
    };
  }

  // 같은 사람의 로그인인지 견주는 값이다. 던지지 않는다. 저장하거나 응답·로그에 넣지 않는다.
  function loginKey(auth) {
    try {
      const { sub } = decodePayload(auth.idToken);
      if (filled(sub)) return 'sub:' + sub;
    } catch (e) { /* 읽을 수 없는 토큰은 이메일로 견준다 */ }
    return 'email:' + (auth && filled(auth.email) ? auth.email : '');
  }

  // 로그인과 갱신의 응답을 저장할 auth로 바꾼다. 갱신 토큰이 새로 오지 않으면 쓰던 것을 이어 쓴다.
  function applyTokens(auth, res, now) {
    if (!res || typeof res !== 'object' || !filled(res.idToken)) return null;
    if (!Number.isFinite(res.expiresIn) || res.expiresIn <= 0) return null;
    const expiresAt = now + res.expiresIn * 1000;
    if (!Number.isFinite(expiresAt)) return null; // 저장하면 만료 비교가 되지 않는다
    const refreshToken = filled(res.refreshToken) ? res.refreshToken : (auth && auth.refreshToken);
    if (!filled(refreshToken)) return null;
    if (auth?.method === 'password') {
      if (!res.idToken.startsWith('temp-ext.') || !['admin', 'counselor'].includes(res.role)) return null;
      return { ...auth, idToken: res.idToken, expiresAt, refreshToken, role: res.role, updatedAt: now };
    }
    const { email, name, role } = claimsForDisplay(res.idToken);
    return {
      state: 'in',
      idToken: res.idToken,
      refreshToken,
      expiresAt,
      email,
      name,
      role,
      updatedAt: now,
    };
  }

  root.REFRESH_BEFORE_MS = REFRESH_BEFORE_MS;
  root.authStatus = authStatus;
  root.needsRefresh = needsRefresh;
  root.applyTokens = applyTokens;
  root.claimsForDisplay = claimsForDisplay;
  root.loginKey = loginKey;
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
