// 설정 화면의 상단 상태 줄(UI 수정 기획서 6-3)과 시작하기 점검표(6-4)의 판정. 순수 함수.
// 입력 st 는 GET_STATUS 응답에 GET_SERVER_STATUS 응답을 st.server 로 붙인 것이다(읽지 못했으면 null).
// 표는 위에서부터 차례로 따져 처음 맞는 줄을 쓴다.
// 돌려주는 값: { tone: 'gray'|'red'|'yellow'|'green', label, section } — section 은 누르면 이동할 메뉴.
(function (root) {
  const ORIGIN = {
    meta: 'https://business.facebook.com/*',
    slack: 'https://hooks.slack.com/*',
    deepl: 'https://api.deepl.com/*',
    deeplFree: 'https://api-free.deepl.com/*'
  };
  const HOST_ORIGINS = [ORIGIN.meta, ORIGIN.slack, ORIGIN.deepl, ORIGIN.deeplFree];
  const HEALTHY_MS = 90000;  // OWNER_TIMEOUT_MS 와 같다
  const STOPPED_MS = 180000; // STOP_AFTER_MS 와 같다(Slack 중단 경고 조건)

  // 서버의 host 패턴. service worker 는 lib/serverconfig.js 를 이 파일보다 늦게 읽으므로 부를 때마다 찾는다.
  function serverPattern() {
    if (root.SERVER_ORIGIN_PATTERN) return root.SERVER_ORIGIN_PATTERN;
    if (typeof module !== 'undefined' && module.exports) return require('./serverconfig.js').SERVER_ORIGIN_PATTERN;
    return null;
  }

  // 사이트 액세스가 필요한 곳: 네 곳 + 서버. GET_STATUS 의 permissions 는 HOST_ORIGINS 네 곳만 담는다.
  function siteOrigins() {
    const server = serverPattern();
    return server ? HOST_ORIGINS.concat([server]) : HOST_ORIGINS.slice();
  }

  function r(tone, label, section) { return { tone: tone, label: label, section: section }; }
  function allowed(st, origin) { return !!(st && st.permissions && st.permissions[origin] === true); }

  function detectStatus(st, now) {
    const d = (st && st.detect) || {};
    const last = typeof st.lastHeartbeat === 'number' ? st.lastHeartbeat : 0;
    if (!st.assetId) return r('gray', '설정 필요', 'slack');
    if (d.failing) return r('red', '확인 필요', 'slack');
    if (d.everSeen && now - last > STOPPED_MS) return r('red', '중단됨', 'slack');
    if (last && now - last <= HEALTHY_MS) return r('green', '정상', 'slack');
    return r('yellow', '수신함 탭 확인', 'slack');
  }

  function slackStatus(st) {
    if (!st.slackEnabled) return r('gray', '사용 안 함', 'slack');
    if (!st.webhookSet) return r('gray', '설정 필요', 'slack');
    if (!allowed(st, ORIGIN.slack)) return r('red', '권한 필요', 'start');
    if (st.lastSend && st.lastSend.outcome !== 'ok') return r('red', '확인 필요', 'slack');
    if (st.retryCount > 0) return r('yellow', '재시도 중', 'slack');
    if (!st.lastSend) return r('yellow', '테스트 필요', 'slack');
    return r('green', '정상', 'slack');
  }

  function translateStatus(st) {
    const d = st.deepl || {};
    if (!d.hasKey) return r('gray', '설정 필요', 'translate');
    if (!d.serverKey && !allowed(st, d.free ? ORIGIN.deeplFree : ORIGIN.deepl)) return r('red', '권한 필요', 'start');
    if (!d.ok && (d.code === 'BAD_KEY' || d.code === 'QUOTA')) return r('red', '확인 필요', 'translate');
    if (!d.checkedAt) return r('yellow', '키 확인 필요', 'translate');
    if (d.limit > 0 && d.used / d.limit >= 0.9) return r('yellow', '사용량 주의', 'translate');
    if (d.free) return r('yellow', '무료 키', 'translate');
    if (d.ok) return r('green', '정상', 'translate');
    return r('yellow', '키 확인 필요', 'translate'); // 마지막 확인이 키 오류가 아닌 이유로 실패한 경우
  }

  function serverStatus(st) {
    const s = st.server;
    if (!s) return r('gray', '확인 불가', 'server');
    if (s.auth !== 'in') return r('red', '로그인 필요', 'server');
    if (s.permission !== true) return r('red', '권한 필요', 'start');
    if (s.lastFailCode === 'SERVER_DOWN') return r('red', '연결 안 됨', 'server');
    return r('green', '로그인됨', 'server');
  }

  // 6-4 점검표. state: 'done' | 'todo' | 'skip'(Slack 알림 사용 안 함, 완료로 센다)
  function startSteps(st) {
    const slackOff = !st.slackEnabled;
    const d = st.deepl || {};
    const auth = st.server ? st.server.auth : null;
    const usesServer = auth === 'in' || auth === 'expired'; // 로그인한 브라우저는 Slack 을 꺼도 대상 계정이 있어야 한다
    const step = function (id, ok, skippable) {
      return { id: id, state: skippable && slackOff ? 'skip' : ok ? 'done' : 'todo' };
    };
    return [
      step('permissions', siteOrigins().every(function (o) { return allowed(st, o); }), false),
      step('webhook', !!st.webhookSet, true),
      step('account', !!st.assetId, !usesServer),
      step('deepl', !!d.hasKey, false),
      step('slackTest', st.slackTestOkAt > 0, true),
      step('login', auth === 'in', false)
    ];
  }

  // 사이트 액세스 권한이 꺼져 요청이 실패했을 때의 오류(7-1).
  const PERMISSION_OFF = { code: 'PERMISSION_OFF', message: '확장 프로그램의 사이트 액세스 권한이 꺼져 있습니다' };

  // 요청 주소 → host_permissions 패턴. 네 곳이 아니면 null.
  function originPatternFor(url) {
    const m = /^https:\/\/([^/]+)\//.exec(typeof url === 'string' ? url : '');
    const p = m ? 'https://' + m[1] + '/*' : null;
    return p && HOST_ORIGINS.indexOf(p) >= 0 ? p : null;
  }

  root.PERMISSION_OFF = PERMISSION_OFF;
  root.originPatternFor = originPatternFor;
  root.HOST_ORIGINS = HOST_ORIGINS;
  root.siteOrigins = siteOrigins;
  root.detectStatus = detectStatus;
  root.slackStatus = slackStatus;
  root.translateStatus = translateStatus;
  root.serverStatus = serverStatus;
  root.startSteps = startSteps;
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
