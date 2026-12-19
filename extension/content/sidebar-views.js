(function (root) {
  const statuses = {
    reviewing: '검토중',
    confirmed: '예약 확정',
    visited: '방문완료',
    cancelled: '취소'
  };
  const reasons = { customer_request: '고객 요청', schedule_unavailable: '일정 조율 불가', other: '기타', no_show: '노쇼' };
  const statusLabel = r => r.status === 'reviewing' && r.confirmedAt && r.amount != null ? '일정 확정' : statuses[r.status];
  const wall = instant => root.msToKstWall(Date.parse(instant)).replace('T', ' ');
  const channels = { instagram_direct: '인스타그램', wec: '왓츠앱' };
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
    '.mbx-resv-statuses{display:flex;flex-wrap:wrap;gap:4px;padding:0 10px 10px}',
    '.mbx-resv-statuses button{flex:1 1 auto;height:30px;margin:0;padding:0 5px;white-space:nowrap;display:inline-flex;',
    'align-items:center;justify-content:center;gap:5px;border-radius:8px;color:#65676b}',
    '.mbx-resv-statuses button:disabled,.mbx-resv-body button:disabled{opacity:.5;cursor:default}',
    '.mbx-resv-panel .mbx-resv-statuses button.mbx-resv-primary{background:#1877f2;color:white}',
    '.mbx-resv-card-meta,.mbx-resv-form-banner,.mbx-resv-form-hint{overflow-wrap:anywhere}',
    '.mbx-resv-body summary{cursor:pointer;font-weight:600}',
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
      const labels = { schedule: '일정 확정', change: '일정 변경', confirmed: '예약 확정',
        visited: '방문완료', cancelled: '예약 취소', delete: '예약 삭제' };
      if (mode === 'schedule' || mode === 'change') {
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
          : wall(reservation.confirmedAt) + ' (한국 시간) · ' + (mode === 'visited'
            ? '이 예약 일시로 방문완료 처리할까요?' : '정산 금액 ' + amountLabel(reservation.amount) + '으로 예약을 확정할까요?');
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

  function renderCard(reservation, ui, actions) {
    const id = reservation.id;
    const name = reservation.nameKo || reservation.name || '';
    const card = element('article', 'mbx-resv-card');
    card.setAttribute('aria-busy', String(!!ui.busy));
    const open = button('mbx-resv-card-open', undefined, function () { actions.openCard(id); }, !!ui.busy);
    open.setAttribute('aria-label', name + ' 예약 카드 열기');
    const heading = element('span', 'mbx-resv-card-name');
    heading.appendChild(element('b', '', name));
    heading.appendChild(element('span', 'mbx-resv-card-more', '예약 상세 ›'));
    open.appendChild(heading);
    open.appendChild(element('span', 'mbx-resv-card-when', whenLabel(reservation) + ' · ' + amountLabel(reservation.amount)));
    const registered = shortDate(reservation.registeredDate);
    open.appendChild(element('span', 'mbx-resv-card-meta', [
      statusLabel(reservation), reservation.threadCustomerName, reservation.companion ? '동행자 ' + reservation.companion : '',
      reservation.nationality, reservation.interpreterRequired === 'yes' ? '통역 필요' : '',
      registered ? '등록 ' + registered : ''
    ].filter(Boolean).join(' · ')));
    card.appendChild(open);

    renderActions(card, reservation, ui, actions, false);
    return card;
  }

  function renderActions(card, r, ui, actions, detail) {
    const group = element('div', 'mbx-resv-statuses');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', r.name + ' 예약 관리');
    const active = ['reviewing', 'confirmed'].includes(r.status);
    function add(label, fn, disabled, primary) {
      group.appendChild(button(primary ? 'mbx-resv-primary' : '', label, fn, !!ui.busy || !!disabled));
    }
    if (!ui.confirmOpen) {
      if (detail) add('수정', () => actions.edit(false));
      if (r.status !== 'cancelled') add('정산', () => actions.editItems(r.id), false, r.amount == null);
      if (r.status === 'reviewing') {
        if (r.confirmedAt && r.amount != null) add('예약 확정', () => actions.changeStatus(r.id, 'confirmed'), false, true);
        else add('일정 확정', () => actions.editDate(r.id), r.amount == null, r.amount != null);
      }
      if (r.status === 'confirmed') add('방문완료', () => actions.changeStatus(r.id, 'visited'), !r.confirmedAt, true);
      if (active && r.confirmedAt && (r.status === 'confirmed' || r.amount != null)) add('일정 변경', () => actions.editDate(r.id), r.amount == null);
      if (detail && active) add(r.companion ? '동반 수정' : '동반 추가', () => actions.edit(true));
      if (active || r.autoVisited) add('예약 취소', () => actions.changeStatus(r.id, 'cancelled'));
      if (detail && actions.canDelete) add('삭제', () => actions.changeStatus(r.id, 'delete'));
    }
    card.appendChild(group);
    if (active && r.amount == null) card.appendChild(element('div', 'mbx-resv-card-note', '정산을 먼저 저장하세요.'));
    renderNote(card, r, ui, actions);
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
      renderListActions(container, actions);
      return;
    }

    const caption = element('div', 'mbx-resv-caption');
    const count = element('span', '', '이 대화의 예약 ');
    count.appendChild(element('b', '', list.items.length + '건'));
    caption.appendChild(count);
    const channel = channels[context.channel];
    caption.appendChild(element('span', '', channel ? '지금 열린 대화 · ' + channel : '지금 열린 대화'));
    container.appendChild(caption);
    for (const reservation of list.items) {
      container.appendChild(renderCard(reservation, thread.cardUi[reservation.id] || {}, actions));
    }
    if (!list.items.length) {
      const empty = element('div', 'mbx-resv-empty mbx-resv-list-empty');
      empty.appendChild(element('b', '', '등록된 예약이 없습니다'));
      empty.appendChild(element('div', '', '말풍선 아래 [예약 등록]을 누르면 그 글만 읽어 여기에 채웁니다. 누르기 전에는 어떤 글도 읽지 않습니다.'));
      container.appendChild(empty);
    }
    renderListActions(container, actions);
  }

  function renderListActions(container, actions) {
    if (actions.openPaste) root.sidebarForm.renderPasteAction(container, actions.openPaste);
    if (actions.openWebAll) {
      const web = element('div', 'mbx-resv-web-all mbx-resv-web-hint', '예약 전체 목록과 분석은 웹에서 봅니다.');
      web.appendChild(button('mbx-resv-card-link', '웹 예약 관리 열기', actions.openWebAll));
      container.appendChild(web);
    }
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
    if (reservation.status !== 'cancelled') root.sidebarForm.renderClinic(container, () => reservation, wall(reservation.confirmedAt));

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

  root.sidebarViews = { css, renderList, renderDetail, amountLabel, instantLabel, preferredLabel, shortDate, statuses };
})(self.MBX = self.MBX || {});
