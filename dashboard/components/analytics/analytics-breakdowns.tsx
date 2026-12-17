import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { AnalyticsBasis, BreakdownRows, DimensionRow } from '@/domain/metrics';
import { ANALYTICS_BASIS_LABELS, formatCount, formatRatio, formatWon } from './analytics-cards';

const TABS = [
  { key: 'nationality', label: '국적', title: '국적별' },
  { key: 'procedure', label: '시술', title: '시술별 매출' },
  { key: 'channel', label: '채널', title: '채널별' },
  { key: 'demographic', label: '성별·연령', title: '성별·연령대별' },
] as const;

const CHANNEL_LABELS = { instagram_direct: '인스타그램', wec: '왓츠앱', all: '통합' };

type BasisLabel = typeof ANALYTICS_BASIS_LABELS[AnalyticsBasis];

function Column({ label, basis }: { label: string; basis: string }) {
  return <>{label} <span className="block text-xs font-normal text-muted-foreground">{basis}</span></>;
}

function BreakdownTable({ name, headers, children, footer }: {
  name: string;
  headers: ReactNode[];
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table aria-label={name} className="w-full whitespace-nowrap text-sm tabular-nums [&_td]:px-3 [&_td]:py-2 [&_td]:text-right [&_th]:px-3 [&_th]:py-2 [&_th[scope=col]]:text-right [&_th[scope=col]:first-child]:text-left [&_th[scope=row]]:text-left [&_th[scope=row]]:font-medium [&_tr]:border-b">
        <thead className="bg-muted/70">
          <tr>{headers.map((header, index) => <th scope="col" key={index}>{header}</th>)}</tr>
        </thead>
        {children}
        {footer && <tfoot className="bg-muted/70 font-semibold">{footer}</tfoot>}
      </table>
    </div>
  );
}

function DimensionTable({ name, label, groups, basis, showInterpreter }: {
  name: string;
  label: string;
  groups: Array<{ title?: string; rows: Array<DimensionRow & { interpreterRequired?: number }> }>;
  basis: BasisLabel;
  showInterpreter?: boolean;
}) {
  const headers = [label, <Column key="registered" label="예약 등록" basis="등록일" />, '예약 비중'];
  if (showInterpreter) headers.push('통역 필요');
  headers.push(<Column key="visited" label="방문완료" basis={basis} />, <Column key="revenue" label="매출" basis={basis} />, <Column key="averageTicket" label="객단가" basis={basis} />);
  return (
    <BreakdownTable name={name} headers={headers}>
      {groups.map(({ title, rows }) => (
        <tbody key={title ?? label}>
          {title && <tr className="bg-muted/40"><th scope="rowgroup" colSpan={headers.length} className="text-left">{title}</th></tr>}
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{formatCount(row.registered)}</td>
              <td>{formatRatio(row.share)}</td>
              {showInterpreter && <td>{formatCount(row.interpreterRequired ?? 0)}</td>}
              <td>{formatCount(row.visited)}</td>
              <td>{formatWon(row.revenue)}</td>
              <td>{formatWon(row.averageTicket)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={headers.length}>이 기간에 표시할 예약이 없습니다.</td></tr>}
        </tbody>
      ))}
    </BreakdownTable>
  );
}

function ProcedureTable({ procedure, basis }: { procedure: BreakdownRows['procedure']; basis: BasisLabel }) {
  const headers = [
    '시술', <Column key="reservations" label="예약 수" basis="이 시술이 든 방문완료" />, '수량', <Column key="revenue" label="매출" basis={basis} />,
    '매출 비중', '평균 단가', <Column key="eventCount" label="이벤트 가격" basis="적용 건수" />,
  ];
  return (
    <BreakdownTable name="시술별 매출" headers={headers}
      footer={<tr><th scope="row" colSpan={3}>합계</th><td>{formatWon(procedure.totalRevenue)}</td><td colSpan={3} /></tr>}>
      <tbody>
        {procedure.rows.map((row) => (
          <tr key={`${row.kind}:${row.label}`}>
            <th scope="row">{row.label}</th>
            <td>{formatCount(row.reservations)}</td>
            <td>{row.quantity === null ? '–' : formatCount(row.quantity)}</td>
            <td>{formatWon(row.revenue)}</td>
            <td>{formatRatio(row.share)}</td>
            <td>{formatWon(row.averageUnitPrice)}</td>
            <td>{row.eventCount ? formatCount(row.eventCount) : '–'}</td>
          </tr>
        ))}
        {procedure.rows.length === 0 && <tr><td colSpan={headers.length}>이 기간에 시술이 든 방문완료 예약이 없습니다.</td></tr>}
      </tbody>
    </BreakdownTable>
  );
}

