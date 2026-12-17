import type { Metadata } from 'next';
import { ReservationAdmin } from '@/components/reservations/reservation-admin';
import { reservationIdSchema } from '@/domain/schemas/reservation';

export const metadata: Metadata = { title: '예약 관리' };

export default async function ReservationsPage({ searchParams }: {
  searchParams: Promise<{ focus?: string | string[] }>;
}) {
  const { focus } = await searchParams;
  const parsed = reservationIdSchema.safeParse({ id: focus });
  const focusId = parsed.success ? parsed.data.id.toLowerCase() : null;
  return <ReservationAdmin key={focusId} initialFocusId={focusId} />;
}
