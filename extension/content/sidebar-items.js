(function (root) {
  const price = root.priceEditor;
  const css = [
    '.mbx-resv-item-line{display:grid;grid-template-columns:minmax(0,1fr) 62px minmax(75px,auto) 30px;',
    'gap:5px;align-items:center;padding:6px 0;border-bottom:1px solid #e4e6eb}',
    '.mbx-resv-item-line .mbx-resv-item-title{grid-column:1/-1;overflow-wrap:anywhere}',
    '.mbx-resv-item-editor input,.mbx-resv-item-editor select{box-sizing:border-box;width:100%;min-width:0;',
    'padding:5px 6px;border:1px solid #ccd0d5;border-radius:6px;background:#fff;color:inherit;font:inherit}',
    '.mbx-resv-item-editor button:disabled{opacity:.55;cursor:default}',
    '.mbx-resv-item-line button{margin:0;padding:5px}',
    '.mbx-resv-item-total{display:flex;justify-content:space-between;gap:6px;margin:8px 0;font-weight:600}',
    '.mbx-resv-item-actions{display:flex;flex-wrap:wrap;gap:0 6px}'
  ].join('');

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(parent, label, action, disabled) {
    const node = el('button', label);
    node.type = 'button';
    node.disabled = !!disabled;
    node.addEventListener('click', action);
    parent.appendChild(node);
    return node;
  }

  function field(parent, name, label, value, input, disabled) {
    const node = el('input');
    node.setAttribute('name', name);
    node.setAttribute('aria-label', label);
    node.value = value;
    node.disabled = !!disabled;
    node.addEventListener('input', function () { if (!node.disabled) input(node.value); });
    parent.appendChild(node);
    return node;
  }

  function render(container, model, actions, options) {
    const editor = model.priceEditor;
    const locked = options.locked;
    const section = el('section', undefined, 'mbx-resv-item-editor mbx-resv-form-section');
    if (!options.standalone) section.appendChild(el('h3', '정산 계산기'));
    const monthHint = section.appendChild(el('div', '', 'mbx-resv-form-hint'));
    const lines = section.appendChild(el('div'));
    const total = section.appendChild(el('div', undefined, 'mbx-resv-item-total'));
    total.appendChild(el('span', '합계'));
    const totalValue = total.appendChild(el('span'));
    const validation = section.appendChild(el('div', '', 'mbx-resv-form-warning'));
    validation.setAttribute('role', 'status');
    const listStatus = section.appendChild(el('div', editor.loading ? '가격표를 받는 중입니다…' : editor.listError, 'mbx-resv-form-hint'));
    listStatus.setAttribute('role', 'status');
    const search = field(section, 'priceSearch', '가격표에서 시술 찾기', editor.search,
      value => { editor.search = value; }, locked || !editor.prices);
    search.placeholder = '가격표에서 시술 찾기';
    search.setAttribute('list', 'mbx-resv-price-names');
    const suggestions = section.appendChild(el('datalist'));
    suggestions.id = 'mbx-resv-price-names';

    const controls = section.appendChild(el('div', undefined, 'mbx-resv-item-actions'));
    const add = button(controls, '넣기', addPrice, locked || !editor.prices);
    const custom = button(controls, '직접 항목', function () { insert(price.createItem()); }, locked);
    const match = button(controls, editor.matching ? '다시 찾는 중…' : '희망 시술로 다시 찾기 (전체 교체)',
      actions.match, locked || !!editor.matching);
    if (editor.listError) button(controls, '가격표 다시 받기', actions.reload, locked || !!editor.loading);
    const feedback = section.appendChild(el('div', editor.matchError, 'mbx-resv-form-warning'));
    feedback.setAttribute('role', 'status');
    section.appendChild(el('div', '최대 50줄 · 단가 -10억~10억 원 · 수량 1~999', 'mbx-resv-form-hint'));
    container.appendChild(section);

    function changed() {
      editor.revision++;
      feedback.textContent = editor.matchError = '';
    }

    function insert(item) {
      if (locked || !actions.active() || model.items.length >= price.MAX_ITEMS) return;
      model.items.push(item);
      changed();
      drawLines();
    }

    function addPrice() {
      if (add.disabled || !actions.active()) return;
      const name = search.value.trim();
      const row = price.applicablePrices(editor.prices, options.month()).find(item => item.name === name);
      if (!row) {
        feedback.textContent = !name ? '넣을 시술을 고르세요.'
          : editor.prices.some(item => item.name === name) ? '다른 달 이벤트 가격만 있어서 이번 달에 넣을 수 없습니다.'
          : '가격표에 없는 시술입니다. 목록에서 고르거나 직접 항목을 쓰세요.';
        return;
      }
      const existing = model.items.find(item => item.priceItemId === row.id);
      if (existing && Number(existing.qty) < price.MAX_QTY && /^\d+$/.test(existing.qty)) {
        existing.qty = Number(existing.qty) + 1;
        changed();
        drawLines();
      } else if (existing) {
        feedback.textContent = '기존 시술의 수량을 확인하세요. 수량은 1~999입니다.';
        return;
      } else {
        insert(price.createItem(row));
      }
      search.value = editor.search = '';
    }

    function updateTotal() {
      const result = price.prepareItems(model.items);
      totalValue.textContent = result.error ? '—' : root.sidebarViews.amountLabel(result.total);
      validation.textContent = result.error || options.error || '';
    }

    function drawLines() {
      lines.textContent = '';
      if (!model.items.length) {
        lines.appendChild(el('div', '정산할 항목을 추가하세요.', 'mbx-resv-form-hint'));
      }
      for (const [index, item] of model.items.entries()) {
        const row = lines.appendChild(el('div', undefined, 'mbx-resv-item-line'));
        const title = row.appendChild(el('div', undefined, 'mbx-resv-item-title'));
        function edit(key, label) {
          return value => {
            if (!actions.active()) return;
            item[key] = value;
            changed();
            updateLine();
            updateTotal();
          };
        }
        if (item.custom) {
          field(title, 'itemName' + index, '항목 이름', item.name, edit('name'), locked);
        } else {
          title.textContent = item.name + (item.eventMonth ? ' · ' + Number(item.eventMonth.slice(5, 7)) + '월 이벤트' : '');
        }
        for (const heading of ['단가 (원)', '수량', '금액', '']) {
          row.appendChild(el('small', heading, 'mbx-resv-form-hint'));
        }
        field(row, 'itemUnit' + index, '단가 (원)', item.unitPrice, edit('unitPrice'), locked).inputMode = 'numeric';
        field(row, 'itemQty' + index, '수량', item.qty, edit('qty'), locked).inputMode = 'numeric';
        const amount = row.appendChild(el('span'));
        const remove = button(row, '×', function () {
          if (locked || !actions.active()) return;
          model.items.splice(index, 1);
          changed();
          drawLines();
        }, locked);
        remove.setAttribute('aria-label', (index + 1) + '번째 시술 빼기');

        function updateLine() {
          const result = price.prepareItems([item]);
          amount.textContent = result.error ? '—' : root.sidebarViews.amountLabel(result.total);
        }
        updateLine();
      }
      const full = model.items.length >= price.MAX_ITEMS;
      custom.disabled = locked || full;
      add.disabled = locked || !editor.prices;
      updateTotal();
    }

    function updateMonth() {
      const month = options.month();
      monthHint.textContent = Number(month.slice(0, 4)) + '년 ' + Number(month.slice(5, 7)) +
        '월 가격입니다. 이 달 이벤트 가격이 있으면 먼저 사용합니다.';
      suggestions.textContent = '';
      for (const row of price.applicablePrices(editor.prices || [], month)) {
        const option = el('option');
        option.value = row.name;
        option.setAttribute('label', root.sidebarViews.amountLabel(row.price));
        suggestions.appendChild(option);
      }
    }

    match.setAttribute('title', '지금 적힌 관심 시술로 찾아 현재 시술 목록 전체를 바꿉니다.');
    drawLines();
    updateMonth();
    return updateMonth;
  }

  root.sidebarItems = { css, render };
})(self.MBX = self.MBX || {});
