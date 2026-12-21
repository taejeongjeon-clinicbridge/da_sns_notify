(function (root) {
  // 서버 주소는 이 줄과 manifest.json의 host 한 줄, 두 곳에만 있다. 끝에 '/'를 붙이지 않는다.
  const SERVER_BASE_URL = 'https://inbound.invalid';

  // 'https://호스트[:포트]' → host 권한에 쓰는 '<scheme>://<호스트>/*'. 포트는 뺀다. 모양이 틀리면 null.
  function serverOriginPattern(baseUrl) {
    if (typeof baseUrl !== 'string') return null;
    const m = /^(https?):\/\/([^\/:?#]+)(?::\d+)?$/.exec(baseUrl);
    return m ? m[1] + '://' + m[2] + '/*' : null;
  }

  root.SERVER_BASE_URL = SERVER_BASE_URL;
  root.serverOriginPattern = serverOriginPattern;
  root.SERVER_ORIGIN_PATTERN = serverOriginPattern(SERVER_BASE_URL);
  root.SERVER_TIMEOUT_MS = 10000;
  root.PARSE_TIMEOUT_MS = 65000;
  root.LOGOUT_TIMEOUT_MS = 3000;
  root.AUTH_REDIRECT_PATH = 'auth';
  root.SERVER_PATHS = {
    passwordSession: '/api/auth/temporary/session',
    authPassword: '/api/auth/temporary',
    authToken: '/api/auth/extension/token',
    authRefresh: '/api/auth/extension/refresh',
    authLogout: '/api/auth/extension/logout',
    me: '/api/me',
    health: '/api/health',
    inboundBatch: '/api/inbound/batch',
    inboundHeartbeat: '/api/inbound/heartbeat',
    reservations: '/api/reservations',
    reservationsByThread: '/api/reservations/by-thread',
    translate: '/api/translate',
    reservationParse: '/api/reservations/parse',
    priceItems: '/api/price-items',
    priceMatch: '/api/price-items/match',
  };
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
