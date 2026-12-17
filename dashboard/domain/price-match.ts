import { bookingDateOf, type BookingInput } from './booking';
import type { PriceItem } from './schemas/price';
import type { Item } from './schemas/reservation';

export function bookingMonthOf(reservation: BookingInput, today: string): string {
  return (bookingDateOf(reservation) ?? today).slice(0, 7);
}

export function copyPriceItem(price: PriceItem): Item {
  return {
    name: price.name,
    unitPrice: price.price,
    qty: 1,
    eventMonth: price.eventMonth,
    custom: false,
    priceItemId: price.id,
  };
}

export function selectPriceRows(prices: readonly PriceItem[], bookingMonth: string): PriceItem[] {
  const common = new Map<string, PriceItem>();
  const events = new Map<string, PriceItem>();
  for (const price of prices) {
    if (price.eventMonth === null) common.set(price.name, price);
    if (price.eventMonth === bookingMonth) events.set(price.name, price);
  }

  for (const [name, event] of events) {
    const regular = common.get(name);
    common.set(name, event.keywords.length === 0 && regular
      ? { ...event, keywords: regular.keywords }
      : event);
  }

  return [...common.values()].sort((left, right) => {
    if (left.name < right.name) return -1;
    if (left.name > right.name) return 1;
    return 0;
  });
}

export function matchItems(
  concerns: string,
  prices: readonly PriceItem[],
  bookingMonth: string,
): Item[] {
  const query = concerns.trim().toLowerCase();
  if (!query) return [];

  return selectPriceRows(prices, bookingMonth)
    .filter(({ name, keywords }) =>
      [name, ...keywords].some((term) => term.length > 0 && query.includes(term.toLowerCase())),
    )
    .slice(0, 50)
    .map(copyPriceItem);
}
