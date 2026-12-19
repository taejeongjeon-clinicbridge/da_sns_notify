(function (root) {
  const statuses = {
    reviewing: '검토중',
    confirmed: '예약 확정',
    visited: '방문완료',
    cancelled: '취소'
  };
  const reasons = { customer_request: '고객 요청', schedule_unavailable: '일정 조율 불가', other: '기타', no_show: '노쇼' };
  const statusLabel = r => r.status === 'reviewing' && r.amount != null ? '정산 완료' : statuses[r.status];
  const wall = instant => root.msToKstWall(Date.parse(instant)).replace('T', ' ');
  const channels = { instagram_direct: '인스타그램', wec: '왓츠앱' };
  const cardCss = `
    .mbx-resv-panel{color:#20232c;letter-spacing:-.014em;font-variant-numeric:tabular-nums}
    .mbx-resv-head .mbx-resv-heading{min-width:0;margin-right:auto;flex:1}
    .mbx-resv-heading b{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
    .mbx-resv-panel[data-view=list] .mbx-resv-head{padding:10px 10px 10px 14px}
    .mbx-resv-stats{margin-top:2px;color:#667085;font-size:12px}
    .mbx-resv-stats strong{color:#275bde}
    .mbx-resv-head .mbx-resv-stats button{padding:0;font:inherit;color:inherit}
    .mbx-resv-stats [aria-expanded=true]{text-decoration:underline}
    .mbx-resv-panel[data-view=list] .mbx-resv-body{display:flex;flex-direction:column;padding:10px 12px;background:#f0f2f5}
    .mbx-resv-panel[data-view=list] .mbx-resv-body>*{flex:none}
    .mbx-resv-panel button:focus-visible{outline:2px solid #2764d7;outline-offset:1px}
    .mbx-resv-panel button:enabled:hover{filter:brightness(.96)}
    .mbx-resv-links{overflow-wrap:anywhere}
    .mbx-resv-links select,.mbx-resv-links input{box-sizing:border-box;width:100%;margin-top:8px;padding:9px;border:1px solid #dfe5ee;border-radius:8px;font:inherit}
    .mbx-resv-match{padding:12px 0;border-bottom:1px solid #dfe5ee}
    .mbx-resv-body .mbx-resv-link-web{background:transparent;color:#2359a5;border:0;align-self:center;margin:0 0 8px}
    .mbx-resv-body .mbx-resv-new{width:100%;color:#00795d;background:#ecfdf5;border:1px solid #86efc4;border-radius:12px;min-height:41px;margin:0 0 10px;font-size:13px}
    .mbx-resv-past{margin-bottom:10px}
    .mbx-resv-past button{display:block;width:100%;text-align:left;overflow-wrap:anywhere}
    .mbx-resv-card{background:white;padding:15px 14px;border-radius:14px;margin-bottom:10px;box-shadow:0 2px 5px #1621340a;overflow-wrap:anywhere}
    .mbx-resv-tags,.mbx-resv-statuses,.mbx-resv-more,.mbx-resv-message{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .mbx-resv-tags span,.mbx-resv-body .mbx-resv-mini{border:0;border-radius:12px;padding:2px 7px;background:#f0f2f5;color:#494e5a;font:600 12px/18px system-ui,sans-serif;margin:0}
    .mbx-resv-tags .booked{background:#d1fae5;color:#065f46}
    .mbx-resv-tags .day{background:#fff1f2;color:#c11220}
    .mbx-resv-tags .review{background:#fff3d9;color:#975808}
    .mbx-resv-tags .paid{background:#edf3ff;color:#1c54be}
    .mbx-resv-body .mbx-resv-card-open{display:block;border:0;text-align:left;padding:0;font-size:16px;font-weight:750;margin:9px 0 4px}
    .mbx-resv-customer,.mbx-resv-message{font-weight:550;font-size:12px;color:#484e5b}
    .mbx-resv-customer button{margin-left:6px}
    .mbx-resv-facts{display:grid;grid-template-columns:67px minmax(0,1fr);gap:7px;margin:13px 0 10px;padding-bottom:15px;border-bottom:1px solid #dfe5ee}
    .mbx-resv-facts dt{color:#667085}
    .mbx-resv-facts dd{margin:0;font-weight:650}
    .mbx-resv-message button{border-radius:6px}
    .mbx-resv-message button:first-child{margin-left:auto}
    .mbx-resv-preview,.mbx-resv-request{padding:10px;background:#f0f5ff;border-radius:9px;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
    .mbx-resv-statuses,.mbx-resv-more{margin-top:10px}
    .mbx-resv-statuses button,.mbx-resv-more button{margin:0;min-height:32px}
    .mbx-resv-statuses button{flex:1 1 auto;background:#f0f2f5;border:0;border-radius:10px;min-height:38px;color:#484e5b;font-size:13px;padding:5px}
    .mbx-resv-statuses .mbx-resv-options{flex:0 0 42px;border:1px solid #dfe5ee;background:white;font-size:18px}
    .mbx-resv-panel .mbx-resv-primary{background:#047857;color:white;border-color:#047857}
    .mbx-resv-body button:disabled{opacity:.55;cursor:default}
    .mbx-resv-body .mbx-resv-dashboard{align-self:flex-end;margin-top:auto;color:#047857;border:0;background:transparent;padding:14px 2px}
    .mbx-resv-card-note{margin-top:8px;color:#667085;font-size:12px}
    .mbx-resv-body summary{cursor:pointer;font-weight:600}
    .mbx-resv-form-banner,.mbx-resv-form-hint{overflow-wrap:anywhere}
  `;
  const css = cardCss + [
    '.mbx-resv-card-note label{display:block;font-weight:600;color:#1c1e21}',
    '.mbx-resv-card-note input,.mbx-resv-card-note select{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:6px 8px;',
    'font:inherit;border:1px solid #ccd0d5;border-radius:6px}',
    '.mbx-resv-card-edit-actions{display:flex;gap:6px;justify-content:flex-end}',
    '.mbx-resv-card-note .mbx-resv-card-link{margin:0 0 0 4px;padding:0;background:transparent;color:#1877f2;border:0}',
    '.mbx-resv-card-link:hover{text-decoration:underline}',
    '.mbx-resv-card-auto{display:inline-block;margin-right:4px;padding:0 7px;font-size:11px;font-weight:700;',
    'background:#e7f6ec;color:#23834a;border-radius:999px}',
    '.mbx-resv-card-alert{margin-top:4px;color:#b3261e}',
    '.mbx-resv-list-error{margin-bottom:8px}',
    '.mbx-resv-empty.mbx-resv-list-empty{border:1px dashed #ccd0d5;border-radius:10px;text-align:left;padding:16px 14px}',
    '.mbx-resv-detail-summary{display:grid;grid-template-columns:auto minmax(0,1fr);gap:5px 12px;',
    'margin:0 0 8px;padding:10px;border-radius:8px;background:#f0f2f5;overflow-wrap:anywhere}',
    '.mbx-resv-detail-summary dt,.mbx-resv-web-hint{color:#65676b;font-size:12px}',
    '.mbx-resv-detail-summary dd{margin:0}',
    '.mbx-resv-detail-items{margin-top:12px;padding-top:9px;border-top:1px solid #e4e6eb}',
    '.mbx-resv-detail-items h3{margin:0 0 4px;font-size:13px}',
    '.mbx-resv-detail-line{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;',
    'padding:5px 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}',
    '.mbx-resv-detail-event{margin-left:4px;padding:1px 5px;border-radius:999px;background:#fff3da}',
    '.mbx-resv-detail-controls{margin-bottom:10px}',
    '.mbx-resv-detail-controls .mbx-resv-statuses{padding:0}',
    '.mbx-resv-detail-actions{display:flex;flex-wrap:wrap;gap:6px}',
    '.mbx-resv-web-all{margin-top:12px}'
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
      case 'confirmed': return confirmed + ' 예약 확정';
      case 'visited': {
        const date = reservation.visitDate;
        const visit = date && date === root.kstDateOf(Date.parse(reservation.confirmedAt))
          ? confirmed : shortDate(date);
        return visit ? visit + ' 방문' : hope;
      }
      case 'cancelled': return (confirmed || preferred || '일시 없음') + ' 취소됨';
      default: return confirmed ? confirmed + ' ' + statusLabel(reservation) : hope;
    }
  }

  function renderNote(card, reservation, ui, actions) {
    if (!ui.confirmOpen && !ui.error && !ui.notice &&
        reservation.status !== 'confirmed' && !reservation.autoVisited) return;
    const id = reservation.id;
    const note = element('div', 'mbx-resv-card-note');
    if (ui.confirmOpen) {
      const mode = ui.confirmOpen;
      const labels = { confirm: '예약 확정', change: '일정 변경',
        visited: '방문완료', cancelled: '예약 취소', delete: '예약 삭제' };
      if (mode === 'confirm' || mode === 'change') {
        if (mode === 'confirm') note.appendChild(element('div', '', '정산 금액 ' + amountLabel(reservation.amount) + '으로 예약을 확정할까요?'));
        const label = element('label', '', '예약 일시 (한국 시간)');
        const date = element('input');
        const time = element('input');
        date.type = 'date';
        time.type = 'time';
        date.setAttribute('aria-label', '예약 날짜');
        time.setAttribute('aria-label', '예약 시각');
        const update = () => actions.inputDate(id, date.value + 'T' + time.value);
        const set = value => {
          const [day, hm] = value.split('T');
          date.value = day || '';
          time.value = hm || '';
        };
        set(ui.confirmedAtInput || '');
        for (const [i, pref] of (reservation.preferred || []).entries()) {
          if (!pref.date && !pref.at) continue;
          const value = root.msToKstWall(Date.parse(pref.at)) || pref.date;
          note.appendChild(button('', (i + 1) + '순위 ' + value.replace('T', ' '), () => {
            set(value);
            update();
          }, !!ui.busy));
        }
        for (const input of [date, time]) {
          input.disabled = !!ui.busy;
          input.addEventListener('input', update);
          label.appendChild(input);
        }
        note.appendChild(label);
      } else if (mode === 'cancelled') {
        const label = element('label', '', '취소 사유');
        const select = element('select');
        for (const [key, text] of Object.entries({ '': '선택 사항', ...reasons })) {
          const option = element('option', '', text);
          option.value = key;
          select.appendChild(option);
        }
        select.value = ui.reason || '';
        select.disabled = !!ui.busy;
        select.addEventListener('change', () => actions.reason(id, select.value));
        label.appendChild(select);
        note.appendChild(label);
      } else {
        const prompt = mode === 'delete' ? '예약과 정산 내역을 삭제할까요? 삭제하면 복구할 수 없습니다.'
          : wall(reservation.confirmedAt) + ' (한국 시간) · 이 예약 일시로 방문완료 처리할까요?';
        note.appendChild(element('div', '', prompt));
      }
      const footer = element('div', 'mbx-resv-card-edit-actions');
      footer.appendChild(button('', '닫기', () => actions.closeDate(id), !!ui.busy));
      footer.appendChild(button('mbx-resv-primary', labels[mode], () => actions.submitDate(id), !!ui.busy));
      note.appendChild(footer);
    } else if (reservation.status === 'confirmed') {
      note.appendChild(element('span', '', '방문일이 지나면 자동 방문완료 처리 대상이 됩니다.'));

    } else if (reservation.status === 'visited' && reservation.autoVisited) {
      const date = shortDate(reservation.visitDate);
      note.appendChild(element('span', 'mbx-resv-card-auto', '자동'));
      note.appendChild(element('span', '', (date ? '방문일(' + date + ')' : '방문일') +
        '이 지나 방문완료로 자동 변경됐습니다. 오지 않았다면 예약 취소에서 노쇼를 선택하세요.'));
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

  function ongoing(r) {
    return r.status !== 'visited' && r.status !== 'cancelled';
  }

  function renderCard(r, ui, actions) {
    const card = element('article', 'mbx-resv-card');
    card.setAttribute('aria-busy', String(!!ui.busy));
    const tags = element('div', 'mbx-resv-tags');
    const confirmed = r.status === 'confirmed';
    tags.appendChild(element('span', confirmed ? 'booked' : r.amount == null ? 'review' : 'paid',
      confirmed ? '● 확정' : statusLabel(r)));
    if (r.source === 'web') tags.appendChild(element('span', '', r.nicknameMatched ? '닉네임 연결' : '웹 연결'));
    if (hasGuest(r)) tags.appendChild(element('span', '', '동반 있음'));
    const at = confirmed ? wall(r.confirmedAt) : '';
    if (at) {
      const days = (Date.parse(at.slice(0, 10)) - Date.parse(root.kstDateOf(Date.now()))) / 86400000;
      tags.appendChild(element('span', 'day', days === 0 ? 'D-Day' : 'D' + (days > 0 ? '-' : '+') + Math.abs(days)));
    }
    card.appendChild(tags);
    const pref = r.preferred?.find(p => p.at || p.date || p.raw);
    const date = at || wall(pref?.at) || [pref?.date, pref?.time].filter(Boolean).join(' ');
    const label = date ? date.slice(0, 10) + ' (' + '일월화수목금토'[new Date(date.slice(0, 10)).getUTCDay()] +
      ')' + date.slice(10) : pref?.raw || '일시 미정';
    const open = button('mbx-resv-card-open', label + (confirmed || !date ? '' : ' 희망'),
      () => actions.openCard(r.id), !!ui.busy);
    open.setAttribute('aria-label', (r.nameKo || r.name || '') + ' 예약 카드 열기');
    open.title = '예약 상세';
    card.appendChild(open);
    const name = [r.nameKo, r.nameKo && r.name ? '(' + r.name + ')' : r.name].filter(Boolean).join(' ');
    const customer = element('div', 'mbx-resv-customer', name);
    customer.appendChild(copyButton(() => name));
    card.appendChild(customer);
    const fields = element('dl', 'mbx-resv-facts');
    for (const [key, value] of [['시술', r.concernsKo || r.concerns], ['희망예산', r.budget],
      ['매출 정산', r.amount == null ? '미정산' : amountLabel(r.amount)]]) {
      fields.appendChild(element('dt', '', key));
      fields.appendChild(element('dd', '', value || '미입력'));
    }
    card.appendChild(fields);
    const message = element('div', 'mbx-resv-message', '클리닉 전달 메시지');
    const preview = element('pre', 'mbx-resv-preview');
    preview.hidden = true;
    const text = () => root.sidebarForm.clinicText(r, at);
    const show = button('mbx-resv-mini', '보기', () => {
      preview.hidden = !preview.hidden;
      preview.textContent = preview.hidden ? '' : text();
      show.textContent = preview.hidden ? '보기' : '접기';
      show.setAttribute('aria-expanded', String(!preview.hidden));
    });
    show.setAttribute('aria-expanded', 'false');
    message.appendChild(show);
    message.appendChild(copyButton(text));
    card.appendChild(message);
    card.appendChild(preview);
    renderActions(card, r, ui, actions, false);
    return card;
  }

  function copyButton(value) {
    const copy = button('mbx-resv-mini', '복사', async () => {
      try {
        await navigator.clipboard.writeText(value());
        copy.textContent = '복사 완료';
      } catch { copy.textContent = '직접 복사'; }
      setTimeout(() => { copy.textContent = '복사'; }, 2000);
    });
    return copy;
  }

  function hasGuest(r) {
    return !!r.companion?.trim() && !/^(없음|없다|무|0명?|none|no|n\/a|-)$/i.test(r.companion.trim());
  }

  function renderActions(card, r, ui, actions, detail) {
    const group = element('div', 'mbx-resv-statuses');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', r.name + ' 예약 관리');
    const active = ongoing(r);
    const more = element('div', 'mbx-resv-more');
    function add(label, fn, primary = false, secondary = false) {
      const target = secondary && !detail ? more : group;
      target.appendChild(button(primary ? 'mbx-resv-primary' : '', label, fn, !!ui.busy));
    }
    if (!ui.confirmOpen) {
      add('수정', () => actions.edit(false, r.id));
      if (r.status !== 'cancelled') add('정산', () => actions.editItems(r.id), r.amount == null);
      if (r.status === 'reviewing' && r.amount != null) add('예약 확정', () => actions.editDate(r.id), true);
      if (r.status === 'confirmed' && r.confirmedAt) {
        add('방문완료', () => actions.changeStatus(r.id, 'visited'), true, true);
        if (r.amount != null) add('일정 변경', () => actions.editDate(r.id), false, true);
      }
      if (active) add(hasGuest(r) ? '동반 수정' : '동반 추가', () => actions.edit(true, r.id), false, true);
      if (!detail) add('상세보기', () => actions.openCard(r.id), false, true);
      if (active || r.autoVisited) add('예약 취소', () => actions.changeStatus(r.id, 'cancelled'), false, true);
      if (actions.canDelete) add('삭제', () => actions.changeStatus(r.id, 'delete'), false, true);
      if (!detail) {
        more.hidden = true;
        const toggle = button('mbx-resv-options', '⋯', () => {
          more.hidden = !more.hidden;
          toggle.setAttribute('aria-expanded', String(!more.hidden));
        }, !!ui.busy);
        toggle.setAttribute('aria-label', '예약 관리');
        toggle.setAttribute('aria-expanded', 'false');
        group.appendChild(toggle);
      }
      card.appendChild(group);
      if (!detail) card.appendChild(more);
      if (active && r.amount == null) card.appendChild(element('div', 'mbx-resv-card-note', '정산 후 예약을 확정할 수 있습니다.'));
    }
    renderNote(card, r, ui, actions);
  }

  function renderSummary(container, items, actions) {
    const visits = items.filter(r => r.status === 'visited');
    const cancelled = items.filter(r => r.status === 'cancelled');
    const stats = element('div', 'mbx-resv-stats');
    stats.setAttribute('aria-live', 'polite');
    stats.appendChild(element('strong', '', visits.length || items.some(r => r.visitKind === '재진') ? '재진' : '초진'));
    const history = element('div', 'mbx-resv-past');
    history.hidden = true;
    for (const [label, rows] of [['방문', visits], ['취소', cancelled]]) {
      stats.appendChild(element('span', '', ' · '));
      const toggle = button('', label + ' ' + rows.length, () => {
        const opened = history.getAttribute('data-group') === label && !history.hidden;
        history.textContent = '';
        history.hidden = opened;
        history.setAttribute('data-group', label);
        for (const control of stats.querySelectorAll('button')) {
          control.setAttribute('aria-expanded', String(control === toggle && !opened));
        }
        if (opened) return;
        for (const r of rows) {
          const line = button('', [r.nameKo || r.name, whenLabel(r), reasons[r.cancelReason]].filter(Boolean).join(' · '),
            () => actions.openCard(r.id));
          history.appendChild(line);
        }
      }, !rows.length);
      toggle.setAttribute('aria-expanded', 'false');
      stats.appendChild(toggle);
    }
    const lost = element('span', '', ' · 이탈 —');
    lost.title = '이탈 집계 정보가 없습니다';
    stats.appendChild(lost);
    (actions.header || container).appendChild(stats);
    container.appendChild(history);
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
      notice.appendChild(element('div', '', prefix + '예약을 보거나 등록하려면 설정에서 웹과 같은 비밀번호로 로그인하세요. Slack 알림, 번역, 빠른 메시지는 그대로 동작합니다.'));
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
      renderDashboard(container, actions);
      return;
    }

    renderSummary(container, list.items, actions);
    if (list.matchWarning) container.appendChild(element('div', 'mbx-resv-form-banner warn', list.matchWarning));
    const current = list.items.filter(ongoing);
    if (actions.openPaste) root.sidebarForm.renderPasteAction(container, actions.openPaste);
    if (actions.openLinks) container.appendChild(button('mbx-resv-link-web', '웹 예약 연결', actions.openLinks));
    for (const r of current) container.appendChild(renderCard(r, thread.cardUi[r.id] || {}, actions));
    if (!current.length) {
      container.appendChild(element('div', 'mbx-resv-empty', list.items.length ?
        '진행 중인 예약이 없습니다.' : '등록된 예약이 없습니다.'));
    }
    renderDashboard(container, actions);
  }

  function renderDashboard(container, actions) {
    if (actions.openWebAll) container.appendChild(button('mbx-resv-dashboard', '대시보드에서 열기 ↗', actions.openWebAll));
  }

  const auditFields = {
    name: '영문 이름', nameKo: '한글 이름', visitKind: '초진 / 재진', budget: '희망 예산', companion: '동행자',
    treatmentHistory: '성형·시술 이력', concernsKo: '피부 고민·희망 시술 (한글)', concerns: '피부 고민·관심 시술',
    nationality: '국적', birthDate: '생년월일', phone: '전화번호', gender: '성별', consultRequired: '상담 필요',
    interpreterRequired: '통역 필요', referral: '유입 경로', preferred1: '희망 일시', preferred2: '희망 2순위',
    preferred3: '희망 3순위', channel: '채널', threadCustomerName: '메신저 닉네임', status: '상태',
    registeredAt: '등록일시', confirmedAt: '예약 일시', visitDate: '방문일', cancelReason: '취소 사유',
    memo: '메모', amount: '금액', itemCount: '시술 줄 수'
  };
  const answers = { yes: '예', no: '아니오', unknown: '모름' };
  const genders = { female: '여', male: '남', unknown: '모름' };
  const referrals = { instagram: 'Instagram', google: 'Google', friend: '지인', tiktok: 'TikTok',
    youtube: 'YouTube', other: '기타', unknown: '모름' };

  function auditValue(key, value) {
    if (value == null || value === '') return '–';
    if (key.startsWith('preferred')) return wall(value.at) || value.date || value.raw || '–';
    if (key === 'referral') return [referrals[value.category], value.raw].filter(Boolean).join(' · ');
    if (key === 'amount') return amountLabel(value);
    if (key === 'confirmedAt' || key === 'registeredAt') return wall(value);
    const labels = { status: statuses, cancelReason: reasons, channel: channels, gender: genders,
      consultRequired: answers, interpreterRequired: answers };
    return labels[key]?.[value] || String(value);
  }

  function renderDetail(container, reservation, actions) {
    const items = reservation.items || [];
    const summary = element('dl', 'mbx-resv-detail-summary');
    function row(label, value) {
      summary.appendChild(element('dt', '', label));
      return summary.appendChild(element('dd', '', value));
    }
    const name = row('이름');
    name.appendChild(element('b', '', reservation.name || ''));
    const channel = channels[reservation.channel];
    if (channel) name.appendChild(element('span', '', ' · ' + channel));
    for (const [key, label] of Object.entries({ threadCustomerName: '메신저 닉네임', nameKo: '한글 이름',
      visitKind: '초진 / 재진', nationality: '국적', phone: '전화번호', birthDate: '생년월일',
      concerns: '희망 시술', concernsKo: '희망 시술 (한글)', budget: '희망 예산', treatmentHistory: '성형·시술 이력',
      companion: '동행자', memo: '메모' })) {
      if (reservation[key]) row(label, reservation[key]);
    }
    row('성별', genders[reservation.gender] || '모름');
    row('유입 경로', referrals[reservation.referral?.category] || '모름');
    row('상담 / 통역', answers[reservation.consultRequired] + ' / ' + answers[reservation.interpreterRequired]);
    if (reservation.cancelReason) row('취소 사유', reasons[reservation.cancelReason]);
    const status = row('상태', statusLabel(reservation));
    if (reservation.autoVisited) status.appendChild(element('span', 'mbx-resv-card-auto', '자동'));
    for (const [i, p] of (reservation.preferred || []).entries()) {
      const value = wall(p.at) || p.date || p.raw;
      if (value) row('희망 ' + (i + 1) + '순위', value);
    }
    if (reservation.status === 'visited') {
      row('방문 일시', reservation.visitDate === root.kstDateOf(Date.parse(reservation.confirmedAt))
        ? wall(reservation.confirmedAt) : reservation.visitDate);
    } else row('예약 일시', wall(reservation.confirmedAt) || '미정');
    const total = row('매출 정산');
    total.appendChild(element('b', '', reservation.amount == null ? '미정산' : amountLabel(reservation.amount)));
    if (reservation.amount != null) total.appendChild(element('span', '', ' (시술 ' + items.length + '개)'));
    row('등록일시', wall(reservation.registeredAt));
    if (reservation.createdBy?.name) row('등록자', reservation.createdBy.name);
    const actionsPanel = element('div', 'mbx-resv-detail-controls');
    renderActions(actionsPanel, reservation, actions.card || {}, actions, true);
    container.appendChild(actionsPanel);
    container.appendChild(summary);
    if (reservation.status !== 'cancelled') root.sidebarForm.renderClinic(container, () => reservation, reservation.status === 'reviewing' ? '' : wall(reservation.confirmedAt));

    const section = element('section', 'mbx-resv-detail-items');
    section.appendChild(element('h3', '', '정산 내역'));
    for (const item of items) {
      const line = element('div', 'mbx-resv-detail-line');
      const description = element('span', '', item.name);
      if (item.eventMonth) {
        description.appendChild(element('span', 'mbx-resv-detail-event', Number(item.eventMonth.slice(5, 7)) + '월 이벤트'));
      }
      if (item.qty !== 1) description.appendChild(element('span', '', ' × ' + item.qty));
      line.appendChild(description);
      line.appendChild(element('span', '', amountLabel(item.unitPrice * item.qty)));
      section.appendChild(line);
    }
    if (!items.length) section.appendChild(element('div', 'mbx-resv-web-hint', '고른 시술이 없습니다.'));
    const controls = element('div', 'mbx-resv-detail-actions');
    if (reservation.rawText) {
      const raw = element('details', 'mbx-resv-form-section');
      raw.appendChild(element('summary', '', '예약폼 원문'));
      const text = element('div', '', reservation.rawText);
      text.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;user-select:text';
      raw.appendChild(text);
      raw.appendChild(button('', '원문 복사', async event => {
        const target = event.currentTarget;
        try {
          await navigator.clipboard.writeText(reservation.rawText);
          target.textContent = '복사 완료';
        } catch { target.textContent = '직접 복사'; }
      }));
      section.appendChild(raw);
    }
    controls.appendChild(button('', actions.card?.history ? '변경 기록 접기' : '변경 기록', actions.history, !!actions.card?.busy));
    if (actions.card?.history) {
      const labels = { created: '예약 등록', fields_changed: '정보 수정', items_changed: '시술·금액 수정',
        confirmed_at_changed: '예약 일시 변경', status_changed: '상태 변경' };
      for (const entry of actions.card.history) {
        const line = element('div', 'mbx-resv-form-hint',
          [labels[entry.action], wall(entry.at) + ' (KST)', entry.actorKind === 'auto' ? '자동' :
            (entry.actorName || '이름 미확인') + ' · ' + (entry.origin === 'web' ? '웹' : '수신함')].join(' · '));
        for (const [key, change] of Object.entries(entry.changes || {})) {
          const text = (auditFields[key] || key) + ' ' + auditValue(key, change.old) + ' → ' + auditValue(key, change.new);
          line.appendChild(element('div', '', text));
        }
        section.appendChild(line);
      }
      if (!actions.card.history.length) section.appendChild(element('div', '', '변경 기록이 없습니다.'));
    }
    controls.appendChild(button('mbx-resv-card-link', '웹에서 열기', actions.openWeb));
    section.appendChild(controls);
    container.appendChild(section);
  }

  root.sidebarViews = { css, ongoing, renderList, renderDetail, amountLabel, instantLabel, preferredLabel, shortDate, statuses };
})(self.MBX = self.MBX || {});
