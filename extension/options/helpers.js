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

  const LOGIN_SUB_OUT = '회사 Google 계정(@clinicbridge.co.kr)으로 로그인합니다. 로그인하지 않아도 Slack 알림, 번역, 빠른 메시지는 그대로 동작하고, 인입 전송과 예약 등록만 멈춥니다.';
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
      loginLabel: busy === 'login' ? '로그인 창을 여는 중…' : mode === 'expired' ? 'Google로 다시 로그인' : 'Google로 로그인',
      loginDisabled: busy !== null || mode === 'unavailable',
      logoutLabel: busy === 'logout' ? '로그아웃하는 중…' : '로그아웃',
      logoutDisabled: busy !== null
    };
  }

  // 로그인 실패 code → 화면 글. 모르는 code 는 기본 글.
  function loginErrorText(code) {
    switch (code) {
      case 'FORBIDDEN': return '회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.';
      case 'LOGIN_FAILED': return '로그인을 끝내지 못했습니다. 회사 Google 계정인지, 서버에 연결되는지 확인한 뒤 다시 시도하세요.';
      case 'SERVER_DOWN': return '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.';
      case 'PERMISSION_OFF': return '서버 주소의 사이트 액세스 권한이 꺼져 있습니다. 시작하기에서 허용하세요.';
      default: return '로그인하지 못했습니다. 다시 시도하세요.';
    }
  }

  const api = {
    SECTIONS: SECTIONS, SECTION_NAMES: SECTION_NAMES, sectionFromHash: sectionFromHash, isSection: isSection,
    previewLenChoices: previewLenChoices, parseTags: parseTags, filterQuickReplies: filterQuickReplies,
    moveById: moveById, stepById: stepById, isDirty: isDirty, maskedWebhook: maskedWebhook, maskedKey: maskedKey,
    hostOf: hostOf, missingOrigins: missingOrigins, fmtTime: fmtTime, fmtAgo: fmtAgo, lastSendText: lastSendText,
    failReasonText: failReasonText, usageInfo: usageInfo, sampleSlackItem: sampleSlackItem, splitSlackPreview: splitSlackPreview,
    withServer: withServer, roleLabel: roleLabel, roleLine: roleLine, loginStepText: loginStepText,
    loginRowText: loginRowText, loginCardModel: loginCardModel, loginErrorText: loginErrorText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MBX_OPT = api;
})(typeof self !== 'undefined' ? self : this);
