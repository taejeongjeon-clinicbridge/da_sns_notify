// 설정 화면의 순수 함수(UI 수정 기획서 6장). DOM 과 chrome API 를 쓰지 않는다. test/options-helpers.test.js 가 확인한다.
(function (root) {
  const SECTIONS = ['start', 'slack', 'translate', 'quick', 'server', 'help'];
  const SECTION_NAMES = { start: '시작하기', slack: 'Slack 알림', translate: '번역', quick: '빠른 메시지', server: '로그인·기록', help: '도움말' };

  // '#slack' → 'slack'. 없거나 모르는 값이면 'start'(6-2).
  function sectionFromHash(hash) {
    const s = String(hash || '').replace(/^#/, '');
    return SECTIONS.indexOf(s) >= 0 ? s : 'start';
  }

  function isSection(s) { return SECTIONS.indexOf(s) >= 0; }

  // 미리보기 길이 선택지. 저장된 값이 목록에 없으면(1~1000 사이의 다른 값) 그 값도 넣어 열기만 해서 바뀌지 않게 한다.
  const PREVIEW_LENS = [40, 80, 100, 140, 200, 300, 500, 1000];
  function previewLenChoices(current) {
    const list = PREVIEW_LENS.slice();
    const n = Number(current);
    if (Number.isInteger(n) && n >= 1 && n <= 1000 && list.indexOf(n) < 0) list.push(n);
    return list.sort(function (a, b) { return a - b; });
  }

  function parseTags(s) {
    return String(s || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
  }

  // 제목·본문·태그에서 대소문자 구분 없이 찾는다. 원래 순서와 위치(index)를 함께 돌려준다.
  function filterQuickReplies(items, query) {
    const q = String(query || '').trim().toLowerCase();
    return (items || []).map(function (it, index) { return { item: it, index: index }; }).filter(function (x) {
      if (!q) return true;
      const it = x.item;
      return [it.title, it.text].concat(it.tags || []).some(function (v) { return String(v || '').toLowerCase().indexOf(q) >= 0; });
    });
  }

  // id 로 찾은 항목을 toId 항목의 자리로 옮긴다(끌어서 놓기). 원본 배열은 바꾸지 않는다. 못 찾으면 null.
  function moveById(items, fromId, toId) {
    const from = items.findIndex(function (x) { return x.id === fromId; });
    const to = items.findIndex(function (x) { return x.id === toId; });
    if (from < 0 || to < 0 || from === to) return null;
    const next = items.slice();
    const moved = next.splice(from, 1)[0];
    next.splice(to, 0, moved);
    return next;
  }

  // id 항목을 한 칸 위(-1)·아래(+1)로. 끝이면 null.
  function stepById(items, id, delta) {
    const i = items.findIndex(function (x) { return x.id === id; });
    const j = i + delta;
    if (i < 0 || j < 0 || j >= items.length) return null;
    const next = items.slice();
    const tmp = next[i]; next[i] = next[j]; next[j] = tmp;
    return next;
  }

  // 편집 영역의 값이 저장된 항목과 다른지. saved 가 없으면(새 메시지) 무엇이든 입력했으면 바뀐 것이다.
  function isDirty(draft, saved) {
    if (!draft) return false;
    const tags = parseTags(draft.tags).join(',');
    if (!saved) return draft.title !== '' || draft.text !== '' || tags !== '';
    return draft.title !== saved.title || draft.text !== saved.text || tags !== (saved.tags || []).join(',');
  }

  // 비밀값 표시. 값 자체는 다시 보여 주지 않는다(6-5).
  function maskedWebhook(url) { return url ? 'https://hooks.slack.com/' + '•'.repeat(12) : ''; }
  function maskedKey(key) { return key ? '•'.repeat(16) + (/:fx$/.test(key) ? ' (:fx)' : '') : ''; }

  function hostOf(origin) { return String(origin).replace(/^https?:\/\//, '').replace(/\/\*$/, ''); }

  function missingOrigins(permissions, origins) {
    return (origins || []).filter(function (o) { return !(permissions && permissions[o] === true); });
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // 오늘이면 '14:32:05', 아니면 '11월 12일 14:32'.
  function fmtTime(at, now) {
    if (!at) return '';
    const d = new Date(at);
    const n = new Date(now);
    const hms = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return '오늘 ' + hms;
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fmtAgo(at, now) {
    const s = Math.max(0, Math.round((now - at) / 1000));
    if (s < 60) return s + '초 전';
    const m = Math.floor(s / 60);
    if (m < 60) return m + '분 전';
    const h = Math.floor(m / 60);
    if (h < 24) return h + '시간 전';
    return Math.floor(h / 24) + '일 전';
  }

  // 마지막 Slack 전송 결과 → { tone, text }
  function lastSendText(s, now) {
    if (!s) return { tone: 'gray', text: '아직 보낸 적 없음' };
    const when = fmtTime(s.at, now);
    if (s.outcome === 'ok') return { tone: 'green', text: '성공 · ' + when };
    const why = s.status ? 'HTTP ' + s.status : '네트워크 오류';
    if (s.outcome === 'retry') return { tone: 'red', text: '실패, 재시도 예정 · ' + when + ' (' + why + ')' };
    return { tone: 'red', text: '설정 오류 · ' + when + ' (' + why + ')' };
  }

  const FAIL_REASONS = { login: '로그인/보안 확인 화면', selector: '수신함 화면 요소를 찾지 못함', no_asset_id: '계정 정보를 읽지 못함' };
  function failReasonText(r) { return FAIL_REASONS[r] || (r ? String(r) : ''); }

  // DeepL 사용량 → { pct, text }. limit 이 없으면 null.
  function usageInfo(used, limit) {
    const u = Number(used) || 0;
    const l = Number(limit) || 0;
    if (l <= 0) return null;
    const pct = Math.min(100, Math.round(u / l * 100));
    return { pct: pct, text: u.toLocaleString('ko-KR') + ' / ' + l.toLocaleString('ko-KR') + '자 · ' + pct + '%' };
  }

  // Slack 알림 예시용 고정 메시지(실제 고객 데이터가 아니다). 전화번호 모양의 이름이라 가리기 설정이 보인다.
  const SAMPLE_ITEM = {
    type: 'new', kind: 'new', channel: 'instagram_direct', count: 1,
    sender: '+82 10-1234-5678',
    preview: '안녕하세요. 다음 주 토요일 오후에 상담 예약을 하고 싶습니다. 가능한 시간이 있으면 알려 주세요. 처음 방문이라 준비할 것이 있는지, 건물에 주차가 되는지도 궁금합니다. 답장 기다리겠습니다. 감사합니다.'
  };
  function sampleSlackItem(now) { return Object.assign({}, SAMPLE_ITEM, { createdAt: now }); }

  // buildSlackPayload 의 첫 블록(plain_text) 글을 제목 한 줄과 나머지 줄로 나눈다.
  function splitSlackPreview(payload) {
    const b = payload && payload.blocks && payload.blocks[0] && payload.blocks[0].text;
    const lines = String((b && b.text) || '').split('\n');
    return { head: lines[0] || '', lines: lines.slice(1) };
  }

  // ---- 로그인·기록 ----
  // 아래의 server 는 GET_SERVER_STATUS 응답이다. 읽지 못했으면 null.

  // GET_STATUS 응답에 서버 응답을 붙인 새 객체. allowed 는 서버 응답을 읽지 못했을 때 설정 화면이 직접 물은
  // 사이트 액세스다. 그것도 물을 수 없었으면(undefined) 허용으로 본다.
  function withServer(st, sv, pattern, allowed) {
    const permissions = Object.assign({}, st.permissions);
    if (typeof pattern === 'string') permissions[pattern] = sv ? sv.permission === true : allowed !== false;
    return Object.assign({}, st, { server: sv || null, permissions: permissions });
  }

  function roleLabel(role) { return role === 'admin' ? '관리자' : '상담사'; }

  function roleLine(role) {
    return roleLabel(role) + ' · 예약 등록·수정·상태 변경·매출 입력' + (role === 'admin' ? '·예약 삭제' : '');
  }

  // 시작하기 6단계의 설명.
  function loginStepText(server) {
    if (server && server.auth === 'in') return (server.email || '') + ' · ' + roleLabel(server.role);
    if (!server) return '로그인 상태를 확인하지 못했습니다.';
    return '인입 기록과 예약 등록에 필요합니다. 건너뛰어도 알림과 번역은 동작합니다.';
  }

  // 현재 상태의 "로그인" 줄 → { tone, text }
  function loginRowText(server) {
    if (!server) return { tone: 'gray', text: '확인 불가' };
    if (server.auth === 'in') return { tone: 'green', text: server.email || '' };
    if (server.auth === 'expired') return { tone: 'red', text: '만료됨 · 다시 로그인하세요' };
    return { tone: 'gray', text: '로그인 안 됨' };
  }

  const LOGIN_SUB_OUT = '웹과 같은 비밀번호로 로그인합니다. 로그아웃하거나 비밀번호가 바뀔 때까지 로그인이 유지됩니다. 로그인하지 않아도 Slack 알림, 번역, 빠른 메시지는 그대로 동작하고, 인입 전송과 예약 등록만 멈춥니다.';
  const LOGIN_SUB = {
    in: '로그인한 동안 인입 기록과 예약 등록을 씁니다.',
    out: LOGIN_SUB_OUT,
    expired: LOGIN_SUB_OUT,
    unavailable: '로그인 기능을 불러오지 못했습니다. 확장 프로그램을 다시 로드한 뒤 이 화면을 새로고침하세요.'
  };

  // 로그인 카드가 그릴 값. busy: null | 'login' | 'logout'(누른 뒤 응답을 기다리는 동작)
  function loginCardModel(server, busy) {
    const mode = !server ? 'unavailable' : server.auth === 'in' || server.auth === 'expired' ? server.auth : 'out';
    const on = mode === 'in';
    const email = on ? server.email || '' : '';
    return {
      mode: mode,
      showExpired: mode === 'expired',
      sub: LOGIN_SUB[mode],
      email: email,
      roleLine: on ? roleLine(server.role) : '',
      avatar: on ? email.charAt(0).toUpperCase() || '?' : '',
      loginLabel: busy === 'login' ? '로그인 중…' : mode === 'expired' ? '다시 로그인' : '로그인',
      loginDisabled: busy !== null || mode === 'unavailable',
      logoutLabel: busy === 'logout' ? '로그아웃하는 중…' : '로그아웃',
      logoutDisabled: busy !== null
    };
  }

  // 로그인 실패 code → 화면 글. 모르는 code 는 기본 글.
  function loginErrorText(code) {
    switch (code) {
      case 'FORBIDDEN': return '로그인 요청이 거절됐습니다. 확장 프로그램 설정을 확인하세요.';
      case 'PASSWORD_REQUIRED': return '비밀번호를 입력하세요.';
      case 'INVALID_PASSWORD': return '비밀번호가 올바르지 않습니다.';
      case 'RATE_LIMITED': return '로그인 시도가 많습니다. 1분 뒤 다시 시도하세요.';
      case 'PASSWORD_UNAVAILABLE': return '서버에서 비밀번호 로그인을 사용할 수 없습니다.';
      case 'LOGIN_FAILED': return '로그인을 끝내지 못했습니다. 서버 연결을 확인한 뒤 다시 시도하세요.';
      case 'SERVER_DOWN': return '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.';
      case 'PERMISSION_OFF': return '서버 주소의 사이트 액세스 권한이 꺼져 있습니다. 시작하기에서 허용하세요.';
      default: return '로그인하지 못했습니다. 다시 시도하세요.';
    }
  }

  // ---- 인입 기록 ----

  const BEAT_STALE_MS = 900000; // 5분마다 보내는 감지 신호가 이만큼 없으면 멈춘 것으로 본다
  const CLOCK_SKEW_WARN_MS = 300000;
  const CHANNEL_NAMES = { instagram_direct: '인스타그램', wec: '왓츠앱' };

  // 로그인했고 서버 주소의 권한이 있다. 둘 가운데 하나라도 없으면 보내지 않는다.
  function canSend(server) { return server.auth === 'in' && server.permission === true; }

  // 보낼 수 있는데 서버에 닿지 않는다. 로그인이나 권한이 없는 것을 서버 탓으로 적지 않는다.
  function isServerDown(server) { return canSend(server) && server.lastFailCode === 'SERVER_DOWN'; }

  // 인입이든 감지 신호든 서버가 마지막으로 받은 때. 없으면 0.
  // 새 파일로 바꾸고 다시 로드하기 전의 옛 service worker 는 lastBeatOkAt 과 channelsOpen 없이 답한다.
  function lastContactAt(server) { return Math.max(server.lastOkAt || 0, server.lastBeatOkAt || 0); }

  // 현재 상태의 "마지막 서버 전송" 줄 → { tone, text }
  function serverSendRow(server, now) {
    if (!server) return { tone: 'gray', text: '확인 불가' };
    const when = fmtTime(lastContactAt(server), now) || '아직 보낸 적 없음';
    return isServerDown(server) ? { tone: 'red', text: when + ' · 지금 연결 안 됨' } : { tone: null, text: when };
  }

  // 현재 상태의 "보내지 못한 인입" 줄 → { tone, text }
  function queuedRow(server) {
    if (!server) return { tone: 'gray', text: '확인 불가' };
    return { tone: null, text: server.queued > 0 ? server.queued + '건 보관 중' : '없음' };
  }

  function row(tone, text, note) { return { tone: tone, text: text, note: note }; }

  function connRow(server, now) {
    const skew = Math.abs(server.clockSkewMs);
    const note = skew >= CLOCK_SKEW_WARN_MS ? 'PC 시계가 서버와 ' + Math.round(skew / 60000) + '분 다릅니다.' : '';
    const when = fmtTime(lastContactAt(server), now) || '없음';
    if (server.auth !== 'in') return row('red', '로그인 필요', note);
    if (server.permission !== true) return row('red', '권한 필요 · 시작하기의 1단계에서 허용하세요', note);
    if (isServerDown(server)) return row('red', '연결 안 됨 · 마지막 성공 ' + when, note);
    return row('green', '정상 · 마지막 전송 ' + when, note);
  }

  function queueRow(server, now) {
    const waiting = server.queued > 0;
    const oldest = waiting && server.oldestQueuedAt ? ' · 가장 오래된 것 ' + fmtTime(server.oldestQueuedAt, now) : '';
    const notes = [];
    // 로그인, 권한, 끊긴 서버는 "서버 연결" 줄이 알린다. PERMISSION_OFF 는 권한을 되돌린 뒤에도 다음 시도까지 남는다.
    // LOGIN_REQUIRED 는 빼지 않는다. 갱신은 되는데 서버가 계속 401 이면 auth 가 in 이라 이 글만 알린다.
    if (waiting && canSend(server) && server.lastFailCode && ['SERVER_DOWN', 'PERMISSION_OFF'].indexOf(server.lastFailCode) < 0) {
      notes.push('서버가 저장하지 못해 다시 보냅니다(' + server.lastFailCode + ').');
    }
    if (waiting) notes.push('72시간이 지나면 버립니다. 늦게 보내도 감지한 날짜로 들어갑니다.');
    if (server.dropped > 0) notes.push('지금까지 보관 한도를 넘겨 버린 인입 ' + server.dropped + '건.');
    if (server.rejected > 0) notes.push('지금까지 서버가 받지 않은 인입 ' + server.rejected + '건.');
    return row(null, queuedRow(server).text + oldest, notes.join(' '));
  }

  function sentRow(server) {
    return row(null, '이름 있는 인입 ' + server.sentNamed + '건 · 이름 미확인 ' + server.sentUnnamed + '건', '같은 고객은 서버가 하루 1건으로 합칩니다.');
  }

  function roleRow(st) {
    if (!st.assetId) return row('red', '알림 대상 계정 없음', '알림 대상 계정을 지정해야 인입을 기록합니다.');
    if (!st.slackEnabled) return row(null, 'Slack 꺼짐', '이름 있는 인입만 보냅니다. 이름 미확인 인입과 감지 신호는 알림 담당 브라우저가 보냅니다.');
    if (!st.webhookSet) return row('red', 'Slack 주소 없음', '이름 있는 인입만 보냅니다. 알림 담당이면 Webhook 주소를 저장하고, 아니면 Slack 알림을 끄세요.');
    return row(null, '알림 담당', '이름 있는 인입, 이름 미확인 인입, 감지 신호를 모두 보냅니다.');
  }

  function beatRow(st, now) {
    const server = st.server;
    if (!(st.assetId && st.slackEnabled && st.webhookSet)) return row(null, '보내지 않음', '');
    const names = (server.channelsOpen || []).map(function (c) { return CHANNEL_NAMES[c]; });
    const note = '열린 채널: ' + (names.join(', ') || '없음');
    if (!server.lastBeatOkAt) return row('gray', '아직 보낸 적 없음', note);
    const when = fmtTime(server.lastBeatOkAt, now);
    if (canSend(server) && !isServerDown(server) && now - server.lastBeatOkAt <= BEAT_STALE_MS) return row('green', '5분마다 보냄 · 마지막 ' + when, note);
    return row('red', '멈춤 · 마지막 ' + when, note);
  }

  // 인입 기록 카드가 그릴 값. st 는 withServer 의 결과다. 줄마다 { tone, text, note }
  function inboundCardModel(st, now) {
    const server = st.server;
    const unknown = row('gray', '확인 불가', '');
    return {
      down: !!server && isServerDown(server),
      rows: {
        conn: server ? connRow(server, now) : unknown,
        queue: server ? queueRow(server, now) : unknown,
        sent: server ? sentRow(server) : unknown,
        role: roleRow(st),
        beat: server ? beatRow(st, now) : unknown
      }
    };
  }

  const api = {
    SECTIONS: SECTIONS, SECTION_NAMES: SECTION_NAMES, sectionFromHash: sectionFromHash, isSection: isSection,
    previewLenChoices: previewLenChoices, parseTags: parseTags, filterQuickReplies: filterQuickReplies,
    moveById: moveById, stepById: stepById, isDirty: isDirty, maskedWebhook: maskedWebhook, maskedKey: maskedKey,
    hostOf: hostOf, missingOrigins: missingOrigins, fmtTime: fmtTime, fmtAgo: fmtAgo, lastSendText: lastSendText,
    failReasonText: failReasonText, usageInfo: usageInfo, sampleSlackItem: sampleSlackItem, splitSlackPreview: splitSlackPreview,
    withServer: withServer, roleLabel: roleLabel, roleLine: roleLine, loginStepText: loginStepText,
    loginRowText: loginRowText, loginCardModel: loginCardModel, loginErrorText: loginErrorText,
    serverSendRow: serverSendRow, queuedRow: queuedRow, inboundCardModel: inboundCardModel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MBX_OPT = api;
})(typeof self !== 'undefined' ? self : this);
