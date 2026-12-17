(function (root) {
  const statuses = {
    reviewing: '검토중',
    confirmed: '확정',
    visited: '방문완료',
    cancelled: '취소'
  };
  const css = [
    '.mbx-resv-caption{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;color:#65676b;font-size:12px}',
    '.mbx-resv-caption b{color:#1c1e21}',
    '.mbx-resv-card{border:1px solid #e4e6eb;border-radius:10px;margin-bottom:8px}',
    '.mbx-resv-body .mbx-resv-card-open{display:flex;flex-direction:column;gap:3px;width:100%;margin:0;',
    'border:0;border-radius:10px 10px 0 0;text-align:left;padding:10px 12px 8px;font-weight:400}',
    '.mbx-resv-card-open:hover{background:#fafbfc}',
    '.mbx-resv-card-name{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px;overflow-wrap:anywhere}',
    '.mbx-resv-card-more{white-space:nowrap}',
    '.mbx-resv-card-more,.mbx-resv-card-meta{font-size:12px;color:#65676b}',
    '.mbx-resv-card-when{font-size:13px;font-variant-numeric:tabular-nums}',
    '.mbx-resv-statuses{display:flex;gap:4px;padding:0 10px 10px}',
    '.mbx-resv-statuses button{flex:1 1 auto;height:30px;margin:0;padding:0 5px;white-space:nowrap;display:inline-flex;',
    'align-items:center;justify-content:center;gap:5px;border-radius:8px;color:#65676b}',
    '.mbx-resv-statuses button:hover{background:#f0f2f5}',
    '.mbx-resv-statuses [aria-pressed="true"]{border-color:transparent;color:#1c1e21;background:#f0f2f5}',
    '.mbx-resv-statuses [aria-pressed="true"]::before{content:"";background:#8a8d91;width:7px;height:7px;border-radius:50%}',
    '.mbx-resv-statuses .reviewing[aria-pressed="true"]{background:#fff3da}',
    '.mbx-resv-statuses .reviewing[aria-pressed="true"]::before{background:#e08a00}',
    '.mbx-resv-statuses .confirmed[aria-pressed="true"]{background:#e7f3ff}',
    '.mbx-resv-statuses .confirmed[aria-pressed="true"]::before{background:#1877f2}',
    '.mbx-resv-statuses .visited[aria-pressed="true"]{background:#e7f6ec}',
    '.mbx-resv-statuses .visited[aria-pressed="true"]::before{background:#23834a}',
    '.mbx-resv-card button:disabled{cursor:default}',
    '.mbx-resv-card[aria-busy="true"] button:disabled{opacity:.65}',
    '.mbx-resv-card-note{border-top:1px solid #e4e6eb;padding:9px 12px 10px;font-size:12px;color:#65676b}',
    '.mbx-resv-card-note label{display:block;font-weight:600;color:#1c1e21}',
    '.mbx-resv-card-note input{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:6px 8px;',
    'font:inherit;border:1px solid #ccd0d5;border-radius:6px}',
    '.mbx-resv-card-edit-actions{display:flex;gap:6px;justify-content:flex-end}',
    '.mbx-resv-card-note .mbx-resv-card-link{margin:0 0 0 4px;padding:0;background:transparent;color:#1877f2;border:0}',
    '.mbx-resv-card-link:hover{text-decoration:underline}',
    '.mbx-resv-card-auto{display:inline-block;margin-right:4px;padding:0 7px;font-size:11px;font-weight:700;',
    'background:#e7f6ec;color:#23834a;border-radius:999px}',
    '.mbx-resv-card-alert{margin-top:4px;color:#b3261e}',
    '.mbx-resv-list-error{margin-bottom:8px}',
    '.mbx-resv-empty.mbx-resv-list-empty{border:1px dashed #ccd0d5;border-radius:10px;text-align:left;padding:16px 14px}'
  ].join('');

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function button(className, text, action, disabled = false) {
    const el = element('button', className, text);
    el.type = 'button';
    el.disabled = disabled;
    el.addEventListener('click', action);
    return el;
  }

  function shortDate(date) {
    return date ? Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10)) : '';
  }

  function instantLabel(instant) {
    return instant ? root.kstMdHm(Date.parse(instant)) : '';
  }

  function preferredLabel(preferred) {
    return preferred ? instantLabel(preferred.at) || shortDate(preferred.date) : '';
  }

  function amountLabel(amount) {
    return amount == null ? '금액 미입력' : amount.toLocaleString('ko-KR') + '원';
  }

  function whenLabel(reservation) {
    const confirmed = instantLabel(reservation.confirmedAt);
    const preferred = preferredLabel(reservation.preferred?.[0]);
    const hope = preferred ? preferred + ' 희망' : '일시 없음';
    switch (reservation.status) {
      case 'confirmed': return confirmed + ' 확정';
      case 'visited': {
        const date = reservation.visitDate;
        const visit = date && date === root.kstDateOf(Date.parse(reservation.confirmedAt))
          ? confirmed : shortDate(date);
        return visit ? visit + ' 방문' : hope;
      }
      case 'cancelled': return (confirmed || preferred || '일시 없음') + ' 취소됨';
      default: return confirmed ? confirmed + ' 예정' : hope;
    }
  }

  function renderNote(card, reservation, ui, actions) {
    if (!ui.confirmOpen && !ui.error && !ui.notice &&
        reservation.status !== 'confirmed' && !reservation.autoVisited) return;
    const id = reservation.id;
    const note = element('div', 'mbx-resv-card-note');
    if (ui.confirmOpen) {
      const label = element('label', '', '확정 일시' + (ui.inputHint ? ' (' + ui.inputHint + ')' : ''));
      const input = element('input');
      input.type = 'datetime-local';
      input.value = ui.confirmedAtInput || '';
      input.disabled = !!ui.busy;
      input.addEventListener('input', function () { actions.inputDate(id, input.value); });
      label.appendChild(input);
      note.appendChild(label);
      const footer = element('div', 'mbx-resv-card-edit-actions');
      footer.appendChild(button('', '닫기', function () { actions.closeDate(id); }, !!ui.busy));
      footer.appendChild(button('mbx-resv-primary', ui.confirmOpen === 'change' ? '일시 변경' : '확정',
        function () { actions.submitDate(id); }, !!ui.busy));
      note.appendChild(footer);
    } else if (reservation.status === 'confirmed') {
      note.appendChild(element('span', '', '방문일이 지나면 자동 방문완료 처리 대상이 됩니다.'));
      note.appendChild(button('mbx-resv-card-link', '일시 변경', function () { actions.editDate(id); }, !!ui.busy));
    } else if (reservation.status === 'visited' && reservation.autoVisited) {
      const date = shortDate(reservation.visitDate);
      note.appendChild(element('span', 'mbx-resv-card-auto', '자동'));
      note.appendChild(element('span', '', (date ? '방문일(' + date + ')' : '방문일') +
        '이 지나 방문완료로 자동 변경됐습니다. 오지 않았다면 취소(노쇼)로 바꾸세요.'));
    }
    if (ui.error) {
      const error = element('div', 'mbx-resv-card-alert', ui.error);
      error.setAttribute('role', 'alert');
      note.appendChild(error);
    }
    if (ui.notice) {
      const notice = element('div', '', ui.notice);
      notice.setAttribute('role', 'status');
      note.appendChild(notice);
    }
    card.appendChild(note);
  }

  function renderCard(reservation, ui, actions) {
    const id = reservation.id;
    const name = reservation.name || '';
    const card = element('article', 'mbx-resv-card');
    card.setAttribute('aria-busy', String(!!ui.busy));
    const open = button('mbx-resv-card-open', undefined, function () { actions.openCard(id); }, !!ui.busy);
    open.setAttribute('aria-label', name + ' 예약 카드 열기');
    const heading = element('span', 'mbx-resv-card-name');
    heading.appendChild(element('b', '', name));
    heading.appendChild(element('span', 'mbx-resv-card-more', '시술·금액 ›'));
    open.appendChild(heading);
    open.appendChild(element('span', 'mbx-resv-card-when', whenLabel(reservation) + ' · ' + amountLabel(reservation.amount)));
    const registered = shortDate(reservation.registeredDate);
    open.appendChild(element('span', 'mbx-resv-card-meta', [
      reservation.nationality, reservation.interpreterRequired === 'yes' ? '통역 필요' : '',
      registered ? '등록 ' + registered : ''
    ].filter(Boolean).join(' · ')));
    card.appendChild(open);

    const group = element('div', 'mbx-resv-statuses');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', name + ' 예약 상태');
    for (const [status, label] of Object.entries(statuses)) {
      const active = reservation.status === status;
      const control = button('mbx-resv-status ' + status, label, function () { actions.changeStatus(id, status); },
        !!ui.busy || active);
      control.setAttribute('aria-pressed', String(active));
      group.appendChild(control);
    }
    card.appendChild(group);
    renderNote(card, reservation, ui, actions);
    return card;
  }

  function renderList(container, context, actions) {
    const thread = context.thread;
    const list = thread && thread.list;
    if (!thread || context.auth === null) {
      const text = thread ? '로그인 상태를 확인하는 중입니다…' : '대화를 선택하면 예약이 보입니다';
      container.appendChild(element('div', 'mbx-resv-empty', text));
      return;
    }
    if (context.auth !== 'in') {
      const notice = element('div', 'mbx-resv-empty mbx-resv-list-empty');
      notice.appendChild(element('b', '', '로그인이 필요합니다'));
      const prefix = context.auth === 'expired' ? '로그인이 만료됐습니다. ' : '';
      notice.appendChild(element('div', '', prefix + '예약을 보거나 등록하려면 설정에서 회사 Google 계정으로 로그인하세요. Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다.'));
      notice.appendChild(button('mbx-resv-primary', '설정 열기', actions.openOptions));
      container.appendChild(notice);
      return;
    }
    if (list.status === 'error') {
      const notice = element('div', 'mbx-resv-error mbx-resv-list-error');
      notice.appendChild(element('b', '', '예약을 불러오지 못했습니다.'));
      notice.appendChild(element('div', '', 'Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다.'));
      notice.appendChild(button('', '다시 시도', actions.retry));
      container.appendChild(notice);
    }
    if (list.fetchedAt === null) {
      if (list.status === 'loading') {
        container.appendChild(element('div', 'mbx-resv-empty', '예약을 불러오는 중입니다…'));
      }
      if (actions.openPaste) root.sidebarForm.renderPasteAction(container, actions.openPaste);
      return;
    }

    const caption = element('div', 'mbx-resv-caption');
    const count = element('span', '', '이 대화의 예약 ');
    count.appendChild(element('b', '', list.items.length + '건'));
    caption.appendChild(count);
    const channel = { instagram_direct: '인스타그램', wec: '왓츠앱' }[context.channel];
    caption.appendChild(element('span', '', channel ? '지금 열린 대화 · ' + channel : '지금 열린 대화'));
    container.appendChild(caption);
    for (const reservation of list.items) {
      container.appendChild(renderCard(reservation, thread.cardUi[reservation.id] || {}, actions));
    }
    if (!list.items.length) {
      const empty = element('div', 'mbx-resv-empty mbx-resv-list-empty');
      empty.appendChild(element('b', '', '등록된 예약이 없습니다'));
      container.appendChild(empty);
    }
    if (actions.openPaste) root.sidebarForm.renderPasteAction(container, actions.openPaste);
  }

  root.sidebarViews = { css, renderList, amountLabel, instantLabel, preferredLabel, shortDate, statuses };
})(self.MBX = self.MBX || {});
