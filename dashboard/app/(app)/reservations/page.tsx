import type { Metadata } from 'next';

export const metadata: Metadata = { title: '예약 관리' };

export default function ReservationsPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">예약 관리</h1>
      <p className="mt-2 text-muted-foreground">준비 중입니다.</p>
    </>
  );
}
