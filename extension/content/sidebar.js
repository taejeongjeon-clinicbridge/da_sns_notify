(function (root) {
  const sel = root.sel;
  const util = root.util;
  const views = root.sidebarViews;
  const forms = root.sidebarForm;
  const price = root.priceEditor;
  const itemViews = root.sidebarItems;
  const CSS = [
    '.mbx-resv-panel,.mbx-resv-edge{position:fixed;right:0;z-index:2147483645;background:#fff;',
    'color:#1c1e21;font:13px/1.5 system-ui,sans-serif;box-sizing:border-box;border:1px solid #e4e6eb;border-right:0}',
    '.mbx-resv-panel{top:0;bottom:0;width:360px;max-width:100vw;border-radius:12px 0 0 12px;',
    'box-shadow:-4px 0 16px #0002;display:flex;flex-direction:column}',
    '.mbx-resv-edge{top:50%;transform:translateY(-50%);border-radius:10px 0 0 10px;box-shadow:-2px 0 8px #0002;',
    'padding:10px 7px;display:flex;flex-direction:column;align-items:center;gap:5px;font-size:12px;font-weight:600;cursor:pointer}',
    '.mbx-resv-edge:hover,.mbx-resv-head button:hover{background:#f0f2f5}',
    '.mbx-resv-panel [hidden],.mbx-resv-panel[hidden],.mbx-resv-edge[hidden],.mbx-resv-edge [hidden]{display:none}',
    '.mbx-resv-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:49px;',
    'padding:0 10px 0 14px;border-bottom:1px solid #e4e6eb}',
    '.mbx-resv-head b{margin-right:auto;font-size:15px}.mbx-resv-head button{background:none;border:0;',
    'border-radius:6px;color:#65676b;padding:5px 8px;cursor:pointer;font:600 12.5px system-ui,sans-serif}',
    '.mbx-resv-head small{flex:none;border-radius:6px;background:#edf3ff;color:#2856ac;',
    'font:600 11px/18px system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:1px 6px}',
    '.mbx-resv-head button{flex:none}',
    '.mbx-resv-head .mbx-resv-collapse{width:32px;height:32px;padding:0;border:1px solid #dfe5ee;border-radius:9px;font-size:20px}',
    '.mbx-resv-body{flex:1;overflow-y:auto;padding:12px 14px;min-height:0;scrollbar-width:thin}',
    '.mbx-resv-body button,.mbx-resv-form-footer button{font:600 12px system-ui,sans-serif;border:1px solid #e4e6eb;border-radius:6px;',
    'background:#fff;color:#1c1e21;padding:6px 10px;margin-top:8px;cursor:pointer}',
    '.mbx-resv-panel .mbx-resv-primary{background:#1877f2;color:#fff;border-color:#1877f2}',
    '.mbx-resv-empty{padding:16px 10px;text-align:center;color:#65676b}',
    '.mbx-resv-empty b,.mbx-resv-error b{display:block;color:#1c1e21;margin-bottom:4px}',
    '.mbx-resv-error{padding:10px;border-radius:8px;background:#fff1f0;color:#b3261e}',
    '.mbx-resv-count{border-radius:999px;padding:0 5px;background:#e7f3ff;color:#1877f2;font-size:11px}'
  ].join('') + views.css + forms.css + itemViews.css;

  let state = root.createSidebarState(false);
  let session = 0;
  let auth = null;
  let canDelete = false;
  let authStarted = false;
  let authVersion = 0;
  let prefsStarted = false;
  let userChoseOpen = false;
  let context = { available: false, thread: null };
  let requestNumber = 0;
  let navigation = 0;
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
    const heading = element('div', 'mbx-resv-heading');
    const title = element('b', '', '예약');
    heading.appendChild(title);
    const collapse = button('mbx-resv-collapse', '›', function () { setOpen(false); });
    collapse.setAttribute('aria-label', '사이드바 접기');
    collapse.setAttribute('title', '사이드바 접기 (입력창 아래 [예약] 버튼으로 다시 엽니다)');
    head.appendChild(back);
    head.appendChild(heading);
    const version = globalThis.chrome?.runtime?.getManifest?.().version;
    if (version) {
      const badge = element('small', '', 'v' + version);
      badge.setAttribute('title', 'Meta Inbox Helper 버전 ' + version);
      head.appendChild(badge);
    }
    head.appendChild(collapse);

    const body = element('div', 'mbx-resv-body');
    const footer = element('div', 'mbx-resv-form-footer');
    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(footer);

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
    ui = { style, panel, back, title, heading, body, footer, edge, count };
  }

  function backToList() {
    const current = currentContext();
    if (auth !== 'in' || !current.thread) return;
    const card = current.thread.cardUi[current.thread.detailId];
    if (card?.busy) return;
    if (card) clearCardEdit(card);
    current.thread.view = 'list';
    current.thread.detailId = null;
    render();
  }

  function toolbarState() {
    const list = auth === 'in' && context.thread && context.thread.list;
    return {
      visible: !!context.available,
      open: state.open,
      count: list && list.fetchedAt !== null ? list.items.filter(views.ongoing).length : null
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
    ui.panel.setAttribute('data-view', view);
    ui.heading.querySelector('.mbx-resv-stats')?.remove();
    ui.title.textContent = {
      links: '웹 예약 연결', detail: '예약 상세', paste: '예약 등록 (폼 붙여넣기)',
      form: thread?.form?.editing ? (thread.form.guestOnly ? '동행자' : '예약 수정')
        : thread?.form?.hasRead ? '예약 파싱 결과' : '예약 등록', itemsEdit: '정산 계산기'
    }[view] || '예약';
    ui.back.hidden = !['links', 'detail', 'paste'].includes(view);
    ui.body.textContent = '';
    ui.footer.textContent = '';
    ui.footer.hidden = true;
    if (view === 'links') return renderLinks(context);
    if (view === 'paste' && thread.paste) {
      ui.footer.hidden = false;
      fillNickname(thread.paste);
      forms.renderPaste(ui.body, ui.footer, context, formActions(context));
      return;
    }
    if (view === 'form' && thread.form) {
      ui.footer.hidden = false;
      const form = thread.form;
      form.priceEditor ||= price.createEditor();
      const actions = formActions(context);
      if (!form.editing) fillNickname(form);
      if (!form.editing && form.hasRead && !form.reading && !form.busy) actions.items.load();
      forms.renderForm(ui.body, ui.footer, context, actions);
      return;
    }
    if (view === 'itemsEdit' && thread.itemsEdit) {
      renderItemsEdit(context, thread.itemsEdit);
      return;
    }
    if (view === 'detail') {
      const selected = list.items.find(function (item) { return item.id === thread.detailId; });
      if (selected) {
        views.renderDetail(ui.body, selected, detailActions(context, selected));
        return;
      }
    }
    if (view === 'list' && auth === 'in' && thread?.saveNotice) {
      const notice = element('div', 'mbx-resv-form-banner', thread.saveNotice);
      notice.setAttribute('role', 'status');
      ui.body.appendChild(notice);
    }
    if (auth === 'in' && thread) {
      ui.title.textContent = sel.threadCustomerName?.(context.assetId, context.threadId, context.channel) ||
        list.items.find(r => r.threadCustomerName)?.threadCustomerName || '예약';
    }
    views.renderList(ui.body, context, listActions(context));
  }

  function renderLinks(previous) {
    const { thread, assetId, threadId } = previous;
    const panel = element('section', 'mbx-resv-links');
    ui.body.appendChild(panel);
    const active = () => canUseDraft(previous, 'links') && panel.parentNode === ui.body;
    const nickname = sel.threadCustomerName?.(assetId, threadId, previous.channel);
    panel.appendChild(element('b', '', nickname || '현재 열린 대화'));
    panel.appendChild(element('p', '', '같은 채널에서 메신저 닉네임이 일치하는 웹 예약은 자동으로 표시됩니다. 수동 연결과 해제는 이 브라우저에만 적용됩니다.'));
    const channel = element('select');
    channel.setAttribute('aria-label', '예약 채널');
    for (const [value, label] of [['instagram_direct', '인스타그램'], ['wec', '왓츠앱']]) {
      const option = element('option', '', label);
      option.value = value;
      channel.appendChild(option);
    }
    if (['instagram_direct', 'wec'].includes(previous.channel)) {
      channel.value = previous.channel;
      channel.disabled = true;
    }
    panel.appendChild(channel);
    const query = element('input');
    query.placeholder = '메신저 닉네임, 이름 또는 전화번호';
    query.setAttribute('aria-label', '웹 예약 검색어');
    query.value = nickname || '';
    query.maxLength = 200;
    panel.appendChild(query);
    const search = button('mbx-resv-primary', '웹 예약 검색', () => find(1));
    panel.appendChild(search);
    const notice = element('div', 'mbx-resv-form-hint');
    notice.setAttribute('role', 'status');
    const results = element('div');
    panel.appendChild(notice);
    panel.appendChild(results);
    const linked = thread.list.items.filter(r => r.source === 'web');
    let revision = 0;
    let saving = false;
    function clear() {
      revision++;
      results.textContent = notice.textContent = '';
    }
    query.addEventListener('input', clear);
    channel.addEventListener('change', clear);
    query.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); find(1); }
    });
    function entry(target, row, remove, sourceChannel) {
      const line = element('div', 'mbx-resv-match');
      line.appendChild(element('b', '', [row.name, row.nickname, row.phoneEnd && '끝자리 ' + row.phoneEnd].filter(Boolean).join(' · ')));
      line.appendChild(element('div', '', [row.date, views.statuses[row.status]].filter(Boolean).join(' · ')));
      const pick = button('', remove ? '연결 해제' : '이 대화에 연결', async () => {
        if (!active() || saving) return;
        saving = true;
        pick.disabled = true;
        const response = await util.send('RESV_LINK_WEB', { assetId, threadId, channel: sourceChannel, id: row.id, remove });
        saving = false;
        pick.disabled = false;
        if (response?.ok) {
          if (!isCurrentSession(previous)) return;
          if (active()) {
            thread.view = 'list';
            thread.saveNotice = remove ? '웹 예약 연결을 해제했습니다.' : '웹 예약을 이 대화에 연결했습니다.';
            ui.body.scrollTop = 0;
          }
          if (context.thread === thread && state.open) {
            invalidateLookup();
            lookup(assetId, threadId);
          }
        } else if (active()) {
          notice.textContent = response?.code === 'ALREADY_LINKED' ? '이미 다른 대화에 연결된 예약입니다.' : '연결을 변경하지 못했습니다. 다시 시도하세요.';
        }
      });
      line.appendChild(pick);
      target.appendChild(line);
    }
    async function find(page) {
      if (!active() || saving) return;
      clear();
      const q = query.value.trim();
      if (!q) { notice.textContent = '이름, 닉네임 또는 전화번호를 입력하세요.'; return; }
      const request = revision;
      notice.textContent = '예약을 찾는 중입니다…';
      const response = await util.send('RESV_SEARCH_WEB', { q, channel: channel.value, page });
      if (!active() || request !== revision) return;
      if (!response?.ok) { notice.textContent = '웹 예약을 검색하지 못했습니다. 다시 시도하세요.'; return; }
      const rows = response.rows.filter(row => !linked.some(r => r.id === row.id));
      notice.textContent = rows.length ? '고객명과 예약일을 확인 후 연결하세요.' : '이 페이지에 연결할 웹 예약이 없습니다.';
      for (const row of rows) entry(results, row, false, channel.value);
      if (page > 1) results.appendChild(button('', '이전', () => find(page - 1)));
      if (response.more) results.appendChild(button('', '다음', () => find(page + 1)));
    }
    if (linked.length) panel.appendChild(element('h3', '', '이 대화에 연결한 웹 예약'));
    for (const r of linked) entry(panel, { ...r, name: r.nameKo || r.name, date: r.bookingDate || r.registeredDate }, true, r.channel);
  }

  function matchesConversation(previous, saved) {
    if (saved.assetId === previous.assetId && saved.threadId === previous.threadId) return true;
    return saved.source === 'web' && saved.assetId === null && saved.threadId === null &&
      previous.thread.list.items.some(r => r.source === 'web' && r.id === saved.id);
  }

  function canUseDraft(previous, view) {
    const current = currentContext();
    return isCurrentSession(previous) && current.available && state.open && !state.hiddenByDialog &&
      !!current.thread && current.thread === previous.thread && current.thread.view === view;
  }

  function detailActions(previous, reservation) {
    const { thread } = previous;
    const id = reservation.id;
    function active() {
      return canUseDraft(previous, 'detail') && thread.detailId === id;
    }

    const card = thread.cardUi[id] ||= {};
    return {
      ...listActions(previous, 'detail'), card, canDelete,
      edit(guestOnly) {
        if (!active() || card.busy) return;
        const form = root.newForm({ id, source: reservation.source, text: reservation.rawText, channel: reservation.channel });
        forms.applyRead(form, { fields: reservation, flags: {}, formLike: true });
        Object.assign(form, { editing: reservation, guestOnly, memo: reservation.memo,
          registeredAtInput: root.msToKstWall(Date.parse(reservation.registeredAt)),
          threadCustomerName: reservation.threadCustomerName || '', visitDate: reservation.visitDate });
        form.initial = root.toPatchInput(form).input;
        if (!guestOnly && !form.threadCustomerName) fillNickname(form);
        thread.form = form;
        thread.view = 'form';
        render(true);
        ui.body.scrollTop = 0;
      },
      async history() {
        if (!active() || card.busy) return;
        if (card.history) {
          card.history = null;
          render(true);
          return;
        }
        card.busy = true;
        card.error = '';
        render(true);
        const result = await util.send('RESV_DETAIL', { id }).catch(() => null);
        card.busy = false;
        if (!isCurrentSession(previous)) return;
        if (loginRequired(result)) return updateAuth('expired', false);
        if (result?.ok && result.reservation?.threadId === previous.threadId &&
            result.reservation.assetId === previous.assetId) card.history = result.audit;
        else card.error = '변경 기록을 불러오지 못했습니다.';
        if (active()) render(true);
      },
      openWeb: function () {
        if (active()) util.send('OPEN_WEB', { path: '/reservations?focus=' + encodeURIComponent(id) });
      },
      editItems: reservation.status === 'cancelled' ? null : function () {
        if (!active()) return;
        const latest = thread.list.items.find(item => item.id === id);
        if (!latest || latest.status === 'cancelled') return;
        const original = price.copyItems(latest.items || []);
        thread.itemsEdit = {
          id, original, items: price.copyItems(original), priceEditor: price.createEditor(),
          bookingDate: latest.bookingDate, concerns: latest.concerns || latest.concernsKo || '', budget: latest.budget, name: latest.nameKo || latest.name,
          saving: null, busy: false, cancelled: false, error: null
        };
        thread.view = 'itemsEdit';
        render(true);
        ui.body.scrollTop = 0;
      }
    };
  }

  function closeItemsEdit(thread) {
    thread.view = thread.itemsEdit?.fromList ? 'list' : 'detail';
    if (thread.view === 'list') thread.detailId = null;
    thread.itemsEdit = null;
  }

  function isItemsEditCurrent(previous, edit) {
    return isCurrentSession(previous) && previous.navigation === context.navigation &&
      context.thread === previous.thread && previous.thread.view === 'itemsEdit' &&
      previous.thread.detailId === edit.id && previous.thread.itemsEdit === edit;
  }

  function renderItemsEdit(previous, edit) {
    const { thread } = previous;
    const usable = () => canUseDraft(previous, 'itemsEdit') && isItemsEditCurrent(previous, edit);
    const editable = () => usable() && !edit.busy && !edit.cancelled;
    const month = () => edit.bookingDate?.slice(0, 7) || price.todayMonth();
    const actions = editorActions(previous, edit, 'itemsEdit', editable, month, () => edit.concerns);
    if (!edit.cancelled && !edit.busy) actions.load();
    ui.body.appendChild(element('b', '', edit.name));
    ui.body.appendChild(element('div', 'mbx-resv-request', '희망 시술  ' + (edit.concerns || '미입력')));
    ui.body.appendChild(element('div', 'mbx-resv-form-hint', '희망 예산 ' + (edit.budget || '미입력')));
    itemViews.render(ui.body, edit, actions, {
      month, standalone: true, locked: edit.busy || edit.cancelled, error: edit.error?.fields?.items
    });

    ui.footer.hidden = false;
    if (edit.error?.message) {
      const alert = element('div', 'mbx-resv-error', edit.error.message);
      alert.setAttribute('role', 'alert');
      ui.footer.appendChild(alert);
    }
    const cancel = button('', '취소', function () {
      if (!usable() || edit.busy) return;
      closeItemsEdit(thread);
      render(true);
    });
    cancel.disabled = edit.busy;
    ui.footer.appendChild(cancel);

    if (edit.cancelled) {
      const reload = button('mbx-resv-primary', '예약 새로고침', function () {
        if (usable()) lookup(previous.assetId, previous.threadId);
      });
      reload.disabled = thread.list.status === 'loading';
      ui.footer.appendChild(reload);
      return;
    }
    const save = button('mbx-resv-primary', edit.busy ? '저장 중…' : '정산 저장', function () {
      if (editable()) saveItemsEdit(previous, edit);
    });
    save.disabled = edit.busy;
    ui.footer.appendChild(save);
  }

  async function saveItemsEdit(previous, edit) {
    const { thread } = previous;
    if (!edit.items.length || edit.priceEditor.matching) {
      edit.error = { message: edit.priceEditor.matching ? '시술을 찾는 중입니다.' : '정산할 항목을 추가하세요.' };
      render(true);
      return;
    }
    const { items, error } = price.prepareItems(edit.items);
    if (error) {
      edit.error = { message: error, fields: { items: error } };
      render(true);
      return;
    }
    if (JSON.stringify(items) === JSON.stringify(edit.original)) {
      closeItemsEdit(thread);
      render(true);
      return;
    }

    const saving = {};
    edit.saving = saving;
    edit.busy = true;
    edit.error = null;
    render(true);
    const result = await util.send('RESV_SET_ITEMS', { id: edit.id, items }).catch(() => null);
    refreshContext();
    if (edit.saving !== saving) return;
    edit.saving = null;
    edit.busy = false;
    if (!isItemsEditCurrent(previous, edit)) {
      if (context.thread === thread && thread.itemsEdit === edit) render(true);
      return;
    }
    if (loginRequired(result)) {
      updateAuth('expired', false);
      return;
    }
    const saved = result?.reservation;
    if (result?.ok && saved?.id === edit.id && matchesConversation(previous, saved)) {
      closeItemsEdit(thread);
      applyReservation(previous, saved);
      return;
    }
    if (result?.code === 'ITEMS_LOCKED_CANCELLED' || result?.status === 422) {
      edit.cancelled = true;
      const latest = thread.list.items.find(item => item.id === edit.id);
      if (latest) root.upsertReservation(thread, { ...latest, status: 'cancelled' });
      edit.error = { message: '다른 곳에서 이 예약을 취소했습니다. [예약 새로고침]을 눌러 상태를 확인하세요.' };
    } else {
      edit.error = saveError(result, '시술·금액을 저장하지 못했습니다. 잠시 뒤 다시 저장하세요.');
    }
    render(true);
  }

  function appendText(original, text) {
    const prefix = original.trimEnd();
    return prefix ? prefix + '\n' + text : text;
  }

  // 폼은 대화별로 유지하고, 다른 대화로 이동해도 일행 정보가 섞이지 않게 한다.
  const parties = new WeakMap();

  function shareContact(form, party) {
    for (const person of party) {
      person.channel = form.channel;
      person.threadCustomerName = form.threadCustomerName;
      person.nicknameEdited = form.nicknameEdited;
      person.registeredAtInput = form.registeredAtInput;
    }
  }

  function fillNickname(model) {
    if (!model || model.nicknameEdited || model.threadCustomerName) return;
    const { assetId, threadId, channel } = context;
    model.threadCustomerName = sel.threadCustomerName?.(assetId, threadId, channel) || '';
  }

  function newInboxForm(source, text) {
    const { assetId, threadId, channel } = context;
    const form = root.newForm({ id: crypto.randomUUID(), source, text, channel });
    form.threadCustomerName = sel.threadCustomerName?.(assetId, threadId, channel) ?? '';
    form.registeredAtInput = root.msToKstWall(Date.now());
    return form;
  }

  function readBubble(thread, text) {
    thread.form = newInboxForm('inbox_bubble', text);
    thread.view = 'form';
    startRead(thread, thread.form, text, 'bubble');
  }

  function registerBubble(bound, readText) {
    const current = currentContext();
    const { thread } = current;
    if (!bound || !current.available || state.hiddenByDialog ||
        current.assetId !== bound.assetId || current.threadId !== bound.threadId ||
        current.channel !== bound.channel) return;
    if (auth !== 'in') {
      util.toast(auth === 'expired' ? '로그인이 만료됐습니다. 설정에서 다시 로그인하세요.' : '설정에서 로그인하세요.');
      return;
    }
    if (!thread) {
      util.toast('대화를 선택하면 예약이 보입니다');
      return;
    }
    if (thread.cardUi[thread.detailId]?.busy) return;
    if (thread.form?.editing) return util.toast('예약 수정을 마친 뒤 등록하세요.');
    if (thread.form?.busy || thread.form?.existing?.pendingItems || thread.itemsEdit?.busy) return;
    const text = readText();
    if (!text.trim()) return;
    if (!state.open) setOpen(true);
    if (thread.itemsEdit) closeItemsEdit(thread);
    if (thread.form) {
      thread.pendingBubble = text;
      thread.view = 'form';
      render(true);
    } else if (thread.view === 'paste' && thread.paste) {
      thread.paste.text = appendText(thread.paste.text, text);
      thread.paste.error = null;
      render(true);
      util.toast('말풍선 글을 붙여넣기 칸 끝에 이어 붙였습니다. [예약 파싱]을 눌러야 읽습니다.');
    } else {
      readBubble(thread, text);
    }
  }

  function formActions(previous) {
    const { thread } = previous;
    const { view, paste, form, pendingBubble } = thread;
    function canUse() {
      return canUseDraft(previous, view) && thread.paste === paste && thread.form === form;
    }
    const canEdit = () => canUse() && !form.busy && !form.existing?.pendingItems;
    return {
      party: parties.get(form),
      addPerson() {
        if (!canEdit() || form.editing || form.existing) return;
        const party = parties.get(form) || [form];
        if (party.length >= 20) return;
        const guest = newInboxForm('inbox_paste', '');
        guest.manualGuest = true;
        party.push(guest);
        shareContact(form, party);
        for (const member of party) parties.set(member, party);
        thread.form = guest;
        thread.pendingBubble = null;
        render(true);
        ui.body.scrollTop = 0;
      },
      selectPerson(person, remove) {
        const party = parties.get(form);
        if (!canEdit() || !party?.includes(person)) return;
        shareContact(form, party);
        if (remove) {
          party.splice(party.indexOf(person), 1);
          parties.delete(person);
          if (party.length === 1) parties.delete(party[0]);
          person = party[0];
        }
        thread.form = person;
        if (!person.hasRead && !person.readError && !person.manualGuest) startRead(thread, person, person.rawText);
        else render(true);
      },
      items: form && editorActions(previous, form, 'form', canEdit, () => price.formMonth(form),
        () => form.fields.concerns),
      priceInputChanged: function () { form.priceEditor.revision++; },
      cancel: function () {
        if (!canUse() || (view === 'form' && form.busy && !form.reading)) return;
        if (view === 'paste') thread.paste = null;
        else thread.form = null;
        thread.pendingBubble = null;
        thread.view = form?.editing && !form.fromList ? 'detail' : 'list';
        if (thread.view === 'list') thread.detailId = null;
        render(true);
      },
      read: function () {
        if (!canUse()) return;
        if (view === 'paste') {
          paste.error = forms.textError(paste.text);
          if (paste.error) {
            render(true);
            return;
          }
          thread.form = newInboxForm('inbox_paste', paste.text);
          thread.form.nicknameEdited = paste.nicknameEdited;
          if (paste.nicknameEdited || paste.threadCustomerName) thread.form.threadCustomerName = paste.threadCustomerName;
          thread.paste = null;
          thread.view = 'form';
          startRead(thread, thread.form, paste.text, 'paste');
        } else {
          startRead(thread, form, form.rawText);
        }
      },
      save: function () {
        if (view !== 'form' || !canUse()) return;
        if (form.editing) saveEdit(previous, form);
        else saveForm(previous, form);
      },
      chooseBubble: function (choice) {
        if (!form || !pendingBubble || !canUse() || thread.pendingBubble !== pendingBubble ||
            form.busy || form.existing?.pendingItems) return;
        thread.pendingBubble = null;
        if (choice === 'append') startRead(thread, form, appendText(form.rawText, pendingBubble), 'raw');
        else if (choice === 'replace') readBubble(thread, pendingBubble);
        else render(true);
      }
    };
  }

  function loginRequired(result) {
    return result?.status === 401 || result?.code === 'LOGIN_REQUIRED';
  }

  function editorActions(previous, model, view, canEdit, month, concerns) {
    const editor = model.priceEditor;
    function active() {
      return previous.navigation === context.navigation && isCurrentSession(previous) &&
        previous.thread === context.thread && previous.thread.view === view &&
        previous.thread[view] === model;
    }

    async function load(retry) {
      if (editor.loading || (!retry && (editor.prices || editor.listError))) return;
      const request = {};
      editor.loading = request;
      if (retry) {
        editor.listError = '';
        render(true);
      }
      const result = await util.send('PRICE_LIST', {}).catch(() => null);
      refreshContext();
      if (editor.loading !== request) return;
      editor.loading = null;
      if (!active()) {
        if (context.thread === previous.thread && previous.thread[view] === model) render(true);
        return;
      }
      if (loginRequired(result)) {
        updateAuth('expired', false);
        return;
      }
      if (result?.ok && Array.isArray(result.items)) editor.prices = result.items;
      else editor.listError = '가격표를 받지 못했습니다. 시술·금액은 직접 입력할 수 있습니다.';
      render(true);
    }

    return {
      active: canEdit,
      load,
      reload: function () { if (canEdit()) load(true); },
      match: async function () {
        if (model.items.length && !window.confirm('지금 적힌 관심 시술로 찾아 현재 시술 목록 전체를 바꿀까요?')) return;
        if (!canEdit() || editor.matching) return;
        const bookingMonth = month();
        const text = concerns();
        if (text.length > 20_000) {
          editor.matchError = '관심 시술은 20,000자까지 찾을 수 있습니다.';
          render(true);
          return;
        }
        const request = { revision: editor.revision };
        editor.matching = request;
        editor.matchError = '';
        render(true);
        const result = await util.send('PRICE_MATCH', { concerns: text, bookingMonth }).catch(() => null);
        refreshContext();
        if (editor.matching !== request) return;
        editor.matching = null;
        if (!active()) {
          if (context.thread === previous.thread && previous.thread[view] === model) render(true);
          return;
        }
        if (loginRequired(result)) {
          updateAuth('expired', false);
          return;
        }
        if (model.busy || bookingMonth !== month() || text !== concerns() || request.revision !== editor.revision) {
          editor.matchError = '입력 내용이 바뀌었습니다. 필요하면 희망 시술로 다시 찾으세요.';
        } else if (!result?.ok || !Array.isArray(result.items)) {
          editor.matchError = '희망 시술을 찾지 못했습니다. 잠시 뒤 다시 찾으세요.';
        } else {
          model.items = price.copyItems(result.items);
        }
        render(true);
      }
    };
  }

  async function startRead(thread, form, text, kind) {
    const previous = currentContext();
    if (auth !== 'in' || !previous.available || !state.open || state.hiddenByDialog ||
        previous.thread !== thread || thread.view !== 'form' || thread.form !== form ||
        form.busy || form.existing?.pendingItems) return;

    const party = parties.get(form) || [form];
    form.rawText = text;
    form.readError = forms.textError(text);
    if (form.readError) {
      render(true);
      return;
    }
    form.error = null;
    const reading = { kind: kind || (form.source === 'inbox_bubble' && !form.hasRead && !form.readAttempted ? 'bubble' : 'raw') };
    if (form.priceEditor) form.priceEditor.revision++;
    form.readAttempted = true;
    form.reading = reading;
    form.busy = true;
    render(true);

    let result = await util.send('RESV_PARSE', { text, source: form.source });
    refreshContext();
    const readingActive = () => isCurrentSession(previous) && thread.form === form && form.reading === reading;
    if (!readingActive()) return;
    let others = result?.additional || [];
    if (others.length && (form.hasRead || form.existing)) {
      const matches = [result, ...others].filter(p => p.fields.name && p.fields.name === (form.parsedName || form.fields.name));
      if (matches.length === 1) {
        result = { ...matches[0], ok: true };
        others = [];
      } else {
        form.readError = '여러 명이 포함되어 있습니다. 현재 고객의 내용만 남기고 다시 읽어 주세요.';
      }
    }
    if (party.length + others.length > 20) form.readError = '한 번에 20명까지 등록할 수 있습니다.';
    if (form.readError) {
      form.reading = null;
      form.busy = false;
      render(true);
      return;
    }
    if (result?.ok && result.fields) {
      const parsedMonth = result.fields.preferred?.[0]?.date?.slice(0, 7) || price.todayMonth();
      const confirmedMonth = price.confirmedMonth(form);
      let draft = result.itemsDraft;
      form.priceEditor ||= price.createEditor();
      form.priceEditor.matchError = '';
      if (!result.flags?.concerns && previous.navigation === context.navigation && confirmedMonth && confirmedMonth !== parsedMonth) {
        const rematched = await util.send('PRICE_MATCH', {
          concerns: result.fields.concerns,
          bookingMonth: confirmedMonth
        }).catch(() => null);
        refreshContext();
        if (!readingActive()) return;
        if (previous.navigation === context.navigation && loginRequired(rematched)) {
          updateAuth('expired', false);
          return;
        }
        draft = rematched?.ok ? rematched.items : null;
      }
      if (previous.navigation === context.navigation && Array.isArray(draft)) {
        form.items = price.copyItems(draft);
      } else {
        form.priceEditor.matchError = '시술 목록을 유지했습니다. 필요하면 희망 시술로 다시 찾으세요.';
      }
      form.rawText = result.rawText ?? text;
      form.parsedName = result.fields.name;
      forms.applyRead(form, result);
      if (others.length) {
        const guests = others.map(person => {
          const guest = newInboxForm(form.source, person.rawText);
          guest.parsedName = person.fields.name;
          guest.priceEditor = price.createEditor();
          guest.items = price.copyItems(person.itemsDraft);
          forms.applyRead(guest, person);
          return guest;
        });
        party.splice(party.indexOf(form) + 1, 0, ...guests);
        for (const member of party) parties.set(member, party);
        shareContact(form, party);
      }
    } else if (loginRequired(result)) {
      updateAuth('expired', false);
      return;
    } else if (result?.status === 429) {
      const retry = result.retryAfterSec;
      form.readError = 'AI 읽기 요청이 너무 많습니다. ' + (Number.isFinite(retry) && retry > 0
        ? retry + '초 뒤 [다시 읽기]를 누르세요.' : '잠시 뒤 [다시 읽기]를 누르세요.');
    } else {
      form.readError = '서버에 연결하지 못했습니다. Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다. 잠시 뒤 [다시 읽기]를 누르세요.';
    }
    form.reading = null;
    form.busy = false;
    if (context.thread === thread) render(true);
  }

  function saveError(result, fallback) {
    const retry = result?.retryAfterSec;
    const retryHint = Number.isFinite(retry) && retry > 0 ? ' ' + retry + '초 뒤 다시 시도하세요.' : '';
    return { message: (result?.message || fallback) + retryHint, fields: result?.fields };
  }

  async function saveEdit(previous, form) {
    if (form.busy) return;
    const thread = previous.thread;
    const result = root.toPatchInput(form);
    if (!result.ok) {
      form.error = result.error;
      render(true);
      return;
    }
    const patch = result.input;
    if (form.guestOnly) {
      for (const key of Object.keys(patch)) if (key !== 'companion') delete patch[key];
    }
    if (!Object.keys(patch).length) {
      thread.form = null;
      thread.view = form.fromList ? 'list' : 'detail';
      if (form.fromList) thread.detailId = null;
      render(true);
      return;
    }
    form.busy = true;
    form.saving = {};
    form.error = null;
    render(true);
    const response = await util.send('RESV_SET_FIELDS', { id: form.id, patch }).catch(() => null);
    refreshContext();
    if (!isCurrentSession(previous) || thread.form !== form) return;
    form.busy = false;
    form.saving = null;
    if (loginRequired(response)) return updateAuth('expired', false);
    if (!response?.ok || response.reservation?.id !== form.id ||
        !matchesConversation(previous, response.reservation)) {
      form.error = saveError(response, '예약 정보를 저장하지 못했습니다.');
      if (context.thread === thread) render(true);
      return;
    }
    thread.form = null;
    thread.view = form.fromList ? 'list' : 'detail';
    if (form.fromList) thread.detailId = null;
    thread.cardUi[form.id] = { notice: '예약 정보를 저장했습니다.' };
    applyReservation(previous, response.reservation);
  }

  function registrationItems(form) {
    if (!form.includeSettlement) return { items: [] };
    if (form.priceEditor?.matching) return { error: '시술을 찾는 중입니다.' };
    if (!form.items.length) return { error: '정산할 항목을 추가하거나 정산도 함께 저장을 해제하세요.' };
    return price.prepareItems(form.items);
  }

  async function saveForm(previous, form) {
    if (form.busy) return;
    if (form.priceEditor?.matching) return util.toast('시술을 찾는 중입니다.');
    const { thread } = previous;
    const id = form.id;
    const existing = form.existing;
    let input;
    let patch;
    const party = parties.get(form);
    if (party) {
      shareContact(form, party);
      input = [];
      for (const person of party) {
        const prepared = registrationItems(person);
        const result = root.toCreateInput({ ...person, items: prepared.items || [] }, previous);
        if (!person.hasRead || person.readError ||
            prepared.error || !result.ok) {
          thread.form = person;
          person.error = prepared.error ? { message: prepared.error } :
            !person.hasRead || person.readError || result.ok ? { message: '이 고객의 폼을 다시 읽어 주세요.' } : result.error;
          render(true);
          return;
        }
        input.push(result.input);
      }
    } else if (!existing?.pendingItems) {
      const prepared = registrationItems(form);
      if (prepared.error) {
        form.error = { message: prepared.error, fields: { items: prepared.error } };
        render(true);
        return;
      }
      const draft = { ...form, items: prepared.items };
      // 재반영에는 원문이 포함되지 않으며, 시술은 생성과 동일한 형식으로 준비한다.
      const result = root.toCreateInput(existing ? { ...draft, rawText: '' } : draft, previous);
      if (!result.ok) {
        form.error = result.error;
        render(true);
        return;
      }
      input = result.input;
      if (existing) {
        patch = root.toPatchInput(form).input;
        delete patch.confirmedAt;
      }
    }

    const saving = { id };
    form.saving = saving;
    form.busy = true;
    form.error = null;
    thread.saveNotice = '';
    render(true);

    function active() {
      return isCurrentSession(previous) && thread.form === form && form.id === id && form.saving === saving;
    }

    async function send(type, payload) {
      const result = await util.send(type, payload).catch(function () { return null; });
      refreshContext();
      if (!active()) return;
      // 대화를 옮겨도 같은 세션의 원래 예약에서 시작한 저장은 끝까지 처리한다.
      if (thread.view !== 'form') {
        settle();
        return;
      }
      if (loginRequired(result)) {
        updateAuth('expired', false);
        return;
      }
      return result || { ok: false };
    }

    function settle(error) {
      form.saving = null;
      form.busy = false;
      form.error = error || null;
      if (context.thread === thread) render(true);
    }

    function finish(reservation, message) {
      thread.form = null;
      thread.pendingBubble = null;
      thread.view = 'list';
      thread.saveNotice = message;
      applyReservation(previous, reservation);
    }

    function matches(result) {
      const reservation = result.reservation;
      return result.ok && reservation?.id === id &&
        reservation.assetId === previous.assetId && reservation.threadId === previous.threadId;
    }

    if (!existing) {
      const result = await send('RESV_CREATE', { input });
      if (!active()) return;
      if (party) {
        if (!result?.ok || !Array.isArray(result.reservations) || result.reservations.length !== party.length) {
          settle(saveError(result, '동반 예약을 저장하지 못했습니다. 내용을 확인하고 다시 저장하세요.'));
          return;
        }
        const [first, ...others] = result.reservations;
        for (const reservation of others) root.upsertReservation(thread, reservation);
        finish(first, result.existing ? '이미 저장된 동반 예약입니다.' : '동반 예약 ' + party.length + '명을 등록했습니다.');
        return;
      }
      if (!matches(result) || typeof result.existing !== 'boolean') {
        settle(saveError(result, '예약을 저장하지 못했습니다. 내용을 보관했습니다. 잠시 뒤 다시 저장하세요.'));
      } else if (result.existing) {
        form.existing = { rawText: result.reservation.rawText, pendingItems: null };
        settle();
        applyReservation(previous, result.reservation);
      } else {
        finish(result.reservation, '검토중 예약을 만들었습니다. ' + result.reservation.name);
      }
      return;
    }

    if (!existing.pendingItems) {
      const result = await send('RESV_SET_FIELDS', { id, patch });
      if (!active()) return;
      if (!matches(result)) {
        settle(saveError(result, '예약 항목을 저장하지 못했습니다. 잠시 뒤 다시 시도하세요.'));
        return;
      }
      if (!form.includeSettlement) {
        finish(result.reservation, '예약 정보를 저장했습니다.');
        return;
      }
      existing.pendingItems = input.items;
      applyReservation(previous, result.reservation);
    }

    const result = await send('RESV_SET_ITEMS', { id, items: existing.pendingItems });
    if (!active()) return;
    if (matches(result)) {
      finish(result.reservation, '이번 내용을 저장했습니다.');
    } else {
      const error = saveError(result, '잠시 뒤 [정산 다시 저장]을 누르세요.');
      error.message = '예약 항목은 저장했습니다. 시술·금액을 저장하지 못했습니다. ' + error.message;
      settle(error);
    }
  }

  function listActions(previous, view = 'list') {
    function onCard(action) {
      return function (id, value) {
        const current = currentContext();
        if (!isCurrentSession(previous) || current.thread !== previous.thread ||
            !state.open || state.hiddenByDialog || current.thread.view !== view ||
            (view === 'detail' && current.thread.detailId !== id)) return;
        const reservation = current.thread.list.items.find(function (item) { return item.id === id; });
        if (!reservation) return;
        const card = current.thread.cardUi[id] ||= { confirmOpen: false, confirmedAtInput: '', busy: false };
        if (!card.busy) action(reservation, card, value);
      };
    }

    return {
      header: ui.heading, canDelete,
      openLinks() {
        if (!canUseDraft(previous, 'list')) return;
        previous.thread.view = 'links';
        render(true);
        ui.body.scrollTop = 0;
      },
      edit: (guestOnly, id) => onCard(function (reservation) {
        previous.thread.view = 'detail';
        previous.thread.detailId = reservation.id;
        detailActions(previous, reservation).edit(guestOnly);
        if (previous.thread.form) previous.thread.form.fromList = true;
      })(id),
      openOptions: function () { util.send('OPEN_OPTIONS', { section: 'server' }); },
      openWebAll: function () {
        if (canUseDraft(previous, 'list')) util.send('OPEN_WEB', { path: '/reservations' });
      },
      retry: function () { lookup(previous.assetId, previous.threadId); },
      openPaste: function () {
        if (!canUseDraft(previous, 'list')) return;
        previous.thread.saveNotice = '';
        const selection = document.getSelection?.();
        const region = selection && !selection.isCollapsed && sel.messageRegion?.();
        const selected = region && region.contains(selection.anchorNode) && region.contains(selection.focusNode)
          ? selection.toString().trim() : '';
        previous.thread.paste ||= { text: selected, error: null };
        previous.thread.view = 'paste';
        render(true);
      },
      editItems: onCard(function (reservation) {
        previous.thread.view = 'detail';
        previous.thread.detailId = reservation.id;
        detailActions(previous, reservation).editItems?.();
        if (previous.thread.itemsEdit) previous.thread.itemsEdit.fromList = true;
      }),
      openCard: onCard(function (reservation) {
        previous.thread.view = 'detail';
        previous.thread.detailId = reservation.id;
        render(true);
        ui.body.scrollTop = 0;
      }),
      changeStatus: onCard(function (reservation, card, to) {
        if (to === 'delete' && !canDelete) return;
        if (to === 'visited' && (reservation.status !== 'confirmed' || !reservation.confirmedAt)) return;
        if (!['delete', 'visited', 'cancelled'].includes(to)) return;
        clearCardEdit(card);
        card.confirmOpen = to;
        card.snapshot = reservation.updatedAt;
        card.error = card.notice = '';
        render(true);
      }),
      reason: onCard(function (reservation, card, value) { card.reason = value; }),
      editDate: onCard(function (reservation, card) {
        if (reservation.amount == null || !['reviewing', 'confirmed'].includes(reservation.status)) return;
        clearCardEdit(card);
        const first = reservation.preferred?.find(p => p.at || p.date);
        card.confirmOpen = reservation.status === 'confirmed' ? 'change' : 'confirm';
        card.snapshot = reservation.updatedAt;
        card.confirmedAtInput = root.msToKstWall(Date.parse(reservation.confirmedAt || first?.at)) || first?.date || '';
        card.error = card.notice = '';
        render(true);
      }),
      inputDate: onCard(function (reservation, card, value) {
        if (card.confirmOpen) card.confirmedAtInput = value;
      }),
      closeDate: onCard(function (reservation, card) {
        clearCardEdit(card);
        card.error = '';
        render(true);
      }),
      submitDate: onCard(function (reservation, card) {
        const mode = card.confirmOpen;
        if (!mode) return;
        if (reservation.updatedAt !== card.snapshot) {
          clearCardEdit(card);
          card.error = '예약이 변경됐습니다. 내용을 확인한 뒤 다시 선택하세요.';
          render(true);
          return;
        }
        const id = reservation.id;
        if (mode === 'delete') {
          if (canDelete) changeCard(previous, reservation, card, 'RESV_DELETE', { id });
          return;
        }
        if (mode === 'confirm' || mode === 'change') {
          const ms = root.kstWallToMs(card.confirmedAtInput);
          if (ms === null || reservation.amount == null) {
            card.error = reservation.amount == null ? '정산을 먼저 저장하세요.' : '예약 날짜와 시간을 확인하세요.';
            render(true);
            return;
          }
          const confirmedAt = new Date(ms).toISOString();
          if (mode === 'confirm') changeCard(previous, reservation, card, 'RESV_STATUS', { id, to: 'confirmed', confirmedAt });
          else changeCard(previous, reservation, card, 'RESV_SET_CONFIRMED_AT', { id, confirmedAt });
          return;
        }
        const payload = { id, to: mode };
        if (mode === 'visited') payload.visitDate = root.kstDateOf(Date.parse(reservation.confirmedAt));
        if (mode === 'cancelled') payload.cancelReason = card.reason || null;
        changeCard(previous, reservation, card, 'RESV_STATUS', payload);
      })
    };
  }

  function clearCardEdit(card) {
    card.confirmOpen = false;
    card.confirmedAtInput = '';
    card.reason = '';
    card.snapshot = null;
  }

  function cardResultNotice(result, type) {
    if (result.autoVisited) return '지난 예약이라 방문완료 처리했습니다.';
    if (type === 'RESV_SET_CONFIRMED_AT') return '예약 일시를 변경했습니다.';
    return { confirmed: '예약을 확정했습니다.', visited: '방문완료로 처리했습니다.', cancelled: '예약을 취소했습니다.' }[result.status] || '예약을 저장했습니다.';
  }

  async function changeCard(previous, reservation, card, type, payload) {
    card.busy = true;
    card.error = '';
    card.notice = '';
    render(true);
    const result = await util.send(type, payload).catch(function () { return null; });
    card.busy = false;
    if (!isCurrentSession(previous)) {
      if (context.thread === previous.thread) render(true);
      return;
    }
    if (type === 'RESV_DELETE' && result?.ok) {
      const thread = previous.thread;
      if (context.thread === thread) invalidateLookup();
      thread.list.items = thread.list.items.filter(r => r.id !== reservation.id);
      delete thread.cardUi[reservation.id];
      if (thread.detailId === reservation.id) {
        thread.detailId = null;
        thread.view = 'list';
      }
      thread.saveNotice = '예약을 삭제했습니다.';
      if (context.thread === thread) render(true);
      return;
    }
    if (result && result.ok && result.reservation?.id === reservation.id) {
      clearCardEdit(card);
      card.notice = cardResultNotice(result.reservation, type);
      const thread = previous.thread;
      if (!views.ongoing(result.reservation)) {
        if (thread.view === 'detail' && thread.detailId === reservation.id) {
          thread.view = 'list';
          thread.detailId = null;
        }
        thread.saveNotice = card.notice;
        card.notice = '';
      } else thread.saveNotice = '';
      applyReservation(previous, result.reservation);
      return;
    }
    if (result && (result.status === 401 || result.code === 'LOGIN_REQUIRED')) {
      updateAuth('expired', false);
      return;
    }
    card.error = result?.message || (result?.status === 404 ? '예약을 찾지 못했습니다.'
      : '예약을 변경하지 못했습니다. 잠시 뒤 다시 시도하세요.');
    if (context.thread === previous.thread) render(true);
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

  // 대시보드나 다른 상담사가 처리한 예약도 목록에 반영한다.
  // 날짜·취소 사유 입력 중이거나 다른 화면으로 넘어갔으면 현재 화면을 유지한다.
  function canSyncList(thread) {
    return ['list', 'detail'].includes(thread?.view) && !document.hidden && !state.hiddenByDialog &&
      !Object.values(thread.cardUi).some(card => card.busy || card.confirmOpen);
  }

  function syncList() {
    if (!state.open || auth !== 'in' || activeLookup || !canSyncList(context.thread)) return;
    lookup(context.assetId, context.threadId, true);
  }

  document.addEventListener('visibilitychange', syncList);
  window.addEventListener('focus', syncList);
  const syncTimer = setInterval(syncList, 60000);
  syncTimer?.unref?.();

  function currentNickname() {
    const { assetId, threadId, channel } = context;
    const channels = channel === 'all' ? ['instagram_direct', 'wec'] : [channel];
    const matches = channels.map(c => ({
      channel: c, nickname: sel.threadCustomerName?.(assetId, threadId, c, channel === 'all')
    })).filter(m => m.nickname);
    return matches.length === 1 ? matches[0] : {};
  }

  async function lookup(assetId, threadId, silent = false) {
    refreshContext();
    if (!canLookup(assetId, threadId) || activeLookup) return;
    invalidateLookup();
    const thread = context.thread;
    const number = requestNumber;
    activeLookup = { thread };
    if (!silent) {
      thread.list.status = 'loading';
      render(false);
    }

    const identity = currentNickname();
    const result = await util.send('RESV_LIST', { assetId, threadId, ...identity });
    refreshContext();
    if (number !== requestNumber || context.thread !== thread || !canLookup(assetId, threadId)) return;
    activeLookup = null;
    if (silent && !canSyncList(thread)) return;
    if (result && result.ok && Array.isArray(result.reservations)) {
      thread.nextNicknameCheck = Date.now() + 1500;
      if (silent && thread.list.status === 'ok' && thread.list.matchWarning === result.matchWarning &&
          thread.list.nickname === identity.nickname && thread.list.channel === identity.channel && thread.list.items.length === result.reservations.length &&
          result.reservations.every((item, index) => {
            const old = thread.list.items[index];
            return old.id === item.id && old.updatedAt === item.updatedAt && old.status === item.status;
          })) {
        thread.list.fetchedAt = Date.now();
        return;
      }
      const before = thread.view === 'detail' && thread.list.items.find(r => r.id === thread.detailId);
      if (before && views.ongoing(before) && result.reservations.some(r => r.id === before.id && !views.ongoing(r))) {
        thread.view = 'list';
        thread.detailId = null;
      }
      thread.list = { status: 'ok', items: result.reservations, fetchedAt: Date.now(), ...identity, matchWarning: result.matchWarning };
      for (const item of result.reservations) {
        const card = thread.cardUi[item.id];
        if (card?.confirmOpen && !card.busy && card.snapshot !== item.updatedAt) {
          clearCardEdit(card);
          card.error = '예약이 변경됐습니다. 내용을 확인한 뒤 다시 선택하세요.';
        }
      }
      if (thread.view === 'detail' || thread.view === 'itemsEdit') {
        const selected = thread.list.items.find(item => item.id === thread.detailId);
        if (!selected) {
          closeItemsEdit(thread);
          thread.view = 'list';
          thread.detailId = null;
        } else if (thread.itemsEdit && selected.status === 'cancelled') {
          closeItemsEdit(thread);
        }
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
    if (thread.cardUi[reservation.id]) thread.cardUi[reservation.id].history = null;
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
    } else {
      for (const thread of Object.values(state.threads)) {
        if (thread.form?.reading) {
          thread.form.reading = null;
          thread.form.busy = false;
        }
        if (thread.form?.saving) {
          thread.form.saving = null;
          thread.form.busy = false;
        }
        if (thread.form?.priceEditor) thread.form.priceEditor.matching = thread.form.priceEditor.loading = null;
        if (thread.itemsEdit) {
          thread.itemsEdit.saving = null;
          thread.itemsEdit.busy = false;
          thread.itemsEdit.priceEditor.matching = thread.itemsEdit.priceEditor.loading = null;
        }
      }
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
      canDelete = result?.role === 'admin';
      updateAuth(next, false);
      if (context.thread?.view === 'detail') render(true);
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
    sel.trackThread?.(assetId, threadId);
    const changed = context.assetId !== assetId || context.threadId !== threadId || context.available !== available;
    const displayChanged = changed || context.blocked !== blocked || state.hiddenByDialog !== dialog;
    const thread = changed ? root.getThread(state, assetId, threadId) : context.thread;
    if (changed) {
      navigation++;
      invalidateLookup();
    }
    state.hiddenByDialog = dialog;
    context = { channel, assetId, threadId, thread, auth, available, blocked, session, navigation };
    // 대화 URL보다 목록 이름이 늦게 나타나도 최초 조회를 보완한다.
    if (!changed && !activeLookup && canLookup(assetId, threadId) && canSyncList(thread) &&
        thread.list.status === 'ok' && Date.now() >= (thread.nextNicknameCheck || 0)) {
      thread.nextNicknameCheck = Date.now() + 3000;
      const identity = currentNickname();
      if (identity.nickname && (identity.nickname !== thread.list.nickname || identity.channel !== thread.list.channel)) {
        lookup(assetId, threadId, true);
      }
    }
    // Meta가 목록을 늦게 그리는 경우 입력창만 갱신해 작성 중인 다른 칸의 포커스를 지킨다.
    if (!changed && !dialog && state.open && auth === 'in' && thread && ui) {
      const draft = thread.view === 'paste' ? thread.paste : thread.view === 'form' ? thread.form : null;
      if (draft && !draft.busy && !draft.nicknameEdited && !draft.threadCustomerName && !draft.guestOnly &&
          !draft.existing && Date.now() >= (draft.nextNameCheck || 0)) {
        draft.nextNameCheck = Date.now() + 1200;
        const input = ui.body.querySelector?.('[name="threadCustomerName"]');
        if (input && !input.value && !input.matches?.(':focus')) {
          fillNickname(draft);
          if (draft.threadCustomerName) input.value = draft.threadCustomerName;
        }
      }
    }
    if ((changed || reopened === true) && canLookup(assetId, threadId)) lookup(assetId, threadId);
    else if (displayChanged) render(false);
    return context;
  }

  function currentContext() { return refreshContext(); }
  function toggle() { setOpen(!state.open); }

  util.onMessage('RESV_AUTH_CHANGED', function (message) {
    if (message && ['in', 'out', 'expired'].includes(message.auth)) {
      canDelete = false;
      updateAuth(message.auth, message.identityChanged === true);
      if (message.auth === 'in') {
        authStarted = false;
        loadAuth();
      }
    }
  });

  root.sidebar = {
    refreshContext, currentContext, toggle, setOpen, toolbarState, lookup, applyReservation,
    isCurrentSession, startRead, registerBubble, render: function () { render(true); }
  };
})(self.MBX = self.MBX || {});
