import { expect, it } from 'vitest';
import { splitReservationForms } from './reservation-forms';

it('한 사람의 빈 줄과 동행자 정보는 유지하고 반복된 폼만 나눈다', () => {
  const first = '[Appointment Request]\n- Full name (as shown on passport): Jamie\n\nCompanion: Sam';
  const second = '[Appointment Request]\n- Full name: Sam';
  expect(splitReservationForms(first)).toEqual([first]);
  expect(splitReservationForms(first + '\n\n' + second)).toEqual([first, second]);
  expect(splitReservationForms('Name: Jamie\r\nName: Sam')).toEqual(['Name: Jamie', 'Name: Sam']);
  expect(splitReservationForms('제이미 예약\n---\n샘 예약')).toEqual(['제이미 예약', '샘 예약']);
});
