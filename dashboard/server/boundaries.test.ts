// 구조 문서 4-1 "데이터는 핸들러로만 나간다"를 지키는 곳. 소스의 import 와 export 를 훑어 본다.
// ① app/**, components/**, lib/** 는 db/ 를 import 하지 않는다(lib/auth/identity.ts 만 예외)
// ② app/(app)/**, components/** 는 server/handlers/ 를 import 하지 않는다
// ③ app/ 아래의 모든 route 파일은 server/http.ts 의 route() 로 감싼 것만 메서드로 export 한다
//    (예외는 아래 PUBLIC_ROUTES 와 health). app/** 는 createRouteKit 으로 감싸개를 새로 만들지 않는다
// ④ 화면(app/** 의 page·layout 등)과 components/** 에서 import 를 끝까지 따라가도 db/, server/handlers/, pg, kysely 에
//    닿지 않는다(예외는 아래 REACH_ALLOWED). 중간에 파일을 하나 끼워 ①②를 비켜 가는 것을 막는다
// ⑤ 'use server' 를 쓰지 않는다: 서버 액션은 route() 를 지나지 않는 데이터의 문이다
// ⑥ next/headers 는 app/(app)/layout.tsx 만 쓴다(경로는 Request 의 헤더를 읽는다)
// ⑦ pages/ 를 두지 않는다: pages/api 는 route() 없이 열린다
// 정규식이 아니라 typescript 의 구문 트리로 읽는다. 주석·글자 속의 import 에 속거나 가려지지 않는다.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

interface SourceFile {
  /** dashboard/ 기준, `/` 로 나눈 경로. */
  path: string;
  source: string;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '.next', '.dev']);

const DB_ALLOWED = 'lib/auth/identity.ts';
// Next 는 app/ 아래 어디의 route 파일이든 API 로 연다((group) 은 주소에서 빠진다).
const ROUTE_FILE = /^app\/(?:.+\/)?route\.[jt]sx?$/;
const PUBLIC_ROUTES = [/^app\/api\/auth\//, /^app\/api\/dev\/login\/route\.ts$/, /^app\/api\/jobs\/auto-visit\/route\.ts$/, /^app\/api\/external\/revenue\/route\.ts$/];
const UNWRAPPED_ROUTE = 'app/api/health/route.ts';
// Next 가 이름으로 알아보고 돌리는 파일. page·layout 이 아닌 화면도 서버에서 돌 수 있다.
// metadata 파일(sitemap, icon2 등)은 route() 없이 주소가 되고, 최상위 middleware 는 모든 요청 앞에서 돈다.
const SCREEN_FILE =
  /^(?:middleware|app\/(?:.+\/)?(?:page|layout|template|default|loading|error|global-error|not-found|forbidden|unauthorized|sitemap|robots|manifest|(?:icon|apple-icon|opengraph-image|twitter-image)\d*))\.[jt]sx?$/;
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const REACH_BLOCKED_PACKAGE = /^(?:pg|kysely)(?:\/|$)/;
/** 따라가지 않는 import. 화면을 그릴지 정하거나 순수 함수만 가져오고, 데이터는 화면에 넘기지 않는다. */
const REACH_ALLOWED = new Set([
  'app/(app)/layout.tsx → server/errors',
  'app/(app)/layout.tsx → lib/auth/identity',
  'app/(auth)/login/page.tsx → server/auth-web',
]);
const HEADERS_ALLOWED = 'app/(app)/layout.tsx';
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

const isUnder = (file: string, ...dirs: string[]): boolean =>
  dirs.some((dir) => file === dir || file.startsWith(`${dir}/`));

/** import 경로를 dashboard/ 기준으로 바꾼다. 패키지는 null. */
function resolveImport(from: string, spec: string): string | null {
  const root = '/dashboard';
  let target: string;
  if (spec.startsWith('@/')) target = path.posix.join(root, spec.slice(2));
  else if (spec.startsWith('.')) target = path.posix.join(root, path.posix.dirname(from), spec);
  else return null;
  return path.posix.relative(root, target);
}

function* nodesIn(node: ts.Node): Generator<ts.Node> {
  yield node;
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => void children.push(child));
  for (const child of children) yield* nodesIn(child);
}

