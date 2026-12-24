import type { DateRange } from './detection';
import type { Channel, ChannelFilter, InboundCell, UnnamedDay } from './inbound';
import { kstDateOf } from './kst';
import type { MonthWeek } from './period';
import type { Reservation } from './schemas/reservation';

export type AnalyticsRow = Pick<Reservation,
  'id' | 'channel' | 'status' | 'registeredDate' | 'visitDate' | 'amount' | 'items' |
  'nationality' | 'gender' | 'birthDate' | 'interpreterRequired' | 'cancelReason' |
  'everConfirmed' | 'everVisited'>;

export interface AnalyticsInput {
  reservations: AnalyticsRow[];
  cells: InboundCell[];
  unnamed: UnnamedDay[];
  beats: Date[];
}

export type AnalyticsBasis = 'registered' | 'visit';
export type FunnelMode = 'current' | 'reached';

export interface AnalyticsFilter extends DateRange {
  basis: AnalyticsBasis;
  channel: ChannelFilter;
}

export interface AnalyticsCards {
  inbound: number;
  instagram: number;
  whatsapp: number;
  registered: number;
  bookingRate: number | null;
  revenueOccurred: number;
  revenueOccurrenceRate: number | null;
  confirmed: number;
  visited: number;
  revenue: string;
  paidVisits: number;
  averageTicket: string | null;
}

type Delta<Value> = { kind: 'percent' | 'percentagePoint'; value: number; previousValue: Value } | null;
export interface AnalyticsDeltas {
  inbound: Delta<number>;
  registered: Delta<number>;
  bookingRate: Delta<number>;
  visited: Delta<number>;
  confirmedOrVisited: Delta<number>;
  revenue: Delta<string>;
  averageTicket: Delta<string>;
}

export type FunnelKey = 'inbound' | 'reviewing' | 'confirmed' | 'visited' | 'cancelled';
export interface FunnelStep {
  key: FunnelKey;
  count: number;
  denominator: 'registered' | null;
  rate: number | null;
}

export interface AnalyticsRange extends DateRange {
  dayCount: number;
}

export interface AnalyticsBucket extends AnalyticsRange {
  key: string;
  partial: boolean;
  ongoing: boolean;
  week: MonthWeek | null;
}

export interface AnalyticsInboundPoint extends AnalyticsBucket {
  instagram: number;
  whatsapp: number;
  unnamed: number;
  lowDetectionDays: number;
}

export interface AnalyticsPerformancePoint extends AnalyticsBucket {
  visited: number;
  revenue: string;
  visitsWithoutAmount: number;
}

export interface AnalyticsSeries {
  inbound: AnalyticsInboundPoint[];
  performance: AnalyticsPerformancePoint[];
}

export interface AnalyticsTableRow extends AnalyticsInboundPoint {
  inbound: number;
  detectedMinutes: number;
  averageDetectedMinutes: number;
  registered: number;
  visited: number;
  revenue: string;
}

export interface AnalyticsHeatmap {
  weekdays: Array<{
    weekday: number;
    days: number;
    counts: number[];
    averages: number[];
    total: number;
    average: number;
  }>;
  total: number;
  peak: { weekday: number; hour: number; average: number } | null;
  busiestWeekday: { weekday: number; average: number } | null;
  overnight: { count: number; rate: number | null };
}

export interface AnalyticsNotices {
  unnamed: number;
  visitsWithoutAmount: number;
  pendingVisits: number;
  lowDetectionDays: number;
}

export interface DimensionRow {
  label: string;
  registered: number;
  share: number | null;
  visited: number;
  revenue: string;
  averageTicket: string | null;
}

interface NationalityRow extends DimensionRow {
  interpreterRequired: number;
}

export type ProcedureKind = 'catalog' | 'discount' | 'addition' | 'manual';
interface ProcedureRow {
  label: string;
  kind: ProcedureKind;
  reservations: number;
  quantity: number | null;
  revenue: string;
  share: number | null;
  averageUnitPrice: string | null;
  eventCount: number;
}

interface ChannelRow {
  channel: ChannelFilter;
  inbound: number;
  registered: number;
  bookingRate: number | null;
  visited: number;
  revenue: string;
  averageTicket: string | null;
  revenuePerInbound: string | null;
}

