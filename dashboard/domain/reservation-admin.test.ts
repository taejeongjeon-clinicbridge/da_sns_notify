import { describe, expect, it } from 'vitest';
import { ALL_DATES, listPage, summarize, type AdminFilter, type AdminRow } from './reservation-admin';

const TODAY = '2026-12-17';
const FILTER: AdminFilter = { from: '2026-12-16', to: '2026-12-17', channel: 'wec', basis: 'booking' };

function row(id: string, fields: Partial<AdminRow> = {}): AdminRow {
  return {
    id,
    channel: 'wec',
    status: 'reviewing',
    name: 'Sara Kim',
    threadCustomerName: null,
    phoneDigits: '82105550123',
    registeredAt: '2026-12-16T01:00:00Z',
    registeredDate: '2026-12-16',
    confirmedAt: null,
    visitDate: null,
    preferred1Date: '2026-12-17',
    amount: null,
    cancelReason: null,
    needsCheck: false,
    ...fields,
  };
}

it('전체 기간에는 미래 확정 건과 날짜 미정 건을 함께 집계하고 예약 확정 탭은 확정 건만 표시한다', () => {
  const rows = [
    row('future', { status: 'confirmed', confirmedAt: '2027-10-27T01:00:00Z' }),
    row('no-date', { preferred1Date: null }),
  ];
  const filter = { ...FILTER, ...ALL_DATES };
  expect(summarize(rows, filter, TODAY).statusBar).toMatchObject({ total: 2, confirmed: 1 });
  expect(listPage(rows, { ...filter, tab: 'all' }, TODAY).ids).toEqual(['future', 'no-date']);
  expect(listPage(rows, { ...filter, tab: 'confirmed' }, TODAY).ids).toEqual(['future']);
  expect(listPage(rows, { ...FILTER, tab: 'confirmed' }, TODAY).ids).toEqual([]);
});

describe('summarize', () => {
  it('선택 범위의 금액과 현황, 채널 전체의 기간 밖 검토중과 응대 지연을 계산한다', () => {
    const rows = [
      row('confirmed', { status: 'confirmed', amount: 300 }),
      row('visited', { status: 'visited', visitDate: '2026-12-16', amount: 100 }),
      row('zero', { status: 'confirmed', amount: 0 }),
      row('discount', { status: 'visited', visitDate: '2026-12-16', amount: -50 }),
      row('missing', { status: 'confirmed' }),
      row('cancel', { status: 'cancelled', cancelReason: 'customer_request', amount: 100 }),
      row('no-show', { status: 'cancelled', cancelReason: 'no_show' }),
      row('review', { amount: 500 }),
      row('late-outside', { preferred1Date: '2026-12-15', amount: 600 }),
      row('no-date', { preferred1Date: null }),
      row('other-channel', { channel: 'instagram_direct', preferred1Date: '2027-03-01' }),
    ];

    expect(summarize(rows, FILTER, TODAY)).toEqual({
      maxBookingDate: '2027-03-01',
      revenue: { total: 350, visited: 50, confirmed: 300 },
      paidCount: 2, avgTicket: 175, noAmountCount: 1,
      reviewing: { count: 1, amount: 500 },
      reviewingOutsideRange: 2, noBookingDateCount: 1, lateCount: 1,
      statusBar: { total: 8, visited: 2, confirmed: 3, reviewing: 1, cancelled: 1, noShow: 1 },
      cancelRate: 2 / 8, noShowRate: 1 / 3,
    });
    expect(summarize(rows, { ...FILTER, basis: 'registered' }, TODAY)).toMatchObject({
      reviewing: { count: 3, amount: 1100 }, reviewingOutsideRange: 0, noBookingDateCount: 0,
    });
    const searched = { ...FILTER, tab: 'late' as const, q: 'Kim' };
    expect(summarize(rows, searched, TODAY)).toEqual(summarize(rows, FILTER, TODAY));
  });

  it('비율과 객단가를 나눌 수 있는 건수가 없으면 null을 쓴다', () => {
    expect(summarize([], FILTER, TODAY)).toMatchObject({
      maxBookingDate: null, avgTicket: null, noShowRate: null, cancelRate: null,
    });
    expect(summarize([row('zero', { status: 'confirmed', amount: 0 })], FILTER, TODAY)).toMatchObject({
      avgTicket: null, noShowRate: null, cancelRate: 0,
    });
  });
});

