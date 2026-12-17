import type { Metadata } from 'next';
import { PriceTable } from '@/components/prices/price-table';

export const metadata: Metadata = { title: '가격표' };

export default function PricesPage() {
  return <PriceTable />;
}