export interface BreakdownRows {
  nationality: NationalityRow[];
  procedure: { rows: ProcedureRow[]; totalRevenue: string };
  channel: ChannelRow[];
  demographic: { gender: DimensionRow[]; age: DimensionRow[] };
}

export interface AnalyticsResponse {
  range: AnalyticsRange;
  previousRange: AnalyticsRange | null;
  cards: AnalyticsCards;
  deltas: AnalyticsDeltas;
  notices: AnalyticsNotices;
  series: AnalyticsSeries;
  heatmap: AnalyticsHeatmap;
  funnel: FunnelStep[];
  breakdowns: BreakdownRows;
  table: AnalyticsTableRow[];
}

export function basisDateOf(row: AnalyticsRow, basis: AnalyticsBasis): string | null {
  return basis === 'registered' ? row.registeredDate : row.visitDate;
}

export function hasPaidAmount(row: Pick<AnalyticsRow, 'amount'>): boolean {
  return row.amount !== null && row.amount > 0;
}

export function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

export function inAnalyticsRange(date: string | null, range: DateRange): boolean {
  return date !== null && date >= range.from && date <= range.to;
}

export function isAnalyticsChannel(channel: Channel, filter: ChannelFilter): boolean {
  return filter === 'all' || filter === channel;
}

export function isRegistered(row: AnalyticsRow, filter: AnalyticsFilter): boolean {
  return isAnalyticsChannel(row.channel, filter.channel) && inAnalyticsRange(row.registeredDate, filter);
}

export function isVisited(row: AnalyticsRow, filter: AnalyticsFilter): boolean {
  return row.status === 'visited' && isAnalyticsChannel(row.channel, filter.channel)
    && inAnalyticsRange(basisDateOf(row, filter.basis), filter);
}

export function isConfirmedAwaitingVisit(row: AnalyticsRow, filter: AnalyticsFilter): boolean {
  return row.status === 'confirmed' && isAnalyticsChannel(row.channel, filter.channel)
    && inAnalyticsRange(basisDateOf(row, filter.basis), filter);
}

export function hasAnalyticsData(input: AnalyticsInput, filter: AnalyticsFilter): boolean {
  return input.reservations.some((row) => isRegistered(row, filter) || isVisited(row, filter) || isConfirmedAwaitingVisit(row, filter))
    || input.cells.some(({ date, channel }) => inAnalyticsRange(date, filter) && isAnalyticsChannel(channel, filter.channel))
    || input.unnamed.some(({ date, channel }) => inAnalyticsRange(date, filter) && isAnalyticsChannel(channel, filter.channel))
    || input.beats.some((beat) => inAnalyticsRange(kstDateOf(beat), filter));
}

/** 전체 합계를 정수로 유지하고 JavaScript의 Math.round와 같은 방향으로 원 단위를 반올림한다. */
export function roundedWon(total: bigint, count: number): string | null {
  if (count === 0) return null;

  const divisor = BigInt(count);
  const remainder = total % divisor;
  const whole = total / divisor;
  if (remainder * 2n >= divisor) return (whole + 1n).toString();
  if (remainder * 2n < -divisor) return (whole - 1n).toString();
  return whole.toString();
}

function inboundCounts(cells: InboundCell[], filter: AnalyticsFilter) {
  let instagram = 0;
  let whatsapp = 0;
  for (const { date, channel, count } of cells) {
    if (!inAnalyticsRange(date, filter) || !isAnalyticsChannel(channel, filter.channel)) continue;

    if (channel === 'instagram_direct') instagram += count;
    else whatsapp += count;
  }
  return { inbound: instagram + whatsapp, instagram, whatsapp };
}

function isConfirmed(row: AnalyticsRow): boolean {
  return row.status === 'confirmed' || row.status === 'visited';
}

function hasRevenueOccurred(row: AnalyticsRow): boolean {
  return isConfirmed(row) && hasPaidAmount(row);
}

