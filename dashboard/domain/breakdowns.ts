import { CHANNELS } from './inbound';
import { ageOn } from './kst';
import {
  cards, hasPaidAmount, isRegistered, isVisited, ratio, roundedWon,
  type AnalyticsFilter, type AnalyticsInput, type AnalyticsRow,
  type BreakdownRows, type DimensionRow, type ProcedureKind,
} from './metrics';
import type { Item } from './schemas/reservation';

interface DimensionTotals {
  label: string;
  registered: number;
  interpreterRequired: number;
  visited: number;
  revenue: bigint;
  paidVisits: number;
}

const UNKNOWN = '모름';

function dimensionTotals(label: string): DimensionTotals {
  return { label, registered: 0, interpreterRequired: 0, visited: 0, revenue: 0n, paidVisits: 0 };
}

function groupRows(
  input: AnalyticsInput,
  filter: AnalyticsFilter,
  labelOf: (row: AnalyticsRow) => string,
): { groups: Map<string, DimensionTotals>; totalRegistered: number } {
  const groups = new Map<string, DimensionTotals>();
  let totalRegistered = 0;

  for (const row of input.reservations) {
    const registered = isRegistered(row, filter);
    const visited = isVisited(row, filter);
    if (!registered && !visited) continue;

    const label = labelOf(row);
    let totals = groups.get(label);
    if (totals === undefined) {
      totals = dimensionTotals(label);
      groups.set(label, totals);
    }
    if (registered) {
      totalRegistered++;
      totals.registered++;
      if (row.interpreterRequired === 'yes') totals.interpreterRequired++;
    }
    if (visited) {
      totals.visited++;
      totals.revenue += BigInt(row.amount ?? 0);
      if (hasPaidAmount(row)) totals.paidVisits++;
    }
  }

  return { groups, totalRegistered };
}

function dimensionRow(totals: DimensionTotals, totalRegistered: number): DimensionRow {
  return {
    label: totals.label,
    registered: totals.registered,
    share: ratio(totals.registered, totalRegistered),
    visited: totals.visited,
    revenue: totals.revenue.toString(),
    averageTicket: roundedWon(totals.revenue, totals.paidVisits),
  };
}

function compareRevenueAndName(a: { revenue: bigint; label: string }, b: typeof a): number {
  if (a.revenue !== b.revenue) return a.revenue > b.revenue ? -1 : 1;

  return a.label.localeCompare(b.label, 'ko');
}

export function byNationality(input: AnalyticsInput, filter: AnalyticsFilter): BreakdownRows['nationality'] {
  const { groups, totalRegistered } = groupRows(input, filter, (row) => row.nationality.trim() || UNKNOWN);
  const unknown = groups.get(UNKNOWN);
  groups.delete(UNKNOWN);
  const countries = [...groups.values()].sort((a, b) => b.registered - a.registered || compareRevenueAndName(a, b));
  const visible = countries.length >= 10 ? countries.slice(0, 8) : countries;

  if (countries.length >= 10) {
    const rest = dimensionTotals(`그 외 ${countries.length - 8}개국`);
    for (const country of countries.slice(8)) {
      rest.registered += country.registered;
      rest.interpreterRequired += country.interpreterRequired;
      rest.visited += country.visited;
      rest.revenue += country.revenue;
      rest.paidVisits += country.paidVisits;
    }
    visible.push(rest);
  }
  if (unknown) visible.push(unknown);

  return visible.map((totals) => ({
    ...dimensionRow(totals, totalRegistered),
    interpreterRequired: totals.interpreterRequired,
  }));
}

function procedureGroup(item: Item): { label: string; kind: ProcedureKind } {
  if (!item.custom) return { label: item.name, kind: 'catalog' };
  if (item.unitPrice < 0) return { label: '현장 할인 (직접 항목)', kind: 'discount' };
  if (item.name.includes('추가')) return { label: '현장 추가 (직접 항목)', kind: 'addition' };
  return { label: '그 밖의 직접 항목', kind: 'manual' };
}

