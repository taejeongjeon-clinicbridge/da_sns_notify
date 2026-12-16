// 설정 화면의 로그인 카드 조작기(구조 문서 2.5). 요소와 메시지 보내는 함수를 밖에서 받는다. test/options-server.test.js 가 확인한다.
(function (root) {
  const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도하세요.';

  function createServerCard({ els, send, H, onChanged }) {
    let server = null;            // 마지막으로 받은 상태 응답
    let busy = null;              // null | 'login' | 'logout'
    let message = noMessage();    // from: 어느 동작의 글인지('login' | 'logout')

    function noMessage() { return { text: '', error: false, from: null }; }

    function paint() {
      const m = H.loginCardModel(server, busy);
      els.expired.hidden = !m.showExpired;
      els.sub.textContent = m.sub;
      els.boxIn.hidden = m.mode !== 'in';
      els.boxOut.hidden = m.mode === 'in';
      els.av.textContent = m.avatar;
      els.email.textContent = m.email;
      els.role.textContent = m.roleLine;
      els.logout.textContent = m.logoutLabel;
      els.logout.disabled = m.logoutDisabled;
      els.loginText.textContent = m.loginLabel;
      els.login.disabled = m.loginDisabled;
      els.result.textContent = message.text;
      els.result.className = message.error ? 'result error' : 'result';
    }

    // 실패 글은 그 실패가 더는 맞지 않을 때만 지운다. 로그아웃에 실패하면 아직 'in' 이므로 새로고침이 와도 남는다.
    function messageIsStale() {
      if (!server) return false;
      if (message.from === 'login') return server.auth === 'in';
      if (message.from === 'logout') return server.auth !== 'in';
      return false;
    }

    // busy 는 바꾸지 않는다. 로그인 창이 떠 있는 동안 새로고침이 와도 버튼이 다시 눌리지 않는다.
    function render(sv) {
      server = sv || null;
      if (messageIsStale()) message = noMessage();
      paint();
    }

    async function run(action, type, failText) {
      if (busy !== null) return;
      busy = action;
      message = noMessage();
      paint();
      let r = null;
      try { r = await send({ type: type }); } catch (e) { r = null; }
      busy = null;
      if (!(r && r.ok === true)) message = { text: failText(r && r.code), error: true, from: action };
      paint();
      try { await onChanged(); } catch (e) { /* 상태를 다시 읽지 못해도 카드는 그대로 쓴다 */ }
    }

    els.login.addEventListener('click', function () { run('login', 'AUTH_LOGIN', H.loginErrorText); });
    els.logout.addEventListener('click', function () { run('logout', 'AUTH_LOGOUT', function () { return LOGOUT_FAILED; }); });
    paint();

    return { render: render };
  }

  const api = { createServerCard: createServerCard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MBX_OPT_SERVER = api;
})(typeof self !== 'undefined' ? self : this);
