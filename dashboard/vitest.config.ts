import path from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, '.') },
  },
  // tsconfig 의 jsx 는 Next 용 'preserve' 라 이것이 없으면 .tsx 시험을 읽지 못한다.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'node',
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, '.next/**', '**/*.db.test.ts', '**/*.dom.test.tsx'],
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['**/*.dom.test.tsx'],
          exclude: [...configDefaults.exclude, '.next/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['**/*.db.test.ts'],
          exclude: [...configDefaults.exclude, '.next/**'],
          setupFiles: ['./test/setup-db.ts'],
          fileParallelism: false,
        },
      },
    ],
  },
});
