const test = require('node:test');
const assert = require('node:assert/strict');
const { install } = require('./fakedom.js');

function setup() {
  const { doc } = install(global);
  global.self = global;
  global.MBX = { ...require('../lib/kst.js') };
  delete require.cache[require.resolve('../content/sidebar-views.js')];
  require('../content/sidebar-views.js');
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

test('card labels display literal customer values, zero, unset amount and all four statuses', () => {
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
  assert.match(first.textContent, /12\/20 희망 · 0원/);
  assert.match(first.textContent, /호주 · 통역 필요 · 등록 12\/17/);
  assert.match(second.textContent, /금액 미입력/);
  assert.deepEqual(first.querySelectorAll('.mbx-resv-status').map(control => control.textContent),
    ['검토중', '확정', '방문완료', '취소']);
  assert.match(container.textContent, /지금 열린 대화 · 인스타그램/);
});

test('confirmed and automatically visited cards explain automatic processing and no-show correction', () => {
  const { container, renderList } = setup();
  const base = { name: 'Sample Customer', confirmedAt: '2026-12-19T16:10:00Z', visitDate: '2026-12-20' };
  renderList(container, context([
    { ...base, id: '1', status: 'confirmed' },
    { ...base, id: '2', status: 'visited', autoVisited: true }
  ]), {});
  const [confirmed, visited] = container.querySelectorAll('.mbx-resv-card');
  assert.match(confirmed.textContent, /방문일이 지나면 자동 방문완료 처리 대상이 됩니다/);
  assert.equal(confirmed.querySelector('.mbx-resv-card-link').textContent, '일시 변경');
  assert.equal(visited.querySelector('.mbx-resv-card-auto').textContent, '자동');
  assert.match(visited.textContent, /방문일\(12\/20\).*취소\(노쇼\)/);
});

test('empty, login and query-failure notices differ and delegate their actions', () => {
  const { container, renderList } = setup();
  const calls = [];
  const actions = { openOptions: () => calls.push('options'), retry: () => calls.push('retry') };
  renderList(container, context([]), actions);
  assert.match(container.textContent, /이 대화의 예약 0건/);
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
    preferred: [{ date: '2026-12-20', at: null }], confirmedAt: '2026-12-19T16:10:00Z',
    registeredDate: '2026-12-17', amount: 250000,
    items: [{ name: '<script>시술</script>', unitPrice: 150000, qty: 2, eventMonth: '2026-12' }]
  }, { openWeb() {} });
  assert.equal(container.querySelector('img'), null);
  assert.equal(container.querySelector('script'), null);
  assert.deepEqual(container.querySelectorAll('dd').map(field => field.textContent),
    ['<img src=x> · 왓츠앱', '방문완료자동', '12/20', '12/20 01:10', '250,000원 (시술 1개)', '12/17']);
  assert.match(container.querySelector('.mbx-resv-detail-line').textContent, /<script>시술<\/script>12월 이벤트 × 2.*300,000원/);
  assert.deepEqual(container.querySelectorAll('button').map(control => control.textContent), ['웹에서 열기']);
});
