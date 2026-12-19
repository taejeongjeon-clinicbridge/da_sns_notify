(function (root) {
  const channels = { instagram_direct: '인스타그램', wec: '왓츠앱' };
  const answers = { unknown: '모름', yes: '예', no: '아니오' };
  const genders = { unknown: '모름', female: '여', male: '남' };
  const referrals = {
    unknown: '모름', instagram: 'Instagram', google: 'Google', friend: '지인',
    tiktok: 'TikTok', youtube: 'YouTube', other: '기타'
  };
  const css = [
    '.mbx-resv-form-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px;',
    'border-top:1px solid #e4e6eb;padding:8px 14px 10px}',
    '.mbx-resv-form-footer button{margin:0}',
    '.mbx-resv-form-footer button:disabled{opacity:.55;cursor:default}',
    '.mbx-resv-form-footer .mbx-resv-error{flex-basis:100%}',
    '.mbx-resv-form-hint{margin-top:5px;color:#65676b;font-size:12px}',
    '.mbx-resv-form-banner{padding:9px 10px;margin-bottom:10px;background:#e7f3ff;border-radius:8px}',
    '.mbx-resv-form-banner.plain{background:#f0f2f5}',
    '.mbx-resv-form-banner.warn{background:#fff3da}',
    '.mbx-resv-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}',
    '.mbx-resv-form-field{display:block;min-width:0;margin-bottom:4px}',
    '.mbx-resv-form-grid .full{grid-column:1/-1}',
    '.mbx-resv-form-label{display:block;margin-bottom:4px;font-weight:600}',
    '.mbx-resv-form-field input,.mbx-resv-form-field select,.mbx-resv-form-field textarea{display:block;',
    'box-sizing:border-box;width:100%;min-width:0;padding:6px 8px;border:1px solid #ccd0d5;',
    'border-radius:6px;background:#fff;color:#1c1e21;font:inherit}',
    '.mbx-resv-form-field textarea{min-height:60px;resize:vertical}',
    '.mbx-resv-form-field input[aria-invalid],.mbx-resv-form-field select[aria-invalid],',
    '.mbx-resv-form-field textarea[aria-invalid]{border-color:#b56b00}',
    '.mbx-resv-form-warning{display:block;margin-top:4px;color:#7c4900;font-size:12px;overflow-wrap:anywhere}',
    '.mbx-resv-form-flag{margin-left:5px;border-radius:999px;padding:1px 5px;background:#fff3da;color:#7c4900;font-size:11px}',
    '.mbx-resv-form-pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '.mbx-resv-form-section{margin-top:12px;padding-top:9px;border-top:1px solid #e4e6eb}',
    '.mbx-resv-form-section h3{margin:0 0 4px;font-size:13px}',
    '.mbx-resv-form-reading{padding:18px 0}',
    '.mbx-resv-form-reading::before{content:"";display:inline-block;width:11px;height:11px;margin-right:7px;',
    'border:2px solid #ccd0d5;border-right-color:#1877f2;border-radius:50%;vertical-align:-2px}',
    '@media(prefers-reduced-motion:no-preference){.mbx-resv-form-reading::before{animation:mbx-resv-spin 1s linear infinite}}',
    '@keyframes mbx-resv-spin{to{transform:rotate(360deg)}}'
  ].join('');

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function button(container, text, action, primary, disabled = false) {
    const el = element('button', primary ? 'mbx-resv-primary' : '', text);
    el.type = 'button';
    el.disabled = disabled;
    if (action) el.addEventListener('click', action);
    return container.appendChild(el);
  }

  function note(container, className, text, role) {
    const el = element('div', className, text);
    if (role) el.setAttribute('role', role);
    container.appendChild(el);
    return el;
  }

  function hint(container, text) {
    return note(container, 'mbx-resv-form-hint', text);
  }

  function field(container, key, label, model, options = {}) {
    const { type = 'text', choices, full, flag, error, disabled, height, placeholder, id = key } = options;
    const wrap = element('label', 'mbx-resv-form-field' + (full ? ' full' : ''));
    const caption = element('span', 'mbx-resv-form-label', label);
    if (flag) caption.appendChild(element('span', 'mbx-resv-form-flag', '확인 필요'));
    wrap.appendChild(caption);

    const control = element(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input');
    if (control.tagName === 'INPUT') control.type = type;
    control.setAttribute('name', id);
    control.disabled = !!disabled;
    if (choices) {
      for (const [value, text] of Object.entries(choices)) {
        const option = element('option', '', text);
        option.value = value;
        control.appendChild(option);
      }
    }
    control.value = model[key] ?? '';
    if (height) control.style.minHeight = height + 'px';
    if (placeholder) control.placeholder = placeholder;
    if (flag || error) {
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', 'mbx-resv-message-' + id);
    }
    control.addEventListener(choices ? 'change' : 'input', function () {
      if (control.disabled) return;
      model[key] = control.value;
      if (key === 'threadCustomerName') model.nicknameEdited = true;
    });
    wrap.appendChild(control);
    if (flag || error) {
      const why = element('span', 'mbx-resv-form-warning', [flag, error].filter(Boolean).join(' '));
      why.id = 'mbx-resv-message-' + id;
      wrap.appendChild(why);
    }
    container.appendChild(wrap);
    return control;
  }

  function textError(text) {
    if (!text.trim()) return '읽을 글을 붙여 넣으세요.';
    if (text.length > 20000) return '글이 너무 깁니다. 20,000자까지 읽습니다.';
    return '';
  }

  function applyRead(form, result) {
    const blank = root.blankFields();
    const fields = result.fields;
    const preferred = blank.preferred.map(function (empty, index) {
      const value = fields.preferred?.[index] ?? empty;
      const wall = root.msToKstWall(Date.parse(value.at));
      return { date: value.date || wall.slice(0, 10) || null, time: wall.slice(11) || null, raw: value.raw ?? '' };
    });
    form.fields = { ...blank, ...fields, preferred, referral: { ...blank.referral, ...fields.referral } };
    form.flags = result.flags;
    form.formLike = result.formLike;
    form.freeText = result.freeText;
    form.hasRead = true;
  }

  function clinicText(f, confirmed) {
    const dates = (f.preferred || []).map((p, index) => ({
      rank: index + 1,
      text: root.msToKstWall(Date.parse(p.at)).replace('T', ' ') || [p.date, p.time].filter(Boolean).join(' ') || p.raw?.trim()
    })).filter(p => p.text);
    const date = dates.length < 2 ? dates[0]?.text : '\n' + dates.map(p => '   ' + p.rank + '순위 ' + p.text).join('\n');
    const body = [
      ['성명 (로마자)', f.nameKo ? f.nameKo + ' (' + f.name + ')' : f.name],
      ['초진/재진 여부', f.visitKind], ['성별', genders[f.gender]], ['생년월일', f.birthDate],
      [confirmed ? '예약 일시' : '예약 희망 일시', confirmed || date],
      ['시술 내용', f.concernsKo || f.concerns], ['희망 예산', f.budget],
      ['성형·시술 이력', f.treatmentHistory], ['동행자', f.companion]
    ].map(([label, value], i) => (i + 1) + '. ' + label + ': ' + (value || '미입력'));
    return (confirmed ? '아래 일정으로 예약 부탁드립니다.' : '해당 고객님 예약 가능한지 확인 부탁드립니다.') +
      '\n\n' + body.join('\n');
  }

  function renderClinic(container, getFields, confirmed) {
    const section = element('details', 'mbx-resv-form-section');
    section.appendChild(element('summary', '', '클리닉 전달 양식'));
    const preview = element('div');
    preview.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;margin:8px 0';
    section.appendChild(preview);
    function update() {
      preview.textContent = clinicText(getFields(), confirmed);
    }
    section.addEventListener('toggle', update);
    button(section, '복사', async event => {
      const target = event.currentTarget;
      update();
      try {
        await navigator.clipboard.writeText(preview.textContent);
        target.textContent = '복사 완료';
      } catch { target.textContent = '직접 복사'; }
      setTimeout(() => { target.textContent = '복사'; }, 2500);
    });
    container.appendChild(section);
    return update;
  }

  function renderPasteAction(container, action) {
    const add = button(container, '+ 새 예약 자동 채우기', action);
    add.className = 'mbx-resv-new';
    add.title = '대화에서 선택한 글을 가져오거나 예약폼을 붙여 넣습니다.';
    add.addEventListener('mousedown', event => event.preventDefault());
  }

  function renderPaste(body, footer, context, actions) {
    const paste = context.thread.paste;
    const channel = channels[context.channel];
    const banner = note(body, 'mbx-resv-form-banner plain',
      '고객이 보낸 글을 복사해 아래에 붙여 넣으세요. 양식을 지키지 않았거나 여러 메시지로 나눠 보낸 글도 한꺼번에 넣으면 됩니다. 예약은 ');
    banner.appendChild(element('b', '', '지금 열린 대화'));
    banner.appendChild(element('span', '', channel ? '(' + channel + ')에 붙습니다.' : '에 붙습니다. 채널은 등록 폼에서 고르세요.'));
    hint(body, '동반 예약은 여러 폼을 이어 붙이세요. 양식이 다르면 폼 사이에 ---를 한 줄로 넣으세요.');
    field(body, 'threadCustomerName', '메신저 닉네임 (선택)', paste,
      { placeholder: '대화에 표시된 이름' }).maxLength = 200;
    const raw = field(body, 'text', '예약폼 원문', paste,
      { id: 'pasteText', type: 'textarea', height: 200, placeholder: '여기에 붙여 넣기 (Ctrl+V / ⌘V)' });
    const count = hint(body, '');
    function updateCount() {
      count.textContent = raw.value.trim() ? '현재 입력란에서 ' + root.splitReservationForms(raw.value).length + '명 감지' : '';
    }
    raw.addEventListener('input', updateCount);
    updateCount();
    button(body, '예시 폼 넣기', () => {
      if (raw.value.trim() && !window.confirm('입력한 글을 예시 폼으로 바꿀까요?')) return;
      paste.text = raw.value = '[Appointment Request]\nFull name: Jamie Lee\nNationality: Singapore\nGender: Female\nSkin concerns / treatments: Pico toning\nVisit type: First visit\nBudget: 500,000 KRW\n1st choice: Dec 24 at 10:30am\nCompanion: None';
      updateCount();
    });
    hint(body, '예약 파싱을 누르면 원문이 Anthropic으로 전송됩니다. 불필요한 개인정보는 먼저 지워 주세요.');
    hint(body, '말풍선 글을 끌어서 선택하거나 [원문 복사]로 복사해 붙여 넣으세요. 이 화면에서 말풍선의 [예약 등록]을 누르면 그 글이 칸 끝에 이어 붙습니다. [예약 파싱]을 누르기 전에는 서버로 보내지 않습니다.');
    if (paste.error) note(footer, 'mbx-resv-error', paste.error, 'alert');
    button(footer, '취소', actions.cancel);
    button(footer, '예약 파싱', actions.read, true);
  }

  function renderReading(body, footer, form, actions) {
    const messages = {
      paste: ['AI가 붙여 넣은 글을 읽는 중입니다…', '붙여 넣은 글만 서버로 보냅니다.'],
      bubble: ['AI가 이 말풍선의 글을 읽는 중입니다…', '누른 말풍선의 글만 서버로 보냅니다.'],
      raw: ['AI가 원문 칸의 글을 읽는 중입니다…', '원문 칸에 있는 글만 서버로 보냅니다.']
    };
    const [progress, text] = messages[form.reading.kind];
    note(body, 'mbx-resv-form-reading', progress, 'status');
    hint(body, text);
    button(footer, '취소', actions.cancel);
  }

  function renderForm(body, footer, context, actions) {
    const { form, list, pendingBubble } = context.thread;
    const existing = form.existing;
    const locked = form.busy || !!existing?.pendingItems;
    const party = actions.party;
    if (party) {
      const banner = note(body, 'mbx-resv-form-banner plain', '동반 예약 ' + party.length + '명 · 채널, 닉네임, 등록일시는 공통입니다.');
      const tabs = element('div');
      for (const [i, person] of party.entries()) {
        const name = person.fields.name || (person.readError ? '다시 읽기' : person.hasRead ? '이름 확인' : '읽기 전');
        button(tabs, (i + 1) + '. ' + name, () => actions.selectPerson(person), person === form, locked);
      }
      button(tabs, '현재 폼 제외', () => actions.selectPerson(form, true), false, locked);
      banner.appendChild(tabs);
    }
    if (form.reading) {
      renderReading(body, footer, form, actions);
      return;
    }

    if (pendingBubble && !locked) {
      const pending = note(body, 'mbx-resv-form-banner warn',
        '이 대화에서 쓰고 있는 등록이 있습니다. 방금 누른 말풍선을 어떻게 할까요?');
      button(pending, '원문에 이어 붙여 다시 읽기', function () { actions.chooseBubble('append'); }, true);
      button(pending, '이 말풍선으로 새로 읽기', function () { actions.chooseBubble('replace'); });
      button(pending, '그대로 두기', function () { actions.chooseBubble('drop'); });
    }
    if (form.readError) note(body, 'mbx-resv-form-banner mbx-resv-error', form.readError, 'alert');
    if ((form.readError || form.manualGuest) && !form.hasRead) {
      field(body, 'rawText', '예약폼 원문', form, { type: 'textarea', height: 140 });
      button(footer, party ? '전체 취소' : '취소', actions.cancel);
      button(footer, '예약 파싱', actions.read, true);
      return;
    }

    if (form.editing) {
      note(body, 'mbx-resv-form-banner plain', form.editing.name + ' · ' + (form.guestOnly ? '동행자' : '예약 수정'));
    } else if (existing) {
      if (!existing.pendingItems) {
        note(body, 'mbx-resv-form-banner warn',
          '이 예약은 이미 저장됐습니다. 지금 입력한 내용은 아직 반영되지 않았습니다.', 'status');
      } else if (!form.error && !form.busy) {
        note(body, 'mbx-resv-form-banner warn', '예약 항목은 저장했습니다. 시술·금액을 다시 저장하세요.', 'status');
      }
    } else if (list.items.length) {
      note(body, 'mbx-resv-form-banner plain', '이 대화에는 이미 예약 ' + list.items.length +
        '건이 있습니다. 지금 저장하면 새 예약으로 따로 등록됩니다.');
    }
    const flagCount = Object.keys(form.flags).length;
    if (!form.editing && !form.formLike) {
      const prefix = form.source === 'inbox_paste' ? '예약 정보를 거의 읽지 못했습니다.' : '예약폼으로 보이지 않습니다.';
      note(body, 'mbx-resv-form-banner warn', prefix +
        ' 아래 원문을 고치거나 글을 더 붙여 넣고 [다시 읽기]를 누르세요. 칸을 직접 채워 저장해도 됩니다.');
    } else if (!form.editing) {
      const prefix = form.freeText ? '양식 없이 쓴 글에서 읽었습니다. ' : '';
      note(body, 'mbx-resv-form-banner', prefix + (flagCount
        ? '확인이 필요한 항목이 ' + flagCount + '개 있습니다. 고친 뒤 저장하세요.'
        : '모든 항목을 읽었습니다. 확인하고 저장하세요.'));
    }

    const grid = element('div', 'mbx-resv-form-grid');
    const fields = form.fields;
    const errors = form.error?.fields || {};
    function input(key, label, options = {}) {
      const model = options.model || fields;
      const messageKey = options.messageKey || key;
      return field(grid, key, label, model, {
        disabled: locked, flag: form.flags[messageKey], error: errors[messageKey], ...options
      });
    }

    function editFooter() {
      if (form.error?.message) note(footer, 'mbx-resv-error', form.error.message, 'alert');
      button(footer, '취소', actions.cancel, false, locked);
      button(footer, '수정 저장', actions.save, true, locked);
    }
    if (form.guestOnly) {
      input('companion', '동행자 (이름·생년월일)', { full: true, type: 'textarea' }).maxLength = 1000;
      body.appendChild(grid);
      editFooter();
      return;
    }
    if (form.editing || context.channel === 'all') {
      input('channel', '채널', {
        choices: { '': '고르세요', ...channels }, full: true, model: form,
        flag: form.channel ? '' : 'All messages 탭에서는 주소로 채널을 알 수 없습니다. 골라 주세요.'
      });
    }
    if (!existing) {
      input('threadCustomerName', '메신저 닉네임 (선택)', { full: true, model: form }).maxLength = 200;
      input('registeredAtInput', '등록일시 (한국 시간)', {
        type: 'datetime-local', full: true, model: form, messageKey: 'registeredAt'
      });
      const registrationHint = hint(grid, form.editing ? '등록일시는 필수입니다.' : '비워 두면 저장한 시각이 적용됩니다.');
      registrationHint.classList.add('full');
    }
    input('name', '영문 이름').maxLength = 200;
    input('nameKo', '한글 이름').maxLength = 200;
    input('visitKind', '초진 / 재진').maxLength = 100;
    input('budget', '희망 예산').maxLength = 200;
    input('treatmentHistory', '성형·시술 이력', { full: true }).maxLength = 1000;
    input('companion', '동행자 (이름·생년월일)', { full: true }).maxLength = 1000;
    input('concernsKo', '피부 고민·희망 시술 (한글)', { type: 'textarea', full: true }).maxLength = 20000;
    input('nationality', '국적');
    input('birthDate', '생년월일', { type: 'date' }).max = root.kstDateOf(Date.now());
    input('phone', '전화번호', { type: 'tel' });
    input('gender', '성별', { choices: genders });
    input('category', '유입 경로', { choices: referrals, model: fields.referral, id: 'referral', messageKey: 'referral' });
    input('consultRequired', '상담 필요', { choices: answers });
    input('interpreterRequired', '통역 필요', { choices: answers });
    input('raw', '유입 경로 원문', { full: true, model: fields.referral, id: 'referralRaw' });
    const concerns = input('concerns', '피부 고민·관심 시술 (원문 그대로)', { type: 'textarea', full: true });
    concerns.addEventListener('input', actions.priceInputChanged);
    let updateMonth;
    function dateChanged() {
      actions.priceInputChanged();
      updateMonth();
    }
    fields.preferred.forEach(function (preferred, index) {
      const key = 'preferred' + (index + 1);
      const group = element('div', 'full');
      const title = element('b', 'mbx-resv-form-label', index === 0 ? '희망 일시 (한국 시간)' : '희망 ' + (index + 1) + '순위 (KST)');
      group.appendChild(title);
      const pair = element('div', 'mbx-resv-form-pair');
      group.appendChild(pair);
      const date = field(pair, 'date', '날짜', preferred, { type: 'date', id: key + 'Date', disabled: locked });
      if (index === 0) date.addEventListener('input', dateChanged);
      field(pair, 'time', '시각', preferred, { type: 'time', id: key + 'Time', disabled: locked });
      field(group, 'raw', '희망 일시 원문', preferred,
        { id: key + 'Raw', flag: form.flags[key], error: errors[key], disabled: locked });
      grid.appendChild(group);
    });
    if (form.editing?.status === 'visited') input('visitDate', '방문일', { type: 'date', full: true, model: form });
    input('memo', '메모', { type: 'textarea', full: true, model: form });
    body.appendChild(grid);

    const refreshMessage = renderClinic(body, () => form.fields,
      form.editing?.status === 'reviewing' ? '' : root.msToKstWall(Date.parse(form.editing?.confirmedAt)).replace('T', ' '));
    grid.addEventListener('input', refreshMessage);
    grid.addEventListener('change', refreshMessage);
    if (form.editing) {
      updateMonth = () => {};
      editFooter();
      return;
    }
    if (!existing) button(footer, '+ 동반자 폼 추가', actions.addPerson, false, locked || party?.length >= 20);
    // 웹과 같이 기본값은 미정산이다. 추천 금액은 상담사가 선택한 경우에만 저장한다.
    const include = element('label', 'mbx-resv-form-field');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.style.cssText = 'display:inline;width:auto;margin-right:6px';
    checkbox.checked = !!form.includeSettlement;
    checkbox.disabled = locked || !!existing;
    include.appendChild(checkbox);
    include.appendChild(element('b', '', '정산도 함께 저장'));
    body.appendChild(include);
    const settlement = element('div');
    settlement.hidden = !checkbox.checked;
    body.appendChild(settlement);
    checkbox.addEventListener('change', () => {
      form.includeSettlement = checkbox.checked;
      settlement.hidden = !checkbox.checked;
    });
    hint(body, '선택하지 않으면 등록 후 정산에서 시술과 금액을 저장할 수 있습니다.');
    updateMonth = root.sidebarItems.render(settlement, form, actions.items, {
      month: () => root.priceEditor.formMonth(form), locked, error: errors.items
    });

    const raw = element('div', 'mbx-resv-form-section');
    const rawControl = field(raw, 'rawText', (form.source === 'inbox_paste' ? '붙여 넣은 글' : '폼 원문') +
      (locked ? '' : ' (고쳐 쓸 수 있음)'), form,
      { type: 'textarea', height: 110, error: errors.rawText, disabled: locked });
    if (!existing?.pendingItems) hint(raw, '고객이 폼을 여러 메시지로 나눠 보냈으면 이어지는 말풍선의 [예약 등록]을 누르고 [원문에 이어 붙여 다시 읽기]를 고릅니다. 이 칸에 글을 더 붙여 넣고 [다시 읽기]를 눌러도 됩니다.');
    if (existing) {
      const rawNotice = hint(raw, '기존 예약의 원문은 처음 저장한 내용이 유지됩니다.');
      function updateRawNotice() { rawNotice.hidden = form.rawText === existing.rawText; }
      updateRawNotice();
      rawControl.addEventListener('input', updateRawNotice);
    }
    body.appendChild(raw);

    if (form.error?.message) note(footer, 'mbx-resv-error', form.error.message, 'alert');
    button(footer, party ? '전체 취소' : '취소', actions.cancel, false, form.busy);
    button(footer, '다시 읽기', actions.read, false, locked);
    const saveLabel = party ? party.length + '명 함께 등록' : existing?.pendingItems ? '정산 다시 저장' : existing ? '이번 내용으로 고치기' : '검토중으로 등록';
    button(footer, saveLabel, actions.save, true, form.busy || !actions.save);
  }

  root.sidebarForm = { css, textError, applyRead, clinicText, renderClinic, renderPasteAction, renderPaste, renderForm };
})(self.MBX = self.MBX || {});
