import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const eslintConfig = [
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts', '.dev/**', 'amplify/**'] },
  ...compat.config({ extends: ['next/core-web-vitals', 'next/typescript'] }),
  {
    // 서버 코드는 lib/log.ts 로만 기록한다(구조 문서 4-3).
    files: ['server/**/*.{ts,tsx}', 'app/api/**/*.{ts,tsx}'],
    rules: { 'no-console': 'error' },
  },
  {
    // 환경 값은 lib/config.ts 에서만 읽는다(구조 문서 4-1).
    files: ['**/*.{ts,tsx}'],
    ignores: ['lib/config.ts', '**/*.test.ts', '**/*.test.tsx', 'test/**', 'scripts/**', '*.config.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='process'][property.name='env']",
          message: '환경 값은 lib/config.ts 에서만 읽는다.',
        },
      ],
    },
  },
];

export default eslintConfig;