/** import … from · import '…' · export … from · import('…') · import('…') 타입 · import x = require('…') 의 경로 자리. */
function moduleSpecifierOf(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0];
  if (ts.isImportTypeNode(node)) return ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument;
  if (ts.isExternalModuleReference(node)) return node.expression;
  return undefined;
}

/** `import type`, `export type … from`, import('…') 타입. 빌드에서 지워진다. `import { type X }` 는 값으로 본다(더 막는 쪽). */
function isTypeOnlyImport(node: ts.Node): boolean {
  if (ts.isImportDeclaration(node)) return node.importClause?.isTypeOnly === true;
  return ts.isImportTypeNode(node) || (ts.isExportDeclaration(node) && node.isTypeOnly);
}

/** import 로 이어진 다음 자리. file 은 files 안의 소스, 나머지는 거기서 멈춘다. */
type Step = { to: string; kind: 'file' | 'blocked' | 'unknown' };

function stepsFrom({ path: file, source }: SourceFile, isSource: (file: string) => boolean): Step[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  return [...nodesIn(tree)].flatMap((node): Step[] => {
    const spec = moduleSpecifierOf(node);
    if (spec === undefined || isTypeOnlyImport(node)) return [];
    if (!ts.isStringLiteralLike(spec)) return [{ to: `import(${spec.getText(tree)})`, kind: 'unknown' }];

    const target = resolveImport(file, spec.text);
    if (target === null) return REACH_BLOCKED_PACKAGE.test(spec.text) ? [{ to: spec.text, kind: 'blocked' }] : [];
    if (isUnder(target, 'db', 'server/handlers')) return [{ to: target, kind: 'blocked' }];
    if (target.endsWith('.css') || REACH_ALLOWED.has(`${file} → ${target}`)) return [];
    const found = [target, ...SOURCE_EXTENSIONS.flatMap((ext) => [`${target}${ext}`, `${target}/index${ext}`])].find(isSource);
    return [found === undefined ? { to: target, kind: 'unknown' } : { to: found, kind: 'file' }];
  });
}

/** 화면마다 import 를 끝까지 따라가, 막은 곳에 닿거나 더 따라갈 수 없는 길을 `화면: ④ 지난 파일들` 로 적는다. */
function findReached(files: SourceFile[]): string[] {
  const sources = new Map(files.map((file) => [file.path, file]));
  const screens = files.filter((file) => SCREEN_FILE.test(file.path) || isUnder(file.path, 'components'));

  return screens.flatMap((screen) => {
    const violations: string[] = [];
    const seen = new Set([screen.path]);
    const queue = [[screen.path]];
    for (const trail of queue) {
      for (const { to, kind } of stepsFrom(sources.get(trail.at(-1)!)!, (file) => sources.has(file))) {
        if (kind !== 'file') {
          const chain = [...trail, to].join(' → ');
          violations.push(`${screen.path}: ④ ${chain}${kind === 'unknown' ? ' (따라갈 수 없다)' : ''}`);
        } else if (!seen.has(to)) {
          seen.add(to);
          queue.push([...trail, to]);
        }
      }
    }
    return violations;
  });
}

function importReasons(file: string, tree: ts.SourceFile): string[] {
  const noDb = isUnder(file, 'app', 'components', 'lib') && file !== DB_ALLOWED;
  const noHandlers = isUnder(file, 'app/(app)', 'components');
  const reasons: string[] = [];
  for (const node of nodesIn(tree)) {
    const spec = moduleSpecifierOf(node);
    if (spec === undefined) continue;
    if (!ts.isStringLiteralLike(spec)) {
      // import('@/db/' + name) 처럼 어디에 닿는지 여기서 알 수 없는 것은 막는다.
      if (noDb) reasons.push(`① import() 의 경로는 글자 그대로 적는다(${spec.getText(tree)})`);
      continue;
    }
    if (/^next\/headers(?:\.js)?$/.test(spec.text) && file !== HEADERS_ALLOWED) {
      reasons.push(`⑥ next/headers 는 ${HEADERS_ALLOWED} 만 쓴다`);
    }
    const target = resolveImport(file, spec.text);
    if (target === null) continue;
    if (noDb && isUnder(target, 'db')) reasons.push(`① db/ 를 import 한다(${spec.text})`);
    if (noHandlers && isUnder(target, 'server/handlers')) {
      reasons.push(`② server/handlers/ 를 import 한다(${spec.text})`);
    }
  }
  return reasons;
}

