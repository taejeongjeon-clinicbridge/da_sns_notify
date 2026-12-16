import type { Metadata } from 'next';

export const metadata: Metadata = { title: '가격표' };

export default function PricesPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">가격표</h1>
      <p className="mt-2 text-muted-foreground">준비 중입니다.</p>
    </>
  );
}
