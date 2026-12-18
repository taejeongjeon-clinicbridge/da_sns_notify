// 설정 화면의 로그인 카드 조작기(구조 문서 2.5). 요소와 메시지 보내는 함수를 밖에서 받는다. test/options-server.test.js 가 확인한다.
(function (root) {
  const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도하세요.';

  function createServerCard({ els, send, H, onChanged }) {
    let server = null;            // 마지막으로 받은 상태 응답
    let busy = null;              // null | 'login' | 'logout'
    let message = noMessage();    // from: 어느 동작의 글인지('login' | 'logout'), code: 그 실패의 code, auth: 누른 때의 로그인 상태

    function noMessage() { return { text: '', error: false, from: null, code: null, auth: null }; }

    // 같은 글을 다시 넣으면 글 노드가 새로 생겨 골라 둔 글이 풀린다. 다를 때만 넣는다.
    function put(el, text) { if (el.textContent !== text) el.textContent = text; }

    function paint() {
      const m = H.loginCardModel(server, busy);
      els.expired.hidden = !m.showExpired;
      put(els.sub, m.sub);
      els.boxIn.hidden = m.mode !== 'in';
      els.boxOut.hidden = m.mode === 'in';
      put(els.av, m.avatar);
      put(els.email, m.email);
      put(els.role, m.roleLine);
      put(els.logout, m.logoutLabel);
      els.logout.disabled = m.logoutDisabled;
      put(els.loginText, m.loginLabel);
      els.login.disabled = m.loginDisabled;
      els.password.disabled = m.loginDisabled;
      if (m.mode === 'in') els.password.value = '';
      els.logoutExpired.hidden = m.mode !== 'expired';
      put(els.logoutExpired, m.logoutLabel);
      els.logoutExpired.disabled = m.logoutDisabled;
      put(els.result, message.text);
      els.result.className = message.error ? 'result error' : 'result';
    }

    // 실패 글은 그 실패가 더는 맞지 않을 때만 지운다. 로그아웃에 실패하면 누른 때의 상태 그대로이므로 새로고침이 와도 남는다.
    function messageIsStale() {
      if (!server) return false;
      if (message.from === 'login') return server.auth === 'in';
      if (message.from === 'logout') return server.auth !== message.auth;
      return false;
    }

    // 권한은 새로 받은 상태로만 본다. 누르기 전에 받아 둔 값으로 보면 방금 뜬 글을 바로 지운다.
    function permissionIsBack() {
      return message.from === 'login' && message.code === 'PERMISSION_OFF' && !!server && server.permission === true;
    }

    // busy 는 바꾸지 않는다. 로그인 창이 떠 있는 동안 새로고침이 와도 버튼이 다시 눌리지 않는다.
    function render(sv) {
      server = sv || null;
      if (messageIsStale() || permissionIsBack()) message = noMessage();
      paint();
    }

    async function run(action, type, failText) {
      if (busy !== null) return;
      busy = action;
      const auth = server && server.auth;
      message = noMessage();
      paint();
      let r = null;
      const payload = { type };
      if (action === 'login') {
        payload.password = els.password.value;
        els.password.value = '';
      }
      try { r = await send(payload); } catch (e) { r = null; }
      busy = null;
      if (!(r && r.ok === true)) message = { text: failText(r && r.code), error: true, from: action, code: (r && r.code) || null, auth: auth };
      if (messageIsStale()) message = noMessage(); // 응답보다 먼저 온 상태가 이미 그 동작이 끝났다고 알렸다
      paint();
      try { await onChanged(); } catch (e) { /* 상태를 다시 읽지 못해도 카드는 그대로 쓴다 */ }
    }

    els.password.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.isComposing || els.login.disabled) return;
      event.preventDefault();
      els.login.click();
    });
    els.login.addEventListener('click', function () { run('login', 'AUTH_LOGIN', H.loginErrorText); });
    const logout = function () { run('logout', 'AUTH_LOGOUT', function () { return LOGOUT_FAILED; }); };
    els.logout.addEventListener('click', logout);
    els.logoutExpired.addEventListener('click', logout);
    paint();

    return { render: render };
  }

  function createPriceCard({ els, send, fmtTime, onChanged }) {
    const errors = {
      LOGIN_REQUIRED: '다시 로그인한 뒤 가격표를 받아 주세요.',
      PERMISSION_OFF: '서버 사이트 액세스를 허용한 뒤 다시 시도하세요.',
      FORBIDDEN: '이 계정으로 가격표를 받을 권한이 없습니다.',
      SERVER_DOWN: '서버에 연결하거나 가격표를 읽지 못했습니다. 잠시 뒤 다시 시도하세요.'
    };
    let server = null;
    let now = 0;
    let busy = false;
    let message = '';
    let view = 0;

    const signedIn = () => !!server && server.auth === 'in';
    const available = () => signedIn() && server.permission === true && server.lastFailCode !== 'SERVER_DOWN';
    const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };

    function paint() {
      const visible = signedIn();
      els.label.hidden = !visible;
      els.row.hidden = !visible;
      const fetched = visible && server.priceFetchedAt > 0;
      const status = fetched ? '시술 ' + server.priceCount + '개 · 마지막으로 받은 시각 ' + fmtTime(server.priceFetchedAt, now) :
        (visible ? '아직 가격표를 받지 않았습니다.' : '');
      put(els.status, status);
      els.refresh.disabled = busy || !available();
      put(els.refresh, busy ? '받는 중…' : '지금 다시 받기');
      put(els.result, visible ? message : '');
      els.result.className = message ? 'result error' : 'result';
    }

    function render(status, at) {
      const previous = server;
      server = status;
      now = at;
      if (!signedIn() || !previous || previous.auth !== server.auth || previous.email !== server.email) {
        message = '';
        view++;
      }
      paint();
    }

    els.refresh.addEventListener('click', async function () {
      if (busy || !available()) return;
      const started = view;
      busy = true;
      message = '';
      paint();
      let result;
      try { result = await send({ type: 'PRICE_LIST', force: true }); } catch (e) { /* 상태 조회 때 재확인한다 */ }
      if (started === view && !(result && result.ok === true)) {
        message = (result && Object.hasOwn(errors, result.code) && errors[result.code]) || '가격표를 받지 못했습니다. 다시 시도하세요.';
      }
      try { await onChanged(); } catch (e) { /* 다음 상태 조회 때 갱신한다 */ }
      busy = false;
      paint();
    });

    paint();
    return { render };
  }

  const api = { createServerCard, createPriceCard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MBX_OPT_SERVER = api;
})(typeof self !== 'undefined' ? self : this);