describe('listPage', () => {
  const rows = [
    row('new', { registeredAt: '2026-12-17T03:00:00Z', registeredDate: TODAY }),
    row('middle', { preferred1Date: '2026-12-16', status: 'confirmed' }),
    row('zero', { preferred1Date: '2026-12-16', status: 'visited', visitDate: '2026-12-16', amount: 0 }),
    row('late-b', { preferred1Date: '2026-12-15', name: 'Mia', phoneDigits: '821033332222' }),
    row('late-a', { preferred1Date: null, registeredAt: '2026-12-10T01:00:00Z', registeredDate: '2026-12-10' }),
    row('late-c', { preferred1Date: null, registeredAt: '2026-12-10T01:00:00Z', registeredDate: '2026-12-10' }),
    row('other', { channel: 'instagram_direct' }),
  ];

  it('일반 탭은 기간을 따르고 응대 지연은 기간 전체에서 가장 오래된 등록부터 보인다', () => {
    expect(listPage(rows, { ...FILTER, tab: 'all', q: '   ' }, TODAY)).toEqual({
      ids: ['new', 'zero', 'middle'], total: 3, page: 1, focus: null,
      tabCounts: { all: 3, reviewing: 1, confirmed: 1, visited: 1, cancelled: 0, no_amount: 1, late: 3 },
    });
    expect(listPage(rows, { ...FILTER, tab: 'late' }, TODAY).ids).toEqual(['late-a', 'late-c', 'late-b']);
    expect(listPage(rows, { ...FILTER, tab: 'no_amount' }, TODAY).ids).toEqual(['middle']);
  });

  it('검색은 채널을 유지하고 기간 밖 예약을 이름·전화번호로 찾는다', () => {
    const search = (q: string) => listPage(rows, { ...FILTER, tab: 'all', q }, TODAY);
    expect(search('  sARA  ')).toMatchObject({
      ids: ['new', 'zero', 'middle', 'late-c', 'late-a'],
      tabCounts: { all: 5, late: 2 },
    });
    expect(search('33-33 22')).toMatchObject({ ids: ['late-b'], tabCounts: { all: 1, late: 1 } });
    expect(search('nosuchname')).toMatchObject({ ids: [], total: 0, page: 1 });
  });

  it('같은 닉네임을 쓰는 동반 예약을 기간과 무관하게 찾고 채널과 상태를 유지한다', () => {
    const party = [
      row('a', { threadCustomerName: 'MyGuest55', preferred1Date: null }),
      row('b', { threadCustomerName: 'myguest55', status: 'confirmed' }),
      row('c', { threadCustomerName: 'myguest55', channel: 'instagram_direct' }),
      row('d'),
    ];
    const query = { ...FILTER, q: ' GUEST55 ' };
    expect(listPage(party, { ...query, tab: 'all' }, TODAY).ids).toEqual(['b', 'a']);
    expect(listPage(party, { ...query, tab: 'confirmed' }, TODAY).ids).toEqual(['b']);
  });

  it('검색 중에도 정렬은 선택한 기준을 따르고 예약일이 없는 행은 뒤로 간다', () => {
    const query = { ...FILTER, tab: 'all' as const, q: 'Sara' };
    expect(listPage(rows, query, TODAY).ids).toEqual(['new', 'zero', 'middle', 'late-c', 'late-a']);
    expect(listPage(rows, { ...query, basis: 'registered' }, TODAY).ids).toEqual([
      'new', 'zero', 'middle', 'late-c', 'late-a',
    ]);
    const extra = row('newer-registration', {
      preferred1Date: '2026-12-15', registeredAt: '2026-12-17T05:00:00Z', registeredDate: TODAY,
    });
    expect(listPage([...rows, extra], { ...query, basis: 'registered' }, TODAY).ids[0]).toBe(extra.id);
  });

  it('같은 기준일이면 등록 시각을, 등록 시각까지 같으면 ID를 사용한다', () => {
    const ordered = [
      row('b'),
      row('a', { registeredAt: '2026-12-16T02:00:00Z' }),
      row('c'),
    ];
    expect(listPage(ordered, { ...FILTER, tab: 'all' }, TODAY).ids).toEqual(['a', 'c', 'b']);
  });

  it('21건의 마지막 쪽을 계산하고 선택한 예약을 해당 쪽에서 연다', () => {
    const many = Array.from({ length: 21 }, (_, i) => row(String(i).padStart(2, '0')));
    const query = { ...FILTER, tab: 'all' as const };
    expect(listPage(many, { ...query, page: 99 }, TODAY)).toMatchObject({ total: 21, page: 2, ids: ['00'] });
    expect(listPage(many, { ...query, focusId: '00' }, TODAY)).toMatchObject({
      page: 2, ids: ['00'], focus: { found: true, registeredDate: '2026-12-16' },
    });
  });

  it('선택한 예약이 현재 조건 밖이거나 없으면 1쪽으로 돌아간다', () => {
    const query = { ...FILTER, tab: 'all' as const, page: 3 };
    expect(listPage(rows, { ...query, focusId: 'late-b' }, TODAY, 1)).toMatchObject({
      page: 1, focus: { found: false, registeredDate: '2026-12-16' },
    });
    expect(listPage(rows, { ...query, focusId: 'missing-id' }, TODAY, 1)).toMatchObject({
      page: 1, focus: { found: false, registeredDate: null },
    });
    expect(listPage([], query, TODAY)).toMatchObject({ page: 1, ids: [], focus: null });
  });
});

