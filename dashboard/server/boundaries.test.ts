// 구조 문서 4-1 "데이터는 핸들러로만 나간다"를 지키는 곳. 소스의 import 와 export 를 훑어 셋을 본다.
// ① app/**, components/**, lib/** 는 db/ 를 import 하지 않는다(lib/auth/identity.ts 만 예외)
// ② app/(app)/**, components/** 는 server/handlers/ 를 import 하지 않는다
// ③ app/ 아래의 모든 route 파일은 server/http.ts 의 route() 로 감싼 것만 메서드로 export 한다
//    (예외는 아래 PUBLIC_ROUTES 와 health). app/** 는 createRouteKit 으로 감싸개를 새로 만들지 않는다
// 정규식이 아니라 typescript 의 구문 트리로 읽는다. 주석·글자 속의 import 에 속거나 가려지지 않는다.

import { readdirSync, readFileSync } from 'node:fs';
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
const PUBLIC_ROUTES = [/^app\/api\/auth\//, /^app\/api\/dev\/login\/route\.ts$/, /^app\/api\/jobs\/auto-visit\/route\.ts$/];
const UNWRAPPED_ROUTE = 'app/api/health/route.ts';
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

/** 어긴 곳마다 `경로: 이유`. */
function findViolations(files: SourceFile[]): string[] {
  return files.flatMap(({ path: file, source }) => {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    return [...importReasons(file, tree), ...exportReasons(file, tree)].map((reason) => `${file}: ${reason}`);
  });
}

/** 시험 파일과 test/ 를 뺀 소스 전부. */
function readSources(dir = ''): SourceFile[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) || file === 'test' ? [] : readSources(file);
    if (!/\.[jt]sx?$/.test(file) || /\.test\.[jt]sx?$/.test(file)) return [];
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
  ])('13. 통과시킨다: %s %j', (file, source) => {
    expect(findViolations([{ path: file, source }])).toEqual([]);
  });
});
