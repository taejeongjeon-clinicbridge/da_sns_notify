// 구조 문서 4-1 "데이터는 핸들러로만 나간다"를 지키는 곳. 소스의 import 와 export 를 훑어 셋을 본다.
// ① app/**, components/**, lib/** 는 db/ 를 import 하지 않는다(lib/auth/identity.ts 만 예외)
// ② app/(app)/**, components/** 는 server/handlers/ 를 import 하지 않는다
// ③ app/api/**/route.ts 는 route() 로 감싼 것만 export 한다(예외는 아래 PUBLIC_ROUTES 와 health)
// 글을 정규식으로 읽으므로 주석 속 import·export 도 어김으로 본다(놓치는 것보다 낫다).

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface SourceFile {
  /** dashboard/ 기준, `/` 로 나눈 경로. */
  path: string;
  source: string;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '.next', '.dev']);

const DB_ALLOWED = 'lib/auth/identity.ts';
const PUBLIC_ROUTES = [/^app\/api\/auth\//, /^app\/api\/dev\/login\/route\.ts$/, /^app\/api\/jobs\/auto-visit\/route\.ts$/];
const UNWRAPPED_ROUTE = 'app/api/health/route.ts';
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

// 공백과 주석.
const GAP = String.raw`(?:\s|/\*[\s\S]*?\*/|//[^\n]*\n)*`;
// import … from '…' · export … from '…' · import '…' · import('…')
const IMPORT_RE = new RegExp(String.raw`\b(?:from|import)${GAP}(?:\(${GAP})?['"\`]([^'"\`]+)['"\`]`, 'g');
const EXPORT_RE = /\bexport(?:\s+(?:const|let|var|function|async|default|class|abstract|enum|namespace)\b|\s*[{*])/g;

/** import 경로를 dashboard/ 기준으로 바꾼다. 패키지는 null. */
function resolveImport(from: string, spec: string): string | null {
  const root = '/dashboard';
  let target: string;
  if (spec.startsWith('@/')) target = path.posix.join(root, spec.slice(2));
  else if (spec.startsWith('.')) target = path.posix.join(root, path.posix.dirname(from), spec);
  else return null;
  return path.posix.relative(root, target);
}

const isUnder = (file: string, ...dirs: string[]): boolean =>
  dirs.some((dir) => file === dir || file.startsWith(`${dir}/`));

function importReasons({ path: file, source }: SourceFile): string[] {
  const reasons: string[] = [];
  for (const [, spec] of source.matchAll(IMPORT_RE)) {
    const target = resolveImport(file, spec!);
    if (target === null) continue;
    if (isUnder(file, 'app', 'components', 'lib') && file !== DB_ALLOWED && isUnder(target, 'db')) {
      reasons.push(`① db/ 를 import 한다(${spec})`);
    }
    if (isUnder(file, 'app/(app)', 'components') && isUnder(target, 'server/handlers')) {
      reasons.push(`② server/handlers/ 를 import 한다(${spec})`);
    }
  }
  return reasons;
}

function exportReasons({ path: file, source }: SourceFile): string[] {
  if (!/^app\/api\/(?:.+\/)?route\.tsx?$/.test(file) || file === UNWRAPPED_ROUTE) return [];
  const wrapper = PUBLIC_ROUTES.some((re) => re.test(file)) ? 'publicRoute' : 'route';
  const reasons: string[] = [];
  for (const { 0: head, index } of source.matchAll(EXPORT_RE)) {
    const rest = source.slice(index);
    const name = /^export\s+const\s+([\w$]+)/.exec(rest)?.[1];
    if (name === undefined) {
      // export function, default, { GET }, * from …: 무엇을 내보내는지 여기서 알 수 없으므로 모두 막는다.
      reasons.push(`③ 메서드는 export const 로만 내보낸다(${head.trim()})`);
    } else if (METHODS.has(name) && !new RegExp(String.raw`^export\s+const\s+${name}\s*=\s*${wrapper}\(`).test(rest)) {
      reasons.push(`③ ${name} 은 ${wrapper}( 로 시작해야 한다`);
    }
  }
  return reasons;
}

/** 어긴 곳마다 `경로: 이유`. */
function findViolations(files: SourceFile[]): string[] {
  return files.flatMap((file) =>
    [...importReasons(file), ...exportReasons(file)].map((reason) => `${file.path}: ${reason}`),
  );
}

/** 시험 파일과 test/ 를 뺀 소스 전부. */
function readSources(dir = ''): SourceFile[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) || file === 'test' ? [] : readSources(file);
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) return [];
    return [{ path: file, source: readFileSync(path.join(ROOT, file), 'utf8') }];
  });
}

