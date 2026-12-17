import type { ParsedForm, RawForm } from '../../domain/parse-post';

export const FORMS_TODAY = '2026-12-16';

export interface FormFixture {
  title: string;
  text: string;
  raw: RawForm;
  /** 읽은 값 가운데 볼 것. preferred 는 'date 또는 at' 세 개다. */
  expected: {
    birthDate: string | null;
    preferred: (string | null)[];
    referral: ParsedForm['fields']['referral']['category'];
    flags: Record<string, string>;
    formLike: boolean;
  };
  /** 가짜 파서(lib/ai/fake.ts)도 raw 와 똑같이 읽는가. */
  fakeReads: boolean;
}

const empty: RawForm = {
  layout: 'form',
  name: null,
  nationality: null,
  birthDate: null,
  phone: null,
  gender: 'unknown',
  consultRequired: 'unknown',
  interpreterRequired: 'unknown',
  concerns: null,
  preferred1: null,
  preferred2: null,
  preferred3: null,
  referral: null,
};
const form = (lines: Record<string, string>, tail = '3rd choice: \n- How did you hear about us? (Instagram, Google, friend, etc.): ') =>
  [
    '[Appointment Request]',
    `- Full name (as shown on passport): ${lines.name ?? ''}`,
    `- Nationality: ${lines.nationality ?? ''}`,
    `- Date of birth (YY/MM/DD): ${lines.birth ?? ''}`,
    `- Phone number (with country code, e.g. +1 234 567 8900): ${lines.phone ?? ''}`,
    `- Gender (Female / Male): ${lines.gender ?? ''}`,
    `- Consultation Required (Yes/No): ${lines.consult ?? ''}`,
    `- Interpreter Required (Yes/No): ${lines.interpreter ?? ''}`,
    `- Skin concerns & treatments you are interested in: ${lines.concerns ?? ''}`,
    '- Preferred date & time (KST)',
    `1st choice: ${lines.first ?? ''}`,
    `2nd choice: ${lines.second ?? ''}`,
    `${tail}${lines.referral ?? ''}`,
    '※ Please make sure to bring your passport with you on the day of your appointment.',
  ].join('\n');
const MISSING = '폼에 값이 없습니다';
const UNCLEAR = '폼에 값이 없거나 읽을 수 없습니다';
const NOT_FOUND = '글에서 찾지 못했습니다';

const sarah = {
  name: 'SARAH JOHNSON',
  nationality: 'USA',
  birth: '95/03/14',
  phone: '+1 415 555 0132',
  gender: 'Female',
  consult: 'Yes',
  interpreter: 'No',
  concerns: 'acne scar, pico toning',
  first: '2026/12/20 2:00 PM',
  second: '2026/12/21 11:00',
  referral: 'Instagram',
};
const sarahRaw: RawForm = {
  layout: 'form',
  name: sarah.name,
  nationality: sarah.nationality,
  birthDate: sarah.birth,
  phone: sarah.phone,
  gender: 'female',
  consultRequired: 'yes',
  interpreterRequired: 'no',
  concerns: sarah.concerns,
  preferred1: sarah.first,
  preferred2: sarah.second,
  preferred3: null,
  referral: sarah.referral,
};
const sarahExpected: FormFixture['expected'] = {
  birthDate: '1995-03-14',
  preferred: ['2026-12-20T05:00:00.000Z', '2026-12-21T02:00:00.000Z', null],
  referral: 'instagram',
  flags: {},
  formLike: true,
};

