(function (root, kst) {
  const MAX_ITEMS = 50;
  const MAX_QTY = 999;
  const MAX_PRICE = 1_000_000_000;

  function copyItems(items) {
    return items.map(({ name, unitPrice, qty, eventMonth, custom, priceItemId }) => ({
      name, unitPrice, qty, eventMonth, custom, priceItemId
    }));
  }

  function createItem(price) {
    return price
      ? { name: price.name, unitPrice: price.price, qty: 1, eventMonth: price.eventMonth, custom: false, priceItemId: price.id }
      : { name: '', unitPrice: 0, qty: 1, eventMonth: null, custom: true, priceItemId: null };
  }

  function integer(value) {
    return /^-?\d+$/.test(value) ? Number(value) : NaN;
  }

  function prepareItems(draft) {
    if (draft.length > MAX_ITEMS) return { error: '시술은 50줄까지 넣을 수 있습니다.' };
    const items = copyItems(draft);
    for (const [index, item] of items.entries()) {
      const prefix = (index + 1) + '번째 시술의 ';
      if (item.custom) item.name = item.name.trim();
      if (!item.name || item.name.length > 200) return { error: prefix + '이름을 1~200자로 넣으세요.' };
      item.unitPrice = integer(item.unitPrice);
      item.qty = integer(item.qty);
      if (!Number.isInteger(item.unitPrice) || Math.abs(item.unitPrice) > MAX_PRICE) {
        return { error: prefix + '단가를 -10억~10억 원 사이의 정수로 넣으세요.' };
      }
      if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > MAX_QTY) {
        return { error: prefix + '수량을 1~999 사이의 정수로 넣으세요.' };
      }
    }
    return { items, total: items.length ? items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0) : null };
  }

  function applicablePrices(rows, month) {
    const prices = new Map();
    for (const row of rows) {
      if (row.eventMonth === month || (row.eventMonth === null && !prices.has(row.name))) prices.set(row.name, row);
    }
    return [...prices.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }

  function todayMonth() {
    return kst.kstDateOf(Date.now()).slice(0, 7);
  }

  function confirmedMonth(form) {
    const ms = kst.kstWallToMs(form.confirmedAtInput);
    return ms === null ? '' : kst.kstDateOf(ms).slice(0, 7);
  }

  function formMonth(form) {
    return confirmedMonth(form) || form.fields.preferred[0]?.date?.slice(0, 7) || todayMonth();
  }

  function createEditor() {
    return { search: '', revision: 0, prices: null, loading: null, matching: null, listError: '', matchError: '' };
  }

  root.priceEditor = {
    MAX_ITEMS, MAX_QTY, copyItems, createItem, prepareItems, applicablePrices,
    todayMonth, confirmedMonth, formMonth, createEditor
  };
})(
  typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}),
  typeof module !== 'undefined' && module.exports ? require('./kst.js') : self.MBX
);
