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
  assert.match(first.textContent, /12\/20 희망 · 0원/);
  assert.match(first.textContent, /검토중 · 호주 · 통역 필요 · 등록 12\/17/);
  assert.match(second.textContent, /금액 미입력/);
  const buttons = card => card.querySelectorAll('.mbx-resv-statuses button')
    .map(control => [control.textContent, control.disabled, control.classList.contains('mbx-resv-primary')]);
  assert.deepEqual(buttons(first), [['정산', false, false], ['일정 확정', false, true], ['예약 취소', false, false]]);
  // 정산 전에는 일정을 확정할 수 없고 정산이 주 동작이 된다.
  assert.deepEqual(buttons(second), [['정산', false, true], ['일정 확정', true, false], ['예약 취소', false, false]]);
  assert.match(second.textContent, /정산을 먼저 저장하세요/);
  assert.doesNotMatch(first.textContent, /정산을 먼저 저장하세요/);
  assert.match(container.textContent, /지금 열린 대화 · 인스타그램/);
});

test('confirmed and automatically visited cards explain automatic processing and no-show correction', () => {
  const { container, renderList } = setup();
  const base = { name: 'Sample Customer', confirmedAt: '2026-12-19T16:10:00Z', visitDate: '2026-12-20', amount: 100 };
  renderList(container, context([
    { ...base, id: '1', status: 'confirmed' },
    { ...base, id: '2', status: 'visited', autoVisited: true }
  ]), {});
  const [confirmed, visited] = container.querySelectorAll('.mbx-resv-card');
  assert.match(confirmed.textContent, /방문일이 지나면 자동 방문완료 처리 대상이 됩니다/);
  const labels = card => card.querySelectorAll('.mbx-resv-statuses button').map(control => control.textContent);
  assert.deepEqual(labels(confirmed), ['정산', '방문완료', '일정 변경', '예약 취소']);
  assert.equal(visited.querySelector('.mbx-resv-card-auto').textContent, '자동');
  assert.match(visited.textContent, /방문일\(12\/20\).*예약 취소에서 노쇼를 선택하세요/);
  assert.deepEqual(labels(visited), ['정산', '예약 취소']);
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
