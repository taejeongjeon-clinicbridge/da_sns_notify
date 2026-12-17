import type { Item } from './schemas/reservation';

export function amountOf(items: readonly Item[]): number | null {
  if (items.length === 0) return null;
  return items.reduce((total, { unitPrice, qty }) => total + unitPrice * qty, 0);
}