export const FORMS: FormFixture[] = [
  { title: '정상 폼', text: form(sarah), raw: sarahRaw, expected: sarahExpected, fakeReads: true },
  {
    title: '줄이 붙은 폼',
    text: form(sarah, '3rd choice:10. How did you hear about us? (Instagram, Google, friend, etc.): '),
    raw: sarahRaw,
    expected: sarahExpected,
    fakeReads: true,
  },
  {
    title: '항목이 빠진 폼',
    text: form({ name: 'DANIEL MULLER', nationality: 'Germany', birth: '88/11/02', phone: '+49 151 555 0199', gender: 'Male' }),
    raw: { ...empty, name: 'DANIEL MULLER', nationality: 'Germany', birthDate: '88/11/02', phone: '+49 151 555 0199', gender: 'male' },
    expected: {
      birthDate: '1988-11-02',
      preferred: [null, null, null],
      referral: 'unknown',
      flags: { consultRequired: UNCLEAR, interpreterRequired: UNCLEAR, concerns: MISSING, preferred1: MISSING, referral: MISSING },
      formLike: true,
    },
    fakeReads: true,
  },
  {
    title: '날짜 순서가 모호한 폼',
    text: form({ ...sarah, birth: '05/06/98' }),
    raw: { ...sarahRaw, birthDate: '05/06/98' },
    expected: {
      ...sarahExpected,
      birthDate: '1998-06-05',
      flags: { birthDate: '날짜 순서가 여러 가지로 읽힙니다 (1998-06-05 또는 1998-05-06). 원문: 05/06/98' },
    },
    fakeReads: true,
  },
  {
    title: '연도 없는 희망 일시',
    text: form({ ...sarah, first: 'Jan 2, 3pm', second: '12/24 morning' }),
    raw: { ...sarahRaw, preferred1: 'Jan 2, 3pm', preferred2: '12/24 morning' },
    expected: { ...sarahExpected, preferred: ['2027-01-02T06:00:00.000Z', '2026-12-24', null], flags: { preferred2: '시각 확인 필요' } },
    fakeReads: true,
  },
  {
    title: '폼이 아닌 글',
    text: 'Thank you! See you soon :)',
    raw: { ...empty, layout: 'free' },
    expected: {
      birthDate: null,
      preferred: [null, null, null],
      referral: 'unknown',
      flags: {
        name: NOT_FOUND,
        nationality: NOT_FOUND,
        birthDate: NOT_FOUND,
        phone: NOT_FOUND,
        gender: NOT_FOUND,
        consultRequired: NOT_FOUND,
        interpreterRequired: NOT_FOUND,
        concerns: NOT_FOUND,
        preferred1: NOT_FOUND,
        referral: NOT_FOUND,
      },
      formLike: false,
    },
    fakeReads: true,
  },
  {
    title: '문장으로 쓴 글',
    text: "Hi! This is Emily Carter from Australia. I was born on 1994-03-12 and my number is +61 412 345 678.\nI'd like pico toning and a skin booster. Can I come on Dec 24 at 4:30pm? If not, Dec 26 at 11am works too.\nI don't need an interpreter. I found you on Instagram.",
    raw: {
      ...empty,
      layout: 'free',
      name: 'Emily Carter',
      nationality: 'Australia',
      birthDate: '1994-03-12',
      phone: '+61 412 345 678',
      interpreterRequired: 'no',
      concerns: 'pico toning and a skin booster',
      preferred1: 'Dec 24 at 4:30pm',
      preferred2: 'Dec 26 at 11am',
      referral: 'Instagram',
    },
    expected: {
      birthDate: '1994-03-12',
      preferred: ['2026-12-24T07:30:00.000Z', '2026-12-26T02:00:00.000Z', null],
      referral: 'instagram',
      flags: { name: '여권에 적힌 이름과 같은지 확인하세요. 원문: Emily Carter', gender: NOT_FOUND, consultRequired: NOT_FOUND },
      formLike: true,
    },
    fakeReads: false,
  },
  {
    title: '항목 이름을 줄여 쓴 글',
    text: "name: Liam O'Brien\ncountry - Ireland\nbday 12.03.1990\nwhatsapp +353 87 123 4567\nwant: botox jawline + filler\ncan come 12/27 3pm or 12/28 10:30\nmale, no interpreter needed",
    raw: {
      ...empty,
      layout: 'free',
      name: "Liam O'Brien",
      nationality: 'Ireland',
      birthDate: '12.03.1990',
      phone: '+353 87 123 4567',
      gender: 'male',
      interpreterRequired: 'no',
      concerns: 'botox jawline + filler',
      preferred1: '12/27 3pm',
      preferred2: '12/28 10:30',
    },
    expected: {
      birthDate: '1990-03-12',
      preferred: ['2026-12-27T06:00:00.000Z', '2026-12-28T01:30:00.000Z', null],
      referral: 'unknown',
      flags: {
        name: "여권에 적힌 이름과 같은지 확인하세요. 원문: Liam O'Brien",
        birthDate: '날짜 순서가 여러 가지로 읽힙니다 (1990-03-12 또는 1990-12-03). 원문: 12.03.1990',
        consultRequired: NOT_FOUND,
        referral: NOT_FOUND,
      },
      formLike: true,
    },
    fakeReads: false,
  },
  {
    title: '여러 메시지를 합친 글',
    text: `Hello, I want to book\n${form({ name: 'NGUYEN THI LINH', nationality: 'Vietnam', birth: '1998/06/05', phone: '+84 90 555 0178', gender: 'F' })}\nsorry, 1st choice is Dec 22 5pm. I want laser toning`,
    raw: {
      ...empty,
      name: 'NGUYEN THI LINH',
      nationality: 'Vietnam',
      birthDate: '1998/06/05',
      phone: '+84 90 555 0178',
      gender: 'female',
      concerns: 'laser toning',
      preferred1: 'Dec 22 5pm',
    },
    expected: {
      birthDate: '1998-06-05',
      preferred: ['2026-12-22T08:00:00.000Z', null, null],
      referral: 'unknown',
      flags: { consultRequired: UNCLEAR, interpreterRequired: UNCLEAR, referral: MISSING },
      formLike: true,
    },
    fakeReads: false,
  },
  {
    title: '영어가 아닌 글',
    text: '您好，我叫 WANG XIAOMING，中国人，1992年7月8日出生，男。电话 +86 138 0000 0000。想做皮秒激光，12月23日下午3点可以吗？需要翻译。朋友介绍的。',
    raw: {
      ...empty,
      layout: 'free',
      name: 'WANG XIAOMING',
      nationality: '中国',
      birthDate: '1992年7月8日',
      phone: '+86 138 0000 0000',
      gender: 'male',
      interpreterRequired: 'yes',
      concerns: '皮秒激光',
      preferred1: '12月23日下午3点',
      referral: '朋友介绍',
    },
    expected: {
      birthDate: '1992-07-08',
      preferred: ['2026-12-23T06:00:00.000Z', null, null],
      referral: 'friend',
      flags: { name: '여권에 적힌 이름과 같은지 확인하세요. 원문: WANG XIAOMING', consultRequired: NOT_FOUND },
      formLike: true,
    },
    fakeReads: false,
  },
  {
    title: '두 사람의 폼',
    text: `${form(sarah)}\nand my friend\n${form({ name: 'DANIEL MULLER', nationality: 'Germany', gender: 'Male' })}`,
    raw: { ...sarahRaw, layout: 'several' },
    expected: { ...sarahExpected, flags: { name: '두 사람 이상의 예약이 든 글입니다. 첫 사람만 읽었습니다.' } },
    fakeReads: true,
  },
];