describe('예약 목록 열 정렬', () => {
  const query = { ...ALL_DATES, basis: 'booking', channel: 'all', tab: 'all' } as const;
  const rows = [
    row('a', { nameKo: '가영', threadCustomerName: 'user2', preferred1At: '2026-12-17T02:00:00Z', amount: 0 }),
    row('b', { nameKo: '나영', threadCustomerName: 'user10', channel: 'instagram_direct', amount: 3000,
      status: 'confirmed', registeredAt: '2026-12-16T02:00:00Z', confirmedAt: '2026-12-17T01:00:00Z' }),
  ];

  it.each([
    ['no', 'b'], ['nickname', 'a'], ['name', 'a'], ['channel', 'a'],
    ['registered', 'a'], ['booking', 'b'], ['status', 'a'], ['amount', 'a'],
  ] as const)('%s 열에서 양방향으로 정렬한다', (column, first) => {
    const ascending = listPage(rows, { ...query, sort: { column, direction: 'asc' } }, TODAY);
    const descending = listPage(rows, { ...query, sort: { column, direction: 'desc' } }, TODAY);
    expect(ascending.ids[0]).toBe(first);
    expect(descending.ids).toEqual([...ascending.ids].reverse());
  });

  it('검색 결과를 먼저 정렬한 뒤 페이지를 나누고 빈 값은 양방향 모두 끝에 둔다', () => {
    const data = [...rows, row('missing', { preferred1Date: null }), row('other', { name: 'Other', amount: 100 })];
    for (const column of ['amount', 'nickname', 'booking'] as const) {
      for (const direction of ['asc', 'desc'] as const) {
        const filter = { ...query, q: 'Sara', sort: { column, direction } };
        expect(listPage(data, { ...filter, page: 2 }, TODAY, 2)).toMatchObject({ total: 3, ids: ['missing'] });
        expect(listPage(data, { ...filter, focusId: 'missing' }, TODAY, 2).page).toBe(2);
      }
    }
  });
});

it('확인필요 열을 처음 누르면 확인이 필요한 예약부터 정렬한다', () => {
  const rows = [row('plain'), row('flagged', { needsCheck: true })];
  const ids = (direction: 'asc' | 'desc') =>
    listPage(rows, { ...FILTER, tab: 'all', sort: { column: 'check', direction } }, TODAY).ids;
  expect(ids('asc')).toEqual(['flagged', 'plain']);
  expect(ids('desc')).toEqual(['plain', 'flagged']);
});