/** server/http.ts 에서 이름을 바꾸지 않고 import 한 것들. */
function namesFromHttp(file: string, tree: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteralLike(node.moduleSpecifier)) continue;
    if (resolveImport(file, node.moduleSpecifier.text) !== 'server/http') continue;
    const bindings = node.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const { name, propertyName } of bindings.elements) {
      if (propertyName === undefined || propertyName.text === name.text) names.add(name.text);
    }
  }
  return names;
}

/** 허용하는 것만 통과시킨다: 타입, 메서드가 아닌 const, 그리고 감싸개로 감싼 메서드 const. */
function exportReasons(file: string, tree: ts.SourceFile): string[] {
  const reasons: string[] = [];
  if (isUnder(file, 'app') && [...nodesIn(tree)].some((n) => ts.isIdentifier(n) && n.text === 'createRouteKit')) {
    reasons.push('③ createRouteKit 으로 감싸개를 새로 만들지 않는다');
  }
  if (!ROUTE_FILE.test(file) || file === UNWRAPPED_ROUTE) return reasons;

  const wrapper = PUBLIC_ROUTES.some((re) => re.test(file)) ? 'publicRoute' : 'route';
  const fromHttp = namesFromHttp(file, tree);
  const isWrapped = (value: ts.Expression | undefined): boolean =>
    value !== undefined &&
    ts.isCallExpression(value) &&
    ts.isIdentifier(value.expression) &&
    value.expression.text === wrapper &&
    fromHttp.has(wrapper);

  for (const node of tree.statements) {
    const exported =
      (ts.isExportDeclaration(node) && !node.isTypeOnly) ||
      ts.isExportAssignment(node) ||
      (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    if (!exported || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) continue;

    if (!ts.isVariableStatement(node) || !(node.declarationList.flags & ts.NodeFlags.Const)) {
      // function, default, { GET }, * from …, let: 무엇을 내보내든 막는다.
      reasons.push(`③ 메서드는 export const 로만 내보낸다(${node.getText(tree).split('\n')[0]})`);
      continue;
    }
    for (const { name, initializer } of node.declarationList.declarations) {
      if (!ts.isIdentifier(name)) {
        reasons.push(`③ 메서드는 이름 하나씩 내보낸다(${name.getText(tree)})`);
      } else if (METHODS.has(name.text) && !isWrapped(initializer)) {
        reasons.push(`③ ${name.text} 은 server/http.ts 에서 그대로 import 한 ${wrapper}( 로 감싸야 한다`);
      }
    }
  }
  return reasons;
}

function otherDoorReasons(file: string, tree: ts.SourceFile): string[] {
  const reasons: string[] = [];
  if (isUnder(file, 'pages')) reasons.push('⑦ pages/ 아래에 소스를 두지 않는다');
  for (const node of nodesIn(tree)) {
    if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression) && node.expression.text === 'use server') {
      reasons.push(`⑤ 'use server' 를 쓰지 않는다`);
    }
  }
  return reasons;
}

/** 어긴 곳마다 `경로: 이유`. 파일 하나만 보고 알 수 있는 것들이다. ④는 findReached 가 본다. */
function findViolations(files: SourceFile[]): string[] {
  return files.flatMap(({ path: file, source }) => {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    return [...importReasons(file, tree), ...exportReasons(file, tree), ...otherDoorReasons(file, tree)].map((reason) => `${file}: ${reason}`);
  });
}

/** root 아래에서 시험 파일과 test/ 를 뺀 소스 전부. */
function readSources(root = ROOT, dir = ''): SourceFile[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) || file === 'test' ? [] : readSources(root, file);
    if (!/\.[jt]sx?$/.test(file) || /\.test\.[jt]sx?$/.test(file)) return [];
    return [{ path: file, source: readFileSync(path.join(root, file), 'utf8') }];
  });
}

