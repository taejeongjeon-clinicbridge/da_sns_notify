import type { Metadata } from 'next';
import { ErrorScreen } from '@/components/error-screen';

export const metadata: Metadata = { title: '찾을 수 없는 화면' };

export default function NotFound() {
  return <ErrorScreen title="찾을 수 없는 화면입니다." detail="주소가 바뀌었거나 없는 화면입니다." />;
}