export function cards(input: AnalyticsInput, filter: AnalyticsFilter): AnalyticsCards {
  const counts = inboundCounts(input.cells, filter);
  let registered = 0;
  let revenueOccurred = 0;
  let visited = 0;
  let confirmed = 0;
  let paidVisits = 0;
  let revenue = 0n;

  for (const row of input.reservations) {
    if (isRegistered(row, filter)) {
      registered++;
      if (hasRevenueOccurred(row)) revenueOccurred++;
    }
    if (isConfirmedAwaitingVisit(row, filter)) confirmed++;
    if (isVisited(row, filter)) {
      visited++;
      revenue += BigInt(row.amount ?? 0);
      if (hasPaidAmount(row)) paidVisits++;
    }
  }

  return {
    ...counts,
    registered,
    bookingRate: ratio(registered, counts.inbound),
    revenueOccurred,
    revenueOccurrenceRate: ratio(revenueOccurred, counts.inbound),
    confirmed,
    visited,
    revenue: revenue.toString(),
    paidVisits,
    averageTicket: roundedWon(revenue, paidVisits),
  };
}

function percentChange(current: number, previous: number): Delta<number> {
  const change = ratio(current - previous, previous);
  return change === null ? null : { kind: 'percent', value: change * 100, previousValue: previous };
}

function moneyChange(current: AnalyticsCards, previous: AnalyticsCards): Delta<string> {
  const prior = BigInt(previous.revenue);
  if (prior === 0n) return null;

  return {
    kind: 'percent',
    value: Number(BigInt(current.revenue) - prior) / Number(prior) * 100,
    previousValue: previous.revenue,
  };
}

function averageChange(current: AnalyticsCards, previous: AnalyticsCards): Delta<string> {
  if (!current.paidVisits || !previous.paidVisits || previous.averageTicket === null) return null;

  // 공통 분모로 바꿔 원 단위 반올림 전의 객단가 차이를 계산한다.
  const prior = BigInt(previous.revenue) * BigInt(current.paidVisits);
  if (prior === 0n) return null;

  const next = BigInt(current.revenue) * BigInt(previous.paidVisits);
  return {
    kind: 'percent',
    value: Number(next - prior) / Number(prior) * 100,
    previousValue: previous.averageTicket,
  };
}

export function deltas(
  cur: AnalyticsInput,
  prev: AnalyticsInput | null,
  filter: AnalyticsFilter,
  previousRange: DateRange = filter,
): AnalyticsDeltas {
  const previousFilter = { ...filter, from: previousRange.from, to: previousRange.to };
  if (prev === null || !hasAnalyticsData(prev, previousFilter)) {
    return { inbound: null, registered: null, bookingRate: null, visited: null, confirmedOrVisited: null, revenue: null, averageTicket: null };
  }

  const current = cards(cur, filter);
  const previous = cards(prev, previousFilter);
  const visitsComparable = filter.basis === 'visit';
  return {
    inbound: percentChange(current.inbound, previous.inbound),
    registered: percentChange(current.registered, previous.registered),
    bookingRate: current.bookingRate === null || previous.bookingRate === null ? null : {
      kind: 'percentagePoint',
      value: (current.bookingRate - previous.bookingRate) * 100,
      previousValue: previous.bookingRate,
    },
    visited: visitsComparable ? percentChange(current.visited, previous.visited) : null,
    confirmedOrVisited: visitsComparable
      ? percentChange(current.confirmed + current.visited, previous.confirmed + previous.visited) : null,
    revenue: visitsComparable ? moneyChange(current, previous) : null,
    averageTicket: visitsComparable ? averageChange(current, previous) : null,
  };
}

export function funnel(input: AnalyticsInput, filter: AnalyticsFilter, mode: FunnelMode): FunnelStep[] {
  const { inbound } = inboundCounts(input.cells, filter);
  let registered = 0;
  const counts = { reviewing: 0, confirmed: 0, visited: 0, cancelled: 0 };
  for (const row of input.reservations) {
    if (!isRegistered(row, filter)) continue;
    registered++;
    if (row.status === 'reviewing' || row.status === 'cancelled') counts[row.status]++;
    if (mode === 'reached' ? row.everConfirmed : row.status === 'confirmed') counts.confirmed++;
    if (mode === 'reached' ? row.everVisited : row.status === 'visited') counts.visited++;
  }

  const steps: FunnelStep[] = [{ key: 'inbound', count: inbound, denominator: null, rate: null }];
  for (const key of ['reviewing', 'confirmed', 'visited', 'cancelled'] as const) {
    steps.push({ key, count: counts[key], denominator: 'registered', rate: ratio(counts[key], registered) });
  }
  return steps;
}