describe('파일 경계', () => {
  it('12. 실제 소스 전체가 ①–⑦을 지킨다', () => {
    const files = readSources();
    const paths = files.map((file) => file.path);

    expect(paths).toEqual(
      expect.arrayContaining(['app/api/me/route.ts', 'app/page.tsx', 'db/client.ts', 'lib/auth/identity.ts']),
    );
    expect(paths.filter((p) => /node_modules|\.test\.|^test\//.test(p))).toEqual([]);
    expect(findViolations(files)).toEqual([]);
    expect(findReached(files)).toEqual([]);
  });

  it('12. 따라가지 않는 import(REACH_ALLOWED)는 모두 지금 쓰인다', () => {
    const used = readSources().flatMap(({ path: file, source }) =>
      [...nodesIn(ts.createSourceFile(file, source, ts.ScriptTarget.Latest))].flatMap((node) => {
        const spec = moduleSpecifierOf(node);
        return spec !== undefined && ts.isStringLiteralLike(spec) ? [`${file} → ${resolveImport(file, spec.text)}`] : [];
      }),
    );

    expect(used).toEqual(expect.arrayContaining([...REACH_ALLOWED]));
  });

  it('12. .js 와 .jsx 도 훑고, 시험 파일과 node_modules·.next·test/ 는 빼놓는다', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'boundaries-test-'));
    const scanned = ['app/a/route.js', 'app/b/page.jsx', 'app/c/page.tsx', 'lib/d.ts', 'lib/test/e.ts'];
    const skipped = ['lib/d.test.ts', 'app/b/page.test.jsx', 'test/x.ts', 'node_modules/p/i.js', 'lib/node_modules/p/i.js', '.next/s.js', 'README.md'];
    try {
      for (const file of [...scanned, ...skipped]) {
        mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
        writeFileSync(path.join(root, file), `// ${file}`);
      }
      const found = readSources(root);

      expect(found.map((f) => f.path).sort()).toEqual(scanned);
      expect(found.every((f) => f.source === `// ${f.path}`)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const thing = 'app/api/things/route.ts';
  const visit = 'app/api/jobs/auto-visit/route.ts';
  const HTTP = `import { publicRoute, route } from '@/server/http';\n`;
  const WRAPPED = `${HTTP}export const GET = route('counselor', null, h);\n`;
  const BARE = 'async () => new Response()';

  it.each([
    ['①', 'components/x.tsx', `import { getDb } from '@/db/client';`],
    ['①', 'components/x.tsx', `import type { Db } from "@/db/client";`],
    ['①', 'components/x.tsx', `import '@/db/client';`],
    ['①', 'components/x.tsx', `const m = await import('@/db/client');`],
    ['①', 'components/x.tsx', `const m = await import(\n  /* lazy */ '@/db/client'\n);`],
    ['①', 'components/x.tsx', `const m = await import(\`@/db/\${name}\`);`],
    ['①', 'components/x.tsx', `const m = await import('@/db/' + name);`],
    ['①', 'components/x.tsx', `let db: import('@/db/client').Db;`],
    ['①', 'components/x.tsx', `import {\n  getDb,\n  type Db,\n} from '@/db/client';`],
    ['①', 'lib/y.ts', `import { upsertUserBySub } from '../db/repos/users';`],
    ['①', 'lib/y.ts', `export { getDb } from '../db/client';`],
    ['①', 'lib/y.ts', `export * from '@/lib/../db/client';`],
    ['①', 'lib/y.js', `import { getDb } from '@/db/client';`],
    ['①', 'lib/auth/cookies.ts', `import { upsertUserBySub } from '@/db/repos/users';`],
    ['①', 'app/(app)/layout.tsx', `import { getDb } from '../../db/client';`],
    ['①', thing, `import { getDb } from '@/db/client';\n${WRAPPED}`],
    // 앞줄의 따옴표·백틱이 다음 줄의 import 를 가리지 않는다.
    ['①', 'lib/y.ts', `// 여기서는 \`import\`만 한다.\nimport { getDb } from '@/db/client';`],
    ['①', 'lib/y.ts', `const keys = ['to', 'from'];\nexport { getDb } from '@/db/client';`],
    ['①', 'components/x.tsx', `const a = p.get('from');\nconst m = await import('@/db/client');`],
    ['②', 'components/x.tsx', `const a = p.get('from');\nimport { meHandler } from '@/server/handlers/me';`],
    ['②', 'app/(app)/z/page.tsx', `import { meHandler } from '@/server/handlers/me';`],
    ['②', 'app/(app)/z/page.tsx', `import { meHandler } from '../../../server/handlers/me';`],
    ['②', 'components/x.tsx', `import { meHandler } from '@/server/handlers/me';`],
    ['③', thing, `${HTTP}export const GET = publicRoute(h);`],
    ['③', thing, `export const GET = ${BARE};`],
    ['③', thing, `export async function POST() {}`],
    ['③', thing, `export function GET() {}`],
    ['③', thing, `${HTTP}export default route('counselor', null, h);`],
    ['③', thing, `const GET = ${BARE};\nexport { GET };`],
    ['③', thing, `const x = ${BARE};\nexport { x as GET };`],
    ['③', thing, `export { GET } from './impl';`],
    ['③', thing, `export { x as GET } from './impl';`],
    ['③', thing, `export * from './impl';`],
    ['③', thing, `${HTTP}export let GET = route('counselor', null, h);`],
    ['③', thing, `export const { GET } = handlers;`],
    ['③', thing, `${WRAPPED}export const POST = h;`],
    // 쉼표로 이은 선언과 주석이 낀 선언.
    ['③', thing, `${HTTP}export const GET = route('counselor', null, h), POST = ${BARE};`],
    ['③', thing, `export const dynamic = 'force-dynamic', GET = ${BARE};`],
    ['③', thing, `export /* c */ const GET = ${BARE};`],
    ['③', thing, `export // c\n  const GET = ${BARE};`],
    ['③', thing, `const GET = ${BARE};\nexport /* c */ { GET };`],
    ['③', thing, `${HTTP}export const GET = route('counselor', null, h) && (${BARE});`],
    // route 라는 이름이 server/http.ts 의 route 가 아니다.
    ['③', thing, `import { publicRoute as route } from '@/server/http';\nexport const GET = route(h);`],
    ['③', thing, `import { route } from './fake';\nexport const GET = route('counselor', null, h);`],
    ['③', thing, `const route = (...a: unknown[]) => h;\nexport const GET = route('counselor', null, h);`],
    ['③', 'app/api/auth/x/route.ts', `import { route as publicRoute } from '@/server/http';\nexport const GET = publicRoute(h);`],
    ['③', thing, `import { createRouteKit } from '@/server/http';\nconst { route } = createRouteKit({ identityFrom });\nexport const GET = route('counselor', null, h);`],
    ['③', thing, `import { createRouteKit as kit } from '@/server/http';\n${WRAPPED}`],
    ['③', 'app/api/auth/wrap.ts', `import * as http from '../../../server/http';\nexport const kit = http.createRouteKit({});`],
    // app/ 아래 어디에 있든, 어느 확장자든 route 파일이다.
    ['③', 'app/route.ts', `export const GET = ${BARE};`],
    ['③', 'app/api/route.ts', `export const GET = h;`],
    ['③', 'app/x/route.ts', `export async function GET() {}`],
    ['③', 'app/(app)/x/route.tsx', `export async function GET() {}`],
    ['③', 'app/(group)/api/x/route.ts', `${HTTP}export const GET = publicRoute(h);`],
    ['③', 'app/(group)/api/auth/x/route.ts', `${HTTP}export const GET = publicRoute(h);`],
    ['③', 'app/(group)/api/health/route.ts', `export async function GET() {}`],
    ['③', 'app/api/x/route.js', `export async function GET() {}`],
    ['③', 'app/api/x/route.jsx', `export const GET = ${BARE};`],
    ['③', 'app/api/reservations/[id]/route.ts', `${HTTP}export const PATCH = publicRoute(h);`],
    ['③', 'app/api/authors/route.ts', `${HTTP}export const GET = publicRoute(h);`],
    ['③', 'app/api/dev/other/route.ts', `${HTTP}export const GET = publicRoute(h);`],
    ['③', 'app/api/auth/x/route.ts', `${HTTP}export const POST = route('counselor', null, h);`],
    ['③', visit, `${HTTP}export const POST = route('counselor', null, h);`],
    ['③', visit, `export async function POST() {}`],
    ['⑤', 'app/(app)/z/actions.ts', `'use server';\nexport async function save() {}`],
    ['⑤', 'server/save.ts', `"use server";\nexport async function save() {}`],
    ['⑤', 'components/x.tsx', `export function F() {\n  async function save() {\n    'use server';\n  }\n  return <form action={save} />;\n}`],
    ['⑤', 'components/x.jsx', `const save = async () => { 'use server'; };`],
    ['⑥', thing, `import { cookies } from 'next/headers';\n${WRAPPED}`],
    ['⑥', 'app/(app)/z/page.tsx', `import { cookies } from 'next/headers';`],
    ['⑥', 'app/(app)/z/layout.tsx', `const { headers } = await import('next/headers');`],
    ['⑥', 'lib/y.ts', `export { cookies } from 'next/headers.js';`],
    ['⑥', 'server/y.ts', `import * as h from 'next/headers';`],
    ['⑦', 'pages/index.tsx', `export default function Page() {}`],
    ['⑦', 'pages/api/things.js', `export default function handler() {}`],
  ])('13. 어김을 잡는다: %s %s %j', (rule, file, source) => {
    const found = findViolations([{ path: file, source }]);

    expect(found).not.toEqual([]);
    expect(found.filter((violation) => !violation.startsWith(`${file}: ${rule} `))).toEqual([]);
  });

  it.each([
    ['lib/auth/identity.ts', `import { upsertUserBySub } from '@/db/repos/users';`],
    ['lib/auth/verifier.ts', `import { appError } from '@/server/errors';`],
    ['lib/y.ts', `import { z } from 'zod';\nimport { dbName } from './db-name';\nimport { x } from '@/dbx/y';`],
    ['lib/y.ts', `// import { getDb } from '@/db/client';\nexport const text = "import { getDb } from '@/db/client'";`],
    ['server/handlers/me.ts', `import type { Db } from '@/db/client';`],
    ['scripts/migrate.ts', `import { createDb } from '../db/client';`],
    ['app/(app)/z/page.tsx', `import { api } from '@/lib/client/api';\nexport default function Page() { return <a>export default</a>; }`],
    [thing, `import { h } from '@/server/handlers/things';\n${WRAPPED}`],
    [thing, `${HTTP}export const dynamic = 'force-dynamic';\nexport const POST = route(\n  'admin',\n  Body,\n  h,\n);`],
    [thing, `${HTTP}// export async function POST() {}\nexport const GET = route('counselor', null, h), PUT = route('admin', B, h);`],
    [thing, `import { route } from '../../../server/http';\nexport type Out = string;\nexport const GET = route('counselor', null, h);`],
    [thing, `export type { Out } from './types';\n${WRAPPED}`],
    ['app/x/route.ts', WRAPPED],
    ['app/api/auth/x/route.ts', `${HTTP}export const POST = publicRoute(h);`],
    ['app/api/dev/login/route.ts', `${HTTP}export const POST = publicRoute(h);`],
    [visit, `${HTTP}export const POST = publicRoute(h);`],
    ['app/api/health/route.ts', `export async function GET() {}`],
    ['app/api/things/reroute.ts', `export function GET() {}`],
    ['app/(app)/layout.tsx', `import { cookies } from 'next/headers';`],
    ['components/x.tsx', `'use client';\n// 'use server'\nexport const text = 'use server';`],
    ['lib/pages/x.ts', `export const x = 1;`],
  ])('13. 통과시킨다: %s %j', (file, source) => {
    expect(findViolations([{ path: file, source }])).toEqual([]);
  });

  /** 파일 이름 → 소스. */
  const reached = (files: Record<string, string>): string[] =>
    findReached(Object.entries(files).map(([file, source]) => ({ path: file, source })));
  const PAGE = 'app/(app)/z/page.tsx';
  const DB = { 'db/client.ts': `import pg from 'pg';` };

  it.each<[string, Record<string, string>, string]>([
    [
      'lib 를 거쳐 server 를 지나 db/',
      {
        'components/x.tsx': `import { a } from '@/lib/a';`,
        'lib/a.ts': `export { b as a } from '../server/b';`,
        'server/b.ts': `import { getDb } from '@/db/client';`,
        ...DB,
      },
      'components/x.tsx: ④ components/x.tsx → lib/a.ts → server/b.ts → db/client',
    ],
    [
      'domain 을 거쳐 kysely',
      { [PAGE]: `import { q } from '@/domain/q';`, 'domain/q.ts': `import { sql } from 'kysely';` },
      `${PAGE}: ④ ${PAGE} → domain/q.ts → kysely`,
    ],
    [
      '패키지 안쪽 경로',
      { [PAGE]: `import '@/lib/a';`, 'lib/a.js': `import x from 'pg/lib/client';` },
      `${PAGE}: ④ ${PAGE} → lib/a.js → pg/lib/client`,
    ],
    [
      '핸들러, index 파일, 동적 import',
      {
        'app/layout.jsx': `const m = await import('@/lib/things');`,
        'lib/things/index.ts': `import { meHandler } from '@/server/handlers/me';`,
      },
      'app/layout.jsx: ④ app/layout.jsx → lib/things/index.ts → server/handlers/me',
    ],
    [
      'page·layout 이 아닌 화면 파일',
      { 'app/(app)/template.tsx': `import '@/lib/a';`, 'lib/a.ts': `import '@/db/client';`, ...DB },
      'app/(app)/template.tsx: ④ app/(app)/template.tsx → lib/a.ts → db/client',
    ],
    [
      '순환이 있어도 끝난다',
      { [PAGE]: `import '@/lib/a';`, 'lib/a.ts': `import './b';`, 'lib/b.ts': `import './a';\nimport 'pg';` },
      `${PAGE}: ④ ${PAGE} → lib/a.ts → lib/b.ts → pg`,
    ],
    [
      '안쪽에만 type 이 붙은 import',
      { [PAGE]: `import { type A } from '@/server/a';`, 'server/a.ts': `import '@/db/client';`, ...DB },
      `${PAGE}: ④ ${PAGE} → server/a.ts → db/client`,
    ],
    [
      '예외는 그 파일의 그 import 하나뿐이다',
      { [PAGE]: `import { identityFromToken } from '@/lib/auth/identity';`, 'lib/auth/identity.ts': `import '@/db/client';`, ...DB },
      `${PAGE}: ④ ${PAGE} → lib/auth/identity.ts → db/client`,
    ],
    [
      '소스에서 찾을 수 없는 파일',
      { [PAGE]: `import '@/lib/a.mjs';` },
      `${PAGE}: ④ ${PAGE} → lib/a.mjs (따라갈 수 없다)`,
    ],
    [
      '글자가 아닌 경로',
      { [PAGE]: `import '@/server/a';`, 'server/a.ts': `await import(name);` },
      `${PAGE}: ④ ${PAGE} → server/a.ts → import(name) (따라갈 수 없다)`,
    ],
  ])('14. 화면에서 따라가 잡는다: %s', (_name, files, expected) => {
    expect(reached(files)).toEqual([expected]);
  });

  it.each([
    'middleware.ts',
    'app/sitemap.ts',
    'app/robots.ts',
    'app/manifest.ts',
    'app/icon.tsx',
    'app/icon2.tsx',
    'app/(app)/z/apple-icon.tsx',
    'app/(app)/z/opengraph-image.tsx',
    'app/twitter-image.tsx',
    'app/forbidden.tsx',
    'app/unauthorized.tsx',
  ])('14. Next 가 이름으로 알아보는 파일에서 따라가 잡는다: %s', (file) => {
    expect(reached({ [file]: `import '@/server/a';`, 'server/a.ts': `import '@/db/client';`, ...DB })).toEqual([
      `${file}: ④ ${file} → server/a.ts → db/client`,
    ]);
  });

  it.each<[string, Record<string, string>]>([
    [
      '타입만 가져온다',
      {
        [PAGE]: `import type { Role } from '@/lib/auth/identity';\nexport type { Out } from '@/server/out';\nlet c: import('@/server/out').C;`,
        'lib/auth/identity.ts': `import '@/db/client';`,
        'server/out.ts': `import '@/db/client';`,
        ...DB,
      },
    ],
    [
      '예외로 둔 import',
      {
        'app/(app)/layout.tsx': `import { identityFromToken } from '@/lib/auth/identity';\nimport { log } from '@/lib/log';`,
        'app/(auth)/login/page.tsx': `import { safeNextPath } from '@/server/auth-web';`,
        'lib/auth/identity.ts': `import '@/db/client';`,
        'lib/log.ts': `export const log = 1;`,
        'server/auth-web.ts': `import '@/lib/auth/identity';`,
        ...DB,
      },
    ],
    [
      '화면이 아닌 파일, 스타일, 다른 패키지',
      {
        'app/layout.tsx': `import './globals.css';\nimport x from 'pg-like';`,
        'app/api/me/route.ts': `import { meHandler } from '@/server/handlers/me';`,
        'server/handlers/me.ts': `import '@/db/client';`,
        'app/(app)/z/icons.tsx': `import '@/db/client';`,
        'lib/middleware.ts': `import '@/db/client';`,
        ...DB,
      },
    ],
  ])('14. 통과시킨다: %s', (_name, files) => {
    expect(reached(files)).toEqual([]);
  });
});