interface ProcedureTotals {
  label: string;
  kind: ProcedureKind;
  reservations: number;
  quantity: number;
  revenue: bigint;
  eventCount: number;
}

export function byProcedure(input: AnalyticsInput, filter: AnalyticsFilter): BreakdownRows['procedure'] {
  const groups = new Map<string, ProcedureTotals>();
  let totalRevenue = 0n;

  for (const row of input.reservations) {
    if (!isVisited(row, filter)) continue;

    const seen = new Set<string>();
    for (const item of row.items) {
      const { label, kind } = procedureGroup(item);
      const key = `${kind}:${label}`;
      let group = groups.get(key);
      if (group === undefined) {
        group = { label, kind, reservations: 0, quantity: 0, revenue: 0n, eventCount: 0 };
        groups.set(key, group);
      }
      if (!seen.has(key)) {
        group.reservations++;
        seen.add(key);
      }
      const revenue = BigInt(item.unitPrice) * BigInt(item.qty);
      totalRevenue += revenue;
      group.revenue += revenue;
      group.quantity += item.qty;
      if (item.eventMonth !== null) group.eventCount++;
    }
  }

  const sorted = [...groups.values()].sort((a, b) =>
    Number(b.kind === 'catalog') - Number(a.kind === 'catalog') || compareRevenueAndName(a, b));
  const rows = sorted.map(({ label, kind, reservations, quantity, revenue, eventCount }) => ({
    label,
    kind,
    reservations,
    quantity: kind === 'catalog' ? quantity : null,
    revenue: revenue.toString(),
    share: totalRevenue > 0n ? Number(revenue) / Number(totalRevenue) : null,
    averageUnitPrice: kind === 'catalog' ? roundedWon(revenue, quantity) : null,
    eventCount,
  }));

  return { rows, totalRevenue: totalRevenue.toString() };
}

export function byChannel(input: AnalyticsInput, filter: AnalyticsFilter): BreakdownRows['channel'] {
  return [...CHANNELS, 'all' as const].map((channel) => {
    const { inbound, registered, bookingRate, visited, revenue, averageTicket } = cards(input, { ...filter, channel });
    const registeredRevenue = filter.basis === 'registered' ? revenue
      : cards(input, { ...filter, channel, basis: 'registered' }).revenue;

    return {
      channel, inbound, registered, bookingRate, visited, revenue, averageTicket,
      revenuePerInbound: roundedWon(BigInt(registeredRevenue), inbound),
    };
  });
}

const GENDER_LABELS = { female: '여', male: '남', unknown: UNKNOWN };
const AGE_LABELS = ['20대 이하', '30대', '40대', '50대 이상', UNKNOWN];

function ageLabelOf({ birthDate }: AnalyticsRow, today: string): string {
  if (!birthDate || birthDate > today) return UNKNOWN;

  const age = ageOn(birthDate, today);
  if (age < 30) return AGE_LABELS[0];
  if (age < 40) return AGE_LABELS[1];
  if (age < 50) return AGE_LABELS[2];
  return AGE_LABELS[3];
}

export function byDemographic(input: AnalyticsInput, filter: AnalyticsFilter, today: string): BreakdownRows['demographic'] {
  const gender = groupRows(input, filter, (row) => GENDER_LABELS[row.gender]);
  const age = groupRows(input, filter, (row) => ageLabelOf(row, today));
  return {
    gender: Object.values(GENDER_LABELS).flatMap((label) => {
      const totals = gender.groups.get(label);
      return totals ? [dimensionRow(totals, gender.totalRegistered)] : [];
    }),
    age: AGE_LABELS.flatMap((label) => {
      const totals = age.groups.get(label);
      return totals ? [dimensionRow(totals, age.totalRegistered)] : [];
    }),
  };
}
