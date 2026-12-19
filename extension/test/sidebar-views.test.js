const test = require('node:test');
const assert = require('node:assert/strict');
const { install } = require('./fakedom.js');

function setup() {
  const { doc } = install(global);
  global.self = global;
  global.MBX = { ...require('../lib/kst.js') };
  for (const file of ['../content/sidebar-form.js', '../content/sidebar-views.js']) {
    delete require.cache[require.resolve(file)];
    require(file);
  }
  const { renderList, renderDetail } = global.MBX.sidebarViews;
  return { container: doc.createElement('div'), renderList, renderDetail };
}

function context(items, options = {}) {
  return {
    auth: 'in', channel: 'instagram_direct',
    thread: { list: { items, status: 'ok', fetchedAt: 1 }, cardUi: {} },
    ...options
  };
}

test('card labels display literal customer values, zero, unset amount and the next actions', () => {
  const { container, renderList } = setup();
  const base = {
    name: '<img src=x>', status: 'reviewing', nationality: '호주', interpreterRequired: 'yes',
    preferred: [{ date: '2026-12-20', at: null }], registeredDate: '2026-12-17'
  };
  renderList(container, context([
    { ...base, id: '1', amount: 0 },
    { ...base, id: '2', amount: null }
  ]), {});
  const [first, second] = container.querySelectorAll('.mbx-resv-card');
  assert.equal(first.querySelector('img'), null);
  assert.match(first.textContent, /<img src=x>/);
  assert.match(first.textContent, /2026-12-20 .* 희망/);
  assert.match(first.textContent, /정산 완료/);
  assert.match(first.textContent, /0원/);
  assert.match(second.textContent, /미정산/);
  const buttons = card => card.querySelectorAll('.mbx-resv-statuses button').map(control => control.textContent);
  assert.deepEqual(buttons(first), ['수정', '정산', '예약 확정', '⋯']);
  assert.deepEqual(buttons(second), ['수정', '정산', '⋯']);
  assert.match(second.textContent, /정산 후 예약을 확정/);
  assert.equal(first.querySelector('.mbx-resv-more').hidden, true);
  first.querySelector('.mbx-resv-options').click();
  assert.equal(first.querySelector('.mbx-resv-more').hidden, false);
});

test('past records are counted and accessed separately, without adding active cards', () => {
  const { container, renderList } = setup();
  const base = { name: 'Customer', confirmedAt: '2026-12-19T16:10:00Z', visitDate: '2026-12-20', amount: 100 };
  const opened = [];
  renderList(container, context([
    { ...base, id: '1', status: 'confirmed' },
    { ...base, id: '2', status: 'visited', autoVisited: true },
    { ...base, id: '3', status: 'cancelled' }
  ]), {openCard: id => opened.push(id)});
  assert.equal(container.querySelectorAll('.mbx-resv-card').length, 1);
  assert.match(container.textContent, /방문일이 지나면 자동 방문완료 처리 대상이 됩니다/);
  assert.match(container.textContent, /재진 · 방문 1 · 취소 1/);
  for (const toggle of container.querySelectorAll('.mbx-resv-stats button')) {
    toggle.click();
    container.querySelector('.mbx-resv-past button').click();
  }
  assert.deepEqual(opened, ['2','3']);
});

test('clinic preview shows only supplied preferences, or just the confirmed time', () => {
  setup();
  const fields = {preferred: [{date:'2026-12-21'}, {}, {date:'2026-12-23'}]};
  const text = confirmed => global.MBX.sidebarForm.clinicText(fields, confirmed);
  assert.match(text(), /1순위 2026-12-21[^]*3순위 2026-12-23/);
  assert.doesNotMatch(text(), /2순위/);
  fields.preferred.pop();
  assert.match(text(), /예약 희망 일시: 2026-12-21/);
  assert.doesNotMatch(text(), /순위/);
  assert.doesNotMatch(text('2026-12-22 10:30'), /희망 일시|2026-12-21/);
});

test('empty, login and query-failure notices differ and delegate their actions', () => {
  const { container, renderList } = setup();
  const calls = [];
  const actions = { openOptions: () => calls.push('options'), retry: () => calls.push('retry') };
  renderList(container, context([]), actions);
  assert.match(container.textContent, /방문 0 · 취소 0/);
  assert.match(container.textContent, /등록된 예약이 없습니다/);

  container.textContent = '';
  renderList(container, context([], { auth: 'expired' }), actions);
  assert.match(container.textContent, /로그인이 만료됐습니다/);
  container.querySelector('button').click();

  container.textContent = '';
  const failed = context([]);
  failed.thread.list = { items: [], status: 'error', fetchedAt: null };
  renderList(container, failed, actions);
  assert.match(container.textContent, /예약을 불러오지 못했습니다/);
  container.querySelector('button').click();
  assert.deepEqual(calls, ['options', 'retry']);
});

test('detail shows date-only wishes and literal customer data with line totals and the server total', () => {
  const { container, renderDetail } = setup();
  renderDetail(container, {
    name: '<img src=x>', channel: 'wec', status: 'visited', autoVisited: true,
    preferred: [{ date: '2026-12-20', at: null }], confirmedAt: '2026-12-19T16:10:00Z', visitDate: '2026-12-20',
    registeredDate: '2026-12-17', registeredAt: '2026-12-17T01:00:00Z', amount: 250000,
    gender: 'unknown', consultRequired: 'unknown', interpreterRequired: 'unknown',
    items: [{ name: '<script>시술</script>', unitPrice: 150000, qty: 2, eventMonth: '2026-12' }]
  }, { openWeb() {} });
  assert.equal(container.querySelector('img'), null);
  assert.equal(container.querySelector('script'), null);
  assert.deepEqual(container.querySelectorAll('dd').map(field => field.textContent),
    ['<img src=x> · 왓츠앱', '모름', '모름', '모름 / 모름', '방문완료자동', '2026-12-20', '2026-12-20 01:10',
      '250,000원 (시술 1개)', '2026-12-17 10:00']);
  assert.match(container.querySelector('.mbx-resv-detail-line').textContent, /<script>시술<\/script>12월 이벤트 × 2.*300,000원/);
  assert.deepEqual(container.querySelectorAll('button').map(control => control.textContent),
    ['수정', '정산', '예약 취소', '복사', '변경 기록', '웹에서 열기']);
});
