(function (root) {
  const sel = root.sel;
  const util = root.util;
  const CSS = [
    '.mbx-resv-panel,.mbx-resv-edge{position:fixed;right:0;z-index:2147483645;background:#fff;',
    'color:#1c1e21;font:13px/1.5 system-ui,sans-serif;box-sizing:border-box;border:1px solid #e4e6eb;border-right:0}',
    '.mbx-resv-panel{top:0;bottom:0;width:340px;max-width:100vw;border-radius:12px 0 0 12px;',
    'box-shadow:-4px 0 16px #0002;display:flex;flex-direction:column}',
    '.mbx-resv-edge{top:50%;transform:translateY(-50%);border-radius:10px 0 0 10px;box-shadow:-2px 0 8px #0002;',
    'padding:10px 7px;display:flex;flex-direction:column;align-items:center;gap:5px;font-size:12px;font-weight:600;cursor:pointer}',
    '.mbx-resv-edge:hover,.mbx-resv-head button:hover{background:#f0f2f5}',
    '.mbx-resv-panel [hidden],.mbx-resv-panel[hidden],.mbx-resv-edge[hidden],.mbx-resv-edge [hidden]{display:none}',
    '.mbx-resv-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:49px;',
    'padding:0 10px 0 14px;border-bottom:1px solid #e4e6eb}',
    '.mbx-resv-head b{margin-right:auto;font-size:15px}.mbx-resv-head button{background:none;border:0;',
    'border-radius:6px;color:#65676b;padding:5px 8px;cursor:pointer;font:600 12.5px system-ui,sans-serif}',
    '.mbx-resv-collapse{display:inline-flex;align-items:center;gap:5px}',
    '.mbx-resv-body{flex:1;overflow-y:auto;padding:12px 14px;min-height:0;scrollbar-width:thin}',
    '.mbx-resv-body button{font:600 12px system-ui,sans-serif;border:1px solid #e4e6eb;border-radius:6px;',
    'background:#fff;color:#1c1e21;padding:6px 10px;margin-top:8px;cursor:pointer}',
    '.mbx-resv-body .mbx-resv-primary{background:#1877f2;color:#fff;border-color:#1877f2}',
    '.mbx-resv-empty{padding:16px 10px;text-align:center;color:#65676b}',
    '.mbx-resv-empty b,.mbx-resv-error b{display:block;color:#1c1e21;margin-bottom:4px}',
    '.mbx-resv-error{padding:10px;border-radius:8px;background:#fff1f0;color:#b3261e}',
    '.mbx-resv-count{border-radius:999px;padding:0 5px;background:#e7f3ff;color:#1877f2;font-size:11px}'
  ].join('');

  let state = root.createSidebarState(false);
  let session = 0;
  let auth = null;
  let authStarted = false;
  let authVersion = 0;
  let prefsStarted = false;
  let userChoseOpen = false;
  let context = { available: false, thread: null };
  let requestNumber = 0;
  let activeLookup = null;
  let ui = null;
  let rendered = null;

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function button(className, text, action) {
    const el = element('button', className, text);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }

  function addPanelIcon(button) {
    if (!document.createElementNS) return;
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 14 14');
    icon.setAttribute('width', '14');
    icon.setAttribute('height', '14');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.5');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M3.5 2.5h7a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8.75 2.5v9');
    icon.appendChild(path);
    button.insertBefore(icon, button.firstChild);
  }

  function build() {
    const host = util.host();
    const style = element('style', '', CSS);
    const panel = element('aside', 'mbx-resv-panel');
    panel.setAttribute('aria-label', '예약 사이드바');
    const head = element('div', 'mbx-resv-head');
    const back = button('', '‹ 목록', backToList);
    back.setAttribute('aria-label', '예약 목록으로 돌아가기');
    const title = element('b', '', '예약');
    const collapse = button('mbx-resv-collapse', '접기', function () { setOpen(false); });
    addPanelIcon(collapse);
    collapse.setAttribute('aria-label', '사이드바 접기');
    collapse.setAttribute('title', '사이드바 접기 (입력창 아래 [예약] 버튼으로 다시 엽니다)');
    head.appendChild(back);
    head.appendChild(title);
    head.appendChild(collapse);

    const body = element('div', 'mbx-resv-body');
    panel.appendChild(head);
    panel.appendChild(body);

    const edge = button('mbx-resv-edge', '예약', function () { setOpen(true); });
    addPanelIcon(edge);
    edge.setAttribute('aria-label', '예약 사이드바 열기');
    edge.setAttribute('title', '예약 사이드바 열기');
    const count = element('span', 'mbx-resv-count');
    edge.appendChild(count);

    root.inject.shieldEvents(panel);
    root.inject.shieldEvents(edge);
    host.appendChild(style);
    host.appendChild(panel);
    host.appendChild(edge);
    ui = { style, panel, back, title, body, edge, count };
  }

  function backToList() {
    const current = currentContext();
    if (auth !== 'in' || !current.thread) return;
    current.thread.view = 'list';
    current.thread.detailId = null;
    render();
  }

  function toolbarState() {
    const list = auth === 'in' && context.thread && context.thread.list;
    return {
      visible: !!context.available,
      open: state.open,
      count: list && list.fetchedAt !== null ? list.items.length : null
    };
  }

  function refreshToolbar() {
    if (root.composer && root.composer.renderReservationButton) root.composer.renderReservationButton();
  }

  function updateVisibility() {
    if (context.blocked && ui) {
      ui.style.remove();
      ui.panel.remove();
      ui.edge.remove();
      ui = null;
      rendered = null;
    }
    if (!context.available && !ui) return;
    if (!ui) build();
    const toolbar = toolbarState();
    const visible = toolbar.visible && !state.hiddenByDialog;
    ui.panel.hidden = !visible || !toolbar.open;
    ui.edge.hidden = !visible || toolbar.open;
    ui.count.hidden = toolbar.count === null;
    const count = toolbar.count === null ? '' : String(toolbar.count);
    if (ui.count.textContent !== count) ui.count.textContent = count;
  }

  function renderBody() {
    const thread = context.thread;
    const list = thread && thread.list;
    const view = auth === 'in' && thread ? thread.view : 'list';
    ui.title.textContent = view === 'detail' ? '예약 카드' : '예약';
    ui.back.hidden = view === 'list';
    ui.body.textContent = '';
    if (!thread) {
      ui.body.appendChild(element('div', 'mbx-resv-empty', '대화를 선택하면 예약이 보입니다'));
    } else if (auth === null) {
      ui.body.appendChild(element('div', 'mbx-resv-empty', '로그인 상태를 확인하는 중입니다…'));
    } else if (auth !== 'in') {
      const notice = element('div', 'mbx-resv-empty');
      notice.appendChild(element('b', '', '로그인이 필요합니다'));
      const prefix = auth === 'expired' ? '로그인이 만료됐습니다. ' : '';
      notice.appendChild(element('div', '', prefix + '예약을 보거나 등록하려면 설정에서 회사 Google 계정으로 로그인하세요.'));
      notice.appendChild(button('mbx-resv-primary', '설정 열기', function () {
        util.send('OPEN_OPTIONS', { section: 'server' });
      }));
      ui.body.appendChild(notice);
    } else if (list.status === 'error') {
      const notice = element('div', 'mbx-resv-error');
      notice.appendChild(element('b', '', '예약을 불러오지 못했습니다.'));
      notice.appendChild(button('', '다시 시도', function () { lookup(context.assetId, context.threadId); }));
      ui.body.appendChild(notice);
    } else if (list.status === 'loading' && list.fetchedAt === null) {
      ui.body.appendChild(element('div', 'mbx-resv-empty', '예약을 불러오는 중입니다…'));
    } else if (list.fetchedAt !== null) {
      ui.body.appendChild(element('div', '', '이 대화의 예약 ' + list.items.length + '건'));
      if (list.items.length === 0) {
        ui.body.appendChild(element('div', 'mbx-resv-empty', '등록된 예약이 없습니다'));
      }
    }
  }

  function render(force) {
    const toolbar = toolbarState();
    const thread = context.thread;
    const list = thread && thread.list;
    const next = [thread, auth, list && list.status, list && list.items, toolbar.count, thread && thread.view];
    updateVisibility();
    refreshToolbar();
    if (!ui || !context.available || !state.open) return;
    if (!force && rendered && next.every(function (value, i) { return value === rendered[i]; })) return;
    rendered = next;
    renderBody();
  }

  function invalidateLookup() {
    requestNumber++;
    if (activeLookup) {
      const list = activeLookup.thread.list;
      if (list.status === 'loading') list.status = list.fetchedAt === null ? 'idle' : 'ok';
      activeLookup = null;
    }
  }

  function canLookup(assetId, threadId) {
    return state.open && auth === 'in' && context.available && !!context.thread &&
      context.assetId === assetId && context.threadId === threadId;
  }

  async function lookup(assetId, threadId) {
    refreshContext();
    if (!canLookup(assetId, threadId) || activeLookup) return;
    invalidateLookup();
    const thread = context.thread;
    const number = requestNumber;
    activeLookup = { thread };
    thread.list.status = 'loading';
    render(false);

    const result = await util.send('RESV_LIST', { assetId, threadId });
    refreshContext();
    if (number !== requestNumber || context.thread !== thread || !canLookup(assetId, threadId)) return;
    activeLookup = null;
    if (result && result.ok && Array.isArray(result.reservations)) {
      thread.list = { status: 'ok', items: result.reservations, fetchedAt: Date.now() };
      if (thread.view === 'detail' && !thread.list.items.some(function (item) { return item.id === thread.detailId; })) {
        thread.view = 'list';
        thread.detailId = null;
      }
    } else if (result && (result.status === 401 || result.code === 'LOGIN_REQUIRED')) {
      updateAuth('expired', false);
      return;
    } else {
      thread.list.status = 'error';
    }
    render(false);
  }

  function isCurrentSession(previous) {
    return !!previous && previous.session === session && auth === 'in';
  }

  function applyReservation(previous, reservation) {
    refreshContext();
    if (!isCurrentSession(previous) || !previous.thread) return false;
    const thread = previous.thread;
    if (context.thread === thread) invalidateLookup();
    root.upsertReservation(thread, reservation);
    thread.list.status = 'ok';
    thread.list.fetchedAt = Date.now();
    if (context.thread === thread) {
      render(true);
      if (state.open) lookup(previous.assetId, previous.threadId);
    }
    return true;
  }

  function updateAuth(next, identityChanged) {
    authVersion++;
    authStarted = true;
    if (!identityChanged && auth === next) return;
    invalidateLookup();
    if (identityChanged || next === 'out') {
      state = root.createSidebarState(state.open);
      context = { available: false, thread: null };
    }
    session++;
    auth = next;
    refreshContext(next === 'in');
    render(false);
  }

  function loadPreferences() {
    if (prefsStarted) return;
    prefsStarted = true;
    util.send('GET_UI_PREFS').then(function (result) {
      if (!userChoseOpen && result && result.ok && typeof result.sidebarOpen === 'boolean') {
        state.open = result.sidebarOpen;
        refreshContext(state.open);
        render(false);
      }
    });
  }

  function loadAuth() {
    if (authStarted) return;
    authStarted = true;
    const version = authVersion;
    util.send('GET_SERVER_STATUS').then(function (result) {
      if (version !== authVersion) return;
      const next = result && result.ok && ['in', 'out', 'expired'].includes(result.auth) ? result.auth : 'out';
      updateAuth(next, false);
    });
  }

  function setOpen(open) {
    refreshContext();
    if (!context.available || state.open === open) return;
    userChoseOpen = true;
    state.open = open;
    if (!open) invalidateLookup();
    refreshContext(open);
    render(false);
    util.send('SET_UI_PREFS', { sidebarOpen: open });
  }

  function refreshContext(reopened) {
    const channel = sel.channelFromPath(location.pathname);
    const inbox = !!channel && channel !== 'other';
    const blocked = !!sel.blockedScreen();
    const available = inbox && !blocked;
    const dialog = available && !!sel.dialogOpen();
    let assetId = null;
    let threadId = null;
    if (available) {
      const tabHrefs = sel.channelTabs().map(function (tab) { return tab.getAttribute('href') || ''; });
      assetId = sel.assetIdFrom(location.href, tabHrefs);
      threadId = sel.threadIdFrom(location.href);
      loadPreferences();
      loadAuth();
    }
    const changed = context.assetId !== assetId || context.threadId !== threadId || context.available !== available;
    const displayChanged = changed || context.blocked !== blocked || state.hiddenByDialog !== dialog;
    const thread = changed ? root.getThread(state, assetId, threadId) : context.thread;
    if (changed) invalidateLookup();
    state.hiddenByDialog = dialog;
    context = { channel, assetId, threadId, thread, auth, available, blocked, session };
    if ((changed || reopened === true) && canLookup(assetId, threadId)) lookup(assetId, threadId);
    else if (displayChanged) render(false);
    return context;
  }

  function currentContext() { return refreshContext(); }
  function toggle() { setOpen(!state.open); }

  util.onMessage('RESV_AUTH_CHANGED', function (message) {
    if (message && ['in', 'out', 'expired'].includes(message.auth)) {
      updateAuth(message.auth, message.identityChanged === true);
    }
  });

  root.sidebar = {
    refreshContext, currentContext, toggle, setOpen, toolbarState, lookup, applyReservation,
    isCurrentSession, render: function () { render(true); }
  };
})(self.MBX = self.MBX || {});