function ChannelTable({ rows, basis }: { rows: BreakdownRows['channel']; basis: BasisLabel }) {
  const headers = [
    '채널', '인입', <Column key="registered" label="예약 등록" basis="등록일" />, '인입 대비 예약률', <Column key="visited" label="방문완료" basis={basis} />,
    <Column key="revenue" label="매출" basis={basis} />, <Column key="averageTicket" label="객단가" basis={basis} />, <Column key="revenuePerInbound" label="인입당 매출" basis="등록일" />,
  ];
  return (
    <BreakdownTable name="채널별" headers={headers}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.channel} className={row.channel === 'all' ? 'bg-muted/70 font-semibold' : undefined}>
            <th scope="row">{CHANNEL_LABELS[row.channel]}</th>
            <td>{formatCount(row.inbound)}</td>
            <td>{formatCount(row.registered)}</td>
            <td>{formatRatio(row.bookingRate)}</td>
            <td>{formatCount(row.visited)}</td>
            <td>{formatWon(row.revenue)}</td>
            <td>{formatWon(row.averageTicket)}</td>
            <td>{formatWon(row.revenuePerInbound)}</td>
          </tr>
        ))}
      </tbody>
    </BreakdownTable>
  );
}

export function AnalyticsBreakdowns({ breakdowns, basis }: { breakdowns: BreakdownRows; basis: AnalyticsBasis }) {
  const [index, setIndex] = useState(0);
  const id = useId();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const active = TABS[index];
  const basisLabel = ANALYTICS_BASIS_LABELS[basis];
  const basisExplanation = `예약 등록은 등록일, 방문완료·매출·객단가는 ${basisLabel} 기준입니다.`;

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const last = TABS.length - 1;
    const navigation: Partial<Record<string, number>> = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index + last) % TABS.length,
      Home: 0,
      End: last,
    };
    const next = navigation[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    setIndex(next);
    tabs.current[next]?.focus();
  }

  const titles = {
    nationality: `폼의 국적으로 나눕니다. 국적이 10개 이상이면 예약이 많은 8개국과 그 외를 표시합니다. 통역 필요는 폼에서 통역을 원한 예약 수입니다. ${basisExplanation}`,
    procedure: `${basisLabel} 기준 방문완료 예약의 시술 목록과 현장에서 더하거나 할인한 금액을 합산했습니다.`,
    channel: `채널 필터를 바꿔도 두 채널과 통합 수치를 모두 표시합니다. 인입당 매출은 등록일 기준 매출 ÷ 인입입니다. ${basisExplanation}`,
    demographic: `폼의 성별과 생년월일로 나눕니다. 나이는 오늘 기준 만 나이입니다. ${basisExplanation}`,
  };

  return (
    <section aria-labelledby={`${id}-heading`} className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-heading`} className="text-sm font-semibold">{active.title}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{titles[active.key]}</p>
        </div>
        <div role="tablist" aria-label="나눠 보기" className="flex flex-wrap gap-1">
          {TABS.map(({ key, label }, tabIndex) => (
            <Button key={key} ref={(element) => { tabs.current[tabIndex] = element; }} role="tab"
              type="button" size="sm" variant={index === tabIndex ? 'default' : 'outline'}
              id={`${id}-${key}`} aria-selected={index === tabIndex} aria-controls={`${id}-panel-${key}`}
              tabIndex={index === tabIndex ? 0 : -1} onClick={() => setIndex(tabIndex)} onKeyDown={handleTabKey}>{label}</Button>
          ))}
        </div>
      </div>
      {TABS.filter(({ key }) => key !== active.key).map(({ key }) => (
        <div key={key} id={`${id}-panel-${key}`} role="tabpanel" aria-labelledby={`${id}-${key}`} hidden />
      ))}
      <div key={active.key} id={`${id}-panel-${active.key}`} role="tabpanel" aria-labelledby={`${id}-${active.key}`} tabIndex={0}>
        {active.key === 'nationality' && (
          <DimensionTable name="국적별" label="국적" groups={[{ rows: breakdowns.nationality }]} basis={basisLabel} showInterpreter />
        )}
        {active.key === 'procedure' && <ProcedureTable procedure={breakdowns.procedure} basis={basisLabel} />}
        {active.key === 'channel' && <ChannelTable rows={breakdowns.channel} basis={basisLabel} />}
        {active.key === 'demographic' && (
          <DimensionTable name="성별·연령대별" label="구분" basis={basisLabel}
            groups={[{ title: '성별', rows: breakdowns.demographic.gender }, { title: '연령대', rows: breakdowns.demographic.age }]} />
        )}
      </div>
    </section>
  );
}