describe('파일 경계', () => {
  it('12. 실제 소스 전체가 ①②③을 지킨다', () => {
    const files = readSources();
    const paths = files.map((file) => file.path);

    expect(paths).toEqual(
      expect.arrayContaining(['app/api/me/route.ts', 'app/page.tsx', 'db/client.ts', 'lib/auth/identity.ts']),
    );
    expect(paths.filter((p) => /node_modules|\.test\.|^test\//.test(p))).toEqual([]);
    expect(findViolations(files)).toEqual([]);
  });

  const thing = 'app/api/things/route.ts';
  const visit = 'app/api/jobs/auto-visit/route.ts';

  it.each([
    ['①', 'components/x.tsx', `import { getDb } from '@/db/client';`],
    ['①', 'components/x.tsx', `import type { Db } from "@/db/client";`],
    ['①', 'components/x.tsx', `import '@/db/client';`],
    ['①', 'components/x.tsx', `const m = await import('@/db/client');`],
    ['①', 'components/x.tsx', `const m = await import(\n  /* lazy */ '@/db/client'\n);`],
    ['①', 'components/x.tsx', `import {\n  getDb,\n  type Db,\n} from '@/db/client';`],
    ['①', 'lib/y.ts', `import { upsertUserBySub } from '../db/repos/users';`],
    ['①', 'lib/y.ts', `export { getDb } from '../db/client';`],
    ['①', 'lib/y.ts', `export * from '@/lib/../db/client';`],
    ['①', 'lib/auth/cookies.ts', `import { upsertUserBySub } from '@/db/repos/users';`],
    ['①', 'app/(app)/layout.tsx', `import { getDb } from '../../db/client';`],
    ['①', thing, `import { getDb } from '@/db/client';\nexport const GET = route('counselor', null, h);`],
    ['②', 'app/(app)/z/page.tsx', `import { meHandler } from '@/server/handlers/me';`],
    ['②', 'app/(app)/z/page.tsx', `import { meHandler } from '../../../server/handlers/me';`],
    ['②', 'components/x.tsx', `import { meHandler } from '@/server/handlers/me';`],
    ['③', thing, `export const GET = publicRoute(h);`],
    ['③', thing, `export const GET = async () => new Response();`],
    ['③', thing, `export async function POST() {}`],
    ['③', thing, `export function GET() {}`],
    ['③', thing, `export default route('counselor', null, h);`],
    ['③', thing, `const GET = () => new Response();\nexport { GET };`],
    ['③', thing, `export { GET } from './impl';`],
    ['③', thing, `export * from './impl';`],
    ['③', thing, `export let GET = route('counselor', null, h);`],
    ['③', thing, `export const { GET } = handlers;`],
    ['③', thing, `export const GET = route('counselor', null, h);\nexport const POST = h;`],
    ['③', 'app/api/route.ts', `export const GET = h;`],
    ['③', 'app/api/reservations/[id]/route.ts', `export const PATCH = publicRoute(h);`],
    ['③', 'app/api/authors/route.ts', `export const GET = publicRoute(h);`],
    ['③', 'app/api/dev/other/route.ts', `export const GET = publicRoute(h);`],
    ['③', 'app/api/auth/x/route.ts', `export const POST = route('counselor', null, h);`],
    ['③', visit, `export const POST = route('counselor', null, h);`],
    ['③', visit, `export async function POST() {}`],
  ])('13. 어김을 잡는다: %s %s %j', (rule, file, source) => {
    const found = findViolations([{ path: file, source }]);

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(`${file}: ${rule}`);
  });

  it.each([
    ['lib/auth/identity.ts', `import { upsertUserBySub } from '@/db/repos/users';`],
    ['lib/auth/verifier.ts', `import { appError } from '@/server/errors';`],
    ['lib/y.ts', `import { z } from 'zod';\nimport { dbName } from './db-name';\nimport { x } from '@/dbx/y';`],
    ['server/handlers/me.ts', `import type { Db } from '@/db/client';`],
    ['scripts/migrate.ts', `import { createDb } from '../db/client';`],
    ['app/(app)/z/page.tsx', `import { api } from '@/lib/client/api';\nexport default function Page() {}`],
    [thing, `import { h } from '@/server/handlers/things';\nexport const GET = route('counselor', null, h);`],
    [thing, `export const dynamic = 'force-dynamic';\nexport const POST = route(\n  'admin',\n  Body,\n  h,\n);`],
    ['app/api/auth/x/route.ts', `export const POST = publicRoute(h);`],
    ['app/api/dev/login/route.ts', `export const POST = publicRoute(h);`],
    [visit, `export const POST = publicRoute(h);`],
    ['app/api/health/route.ts', `export async function GET() {}`],
  ])('13. 통과시킨다: %s %j', (file, source) => {
    expect(findViolations([{ path: file, source }])).toEqual([]);
  });
});
