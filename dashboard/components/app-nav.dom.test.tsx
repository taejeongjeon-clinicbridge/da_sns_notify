import { cleanup, render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { afterEach, expect, it, vi } from 'vitest';
import { AppNav } from './app-nav';

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));

afterEach(cleanup);

it('메뉴 사이를 이동하면 현재 메뉴 표시도 바뀐다', () => {
  vi.mocked(usePathname).mockReturnValue('/prices');
  const { rerender } = render(<AppNav />);
  expect(screen.getByRole('link', { name: '가격표', current: 'page' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '분석' }).getAttribute('aria-current')).toBeNull();

  vi.mocked(usePathname).mockReturnValue('/reservations/detail');
  rerender(<AppNav />);
  expect(screen.getByRole('link', { name: '예약 관리', current: 'page' })).toBeTruthy();
  expect(screen.getByRole('link', { name: '가격표' }).getAttribute('aria-current')).toBeNull();
});
