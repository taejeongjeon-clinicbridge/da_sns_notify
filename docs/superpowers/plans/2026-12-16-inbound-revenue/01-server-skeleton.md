# 01. 1단계 서버 뼈대 구현 계획

작성일 2026-12-16 · 기준 `00-architecture.md`(이하 "구조 문서"), 기획서 `docs/superpowers/specs/2026-12-15-inbound-revenue-analytics-design.md`

**목표.** 저장소에 `dashboard/`(Next.js 15 앱)를 새로 만들고, 로컬 Postgres·마이그레이션·KST 날짜 함수·닫힌 쪽으로 실패하는 로그인 검사·웹과 익스텐션의 로그인 경로를 로컬에서 끝까지 시험되는 상태로 만든다. AWS·Google·고정 주소가 없으므로 Cognito 쪽은 가짜 HTTP로만 시험하고, 배포가 필요한 두 작업(구조 문서 1.15, 1.16)은 맨 끝에 미뤄 둔다.

이 문서의 작업 14개는 모두 로컬에서 확인한다. **배포하지 않았고 실제 Cognito에서 확인한 것은 없다.** 작업 보고에도 그렇게 적는다.

## Global Constraints

모든 작업의 구현 세션과 검토 세션이 지킨다. 각 작업의 "먼저 읽을 것"이 이 절을 가리킨다.

1. 답과 보고는 한국어. 화면 글자는 한국어. 식별자·경로·명령·커밋 글은 영어.
2. `app/`, `web/`, `chrome-extension/`, `mac/`, `extension/`은 이 단계에서 건드리지 않는다. `PRODUCT.md`, `docs/etc/`, 두 목업도 고치지 않는다. 새 코드는 전부 `dashboard/` 아래다.
3. LINE 대시보드(`/Users/jeontaejeong/Documents/Coding/CB/CB_LINE_MANAGE/linemessagedashboard/`)는 읽기만 한다.
4. **Next.js는 15.x다. 16을 넣지 않는다**(Amplify Hosting이 15까지만 지원). `eslint`는 9.x(`eslint-config-next@15`의 peer가 `^9`까지), `typescript`는 5.x, `tailwindcss`는 3.x다. `latest`는 각각 10, 7, 4라서 그대로 깔면 안 된다.
5. `dashboard/` 아래에 `data`, `dist`, `logs`라는 이름의 폴더를 만들지 않는다(저장소 최상위 `.gitignore`가 어느 깊이에서든 삼킨다).
6. `package.json`의 의존 버전은 `^`·`~` 없는 정확한 버전이다. `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`은 **Task 1만** 고친다. 다른 작업에서 패키지가 모자라면 넣지 말고 `BLOCKED`로 보고한다.
7. **인증 우회 코드를 쓰지 않는다.** "개발이면 검사를 건너뛴다" 같은 분기는 없다. 로컬과 시험도 같은 `verifyIdToken`을 지나고 발급자만 다르다. 로컬 토큰을 만드는 코드는 `NODE_ENV !== 'production' && AUTH_MODE === 'local'`일 때만 돈다(`isLocalAuthEnabled()`).
8. 소스에 문자열 `dev-issuer`를 적지 않는다. 적어도 되는 곳은 `.env.example`, `.env.local`, 시험 파일(`*.test.ts`), `test/`, `scripts/check-prod.mjs`뿐이다. 로컬 발급자 주소는 환경 값 `AUTH_ISSUER`로만 들어온다.
9. `process.env`는 `lib/config.ts`에서만 읽는다(시험 파일, `test/`, `scripts/`, `*.config.ts`는 예외). `lib/config.ts`는 import될 때 아무것도 읽지 않고, 함수를 부를 때 읽는다. 예외는 `PRODUCTION_BUILD` 하나다: `next build`가 `process.env.NODE_ENV`를 글자로 바꿔 넣는 값이라, 운영 빌드는 실행할 때의 `NODE_ENV`와 상관없이 운영으로 굳는다(그래야 `pnpm build`가 로컬 `.env.local`로도 된다).
10. 로그는 `lib/log.ts`로만 남긴다. 허용 키는 `route, method, status, ms, userId, code, count`뿐이다. 요청 본문, 이름, 이메일, 전화번호, 폼 글, 토큰, 쿠키, 오류 메시지 원문을 로그에 넣지 않는다. `server/`와 `app/api/` 아래에서는 `console.*`를 쓰지 않는다(lint가 막는다).
11. 시험 먼저 쓴다(실패 확인 → 구현 → 통과). 시험 파일은 대상 옆에 둔다. DB를 쓰면 `*.db.test.ts`, 아니면 `*.test.ts`. 시험에서 실제 네트워크로 나가지 않는다.
12. 경로 핸들러는 `next/headers`의 `cookies()`·`headers()`를 쓰지 않는다. `Request`의 헤더를 읽고 `NextResponse`에 쿠키를 단다(그래야 시험에서 함수를 import해 그대로 부른다). `cookies()`는 서버 컴포넌트인 `app/(app)/layout.tsx`에서만 쓰고, Next 15에서는 `await cookies()`다.
13. 커밋은 `feat/meta-inbox-extension`에 로컬로만 한다. 작업이 가진 경로만 `git add <경로…>`로 올린다(`git add -A`, `git add .` 금지). 커밋 하나, 영어 명령문 한 줄, 푸시 금지. 커밋 글 끝에는 자기 세션이 정한 attribution 줄을 붙인다. `.env.local`, `.dev/`, `*.pem`은 커밋하지 않는다.
14. 작업을 끝낼 때마다 저장소 최상위에서 `node --test extension/test/*.test.js`가 fail 0인지 확인한다(2단계가 함께 돌면 pass는 323보다 많을 수 있다). 2단계 세션이 같은 작업 폴더에서 `extension/`을 고친다. `git status --short extension/`에 보이는 변경은 그 세션의 것이니 올리거나 되돌리지 않고, 그때 실패가 나오면 고치지 말고 그 사실을 보고에 적는다. 자기가 `extension/`을 건드리지 않았는지는 커밋 뒤 `git show --stat HEAD`로 본다.
15. 작업 글에 없는 것을 정해야 하면 구조 문서를 따르고, 구조 문서에도 없으면 더 막는 쪽을 고른 뒤 보고에 적는다. 작업 글에 분명히 적힌 값·순서·인자가 구조 문서와 달라 보이면 작업 글을 따르고 보고에 그 차이를 적는다(이 계획이 알고 정한 차이이고, 큰 것은 작업 글에 "이 계획이 정했다"고 적혀 있다). 작업 글이 말하지 않는 부분에서 구조 문서와 부딪히는 것을 만들어야 할 때만 구현하지 말고 `BLOCKED`로 보고한다.
16. context를 절반 가까이 썼으면 한 일을 보고에 적고 `PARTIAL`로 끝낸다.
17. 작업 글의 구조 문서 줄 번호는 커밋 `28dfa64`의 `00-architecture.md`(732줄, 8장의 1단계가 16개인 판) 기준이다. 그 뒤 문서가 바뀌어 줄이 어긋나면 함께 적힌 절 제목과 낱말로 찾는다. 경로는 따로 말이 없으면 모두 `dashboard/` 기준이고, 명령도 `dashboard/`에서 돌린다.
18. 화면(`app/**`의 page·layout과 `components/**`)과 `lib/**`는 `db/`를 import하지 않는다(`lib/auth/identity.ts`만 예외). `app/(app)/**`과 `components/**`는 `server/handlers/`도 import하지 않는다. `app/api/**/route.ts`는 `route()`로 감싼 것만 export 하고, `publicRoute()`는 `/api/auth/**`, `/api/dev/login`, `/api/jobs/auto-visit`(6단계)에만 쓴다(`/api/health`는 감싸지 않는다). Task 7의 `server/boundaries.test.ts`가 `pnpm test`에서 이것을 막는다.

### 사람이 먼저 해 둘 것 (2026-12-16에 이 PC에서 확인한 상태)

- `docker compose`가 깔려 있지 않다(`docker: unknown command: docker compose`). colima도 꺼져 있다. 대신 지휘 세션이 `pg_ctl`로 띄운 Postgres 17이 `127.0.0.1:54329`에 떠 있다(사용자·비밀번호 `postgres`, DB `inbound_dev`·`inbound_test`). Task 3부터의 확인은 "그 주소의 DB가 답한다"이다: `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`. 답하지 않을 때만 구현 세션은 직접 띄우지 말고 `BLOCKED`로 보고한다. `docker` 명령은 어느 작업에서도 돌리지 않는다. `docker-compose.yml`과 `db/init/`은 Task 3이 적힌 대로 쓰기만 하고 "작성만 했고 실행하지 않았다"고 보고한다(docker가 있는 PC에서 쓸 파일이다).
- pnpm 11.7.0, Node 24.22.1, psql 18.3은 있다.

### 이 계획이 정한 것과 근거

| 정한 것 | 근거 |
| --- | --- |
| 토큰 검증은 `aws-jwt-verify` 5.x의 일반 검증기 `JwtVerifier` 하나를 로컬·운영 모두에 쓴다. `jose`는 쓰지 않는다. 로컬 JWKS는 `cacheJwks()`로 넣고, 로컬 서명과 키 만들기는 `node:crypto`로 한다 | README에 `JwtVerifier.create({ issuer, audience, jwksUri })`, `cacheJwks(jwks)`, 오류 종류가 있다: https://github.com/awslabs/aws-jwt-verify · 2026-12-16에 임시 폴더에서 돌려 확인: 로컬 키로 서명한 토큰을 네트워크 없이 검증함, `iss`·`aud`·만료·서명 오류를 각각 거절함. 구조 문서의 조건("로컬 발급자에 못 쓰면 jose")에 해당하지 않는다 |
| 검증 전에 `iss`를 먼저 견준다 | 같은 실험에서, 발급자가 하나인 `JwtVerifier`는 `iss`를 보기 전에 JWKS를 받으러 나갔다(가짜 풀 주소로 355ms). 먼저 견주면 다른 발급자의 토큰을 네트워크 없이 거절한다 |
| Next 15: `cookies()`·`headers()`·`params`·`searchParams`가 Promise다. GET 경로 핸들러는 기본으로 캐시되지 않는다 | https://nextjs.org/docs/app/guides/upgrading/version-15 , https://nextjs.org/docs/15/app/api-reference/functions/cookies |
| lint는 `eslint.config.mjs`(flat) + `FlatCompat`으로 `next/core-web-vitals`, `next/typescript`를 읽는다. LINE의 `import nextVitals from 'eslint-config-next/core-web-vitals'`는 16 방식이라 베끼지 않는다 | https://nextjs.org/docs/15/app/api-reference/config/eslint |
| vitest 5: `test.projects`에 `unit`, `db` 두 project. `db`는 `fileParallelism: false`. 실행은 `vitest run --project <이름>` | https://vitest.dev/guide/projects , https://vitest.dev/config/fileparallelism (문서는 project별 설정 가능 여부를 적지 않았다. 임시 폴더에서 vitest 5.1.2로 확인: project 안의 `fileParallelism: false`로 파일이 차례로 돌았고, 빼면 겹쳐 돌았다) |
| DB는 Kysely `PostgresDialect` + `pg.Pool`. 마이그레이션은 Kysely의 `Migrator`(TS 파일 방식)가 아니라 직접 쓴 순수 SQL 실행기 | https://kysely.dev/docs/getting-started , https://kysely.dev/docs/migrations (순수 `.sql`은 다루지 않는다) |
| `pg`의 `int8`은 Number로, `date`는 `'YYYY-MM-DD'` 글자 그대로 받는다 | https://node-postgres.com/features/types (`date`는 기본으로 프로세스 현지 시각의 `Date`가 된다. KST 달력 날짜가 깨지므로 글자로 받는다. 구조 문서 3장은 `int8`만 적었다) |
| DB 시험 격리는 시험마다 `truncate`. 트랜잭션 되돌리기는 쓰지 않는다 | 문서가 정해 주지 않는 부분이라 보수적으로 골랐다. 대상 코드가 자기 연결과 자기 트랜잭션을 쓰므로 되돌리기 방식은 연결 하나를 모든 코드에 넣어야 한다 |
| pnpm 11 설정은 `dashboard/pnpm-workspace.yaml`에 둔다(`allowBuilds`) | https://pnpm.io/settings · 임시 폴더에서 확인: 승인하지 않은 설치 스크립트(esbuild)가 있으면 `pnpm install`이 exit 1이다 |
| `pnpm check:prod`는 세 가지로 증명한다: ① 빌드 결과물(`.next/server`, `.next/static`)에 `dev-issuer`와 `BEGIN PRIVATE KEY`가 없다 ② `NODE_ENV=production AUTH_MODE=local`로 `loadAuthConfig()`를 부르면 던진다 ③ 운영 빌드를 `next start`로 띄워 `/api/dev/login`이 404, 로컬 키로 서명한 토큰이 401(또는 설정이 틀리면 500)인지 두드린다. 검사가 실패도 잡는지는 일부러 흔적을 넣어 확인한다(Task 14) | 구조 문서 4-3은 ①②만 적었다. 임시 폴더에서 확인: 서버 쪽 환경 값은 `.next`에 들어가지 않으므로 ①만으로는 빈 검사가 될 수 있어 ③을 더했다 |
| `console.*`를 막는 lint 규칙은 `dashboard/eslint.config.mjs`의 한 블록이다(`files: server/**, app/api/**`에 `no-console: error`). 같은 파일에 `process.env`를 `lib/config.ts` 밖에서 못 읽게 하는 `no-restricted-syntax` 블록도 둔다 | 임시 폴더에서 eslint 9.39.5로 두 규칙이 걸리는 것을 확인 |
| 로컬 DB는 `dashboard/docker-compose.yml`(postgres:17, `127.0.0.1:54329`, DB `inbound_dev`)이고 `inbound_test`는 `db/init/01-create-test-db.sql`이 처음 뜰 때 만든다(Task 3에 전체 내용) | https://hub.docker.com/_/postgres (17은 데이터를 `/var/lib/postgresql/data`에 둔다). 이 PC에 `docker compose`가 없어 실행은 못 해 봤다 |
| Cognito 주소: `GET /oauth2/authorize`, `POST /oauth2/token`, `POST /oauth2/revoke`(본문은 `application/x-www-form-urlencoded`, 비밀값 없는 client는 `client_id`를 본문에) | https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html , …/token-endpoint.html , …/revocation-endpoint.html |

2026-12-16에 임시 폴더에서 함께 깔리고 빌드까지 된 조합(참고용. Task 1은 그날 풀리는 버전을 정확히 적는다): next 15.5.29, react 19.3.1, typescript 5.9.3, eslint 9.39.5, vitest 5.1.2, kysely 0.29.9, pg 8.23.1, zod 4.6.7, aws-jwt-verify 5.2.1, tsx 4.23.16, tailwindcss 3.4.19.

## 작업 목록

| Task | 내용 | 구조 문서 번호 | 먼저 끝나야 하는 Task |
| --- | --- | --- | --- |
| 1 | `dashboard/` 뼈대, 의존 설치, lint, vitest, `/api/health` | 1.1 | 없음 |
| 2 | `lib/config.ts`, `lib/log.ts`, `server/errors.ts` | 1.2 | 1 |
| 3 | docker compose, `db/client.ts`, 마이그레이션, `0001_users.sql`, DB 시험 도우미 | 1.3 | 1, 2 |
| 4 | `domain/kst.ts` | 1.4 | 1 |
| 5 | `scripts/dev-keys.ts`, `lib/auth/dev-token.ts`, `lib/auth/verifier.ts` | 1.5 | 2 |
| 6 | `db/repos/users.ts`, `lib/auth/cookies.ts`, `lib/auth/identity.ts` | 1.6 | 3, 5 |
| 7 | `server/http.ts`, `/api/me`, 시험 도우미 `test/local-auth.ts`, `server/boundaries.test.ts` | 1.7 | 6 |
| 8 | `lib/auth/oauth.ts`와 가짜 HTTP 시험 | 1.8 | 2 |
| 9 | `/api/dev/login`, `/api/auth/refresh`, `/api/auth/logout` | 1.9 | 5, 6, 7, 8 |
| 10 | `/api/auth/login`, `/api/auth/callback` | 1.10 | 9 |
| 11 | Tailwind·shadcn 바탕, 로그인 화면, `app/(app)/layout.tsx` | 1.11 | 9, 10 |
| 12 | `/api/auth/extension/start`, `/api/auth/extension/callback` | 1.12 | 5, 7, 8, 9 |
| 13 | `/api/auth/extension/token`, `…/refresh`, `…/logout` | 1.13 | 12 |
| 14 | `scripts/check-prod.mjs` | 1.14 | 1~13 |
| (미룸) D1, D2 | Amplify·Cognito 정의, 운영 Postgres | 1.15, 1.16 | AWS·Google·고정 주소 |

파일마다 만드는 작업은 하나다. 뒤 작업이 고치는 파일은 넷뿐이고 그 작업 글에 적혀 있다: `server/auth-web.ts`(9가 만들고 10이 더함), `server/auth-ext.ts`(12 → 13), `lib/auth/dev-token.ts`와 그 시험(5 → 12), `app/layout.tsx`·`app/page.tsx`(1 → 11).

Task 번호는 구조 문서 8장의 1단계 번호와 하나씩 맞는다(Task N = 1.N, D1 = 1.15, D2 = 1.16). 구조 문서와 다른 곳은 하나다: Task 12는 Task 9의 `server/auth-web.ts`를 본보기로 읽으므로 9 뒤에 둔다(구조 문서 1.12의 의존에는 1.9가 없다). `lib/client/api.ts`(구조 문서 4-1의 화면 쪽 갱신·재시도)는 구조 문서가 3.7에 뒀으므로 이 단계에서 만들지 않는다.

### Task 1: dashboard 뼈대 (구조 문서 1.1)

**목표.** `dashboard/`에 Next.js 15 앱의 틀을 만들고 1단계에서 쓸 의존을 전부 깐다. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`가 통과하고 `GET /api/health`가 답한다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "1-2. 나머지 선택"~"1-3. 로컬 명령"(줄 39–67), "2. `dashboard/` 배치"(줄 69–106), "환경 값" 표(줄 264–275).
- 참고(읽기만): LINE의 `next.config.ts`(보안 헤더 5개), `tsconfig.json`.

**만들 파일** (모두 `dashboard/` 아래)
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`(생성됨), `.gitignore`, `tsconfig.json`, `next.config.ts`, `next.config.test.ts`, `eslint.config.mjs`, `vitest.config.ts`, `.env.example`
- `app/layout.tsx`, `app/page.tsx`, `app/api/health/route.ts`, `app/api/health/route.test.ts`

**정확한 내용**

`package.json`의 고정 부분(의존 목록은 아래 설치 명령으로 채운다):

```json
{
  "name": "dashboard",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.7.0",
  "engines": { "node": ">=22.12.0" },
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run --project unit",
    "test:db": "vitest run --project db",
    "dev:keys": "tsx scripts/dev-keys.ts",
    "db:migrate": "tsx --env-file-if-exists=.env.local scripts/migrate.ts",
    "db:migrate:test": "tsx --env-file-if-exists=.env.local scripts/migrate.ts --test",
    "check:prod": "node scripts/check-prod.mjs"
  }
}
```

`pnpm-workspace.yaml`:

```yaml
# pnpm 11은 설정을 이 파일에서 읽는다. 의존 패키지의 설치 스크립트는 돌리지 않는다.
allowBuilds:
  esbuild: false
```

`.gitignore`:

```
node_modules/
.next/
out/
coverage/
next-env.d.ts
*.tsbuildinfo
.env
.env*.local
.dev/
*.pem
.DS_Store
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules", "amplify"]
}
```

`eslint.config.mjs`:

```js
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
```

`vitest.config.ts`:

```ts
import path from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, '.') },
  },
  test: {
    environment: 'node',
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, '.next/**', '**/*.db.test.ts'],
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
```

`.env.example`(구조 문서의 환경 값 표 전부. 값은 로컬용):

```
# 로컬 개발용. 복사해서 쓴다: cp .env.example .env.local
DATABASE_URL=postgres://postgres:postgres@localhost:54329/inbound_dev
DATABASE_URL_TEST=postgres://postgres:postgres@localhost:54329/inbound_test
AUTH_MODE=local
APP_ORIGIN=http://localhost:3000
ALLOWED_EMAIL_DOMAIN=clinicbridge.co.kr
COGNITO_REGION=
COGNITO_USER_POOL_ID=
COGNITO_DOMAIN=
COGNITO_WEB_CLIENT_ID=
COGNITO_EXT_CLIENT_ID=
EXT_REDIRECT_URIS=https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth
EXT_AUTH_RELAY=
AUTH_ISSUER=http://localhost:3000/dev-issuer
AUTH_JWKS_FILE=.dev/jwks.json
DEV_JWT_PRIVATE_KEY_FILE=.dev/private.pem
AI_PROVIDER=fake
ANTHROPIC_API_KEY=
AI_MODEL=
AI_FALLBACK_MODEL=
JOB_SECRET=local-job-secret
```

**인터페이스**
- `GET /api/health` → 200, 본문 `{ "ok": true }`, 헤더 `Cache-Control: no-store`. 인증·DB·환경 값을 쓰지 않는다. 이 경로만 `server/http.ts`를 거치지 않는다(아직 없고, 로그인 없이 살아 있는지만 답한다).
- `next.config.ts`: `poweredByHeader: false`와 `headers()`. `source: '/:path*'`에 다음 5개를 단다: `Strict-Transport-Security: max-age=63072000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- `app/layout.tsx`: `<html lang="ko">`, `metadata.title = '고객 인입·예약·매출'`. `next/font/google`을 쓰지 않는다(빌드가 네트워크에 기대게 된다). `app/page.tsx`: 글자 "준비 중입니다."만(Task 11이 바꾼다).

**근거** (2026-12-16에 공식 문서를 읽고 임시 폴더에서 돌려 확인한 것)
- vitest의 project 나누기와 `--project`: https://vitest.dev/guide/projects · `fileParallelism`: https://vitest.dev/config/fileparallelism . 문서는 project별로 줄 수 있는지 적지 않았다. vitest 5.1.2로 돌려 보니 project 안의 `fileParallelism: false`로 파일이 차례로 돌았고 빼면 겹쳐 돌았다.
- Next 15의 flat ESLint 설정(`FlatCompat`): https://nextjs.org/docs/15/app/api-reference/config/eslint . eslint 9.39.5로 위 `eslint.config.mjs`의 두 규칙이 걸리는 것을 확인했다.
- pnpm 11의 `allowBuilds`(설정은 `pnpm-workspace.yaml`): https://pnpm.io/settings . 승인하지 않은 설치 스크립트(esbuild)가 있으면 `pnpm install`이 exit 1이었다.
- Next 15에서 GET 경로 핸들러는 기본으로 캐시되지 않는다: https://nextjs.org/docs/app/guides/upgrading/version-15

**지킬 것**
1. 설치는 `dashboard/`에서 한다. 1단계의 의존을 여기서 전부 깐다.
   - `pnpm add -E next@15 react react-dom zod kysely pg aws-jwt-verify clsx tailwind-merge@2 class-variance-authority @radix-ui/react-slot tailwindcss-animate`
   - `pnpm add -DE typescript@5 @types/node@24 @types/react @types/react-dom @types/pg vitest tsx eslint@9 eslint-config-next@15 @eslint/eslintrc tailwindcss@3 postcss autoprefixer`
2. `-E`를 줘도 `이름@15`처럼 범위를 준 패키지는 `^15.5.x`로 적힌다(확인함). 설치 뒤 `package.json`에서 `^`·`~`를 모두 지워 깔린 버전 그대로 만들고 `pnpm install`을 다시 돌린다. `next`와 `eslint-config-next`는 같은 버전이어야 한다.
3. `pnpm install`이 `ERR_PNPM_IGNORED_BUILDS`를 내면 그 패키지 이름을 `pnpm-workspace.yaml`의 `allowBuilds`에 `false`로 더한다(`true`로 하지 않는다). 무엇을 더했는지 보고한다. `pnpm approve-builds`는 쓰지 않는다.
4. `create-next-app`을 쓰지 않는다. 위 파일을 직접 쓴다.
5. `next build`가 `tsconfig.json`을 스스로 고치면 그 변경은 그대로 두고 보고에 적는다.
6. `test/setup-db.ts`는 Task 3이 만든다. 여기서는 만들지 않는다(`pnpm test`는 `unit`만 돌리므로 없어도 된다).

**먼저 쓸 시험**
1. `app/api/health/route.test.ts` — `GET()`을 부른다 → `status === 200`, `await res.json()`이 `{ ok: true }`와 같다, `res.headers.get('cache-control') === 'no-store'`.
2. `next.config.test.ts` — `config.headers!()`의 결과에서 `source === '/:path*'`인 항목의 헤더를 객체로 모으면 위 5개와 정확히 같다. `config.poweredByHeader === false`.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm install` → exit 0.
- `node -e "const p=require('./package.json');const bad=Object.entries({...p.dependencies,...p.devDependencies}).filter(([,v])=>/^[\^~]/.test(v));if(bad.length){console.log(bad);process.exit(1)}"` → 출력 없음, exit 0.
- `pnpm ls next eslint typescript tailwindcss --depth 0` → next 15.x, eslint 9.x, typescript 5.x, tailwindcss 3.x.
- `pnpm lint` → 오류 0. 확인용으로 `server/tmp.ts`에 `console.log('x')` 한 줄을 넣으면 `no-console` 오류가 나고, `lib/tmp.ts`에 `process.env.X`를 넣으면 `no-restricted-syntax` 오류가 나는지 본 뒤 두 파일을 지운다.
- `pnpm typecheck` → 오류 0.
- `pnpm test` → 2개 파일, 시험 2건 이상 통과.
- `pnpm build` → 성공. 경로 표에 `ƒ /api/health`.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.
- `git status --short` → `dashboard/` 아래에 `node_modules`, `.next`가 보이지 않는다.

**범위 밖.** `docker-compose.yml`과 DB(Task 3), `lib/`, `server/`, `domain/`, `scripts/`, Tailwind 설정 파일(Task 11), `amplify/`. `lucide-react`·`recharts`·`exceljs`·`@anthropic-ai/sdk`는 깔지 않는다(뒤 단계).

**커밋**

```bash
git add dashboard/package.json dashboard/pnpm-lock.yaml dashboard/pnpm-workspace.yaml dashboard/.gitignore dashboard/tsconfig.json dashboard/next.config.ts dashboard/next.config.test.ts dashboard/eslint.config.mjs dashboard/vitest.config.ts dashboard/.env.example dashboard/app
git commit -m "Add the dashboard skeleton with Next 15, vitest projects, lint and a health route"
```

### Task 2: 환경 값, 로그, 오류 (구조 문서 1.2)

**목표.** 환경 값을 읽는 한 곳(`lib/config.ts`), 허용 키만 적는 로그(`lib/log.ts`), API 오류 형식(`server/errors.ts`)을 만든다. 운영에서 로컬 인증 설정으로는 설정 읽기가 던지는 것을 시험으로 고정한다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "환경 값" 표(줄 264–275), "4-3. 닫힌 실패와 로컬 신원"(줄 292–302), "5. API 계약"의 공통과 오류 표(줄 304–324).

**만들 파일** (`dashboard/` 아래)
- `lib/config.ts`, `lib/config.test.ts`
- `lib/log.ts`, `lib/log.test.ts`
- `server/errors.ts`, `server/errors.test.ts`

**인터페이스**

```ts
// lib/config.ts
export type Env = Record<string, string | undefined>;
export class ConfigError extends Error {}
export const LOCAL_WEB_CLIENT_ID = 'local-web';
export const LOCAL_EXT_CLIENT_ID = 'local-ext';

export interface AuthConfig {
  mode: 'local' | 'cognito';
  issuer: string;
  jwksUri: string;                 // 항상 `${issuer}/.well-known/jwks.json`
  webClientId: string;
  extClientId: string;
  cognito: { region: string; userPoolId: string; domain: string } | null;   // mode === 'cognito' 일 때만
  local: { jwksFile: string; privateKeyFile: string } | null;               // mode === 'local' 일 때만
}
export interface AppConfig { appOrigin: string; allowedEmailDomain: string; extRedirectUris: string[]; extAuthRelay: boolean }
export interface DbConfig { url: string; testUrl: string | null }

export function loadAuthConfig(env?: Env): AuthConfig;   // env 기본값은 process.env
export function loadAppConfig(env?: Env): AppConfig;
export function loadDbConfig(env?: Env): DbConfig;
export function isLocalAuthEnabled(env?: Env): boolean;  // NODE_ENV !== 'production' && AUTH_MODE === 'local'
export function isProduction(env?: Env): boolean;

// lib/log.ts
export const LOG_KEYS = ['route', 'method', 'status', 'ms', 'userId', 'code', 'count'] as const;
export interface Logger {
  info(fields: Record<string, unknown>): void;
  warn(fields: Record<string, unknown>): void;
  error(fields: Record<string, unknown>): void;
  debugError(err: unknown): void;
}
export function createLogger(sink: (level: 'info' | 'warn' | 'error', line: string) => void, now?: () => Date, env?: Env): Logger;
export const log: Logger;   // sink 는 console.log / console.warn / console.error

// server/errors.ts
export type ErrorCode =
  | 'VALIDATION' | 'UNAUTHENTICATED' | 'TOKEN_EXPIRED' | 'REFRESH_INVALID' | 'FORBIDDEN' | 'NOT_FOUND' | 'DUPLICATE'
  | 'CONFIRM_NEEDS_DATETIME' | 'CONFIRM_NEEDS_NEW_DATETIME' | 'VISIT_NEEDS_DATE' | 'ITEMS_LOCKED_CANCELLED' | 'CHANNEL_REQUIRED'
  | 'RATE_LIMITED' | 'AI_UNAVAILABLE' | 'INTERNAL';
export const ERROR_STATUS: Record<ErrorCode, number>;
export const DEFAULT_MESSAGES: Record<ErrorCode, string>;
export class AppError extends Error {
  constructor(code: ErrorCode, status: number, message: string, fields?: Record<string, string>);
  readonly code: ErrorCode; readonly status: number; readonly fields?: Record<string, string>;
}
export function appError(code: ErrorCode, message?: string, fields?: Record<string, string>): AppError;   // status 와 기본 글을 표에서 채운다
export function toErrorBody(err: unknown): { status: number; body: { error: { code: ErrorCode; message: string; fields?: Record<string, string> } } };
```

`ERROR_STATUS`: `VALIDATION` 400 · `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `REFRESH_INVALID` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `DUPLICATE` 409 · `CONFIRM_NEEDS_DATETIME`, `CONFIRM_NEEDS_NEW_DATETIME`, `VISIT_NEEDS_DATE`, `ITEMS_LOCKED_CANCELLED`, `CHANNEL_REQUIRED` 422 · `RATE_LIMITED` 429 · `AI_UNAVAILABLE` 503 · `INTERNAL` 500.

`DEFAULT_MESSAGES`: `VALIDATION` "입력값을 확인해 주세요." · `UNAUTHENTICATED` "로그인이 필요합니다." · `TOKEN_EXPIRED` "로그인이 만료되었습니다." · `REFRESH_INVALID` "다시 로그인해 주세요." · `FORBIDDEN` "접근 권한이 없습니다." · `NOT_FOUND` "찾을 수 없습니다." · `DUPLICATE` "이미 있는 항목입니다." · 422의 다섯 개 "요청을 처리할 수 없습니다." · `RATE_LIMITED` "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." · `AI_UNAVAILABLE` "AI 읽기를 지금 사용할 수 없습니다." · `INTERNAL` "서버 오류가 발생했습니다."

**지킬 것**
1. `lib/config.ts`는 import 시점에 `process.env`를 읽지 않는다. 결과를 모듈 안에 기억해 두지도 않는다(부를 때마다 읽는다).
2. `loadAuthConfig`
   - `NODE_ENV === 'production'`이면 `AUTH_MODE === 'cognito'`가 아니면 `ConfigError`(글에 `AUTH_MODE`). 이때 `AUTH_ISSUER`, `AUTH_JWKS_FILE`, `DEV_JWT_PRIVATE_KEY_FILE`은 읽지 않는다.
   - `AUTH_MODE === 'cognito'`(운영이든 아니든): `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_DOMAIN`, `COGNITO_WEB_CLIENT_ID`, `COGNITO_EXT_CLIENT_ID`가 모두 있어야 한다(trim 뒤 빈 값이면 `ConfigError`, 글에 빠진 키 이름. 값은 글에 넣지 않는다). 형식: region은 `/^[a-z]{2}-[a-z]+-\d$/`, userPoolId는 `<region>_`로 시작하고 뒤는 `/^[A-Za-z0-9]+$/`, `COGNITO_DOMAIN`은 scheme과 `/`가 없는 호스트 이름(예 `xxx.auth.ap-northeast-2.amazoncognito.com`). 어긋나면 `ConfigError`. `issuer = https://cognito-idp.<region>.amazonaws.com/<userPoolId>`, `local = null`.
   - 운영이 아니고 `AUTH_MODE === 'local'`: `AUTH_ISSUER`(http 또는 https URL, 끝에 `/` 없음), `AUTH_JWKS_FILE`, `DEV_JWT_PRIVATE_KEY_FILE`이 모두 있어야 한다. `issuer = AUTH_ISSUER`, `webClientId = 'local-web'`, `extClientId = 'local-ext'`(`COGNITO_*`는 보지 않는다), `cognito = null`.
   - 그 밖의 `AUTH_MODE`(빈 값 포함)는 `ConfigError`.
3. `loadAppConfig`: `APP_ORIGIN`은 `new URL(v).origin === v`여야 하고 운영에서는 `https:`여야 한다. `ALLOWED_EMAIL_DOMAIN`은 소문자로 바꾸고 `@`·공백이 있으면 `ConfigError`. `EXT_REDIRECT_URIS`는 쉼표로 나눠 trim 하고 빈 것을 버린다(빈 목록 허용). `EXT_AUTH_RELAY`는 정확히 `'1'`일 때만 `true`.
4. `loadDbConfig`: `DATABASE_URL`이 없으면 `ConfigError`. `testUrl`은 `DATABASE_URL_TEST` 또는 `null`.
5. `lib/log.ts`: 한 번에 JSON 한 줄 `{"level":…,"time":"<ISO>",…허용 키}`. 허용 키가 아닌 것은 버린다. 값 모양이 맞지 않아도 버린다: `route`는 `/^\/[A-Za-z0-9/_.\-\[\]]{0,200}$/`(`?`가 있으면 버림), `method`는 `/^[A-Z]{3,7}$/`, `code`는 `/^[A-Z0-9_]{1,40}$/`, `userId`는 UUID 모양, `status`·`ms`·`count`는 유한한 숫자. 이렇게 해야 이름이나 토큰을 `code` 같은 칸에 넣어도 적히지 않는다.
6. `debugError(err)`: 운영(`isProduction`)이면 아무것도 하지 않는다. 운영이 아니면 `err`의 stack을 `error` sink로 그대로 낸다(개발 중 500의 원인을 보기 위한 것. 허용 키 규칙의 유일한 예외이고 운영에서는 닿지 않는다).
7. `toErrorBody`: `AppError`면 그대로. 그 밖의 모든 것(`ConfigError` 포함)은 500 `INTERNAL`에 기본 글이고, 원래 오류의 글은 응답에 넣지 않는다. `fields`가 없으면 키를 만들지 않는다.
8. `RATE_LIMITED`의 `Retry-After`는 4단계에서 더한다. 여기서는 만들지 않는다.

**먼저 쓸 시험** (모두 `env` 객체를 인자로 넘긴다. `process.env`를 바꾸지 않는다)

`lib/config.test.ts`
1. 운영 + `AUTH_MODE=local`(로컬 값 셋 모두 있음) → `loadAuthConfig`가 `ConfigError`, 글에 `AUTH_MODE`.
2. 운영 + `AUTH_MODE` 없음 → `ConfigError`.
3. 운영 + `cognito` + 다섯 `COGNITO_*` 가운데 하나씩 빈 값(`it.each` 5건) → `ConfigError`, 글에 그 키 이름.
4. 운영 + `cognito` 값 전부(`ap-northeast-2`, `ap-northeast-2_AbCd12345`, `x.auth.ap-northeast-2.amazoncognito.com`, `web123`, `ext456`) + `AUTH_ISSUER=http://localhost:3000/dev-issuer`도 들어 있음 → `issuer === 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345'`, `jwksUri === issuer + '/.well-known/jwks.json'`, `local === null`, `webClientId === 'web123'`, `extClientId === 'ext456'`, `JSON.stringify(결과)`에 `localhost`가 없다.
5. `development` + `local` 값 전부 → `mode 'local'`, `issuer`는 넣은 값, `webClientId 'local-web'`, `extClientId 'local-ext'`, `cognito null`, `local`은 `{ jwksFile: '.dev/jwks.json', privateKeyFile: '.dev/private.pem' }`.
6. `development` + `local` + `AUTH_JWKS_FILE` 빈 값 → `ConfigError`. `AUTH_MODE` 빈 값 → `ConfigError`.
7. `test` + `cognito` 값 전부 → `mode 'cognito'`.
8. 형식: region `ap-northeast-2/../x`, userPoolId `us-east-1_Abc`(region과 다름), `COGNITO_DOMAIN=https://x.example` → 각각 `ConfigError`.
9. `isLocalAuthEnabled`: (`production`, `local`) false · (`development`, `local`) true · (`development`, `cognito`) false · (`NODE_ENV` 없음, `local`) true.
10. `loadAppConfig`: 정상 값 → 기대 객체 · `EXT_REDIRECT_URIS=' a , b ,'` → `['a','b']` · `APP_ORIGIN='http://localhost:3000/'` → `ConfigError` · 운영 + `http://…` → `ConfigError` · `ALLOWED_EMAIL_DOMAIN='@x.com'` → `ConfigError` · `EXT_AUTH_RELAY` `'1'` true, `''` false, `'true'` false.
11. `loadDbConfig`: `DATABASE_URL` 없음 → `ConfigError` · 있음 → `{ url, testUrl: null }`.

`lib/log.test.ts`(sink가 받은 줄을 `JSON.parse` 한다)
12. `info({ route: '/api/me', method: 'GET', status: 200, ms: 12, name: 'Emily', phone: '010', body: { a: 1 }, token: 'x' })` → 키가 정확히 `level, time, route, method, status, ms`.
13. 모양이 틀린 값은 빠진다: `code: 'Emily Carter'`, `route: '/api/me?email=a@b.c'`, `userId: 'abc'`, `status: '200'`, `ms: NaN`.
14. `time`은 넣어 준 `now`의 ISO 글자, `level`은 부른 함수와 같다.
15. `debugError(new Error('boom'))`: 운영 env → sink가 불리지 않는다 · 개발 env → `error` sink가 `boom`이 든 글로 한 번 불린다.

`server/errors.test.ts`
16. `ERROR_STATUS`가 위 표와 객체째로 같다.
17. `appError('FORBIDDEN')` → status 403, 글 "접근 권한이 없습니다.".
18. `toErrorBody(new AppError('VALIDATION', 400, 'x', { name: '필수' }))` → `{ status: 400, body: { error: { code: 'VALIDATION', message: 'x', fields: { name: '필수' } } } }`.
19. `toErrorBody(new Error('secret detail'))` → status 500, code `INTERNAL`, `JSON.stringify(body)`에 `secret detail`이 없다, `fields` 키가 없다. `toErrorBody(new ConfigError('AUTH_MODE …'))`도 같다.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 19건 이상(번호 하나가 `it` 하나 이상).
- `pnpm lint`, `pnpm typecheck` → 오류 0. (`lib/log.ts`의 `console.*`는 `lib/`라서 lint에 걸리지 않는다.)
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** AI·`JOB_SECRET` 설정(4·6단계), 비밀값을 SSM에서 읽기(미룬 D1), 토큰 검증.

**커밋**

```bash
git add dashboard/lib/config.ts dashboard/lib/config.test.ts dashboard/lib/log.ts dashboard/lib/log.test.ts dashboard/server/errors.ts dashboard/server/errors.test.ts
git commit -m "Add environment config that fails closed, the allow-list logger and API errors"
```

### Task 3: 로컬 Postgres, DB 접속, 마이그레이션 (구조 문서 1.3)

**목표.** 로컬 Postgres 17용 docker compose 파일을 쓰고(이 PC에서는 실행하지 않는다. DB는 `127.0.0.1:54329`에 이미 떠 있다), Kysely 접속 한 곳(`db/client.ts`), 순수 SQL 마이그레이션 실행기, `users` 표, DB 시험 도우미를 만든다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "3. DB" 규칙과 `0001_users.sql`(줄 108–125), "1-3. 로컬 명령"(줄 54–67).
- `dashboard/lib/config.ts`의 `loadDbConfig`(Task 2), `dashboard/vitest.config.ts`의 `db` project.

**시작 전 확인.** 이 PC에는 `docker compose`가 없고, 지휘 세션이 `pg_ctl`로 띄운 Postgres 17이 `127.0.0.1:54329`에 떠 있다(사용자·비밀번호 `postgres`, DB `inbound_dev`·`inbound_test`는 이미 만들어져 있다). `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`이어야 한다. 답하지 않으면 아무것도 만들지 말고 `BLOCKED`로 보고한다(직접 Postgres를 띄우거나 다시 띄우지 않는다). `docker` 명령은 돌리지 않는다(구현·검토 세션 모두. docker로 확인하지 않은 것은 결함이 아니다). `docker-compose.yml`과 `db/init/01-create-test-db.sql`은 아래에 적힌 그대로 쓰기만 하고, 보고에 "작성만 했고 실행하지 않았다"고 적는다. `dashboard/.env.local`이 없으면 `cp .env.example .env.local`(git에 올라가지 않는다).

**만들 파일** (`dashboard/` 아래)
- `docker-compose.yml`, `db/init/01-create-test-db.sql`
- `db/migrations/0001_users.sql`, `db/types.ts`, `db/client.ts`, `db/client.db.test.ts`
- `scripts/migrate.ts`, `scripts/migrate.db.test.ts`
- `test/db-guard.ts`, `test/db-guard.test.ts`, `test/setup-db.ts`

**정확한 내용**

`docker-compose.yml`(이 PC에서는 실행하지 못한다. 아래 내용을 글자 그대로 쓰고 고치지 않는다):

```yaml
name: inbound-dashboard

services:
  db:
    image: postgres:17
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: inbound_dev
    ports:
      - "127.0.0.1:54329:5432"
    volumes:
      - inbound_pg17:/var/lib/postgresql/data
      - ./db/init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d inbound_dev"]
      interval: 2s
      timeout: 3s
      retries: 30

volumes:
  inbound_pg17:
```

`db/init/01-create-test-db.sql`(데이터 폴더가 비어 있을 때 한 번만 돈다. 출처 https://hub.docker.com/_/postgres):

```sql
create database inbound_test;
```

`db/migrations/0001_users.sql`(구조 문서 줄 118–125와 열·제약이 같아야 한다. `begin`/`commit`을 적지 않는다):

```sql
-- 0001_users.sql (1단계)
create table users (
  id uuid primary key default gen_random_uuid(),
  auth_sub text not null unique,
  email text not null,
  name text,
  role text not null check (role in ('counselor','admin')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
```

**인터페이스**

```ts
// db/types.ts  (손으로 적는다. SQL 과 같아야 한다)
import type { ColumnType, Generated, Insertable, Selectable } from 'kysely';
export interface UsersTable {
  id: Generated<string>;
  auth_sub: string;
  email: string;
  name: string | null;
  role: 'counselor' | 'admin';
  created_at: ColumnType<Date, Date | undefined, never>;
  last_seen_at: ColumnType<Date, Date | undefined, Date>;
}
export interface Database { users: UsersTable }
export type UserRow = Selectable<UsersTable>;
export type NewUser = Insertable<UsersTable>;

// db/client.ts
export type Db = Kysely<Database>;
export function createDb(connectionString: string): Db;   // PostgresDialect + new pg.Pool({ connectionString, max: 5 })
export function getDb(): Db;                               // 프로세스에 하나. loadDbConfig().url 로 처음 부를 때 만든다

// scripts/migrate.ts
export interface MigrateOptions { connectionString: string; dir?: string; table?: string; log?: (line: string) => void }
export function runMigrations(opts: MigrateOptions): Promise<{ applied: string[]; skipped: string[] }>;

// test/db-guard.ts
export const DEFAULT_TEST_DATABASE_URL = 'postgres://postgres:postgres@localhost:54329/inbound_test';
export function assertTestDatabaseUrl(url: string): void;   // 아니면 던진다

// test/setup-db.ts  (db project 의 setupFiles)
export function getTestDb(): Db;
```

**근거** (2026-12-16에 공식 문서를 읽고, 임시로 띄운 Postgres 17에서 돌려 확인한 것)
- Kysely의 `PostgresDialect` + `pg.Pool`: https://kysely.dev/docs/getting-started . Kysely의 `Migrator`는 TS 파일 방식이고 순수 `.sql`은 다루지 않는다(https://kysely.dev/docs/migrations). 그래서 실행기를 직접 쓴다.
- `pg`의 형 변환: https://node-postgres.com/features/types (`date`는 기본으로 프로세스 현지 시각의 `Date`가 된다고 적혀 있다). `pg.types.setTypeParser`는 그 쪽에 설명이 없어 돌려서 확인했다: `INT8` → number, `DATE` → `'2026-12-16'` 글자, `timestamptz` → `Date`.
- 문장이 여럿인 SQL 파일은 값 없는 `client.query(text)` 한 번으로 돈다(`begin`/`commit` 사이에서 결과 3개가 돌아오는 것을 확인했다).
- DB 시험 격리는 문서가 정해 주지 않는다. 보수적으로 시험마다 `truncate`를 골랐다(대상 코드가 자기 연결과 자기 트랜잭션을 쓰므로, 되돌리기 방식은 연결 하나를 모든 코드에 넣어야 한다).
- postgres 이미지의 데이터 폴더와 `/docker-entrypoint-initdb.d`: https://hub.docker.com/_/postgres . 이 계획을 쓴 PC에는 `docker compose`가 없어 위 `docker-compose.yml`은 YAML 문법만 확인했고 띄워 보지는 못했다. 구현 세션도 띄우지 않는다(위 "시작 전 확인"). `BLOCKED`는 `127.0.0.1:54329`의 DB가 답하지 않을 때뿐이다.

**지킬 것**
1. `db/client.ts`가 import될 때 `pg`의 형 변환을 정한다: `pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v))`, `pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v)`. `timestamptz`는 기본(`Date`) 그대로 둔다.
2. `getDb()`는 인스턴스를 `globalThis`에 둔다(Next 개발 서버가 모듈을 다시 읽어도 pool이 늘지 않게). pool의 `error` 이벤트는 `log.error({ code: 'DB_POOL_ERROR' })`만 남기고 프로세스를 죽이지 않는다. `db/client.ts` 말고 어디에서도 `pg.Pool`·`Kysely`를 새로 만들지 않는다(`scripts/migrate.ts`의 `pg.Client`는 예외).
3. `runMigrations`
   - `pg.Client` 하나로 접속하고 `select pg_advisory_lock(727001)`로 겹쳐 돌지 않게 한다. 끝나면 풀고 닫는다(오류가 나도).
   - `create table if not exists <table> (name text primary key, applied_at timestamptz not null default now())`. `table` 기본값은 `schema_migrations`.
   - `dir`(기본 `db/migrations`, 이 파일 위치 기준으로 찾는다)에서 `.sql`만 이름순으로 읽는다. 이름이 `/^\d{4}_[a-z0-9_]+\.sql$/`에 안 맞으면 아무것도 적용하지 않고 던진다(글에 파일 이름).
   - 표에 적혀 있는데 파일이 없는 이름이 있으면 던진다. 아직 안 한 파일이 이미 적용한 마지막 이름보다 앞서면 던진다.
   - 안 한 파일마다 `begin` → `client.query(파일 글)`(인자 없는 query는 여러 문장을 한 번에 받는다. 2026-12-16 확인) → `insert into <table>(name) values ($1)` → `commit`. 실패하면 `rollback` 하고 던진다(뒤 파일은 하지 않는다).
   - 돌려주는 값: `applied`는 이번에 한 파일 이름, `skipped`는 이미 되어 있던 이름.
   - 직접 실행했을 때만 주 흐름이 돈다(시험이 import해도 돌지 않는다). 주 흐름: `--test`가 있으면 `loadDbConfig().testUrl`(없으면 던짐), 없으면 `.url`. 적용한 이름을 한 줄씩 찍고, 없으면 `nothing to apply`를 찍는다. 실패하면 exit 1. 접속 주소는 찍지 않는다.
4. `assertTestDatabaseUrl`: `new URL(url)`로 읽어 DB 이름(경로에서 앞의 `/`를 뗀 것)이 `_test`로 끝나고 호스트가 `localhost` 또는 `127.0.0.1`일 때만 지나간다. 아니면 접속하기 전에 던진다.
5. `test/setup-db.ts`(시험 파일마다 먼저 돈다)
   - 주소 = `process.env.DATABASE_URL_TEST ?? DEFAULT_TEST_DATABASE_URL`. 바로 `assertTestDatabaseUrl`.
   - `process.env.DATABASE_URL`을 이 주소로 덮어쓴다. 그래서 시험 안에서 `getDb()`를 불러도 개발 DB에 닿지 않는다.
   - `beforeAll`: `runMigrations`를 돌리고, `select current_database()`의 값이 `_test`로 끝나는지 한 번 더 확인한다(아니면 던진다).
   - `beforeEach`: `public` 스키마에서 `schema_migrations`를 뺀 모든 표를 `truncate … restart identity cascade`.
   - `afterAll`: 만든 접속을 닫는다.
6. 시험 격리는 truncate다. 트랜잭션 되돌리기를 쓰지 않는다. `db` project는 파일을 하나씩 돌린다(`vitest.config.ts`에 이미 있다).

**먼저 쓸 시험**

`test/db-guard.test.ts`(unit)
1. `DEFAULT_TEST_DATABASE_URL` → 던지지 않는다. `postgres://u:p@127.0.0.1:5432/x_test` → 던지지 않는다.
2. `…@localhost:54329/inbound_dev` → 던진다. `…/inbound_test_backup` → 던진다. `postgres://u:p@db.example.com:5432/inbound_test` → 던진다. `'not a url'` → 던진다.

`scripts/migrate.db.test.ts`(db)
3. setup이 이미 돌렸으므로 `select name from schema_migrations order by name` → `db/migrations`의 `.sql` 파일 이름을 이름순으로 늘어놓은 목록과 같고, 첫 항목이 `0001_users.sql`이다(뒤 단계가 `0002`를 더해도 깨지지 않게 목록을 글자로 박지 않는다).
4. `runMigrations`를 한 번 더 → `{ applied: [], skipped: <3번과 같은 목록> }`.
5. 임시 폴더에 `0001_ok.sql`(`create table tmp_a (id int);`)과 `0002_bad.sql`(`create table tmp_b (id int); select 1/0;`)을 만들고 `table: 'schema_migrations_tmp'`로 돌린다 → reject. 그 뒤 `to_regclass('public.tmp_a')`는 null이 아니고 `to_regclass('public.tmp_b')`는 null, `schema_migrations_tmp`에는 `0001_ok.sql` 한 줄. 시험 끝(`afterEach`)에 `drop table if exists tmp_a, tmp_b, schema_migrations_tmp`.
6. 임시 폴더에 `1_bad.sql` 하나, `table: 'schema_migrations_tmp'` → reject, 글에 `1_bad.sql`. `schema_migrations_tmp`가 있다면 0줄.

`db/client.db.test.ts`(db, `getTestDb()` 사용)
7. ``sql`select 11000000::bigint as n, date '2026-12-16' as d, timestamptz '2026-12-16T05:00:00Z' as t` `` → `n === 11000000`(typeof number), `d === '2026-12-16'`, `t instanceof Date`이고 `t.toISOString() === '2026-12-16T05:00:00.000Z'`.
8. `users`에 `{ auth_sub: 'sub-1', email: 'a@clinicbridge.co.kr', name: null, role: 'counselor' }`를 넣고 전부 돌려받는다 → `id`가 UUID 모양, `created_at`과 `last_seen_at`이 `Date`.
9. `role: 'owner'`로 넣기 → reject, 오류의 `code === '23514'`.
10. 같은 `auth_sub`를 두 번 → 두 번째가 reject, `code === '23505'`.
11. 앞 시험들이 넣은 뒤에도 `select count(*) from users` → 0(시험마다 비워진다).

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`(docker 명령은 돌리지 않는다. `docker-compose.yml`과 `db/init/`은 "작성만 했고 실행하지 않았다"고 보고한다).
- `psql postgres://postgres:postgres@localhost:54329/postgres -Atc "select datname from pg_database where datname like 'inbound_%' order by 1"` → `inbound_dev`, `inbound_test` 두 줄.
- `pnpm db:migrate` → `0001_users.sql`을 적용했다고 찍는다. 한 번 더 → `nothing to apply`.
- `psql postgres://postgres:postgres@localhost:54329/inbound_dev -c '\d users'` → 열 7개.
- `pnpm test:db` → 2개 파일, 시험 9건 이상 통과. `pnpm test` → 전부 통과(새 unit 시험 2건 이상).
- `pnpm lint`, `pnpm typecheck` → 오류 0.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** `db/repos/`(Task 6), 운영 DB 접속 방식과 TLS(미룬 D2), `0002` 이후 마이그레이션, 되돌리기(down) 마이그레이션.

**커밋**

```bash
git add dashboard/docker-compose.yml dashboard/db dashboard/scripts/migrate.ts dashboard/scripts/migrate.db.test.ts dashboard/test
git commit -m "Add the local Postgres compose file, the SQL migration runner, the users table and DB test helpers"
```

### Task 4: KST 날짜 함수 (구조 문서 1.4)

**목표.** 모든 날짜 계산이 기대는 `domain/kst.ts`를 만든다. 프로세스의 시간대가 무엇이든 같은 답을 낸다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "3. DB" 규칙 가운데 KST 날짜 규칙(줄 110–115. 그 가운데 112줄), "6. 도메인 모듈" 표의 `kst.ts` 줄(줄 455), "2. `dashboard/` 배치"의 `domain/` 설명(줄 81–82. `domain/schemas/`는 뒤 단계가 만든다).

**만들 파일** (`dashboard/` 아래)
- `domain/kst.ts`, `domain/kst.test.ts`

**인터페이스** (이름과 인자는 구조 문서와 같다)

```ts
export function kstDateOf(i: Date): string;                  // 그 순간의 KST 달력 날짜 'YYYY-MM-DD'
export function kstStartOf(date: string): Date;              // 그 KST 날짜의 00:00 인 순간
export function kstWallToInstant(wall: string): Date;        // 'YYYY-MM-DDTHH:mm' 를 KST 로 읽은 순간
export function addDays(date: string, n: number): string;    // 달력 날짜에 n 일(음수 가능)
export function kstHourOf(i: Date): number;                  // 0..23
export function kstWeekdayOf(date: string): 0 | 1 | 2 | 3 | 4 | 5 | 6;   // 월 = 0 … 일 = 6
export function ageOn(birth: string, today: string): number; // 만 나이
```

**지킬 것**
1. KST는 UTC+9 고정이다(서머타임 없음). `Intl`과 현지 시각 getter(`getHours`, `getDate` 등)를 쓰지 않는다. 9시간을 더한 뒤 UTC getter만 쓴다.
2. `domain/`의 import는 `zod`와 `domain/` 안쪽뿐이다. `Date.now()`와 인자 없는 `new Date()`를 쓰지 않는다.
3. 날짜 글자는 `/^\d{4}-\d{2}-\d{2}$/`이고 실제로 있는 날짜여야 한다(`2026-02-30`은 아니다). 벽시계 글자는 `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/`이고 시 0–23, 분 0–59. 어긋나거나 `Date`가 Invalid면 `RangeError`를 던진다. `addDays`의 `n`이 정수가 아니어도 `RangeError`.
4. `ageOn`: 연도 차이에서, `today`의 (월, 일)이 `birth`의 (월, 일)보다 앞이면 1을 뺀다. 그래서 2월 29일생은 평년에 3월 1일에 한 살을 먹는다. `birth > today`면 `RangeError`.

**먼저 쓸 시험** (`domain/kst.test.ts`)
1. `kstDateOf(new Date('2026-12-15T14:59:00.000Z')) === '2026-12-15'`(KST 23:59).
2. `kstDateOf(new Date('2026-12-15T15:01:00.000Z')) === '2026-12-16'`(KST 00:01). `…T15:00:00.000Z`도 `'2026-12-16'`.
3. `kstDateOf(new Date('2026-12-31T15:00:00.000Z')) === '2027-01-01'`. `kstDateOf(new Date('2028-02-28T15:00:00.000Z')) === '2028-02-29'`.
4. `kstDateOf(new Date(NaN))` → `RangeError`.
5. `kstStartOf('2026-12-16').toISOString() === '2026-12-15T15:00:00.000Z'`.
6. `kstStartOf`에 `'2026-02-30'`, `'2026-2-3'`, `''` → 각각 `RangeError`.
7. `['2026-01-01', '2026-12-31', '2028-02-29']`의 각 `d`에 대해 `kstDateOf(kstStartOf(d)) === d`.
8. `kstWallToInstant('2026-12-16T14:00').toISOString() === '2026-12-16T05:00:00.000Z'`. `kstWallToInstant('2026-12-16T00:30').toISOString() === '2026-12-15T15:30:00.000Z'`.
9. `kstWallToInstant`에 `'2026-12-16T24:00'`, `'2026-12-16 14:00'`, `'2026-12-16T14:00:00'` → 각각 `RangeError`.
10. `addDays('2026-12-31', 1) === '2027-01-01'` · `addDays('2026-03-01', -1) === '2026-02-28'` · `addDays('2028-03-01', -1) === '2028-02-29'` · `addDays('2026-12-16', 0) === '2026-12-16'` · `addDays('2026-12-16', 1.5)` → `RangeError`.
11. `kstHourOf(new Date('2026-12-15T15:01:00.000Z')) === 0` · `…T14:59:00.000Z` → `23` · `kstHourOf(new Date('2026-12-16T05:00:00.000Z')) === 14`.
12. `kstWeekdayOf('2026-12-14') === 0`(월) · `'2026-12-16'` → `2` · `'2026-12-20'` → `6` · `'2026-11-30'` → `0`.
13. `ageOn('2000-12-16', '2026-12-16') === 26` · `ageOn('2000-12-17', '2026-12-16') === 25` · `ageOn('2000-02-29', '2026-02-28') === 25` · `ageOn('2000-02-29', '2026-03-01') === 26` · `ageOn('2026-12-16', '2026-12-16') === 0` · `ageOn('2027-01-01', '2026-12-16')` → `RangeError`.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 13건 이상.
- `TZ=America/Los_Angeles pnpm test domain/kst` → 통과. `TZ=Asia/Seoul pnpm test domain/kst` → 통과(시간대에 기대지 않는다는 확인).
- `pnpm lint`, `pnpm typecheck` → 오류 0.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** `domain/period.ts`(주차 계산, 6단계), 익스텐션의 `lib/kst.js`(2단계), DB에 날짜를 넣는 코드.

**커밋**

```bash
git add dashboard/domain/kst.ts dashboard/domain/kst.test.ts
git commit -m "Add KST date helpers for the dashboard domain"
```

### Task 5: 로컬 서명 키, 로컬 토큰, ID 토큰 검증기 (구조 문서 1.5)

**목표.** 로컬 개발용 서명 키를 만드는 명령, 그 키로 토큰을 만드는 모듈, 그리고 로컬·운영이 함께 쓰는 단 하나의 검증기 `verifyIdToken`을 만든다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-1. 서버" 첫 두 항목(줄 240–243), "4-3. 닫힌 실패와 로컬 신원"(줄 292–302).
- `dashboard/lib/config.ts`의 `AuthConfig`, `isLocalAuthEnabled`와 `dashboard/server/errors.ts`의 `appError`(Task 2).
- 라이브러리 문서: https://github.com/awslabs/aws-jwt-verify 의 "Verifying JWTs from any OIDC-compatible IDP", `cacheJwks`, "Custom JWKS cache / fetcher" 부분만.

**만들 파일** (`dashboard/` 아래)
- `lib/auth/dev-token.ts`, `lib/auth/dev-token.test.ts`
- `lib/auth/verifier.ts`, `lib/auth/verifier.test.ts`
- `scripts/dev-keys.ts`, `scripts/dev-keys.test.ts`

**인터페이스**

```ts
// lib/auth/dev-token.ts  — 로컬 토큰을 만드는 유일한 모듈
export const LOCAL_ID_TOKEN_TTL_SEC = 3600;
export const LOCAL_REFRESH_TOKEN_TTL_SEC = 2592000;   // 30일
export interface DevKeyPair { kid: string; privateKeyPem: string; jwks: { keys: Array<Record<string, unknown>> } }
export interface LocalSigner extends DevKeyPair { issuer: string }
export interface DevProfile { email: string; name: string | null; emailVerified: boolean; groups: string[] }
export interface LocalTokens { idToken: string; refreshToken: string; expiresIn: number }

export function generateDevKeyPair(kid?: string): DevKeyPair;
export function signDevJwt(key: Pick<DevKeyPair, 'kid' | 'privateKeyPem'>, payload: Record<string, unknown>): string;
export function devSubOf(email: string): string;                       // 'local-' + sha256(소문자 email) 의 앞 32 hex
export function loadLocalSigner(cfg: AuthConfig, env?: Env): LocalSigner;
export function issueLocalTokens(signer: LocalSigner, p: { audience: string; profile: DevProfile; now: Date }, env?: Env): LocalTokens;
export function refreshLocalTokens(signer: LocalSigner, p: { refreshToken: string; audience: string; now: Date }, env?: Env): Promise<{ idToken: string; expiresIn: number }>;

// lib/auth/verifier.ts
export interface Claims {
  sub: string; iss: string; aud: string; exp: number; iat?: number; token_use: 'id';
  email?: unknown; email_verified?: unknown; name?: unknown; 'cognito:groups'?: unknown;   // 판정은 identity.ts 가 한다
}
export type VerifyFn = (jwt: string) => Promise<Claims>;
export interface JwksFetcher { fetch(uri: string): Promise<ArrayBuffer> }   // aws-jwt-verify 5.2.1 의 Fetcher 에 넘길 수 있는 모양(Buffer 를 섞으면 TS2322)
export function createVerifier(cfg: AuthConfig, deps?: { jwks?: { keys: Array<Record<string, unknown>> }; fetcher?: JwksFetcher }): VerifyFn;
export function verifyIdToken(jwt: string): Promise<Claims>;   // 기본 검증기: createVerifier(loadAuthConfig())

// scripts/dev-keys.ts
export function writeDevKeys(dir: string, opts?: { force?: boolean }): { created: boolean };
```

토큰 본문(둘 다 RS256, 헤더 `{ alg: 'RS256', typ: 'JWT', kid }`)
- ID 토큰: `{ iss, aud, sub: devSubOf(email), token_use: 'id', email, email_verified, name?(null이면 넣지 않음), 'cognito:groups'?(비면 넣지 않음), iat, exp: iat + 3600, jti: <uuid> }`
- 갱신 토큰: 같은 항목에 `token_use: 'refresh'`, `exp: iat + 2592000`. `name`과 `cognito:groups`를 담아 두었다가 갱신 때 그대로 다시 쓴다.

**지킬 것**
1. 키: RSA 2048, `node:crypto`의 `generateKeyPairSync`. 개인 키는 PKCS#8 PEM, 공개 키는 `publicKey.export({ format: 'jwk' })`에 `kid`, `alg: 'RS256'`, `use: 'sig'`를 더한다. `kid` 기본값은 `dev-` + 임의 8 hex. 서명은 `crypto.sign('sha256', …)`. JWT 라이브러리를 더 넣지 않는다(`jose` 없음). 이 작업의 시험 아닌 소스(`lib/auth/dev-token.ts`, `lib/auth/verifier.ts`, `scripts/dev-keys.ts`)에 `BEGIN PRIVATE KEY`라는 글자를 적지 않는다(주석 포함. PEM 머리글을 글자로 견주거나 손으로 조립하지 않고 `node:crypto`의 `export`·`createPrivateKey`에 맡긴다). `dev-token.ts`는 운영 빌드에 묶여 들어가고 Task 14의 `check:prod`가 빌드 결과물에서 그 글자를 찾으면 실패한다. 시험 파일에는 적어도 된다.
2. `loadLocalSigner(cfg, env)`: `cfg.mode === 'local'`이고 `isLocalAuthEnabled(env)`일 때만 `cfg.local`의 두 파일을 읽어 돌려준다. 아니면 `ConfigError`. 파일이 없으면 `ConfigError`(글에 `pnpm dev:keys`).
3. `issueLocalTokens`·`refreshLocalTokens`는 시각을 `p.now`에서만 얻는다(`iat = floor(now/1000)`).
4. `refreshLocalTokens`: 갱신 토큰의 서명·`iss`·`aud === p.audience`·만료·`token_use === 'refresh'`를 `aws-jwt-verify`의 `JwtVerifier`로 확인한다(서명 검증을 손으로 쓰지 않는다. 만료는 라이브러리가 실제 시계로 본다). 어느 하나라도 어긋나면 `appError('REFRESH_INVALID')`. 통과하면 같은 사람·같은 `aud`의 새 ID 토큰을 만든다. 이 검증기에 `signer.jwks`를 넣을 때도 아래 5번의 `cacheJwks` 방식(JSON으로 한 번 옮긴 뒤 `assertIsJwks`)을 쓴다.
5. `createVerifier`: 로컬·운영 모두 같은 코드다.
   - `JwtVerifier.create({ issuer: cfg.issuer, audience: [cfg.webClientId, cfg.extClientId], jwksUri: cfg.jwksUri, customJwtCheck })`. `customJwtCheck`는 `payload.token_use !== 'id'`면 던진다.
   - 두 번째 인자로 `{ jwksCache: new SimpleJwksCache({ fetcher }) }`(`aws-jwt-verify/jwk`)를 넘긴다. `cfg.mode === 'local'`이면 fetcher는 **항상 던지는 것**이고(로컬은 네트워크로 나가지 않는다), JWKS는 `deps.jwks` 또는 `cfg.local.jwksFile`을 읽어 `verifier.cacheJwks(…)`로 넣는다. `{ keys: Array<Record<string, unknown>> }`를 그대로 넘기면 TS2345이고 `assertIsJwks`에 바로 넘겨도 TS2345다(typescript 5.9.3으로 확인). 그래서 어느 쪽이든 `const parsed = JSON.parse(<파일 글 또는 JSON.stringify(deps.jwks)>); assertIsJwks(parsed); verifier.cacheJwks(parsed);`로 쓴다(`assertIsJwks`는 `aws-jwt-verify/jwk`에 있다. 이 모양이 `tsc`를 지나고 실행도 되는 것을 확인했다). `as` 단언이나 `any` 표기로 넘기지 않는다. `cognito`면 `deps.fetcher`가 있으면 그것, 없으면 라이브러리 기본값.
   - 검증 전에 `decomposeUnverifiedJwt(jwt)`(`aws-jwt-verify/jwt`)로 `iss`만 꺼내 `cfg.issuer`와 다르면 곧바로 거절한다(JWKS를 받으러 나가지 않는다). 라이브러리는 그 뒤에도 `iss`를 다시 확인한다.
   - 오류 변환: `JwtExpiredError`(`aws-jwt-verify/error`)만 `appError('TOKEN_EXPIRED')`. 그 밖의 **모든** 던짐(라이브러리 오류, 형식 오류, JWKS를 못 받음, 그 밖의 예외)은 `appError('UNAUTHENTICATED')`. 빈 글자도 `UNAUTHENTICATED`.
6. `verifyIdToken`: 처음 불릴 때 `createVerifier(loadAuthConfig())`를 만들어 기억한다. `loadAuthConfig()`가 던지면 그대로 던지고(요청은 500이 된다) 기억하지 않는다.
7. `scripts/dev-keys.ts`: `pnpm dev:keys`가 `dashboard/.dev/private.pem`(권한 0600)과 `dashboard/.dev/jwks.json`을 만든다. 둘 다 이미 있으면 덮어쓰지 않고 `already exists`를 찍고 exit 0. `--force`면 새로 만든다. 직접 실행했을 때만 주 흐름이 돈다. 키 내용은 찍지 않는다.

**먼저 쓸 시험** (키는 시험 안에서 `generateDevKeyPair()`로 만든다. 설정은 객체를 직접 만든다. 로컬 설정 `L = { mode: 'local', issuer: 'http://localhost:3000/dev-issuer', jwksUri: L.issuer + '/.well-known/jwks.json', webClientId: 'local-web', extClientId: 'local-ext', cognito: null, local: … }`, 운영 설정 `C`는 `issuer = 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_TestPool1'`, `webClientId 'web123'`, `extClientId 'ext456'`)

`lib/auth/verifier.test.ts`
1. `L` + 올바른 ID 토큰(`aud: 'local-web'`) → `sub`, `email`, `token_use: 'id'`가 든 claims. `aud: 'local-ext'`도 통과.
2. `aud: 'other'` → `AppError`, `code 'UNAUTHENTICATED'`, `status 401`.
3. 같은 키로 서명했지만 `iss: 'https://evil.example'` → `UNAUTHENTICATED`.
4. `exp`가 10초 전 → `TOKEN_EXPIRED`.
5. `token_use: 'access'` → `UNAUTHENTICATED`. `token_use: 'refresh'` → `UNAUTHENTICATED`.
6. 다른 키로 서명하고 `kid`는 같음 → `UNAUTHENTICATED`. 다른 키 + JWKS에 없는 `kid` → `UNAUTHENTICATED`.
7. `''`, `'abc'`, `'a.b'`, 헤더가 `{ alg: 'none' }`이고 서명이 빈 글자 → 각각 `UNAUTHENTICATED`.
8. 만료됐고 서명도 틀림 → `UNAUTHENTICATED`(`TOKEN_EXPIRED`가 아니다).
9. `C` + 호출을 세는 가짜 fetcher(JWKS를 `ArrayBuffer`로 돌려줌: `new TextEncoder().encode(JSON.stringify(jwks)).buffer`. `Buffer`를 돌려주면 타입이 안 맞는다) + `iss`가 `C.issuer`이고 `aud: 'web123'`인 토큰 → 통과, fetcher가 `C.jwksUri`로 1번 불림. 한 번 더 검증 → fetcher는 여전히 1번.
10. `C` + 같은 fetcher + `iss`가 로컬 발급자인 토큰(그 키가 JWKS에 있어도) → `UNAUTHENTICATED`, fetcher 0번.
11. `C` + 던지는 fetcher → `UNAUTHENTICATED`.

`lib/auth/dev-token.test.ts`
12. `issueLocalTokens`의 `idToken`이 `createVerifier(L, { jwks })`를 통과하고 `aud`, `email`, `email_verified`, `cognito:groups`가 넣은 값과 같다. `expiresIn === 3600`.
13. 그 `refreshToken`은 `createVerifier`에서 `UNAUTHENTICATED`(ID 토큰으로 쓸 수 없다).
14. `refreshLocalTokens`(같은 `audience`) → 새 `idToken`이 검증을 통과하고 `sub`, `email`, `cognito:groups`가 처음과 같다.
15. `refreshLocalTokens`에 ID 토큰을 넣음 · `audience`가 다름 · 다른 키로 서명한 것 · `now`를 31일 전으로 만들어 이미 만료된 것 · `'garbage'` → 각각 `AppError` `REFRESH_INVALID`(401).
16. `devSubOf('A@B.co') === devSubOf('a@b.co')`이고 `/^local-[0-9a-f]{32}$/`에 맞는다.
17. `loadLocalSigner(C)` → `ConfigError`. `loadLocalSigner(L, { NODE_ENV: 'production', AUTH_MODE: 'local' })` → `ConfigError`. 키 파일이 없는 경로 → `ConfigError`.

`scripts/dev-keys.test.ts`
18. 임시 폴더에 `writeDevKeys(dir)` → `{ created: true }`, `private.pem`은 `-----BEGIN PRIVATE KEY-----`로 시작하고 권한이 0600, `jwks.json`의 `keys[0]`에 `kty: 'RSA'`, `alg: 'RS256'`, `use: 'sig'`, `kid`가 있고 `d`는 없다.
19. 한 번 더 → `{ created: false }`, 두 파일의 내용이 그대로. `{ force: true }` → `{ created: true }`, `kid`가 바뀐다.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 19건 이상. 네트워크 없이 통과해야 한다.
- `pnpm dev:keys` → `.dev/private.pem`, `.dev/jwks.json` 생성. 한 번 더 → `already exists`. `git status --short` → `.dev/`가 보이지 않는다.
- `pnpm lint`, `pnpm typecheck` → 오류 0.
- `grep -rn "dev-issuer" lib scripts server app --include=*.ts --include=*.tsx | grep -v "\.test\.ts"` → 출력 없음.
- `grep -rn "BEGIN PRIVATE KEY" lib scripts server app --include=*.ts --include=*.tsx | grep -v "\.test\.ts"` → 출력 없음.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** 이메일 도메인·권한 판정과 `users` 저장(Task 6), 쿠키, 경로, 로컬 인증 코드(Task 12가 이 파일에 더한다).

**커밋**

```bash
git add dashboard/lib/auth/dev-token.ts dashboard/lib/auth/dev-token.test.ts dashboard/lib/auth/verifier.ts dashboard/lib/auth/verifier.test.ts dashboard/scripts/dev-keys.ts dashboard/scripts/dev-keys.test.ts
git commit -m "Add local signing keys, the dev token issuer and the ID token verifier"
```

### Task 6: 사용자 저장, 쿠키, 요청의 신원 (구조 문서 1.6)

**목표.** 요청에서 토큰을 꺼내 검증하고, 회사 도메인과 권한을 판정하고, `users` 행을 맞춰 `Identity`를 돌려주는 유일한 입구 `identityFrom`을 만든다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-1. 서버"(줄 240–262). 그 가운데 `identityFrom` 줄(243), 규칙 1~4(250–253), 쿠키 줄(255–256)이 이 작업의 계약이다.
- `dashboard/lib/auth/verifier.ts`의 `Claims`, `VerifyFn`, `verifyIdToken`(Task 5) · `dashboard/db/client.ts`, `dashboard/db/types.ts`, `dashboard/test/setup-db.ts`(Task 3) · `dashboard/lib/auth/dev-token.ts`의 `generateDevKeyPair`, `issueLocalTokens`, `signDevJwt`(시험에서 토큰을 만들 때).

**만들 파일** (`dashboard/` 아래)
- `db/repos/users.ts`, `db/repos/users.db.test.ts`
- `lib/auth/cookies.ts`, `lib/auth/cookies.test.ts`
- `lib/auth/identity.ts`, `lib/auth/identity.db.test.ts`

**인터페이스**

```ts
// db/repos/users.ts
export interface UpsertUserInput { authSub: string; email: string; name: string | null; role: 'counselor' | 'admin'; now: Date }
export function upsertUserBySub(db: Db, input: UpsertUserInput): Promise<{ id: string }>;
export function findUserById(db: Db, id: string): Promise<UserRow | undefined>;

// lib/auth/cookies.ts
export const ID_COOKIE = 'mbx_id';
export const REFRESH_COOKIE = 'mbx_rt';
export const OAUTH_COOKIE = 'mbx_oauth';          // 웹 로그인 중 state·verifier 보관(Task 10)
export const EXT_COOKIE = 'mbx_ext';              // 익스텐션 중계 로그인 중 보관(Task 12)
export const AUTH_COOKIE_PATH = '/api/auth';
export const REFRESH_COOKIE_MAX_AGE_SEC = 2592000;   // 30일 [잠정]
export const FLOW_COOKIE_MAX_AGE_SEC = 600;
export function readCookie(req: Request, name: string): string | null;
export function setSessionCookies(res: NextResponse, t: { idToken: string; expiresIn: number; refreshToken?: string }): void;
export function clearSessionCookies(res: NextResponse): void;
export function setFlowCookie(res: NextResponse, name: typeof OAUTH_COOKIE | typeof EXT_COOKIE, value: string): void;
export function clearFlowCookie(res: NextResponse, name: typeof OAUTH_COOKIE | typeof EXT_COOKIE): void;

// lib/auth/identity.ts
export type Role = 'counselor' | 'admin';
export interface Identity { userId: string; sub: string; email: string; name: string | null; role: Role; via: 'cookie' | 'bearer' }
export interface CachedUser { userId: string; email: string; name: string | null; role: Role; at: Date }
export interface UserIdCache { get(sub: string, now: Date): CachedUser | undefined; set(sub: string, v: CachedUser): void }
export function createUserIdCache(ttlMs?: number, max?: number): UserIdCache;   // 기본 600000, 1000
export function resetIdentityCacheForTests(): void;   // 모듈에 하나 있는 기본 cache 를 비운다. 시험 도우미만 부른다
export interface IdentityDeps { authConfig: () => unknown; verify: VerifyFn; db: () => Db; allowedEmailDomain: () => string; now: () => Date; cache: UserIdCache }
export function readCredential(req: Request): { token: string; via: 'cookie' | 'bearer' } | null;
export function identityFromToken(token: string | null | undefined, via: 'cookie' | 'bearer', deps?: Partial<IdentityDeps>): Promise<Identity>;
export function identityFrom(req: Request, deps?: Partial<IdentityDeps>): Promise<Identity>;
```

쿠키 속성(모두 `httpOnly: true, secure: true, sameSite: 'lax'`)
- `mbx_id`: `path: '/'`, `maxAge: expiresIn`.
- `mbx_rt`: `path: '/api/auth'`, `maxAge: 2592000`. `refreshToken`이 있을 때만 단다.
- `mbx_oauth`, `mbx_ext`: `path: '/api/auth'`, `maxAge: 600`.
- 지울 때는 같은 이름·같은 `path`에 빈 값과 `maxAge: 0`.

**지킬 것**
1. 쿠키는 `NextResponse`의 `res.cookies.set(name, value, options)`로 단다. `next/headers`의 `cookies()`를 쓰지 않는다. `readCookie`는 `req.headers.get('cookie')`를 직접 읽는다(`;`로 나누고 첫 `=`에서 가른다).
2. `readCredential`: `Authorization` 헤더가 있으면 그것만 본다. `Bearer <빈칸 없는 글자>` 모양이면 `via: 'bearer'`, 모양이 틀리면 `null`(쿠키로 넘어가지 않는다). 헤더가 없을 때만 `mbx_id` 쿠키를 보고 `via: 'cookie'`.
3. `identityFromToken`의 순서(구조 문서 4-1의 1~4)
   - 맨 먼저 `deps.authConfig()`를 부른다(값은 쓰지 않는다). 던지면 그대로 올린다. 구조 문서 4-3의 "운영에서 설정이 틀리면 모든 요청이 500"을 토큰 없는 요청에도 지키기 위한 것이다(이것이 없으면 토큰 없는 요청은 설정을 읽기 전에 401이 된다).
   - 토큰이 없으면 `appError('UNAUTHENTICATED')`. `verify`가 던지면 그대로 올린다(`UNAUTHENTICATED` 또는 `TOKEN_EXPIRED`).
   - `email`: claim이 글자여야 한다. 소문자로 바꾼 뒤 `@`가 정확히 하나이고, 앞부분이 비지 않고, 뒷부분이 소문자로 바꾼 `allowedEmailDomain`과 정확히 같아야 한다. `email_verified`는 boolean `true`여야 한다(글자 `'true'`는 거절). 아니면 `appError('FORBIDDEN')`. `users`에 아무것도 쓰지 않는다.
   - 권한: `cognito:groups`가 배열이고 `'admin'`이 들어 있으면 `admin`, 아니면 `counselor`. 매 요청 토큰에서 정한다.
   - `name`: claim이 글자이고 trim 뒤 비지 않으면 그 값(200자까지), 아니면 `null`.
   - `users`: cache에 그 `sub`가 있고 10분이 안 지났고 `email`·`name`·`role`이 같으면 저장된 `userId`를 쓴다. 아니면 `upsertUserBySub`를 부르고 cache를 갱신한다.
4. `upsertUserBySub`: `insert … on conflict (auth_sub) do update set email, name, role, last_seen_at = <input.now>` 뒤 `id`를 돌려준다. `created_at`은 바꾸지 않는다. 새 행의 `last_seen_at`도 `input.now`.
5. 기본 deps: `authConfig = loadAuthConfig`(`lib/config.ts`), `verify = verifyIdToken`, `db = getDb`, `allowedEmailDomain = () => loadAppConfig().allowedEmailDomain`, `now = () => new Date()`, `cache`는 모듈에 하나. `resetIdentityCacheForTests()`는 그 하나를 비우기만 한다(신원 판정을 바꾸는 스위치가 아니다. DB 시험은 시험마다 `users`를 비우므로 캐시가 남으면 없는 행의 `userId`를 돌려준다).
6. 도메인 밖 사용자를 따로 통과시키는 목록이나 스위치를 만들지 않는다.

**먼저 쓸 시험** (토큰은 시험에서 만든 키로 서명한다. `authConfig = () => L`, `verify = createVerifier(L, { jwks })`, `db = getTestDb`, `allowedEmailDomain = () => 'clinicbridge.co.kr'`, `cache`는 시험마다 새로 만든다)

`lib/auth/cookies.test.ts`(unit)
1. `setSessionCookies(res, { idToken: 'a.b.c', expiresIn: 3600, refreshToken: 'r' })` → `res.headers.getSetCookie()`가 2개. `mbx_id=a.b.c`인 것은 `Path=/`, `Max-Age=3600`, `HttpOnly`, `Secure`, `SameSite=lax`(대소문자 무시)를 담고, `mbx_rt=r`인 것은 `Path=/api/auth`, `Max-Age=2592000`.
2. `refreshToken` 없이 → 1개(`mbx_id`만).
3. `clearSessionCookies` → 두 쿠키 모두 `Max-Age=0`이고 `path`가 각각 `/`, `/api/auth`.
4. `setFlowCookie(res, 'mbx_oauth', 'v')` → `Path=/api/auth`, `Max-Age=600`. `clearFlowCookie` → `Max-Age=0`.
5. `readCookie(new Request(url, { headers: { cookie: 'a=1; mbx_id=x.y.z; b=2' } }), 'mbx_id') === 'x.y.z'`. 쿠키 헤더가 없으면 `null`. 값에 `=`가 있어도 첫 `=` 뒤 전부를 돌려준다.

`db/repos/users.db.test.ts`(db)
6. 새 `authSub` → `id`가 UUID. `findUserById(id)`의 `email`, `role`, `last_seen_at`(= 넣은 `now`)이 맞다.
7. 같은 `authSub`로 `name`과 `role`을 바꿔 다시 → 같은 `id`, 행은 1개, 값이 바뀌었고 `created_at`은 그대로.

`lib/auth/identity.db.test.ts`(db)
8. `Authorization: Bearer <올바른 토큰>` → `Identity`의 `via 'bearer'`, `role 'counselor'`, `email`, `sub`가 맞고 `userId`가 UUID. `users`에 그 `auth_sub` 행이 있다.
9. `cookie: mbx_id=<토큰>` → `via 'cookie'`.
10. bearer(사람 A)와 쿠키(사람 B)가 함께 → A, `via 'bearer'`.
11. `Authorization: Basic xxx` + 올바른 쿠키 → `UNAUTHENTICATED`. 아무것도 없음 → `UNAUTHENTICATED`. 만료된 토큰 → `TOKEN_EXPIRED`.
12. `email`이 `a@gmail.com` · `a@clinicbridge.co.kr.evil.com` · `a@evil.com@clinicbridge.co.kr` · claim 없음 → 각각 `FORBIDDEN`(403). `A@ClinicBridge.co.kr` → 통과하고 `identity.email === 'a@clinicbridge.co.kr'`.
13. `email_verified`가 `false` · 없음 · 글자 `'true'` → 각각 `FORBIDDEN`.
14. 거절은 `users`에 쓰지 않는다. `it` 하나 안에서 12번의 거절 넷과 13번의 거절 셋을 차례로 부르고(각각 `FORBIDDEN`) 곧바로 `select count(*) from users` → 0, 이어서 같은 `it` 안에서 올바른 토큰으로 한 번 부른 뒤 → 1. 반드시 한 `it` 안에서 센다(`test/setup-db.ts`가 시험마다 `users`를 비우므로, 거절과 세기를 다른 `it`으로 나누면 방금 비운 표를 세는 빈 검사가 된다).
15. `cognito:groups`가 `['admin']` → `admin` · `['counselor']` → `counselor` · 없음 → `counselor` · 글자 `'admin'` → `counselor`.
16. cache: `now = t0`에 한 번, `t0 + 1분`에 같은 토큰으로 한 번 → 행의 `last_seen_at`이 `t0` 그대로(두 번째는 DB에 쓰지 않았다). `t0 + 11분`에 한 번 더 → `last_seen_at`이 `t0 + 11분`.
17. cache 안에서 권한이 바뀜: `t0`에 그룹 없음, `t0 + 1분`에 같은 `sub`로 `['admin']` → `identity.role === 'admin'`이고 행의 `role`도 `admin`.
18. `authConfig`가 `new Error('bad config')`를 던지게 넣으면, 토큰이 없어도 올바른 토큰이 있어도 그 오류가 그대로 올라온다(`AppError`가 아니다). `users`는 0줄.
19. 기본 cache(`cache`를 넣지 않음)로 한 번 부른 뒤 `users`를 비우고 `resetIdentityCacheForTests()` → 같은 토큰으로 다시 부르면 `users`에 행이 다시 1개 생긴다.

**돌릴 명령과 기대 결과** (`dashboard/`에서. DB가 떠 있어야 한다: `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`. 답하지 않으면 직접 띄우지 말고 `BLOCKED`로 보고한다. 이 PC에는 `docker compose`가 없으므로 docker 명령은 돌리지 않는다)
- `pnpm test` → 전부 통과(새 unit 시험 5건 이상). `pnpm test:db` → 전부 통과(새 db 시험 12건 이상).
- `pnpm lint`, `pnpm typecheck` → 오류 0.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** `route()`와 Origin 검사(Task 7), 쿠키를 다는 경로(Task 9·10·12), 관리자 지정 화면(없다. Cognito 콘솔에서 한다).

**커밋**

```bash
git add dashboard/db/repos/users.ts dashboard/db/repos/users.db.test.ts dashboard/lib/auth/cookies.ts dashboard/lib/auth/cookies.test.ts dashboard/lib/auth/identity.ts dashboard/lib/auth/identity.db.test.ts
git commit -m "Add the users repository, session cookies and request identity"
```

### Task 7: 경로 감싸개 route()와 /api/me, 경계 시험 (구조 문서 1.7)

**목표.** 모든 API 경로가 지나는 `server/http.ts`(인증·권한·Origin·검증·오류 변환·로그)를 만들고, 첫 경로 `GET /api/me`로 설정 → 검증기 → 신원 → DB가 실제로 이어지는 것을 확인한다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "2. `dashboard/` 배치"에서 `server/` 부분(줄 83–86)과 `app/api/**/route.ts` 줄(97), "4-1. 서버"의 Origin·권한·"데이터는 핸들러로만 나간다" 줄(줄 259–261), "4-3"의 로그 줄(줄 299–301), "5. API 계약"의 공통과 오류 표(줄 304–324), "5-1. 인증"의 `/api/me` 줄(줄 338).
- `dashboard/lib/auth/identity.ts`(Task 6), `dashboard/server/errors.ts`, `dashboard/lib/log.ts`(Task 2), `dashboard/lib/auth/dev-token.ts`의 `issueLocalTokens`, `loadLocalSigner`와 `dashboard/scripts/dev-keys.ts`의 `writeDevKeys`(Task 5).

**만들 파일** (`dashboard/` 아래)
- `server/http.ts`, `server/http.test.ts`
- `server/boundaries.test.ts`(구조 문서 4-1 "데이터는 핸들러로만 나간다"를 지키는 시험. 뒤 작업이 경로와 화면을 더할 때마다 같이 돈다)
- `server/handlers/me.ts`
- `app/api/me/route.ts`, `app/api/me/route.db.test.ts`
- `test/local-auth.ts`(뒤 작업의 경로 시험도 쓴다)

**인터페이스**

```ts
// server/http.ts
export interface Ctx { identity: Identity; db: Db; now: Date }          // parser 는 4단계에서 더한다
export type Handler<I, O> = (ctx: Ctx, input: I) => Promise<O> | O;
export type Segment = { params: Promise<Record<string, string>> };
export const EMPTY_SEGMENT: Segment;   // { params: Promise.resolve({}) }. 시험에서 RouteFn 을 부를 때 둘째 인자로 쓴다
export type RouteFn = (req: Request, seg: Segment) => Promise<Response>;   // seg 는 필수다(아래 4번)
export interface RouteDeps { identityFrom: (req: Request) => Promise<Identity>; getDb: () => Db; now: () => Date; appOrigin: () => string; logger: Logger }
export function assertSameOrigin(req: Request, appOrigin: string): void;   // Origin 헤더가 appOrigin 과 다르거나 없으면 FORBIDDEN
export function createRouteKit(deps?: Partial<RouteDeps>): {
  route<I, O>(minRole: Role, schema: z.ZodType<I> | null, handler: Handler<I, O>): RouteFn;
  publicRoute(fn: RouteFn): RouteFn;
};
export const { route, publicRoute } = createRouteKit();

// server/handlers/me.ts
export function meHandler(ctx: Ctx): { user: { id: string; email: string; name: string | null; role: Role }; serverTime: string };

// app/api/me/route.ts
export const GET = route('counselor', null, meHandler);

// test/local-auth.ts
export interface LocalAuthEnv {
  readonly signer: LocalSigner;          // beforeAll 이 돈 뒤에만 읽을 수 있다(그 전에 읽으면 던진다)
  tokensFor(p?: Partial<DevProfile> & { audience?: string; now?: Date }): LocalTokens;   // 기본: dev@clinicbridge.co.kr, 검증됨, 그룹 없음, aud 'local-web', 지금
}
export function useLocalAuthEnv(): LocalAuthEnv;   // 시험 파일의 최상위에서 부른다. hook 을 스스로 건다
```

`GET /api/me`(상담사 이상) → 200 `{ "user": { "id", "email", "name", "role" }, "serverTime": "<ISO UTC>" }`. 오류는 401 `UNAUTHENTICATED`/`TOKEN_EXPIRED`, 403 `FORBIDDEN`.

**지킬 것**
1. `route()`가 하는 일과 순서
   - `identityFrom(req)`.
   - `identity.via === 'cookie'`이고 메서드가 `GET`이 아니면 `assertSameOrigin`(구조 문서 4-1 그대로다. `HEAD`도 `GET`이 아닌 쪽이다). bearer 요청에는 하지 않는다.
   - `minRole === 'admin'`인데 `identity.role !== 'admin'`이면 `FORBIDDEN`.
   - 입력: `schema === null`이면 본문을 읽지 않고 `undefined`. 아니면 `GET`·`HEAD`·`DELETE`는 쿼리(`Object.fromEntries(url.searchParams)`), 그 밖은 JSON 본문(객체가 아니거나 JSON이 아니면 `VALIDATION`). 거기에 `await seg.params`를 덮어 합친 뒤 `schema.safeParse`. 실패하면 `VALIDATION`이고 `fields`는 issue마다 `path.join('.')`(빈 path는 `_`) → 그 issue의 글(같은 키는 첫 것만).
   - `handler({ identity, db: getDb(), now: now() }, input)`.
   - 응답: 200 + JSON. 모든 응답(오류 포함)에 `Cache-Control: no-store`. 구조 문서의 `route(minRole, schema, handler)`에는 201·204를 내는 방법이 없다. 이 단계에는 필요 없으므로 더하지 않는다(필요한 뒤 단계가 구조 문서를 고친 뒤 더한다). `ctx.parser`도 4단계가 더하므로 지금 `Ctx`에는 없다.
   - 던져진 것은 `toErrorBody`로 바꾼다. `AppError`가 아닌 것은 `logger.debugError(err)`도 부른다.
   - 끝에 로그 한 줄: `{ route: <pathname>, method, status, ms, userId?(신원이 정해졌을 때), code?(오류일 때) }`. 5xx는 `error`, 나머지는 `info`. `ms`는 걸린 시간을 `Math.round(…)`로 감싼 0 이상의 정수로 넘긴다(`performance.now()`의 차는 소수다). 지금의 `lib/log.ts`(커밋 `389d64f`)는 모양이 안 맞는 값을 오류 없이 버린다: `status`는 100–599의 정수, `ms`·`count`는 0–10,000,000의 정수, `code`는 `/^[A-Z][A-Z0-9_]{0,39}$/`, `userId`는 UUID 모양. 소수 `ms`를 넘기면 그 키만 빠진 줄이 남는다.
2. `publicRoute(fn)`: 신원 확인 없이 `fn`을 부르고, 던져진 것의 변환과 로그 한 줄만 한다(로그인 경로들이 쓴다. 로그 줄은 1번과 같은 모양이고 `ms`도 `Math.round(…)`한 정수다). 응답에 `Cache-Control`이 없으면 `no-store`를 단다.
3. CORS 헤더를 어디에도 달지 않는다. middleware 파일을 만들지 않는다.
4. Next 15에서 경로 함수의 둘째 인자는 `{ params: Promise<…> }`이고 `await seg.params`로 읽는다(출처: https://nextjs.org/docs/app/guides/upgrading/version-15 의 "Async Request APIs"). `RouteFn`의 `seg`를 `seg?:`로 적으면 `next build`가 `Type "Segment | undefined" is not a valid type for the function's second argument`로 실패한다(Next 15.5.29에서 돌려 확인했다). 그래서 필수 인자다. 시험에서 `RouteFn`을 직접 부를 때는 `EMPTY_SEGMENT`를 넘긴다.
5. `app/api/**/route.ts`는 `server/http.ts`의 `route` 또는 `publicRoute`로 감싼 것만 export 한다(`/api/health`만 예외로 그대로 둔다). `publicRoute`를 써도 되는 곳은 `/api/auth/**`, `/api/dev/login`, `/api/jobs/auto-visit`(6단계가 만든다)뿐이다.
6. `test/local-auth.ts`의 `useLocalAuthEnv()`는 시험 파일의 **최상위**에서 부른다(`const env = useLocalAuthEnv()`). 안에서 hook 셋을 스스로 건다(vitest 5.1.2에서 도우미가 최상위에서 건 `beforeAll`·`beforeEach`가 도는 것을 확인했다).
   - `beforeAll`: 임시 폴더에 `writeDevKeys`로 키를 만들고 `vi.stubEnv`로 `AUTH_MODE=local`, `AUTH_ISSUER=http://localhost:3000/dev-issuer`, `AUTH_JWKS_FILE`·`DEV_JWT_PRIVATE_KEY_FILE`=그 임시 파일, `APP_ORIGIN=http://localhost:3000`, `ALLOWED_EMAIL_DOMAIN=clinicbridge.co.kr`, `EXT_REDIRECT_URIS=https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth`, `EXT_AUTH_RELAY=`(빈 값)을 넣는다. `NODE_ENV`는 건드리지 않는다(vitest에서는 `test`). `DATABASE_URL`은 `test/setup-db.ts`가 이미 시험 DB로 바꿔 둔다.
   - `beforeEach`: `resetIdentityCacheForTests()`(Task 6). `test/setup-db.ts`가 시험마다 `users`를 비우므로, 모듈의 캐시에 남은 `userId`가 없는 행을 가리키지 않게 한다.
   - `afterAll`: `vi.unstubAllEnvs()`와 임시 폴더 삭제.
   - 경로 모듈은 환경 값이 들어간 뒤에 읽혀야 하므로, 시험 파일은 `useLocalAuthEnv()` 아래에 건 `beforeAll`이나 시험 안에서 **동적 import** 한다.
7. `server/boundaries.test.ts`는 `node:fs`로 `dashboard/`의 소스(`.ts`, `.tsx`. `node_modules`, `.next`, `.dev`는 건너뛴다)를 읽고 `import … from '…'`, `import('…')`, `export … from '…'`의 경로를 정규식으로 뽑아 본다. `@/db/…`와 상대 경로로 `db/`에 닿는 것 모두 `db/` import로 친다. 시험 파일(`*.test.ts`, `*.test.tsx`)과 `test/`는 검사 대상에서 뺀다. 셋을 확인한다: ① `app/**`, `components/**`, `lib/**`는 `db/`를 import하지 않는다(`lib/auth/identity.ts`만 예외) ② `app/(app)/**`과 `components/**`는 `server/handlers/`를 import하지 않는다 ③ `app/api/**/route.ts`의 `export const <GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS>`는 모두 `= route(`로 시작한다. 예외는 구조 문서 5장 공통의 목록 그대로다: `app/api/auth/**`, `app/api/dev/login/route.ts`, `app/api/jobs/auto-visit/route.ts`는 `= publicRoute(`로 시작해야 하고(마지막 것은 6단계가 만든다. 지금은 파일이 없어도 규칙은 넣어 둔다), `app/api/health/route.ts`만 검사하지 않는다. `export function`·`export async function`·`export default`로 메서드를 내보내면 실패다. 검사하는 함수는 파일 목록과 글을 인자로 받게 만들어, 일부러 어긴 가짜 입력으로도 시험한다.

**먼저 쓸 시험**

`server/http.test.ts`(unit. `createRouteKit`에 가짜 `identityFrom`, 가짜 `getDb`, 고정 `now`, `appOrigin: () => 'http://localhost:3000'`, 줄을 모으는 `createLogger`를 넣는다)
1. 상담사 + `GET` → 200, 본문이 핸들러의 값, `Cache-Control: no-store`.
2. `identityFrom`이 `UNAUTHENTICATED`를 던짐 → 401, 본문 `{ error: { code: 'UNAUTHENTICATED', message: '로그인이 필요합니다.' } }`, 핸들러는 불리지 않는다. `TOKEN_EXPIRED`도 401에 그 code.
3. `minRole 'admin'` + 상담사 → 403 `FORBIDDEN` · 관리자 → 200.
4. 쿠키 신원 + `POST`: Origin 없음 → 403 · `http://evil.example` → 403 · `http://localhost:3000` → 200. 쿠키 신원 + `DELETE` + Origin 없음 → 403. bearer 신원 + `POST` + Origin 없음 → 200. 쿠키 신원 + `GET` + Origin 없음 → 200.
5. `POST` 본문이 JSON이 아님 → 400 `VALIDATION`. `z.strictObject({ count: z.number().int() })`에 `{ count: 'x' }` → 400이고 `fields.count`가 있다. `{ count: 1, extra: 1 }` → 400.
6. `GET /x?from=2026-12-01`의 입력이 `{ from: '2026-12-01' }`. `seg.params`가 `{ id: 'abc' }`이고 쿼리에도 `id=zzz`가 있으면 입력의 `id === 'abc'`.
7. 핸들러가 `appError('NOT_FOUND')` → 404. `new Error('boom secret')` → 500 `INTERNAL`이고 응답 글에 `boom secret`이 없다.
8. 1·2·3·5·7번의 모든 응답(200, 401, 403, 400, 404, 500)에 `Cache-Control: no-store`가 있고 `access-control-allow-origin` 헤더가 없다.
9. 로그: 요청마다 한 줄이고 키가 `level, time, route, method, status, ms, userId, code`의 부분집합이다. `route`는 pathname, `userId`는 신원의 것(가짜 신원의 `userId`는 UUID 모양으로 준다. 아니면 `lib/log.ts`가 그 키를 버린다). 성공한 요청의 줄에 `ms`가 있고 `Number.isInteger(ms)`이며 0 이상이다. 본문에 `{ name: 'Emily Carter' }`를 보내도 로그 줄에 `Emily`가 없다. 500이면 `level 'error'`.
10. `publicRoute`: `fn`이 `appError('REFRESH_INVALID')`를 던짐 → 401 그 code, 로그 한 줄(그 줄의 `ms`가 정수이고 `code === 'REFRESH_INVALID'`). `fn`이 돌려준 302 응답은 상태와 `Location`이 그대로다.
11. `assertSameOrigin`: 같음 → 통과 · 다름·없음 → `FORBIDDEN`.

`server/boundaries.test.ts`(unit)
12. 실제 소스 전체가 ①②③을 지킨다(어긴 파일이 있으면 `경로: 이유` 목록으로 실패한다). 훑은 파일이 1개 이상이고 그 안에 `app/api/me/route.ts`가 들어 있는 것도 확인한다(파일을 하나도 못 찾으면 통과가 아니라 실패다).
13. 가짜 입력으로 어김을 잡는다: `components/x.tsx`가 `@/db/client`를 import → ①. `lib/y.ts`가 `../db/repos/users`를 import → ①. `lib/auth/identity.ts`가 `@/db/repos/users`를 import → 통과. `app/(app)/z/page.tsx`가 `@/server/handlers/me`를 import → ②. `app/api/things/route.ts`가 `export const GET = publicRoute(…)` → ③. 같은 파일이 `export async function POST` → ③. `app/api/auth/x/route.ts`의 `export const POST = publicRoute(…)` → 통과. `app/api/jobs/auto-visit/route.ts`의 `export const POST = publicRoute(…)` → 통과, 같은 파일이 `export const POST = route(…)`이거나 `export async function POST` → ③. `app/api/health/route.ts`의 `export async function GET` → 통과.

`app/api/me/route.db.test.ts`(db. 최상위에서 `const env = useLocalAuthEnv()`, 그 아래 `beforeAll`에서 `GET`을 **동적 import** 한다. 기본 배선을 그대로 쓴다. 부를 때 `GET(req, EMPTY_SEGMENT)`. 아래의 `tokensFor`는 `env.tokensFor`다)
14. `Authorization: Bearer <tokensFor({ audience: 'local-ext' }).idToken>` → 200, `user.email === 'dev@clinicbridge.co.kr'`, `user.role === 'counselor'`, `user.id`가 UUID, `serverTime`이 ISO 글자.
15. `cookie: mbx_id=<tokensFor().idToken>` → 200.
16. 토큰 없음 → 401 `UNAUTHENTICATED`. `tokensFor({ now: 2시간 전 })` → 401 `TOKEN_EXPIRED`.
17. `tokensFor({ groups: ['admin'] })` → `user.role === 'admin'`. `tokensFor({ email: 'x@gmail.com' })` → 403 `FORBIDDEN`.

**돌릴 명령과 기대 결과** (`dashboard/`에서. DB가 떠 있어야 한다: `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`. 답하지 않으면 직접 띄우지 말고 `BLOCKED`로 보고한다. 이 PC에는 `docker compose`가 없으므로 docker 명령은 돌리지 않는다)
- `pnpm test` → 전부 통과(새 unit 시험 13건 이상). `pnpm test:db` → 전부 통과(새 db 시험 4건 이상).
- `pnpm lint`, `pnpm typecheck`, `pnpm build` → 오류 0. 빌드 경로 표에 `ƒ /api/me`.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** `ctx.parser`(4단계), `Retry-After`(4단계), 로그인 경로(Task 9~13), `/api/health`를 고치는 일.

**커밋**

```bash
git add dashboard/server/http.ts dashboard/server/http.test.ts dashboard/server/boundaries.test.ts dashboard/server/handlers/me.ts dashboard/app/api/me dashboard/test/local-auth.ts
git commit -m "Add the route wrapper with auth, validation, error mapping and logging, plus /api/me"
```

### Task 8: Cognito OAuth 도우미 (구조 문서 1.8)

**목표.** Cognito의 로그인 주소를 만들고 인증 코드 교환·토큰 갱신·갱신 토큰 폐기를 하는 `lib/auth/oauth.ts`를 만든다. 실제 Cognito가 없으므로 가짜 HTTP로만 시험한다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-1. 서버"에서 웹 로그인 줄(줄 255–257)과 Cognito 구성 줄(줄 262), "4-2. 익스텐션"(줄 277–290).
- `dashboard/lib/config.ts`의 `AuthConfig`, `dashboard/server/errors.ts`(Task 2).
- AWS 문서(필요한 부분만): https://docs.aws.amazon.com/cognito/latest/developerguide/token-endpoint.html 의 "Request parameters in body"와 "Examples of negative responses".

**만들 파일** (`dashboard/` 아래)
- `lib/auth/oauth.ts`, `lib/auth/oauth.test.ts`

**인터페이스**

```ts
export type OAuthClient = 'web' | 'ext';
export interface TokenSet { idToken: string; refreshToken?: string; expiresIn: number }
export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;
export const OAUTH_SCOPE = 'openid email profile';
export const OAUTH_TIMEOUT_MS = 5000;

export function makeState(): string;                                  // 임의 32바이트의 base64url
export function makePkce(): { verifier: string; challenge: string }; // verifier = 임의 32바이트의 base64url(43자)
export function challengeOf(verifier: string): string;               // base64url(sha256(verifier))
export function webRedirectUri(appOrigin: string): string;           // `${appOrigin}/api/auth/callback`
export function extRelayRedirectUri(appOrigin: string): string;      // `${appOrigin}/api/auth/extension/callback`
export function buildAuthorizeUrl(cfg: AuthConfig, p: { client: OAuthClient; redirectUri: string; state: string; codeChallenge: string }): string;
export function exchangeCode(cfg: AuthConfig, p: { client: OAuthClient; code: string; codeVerifier: string; redirectUri: string }, fetchImpl?: FetchLike): Promise<TokenSet>;
export function refreshTokens(cfg: AuthConfig, p: { client: OAuthClient; refreshToken: string }, fetchImpl?: FetchLike): Promise<TokenSet>;
export function revokeRefreshToken(cfg: AuthConfig, p: { client: OAuthClient; refreshToken: string }, fetchImpl?: FetchLike): Promise<void>;
```

Cognito 쪽 모양(2026-12-16에 위 AWS 문서에서 읽음)
- 로그인: `GET https://<cfg.cognito.domain>/oauth2/authorize`, 쿼리 `response_type=code`, `client_id`, `redirect_uri`, `scope=openid email profile`, `state`, `code_challenge_method=S256`, `code_challenge`, `identity_provider=Google`.
- 토큰: `POST https://<domain>/oauth2/token`, 헤더 `Content-Type: application/x-www-form-urlencoded`, `Authorization` 헤더 없음(비밀값 없는 client). 코드 교환 본문 `grant_type=authorization_code&client_id&code&redirect_uri&code_verifier`, 갱신 본문 `grant_type=refresh_token&client_id&refresh_token`. 성공 200 `{ id_token, access_token, refresh_token?, token_type, expires_in }`(갱신은 회전이 켜져 있을 때만 `refresh_token`). 실패 400 `{ "error": "invalid_request|invalid_client|invalid_grant|unauthorized_client|unsupported_grant_type" }`.
- 폐기: `POST https://<domain>/oauth2/revoke`, 같은 Content-Type, 본문 `token=<갱신 토큰>&client_id`. 성공은 200에 빈 본문.

**지킬 것**
1. `client_id`는 `client === 'web' ? cfg.webClientId : cfg.extClientId`. `cfg.cognito === null`이면 네 함수 모두 `ConfigError`를 던진다(로컬에서는 부르지 않는다).
2. 주소와 본문은 `URL`·`URLSearchParams`로 만든다. 글자를 이어 붙이지 않는다.
3. `fetchImpl`의 기본값은 전역 `fetch`를 감싼 것. 호출마다 `AbortSignal.timeout(5000)`.
4. 응답은 zod로 확인한다: `id_token`은 빈 글자가 아닌 글자, `expires_in`은 양수, `refresh_token`은 있으면 글자. `TokenSet`으로 옮길 때 `access_token`은 버린다.
5. 오류 변환
   - `exchangeCode`: 400이고 `error === 'invalid_grant'` → `appError('UNAUTHENTICATED')`. 그 밖의 200 아닌 상태, 네트워크 오류, 시간 초과, JSON이 아님, 모양이 틀림 → `appError('INTERNAL')`.
   - `refreshTokens`: 400이고 `error === 'invalid_grant'` → `appError('REFRESH_INVALID')`. 그 밖은 위와 같이 `INTERNAL`.
   - `revokeRefreshToken`: HTTP 상태·네트워크 오류·시간 초과 어느 경우에도 던지지 않는다(시도만 한다). 예외는 1번 하나다: `cfg.cognito === null`이면 이 함수도 `ConfigError`로 reject 한다(부르는 쪽은 Cognito 모드에서만 부른다).
6. 토큰·코드·응답 본문을 로그에 넣지 않는다. 이 파일은 로그를 남기지 않는다.

**먼저 쓸 시험** (`lib/auth/oauth.test.ts`. 운영 설정 `C`: `cognito.domain = 'x.auth.ap-northeast-2.amazoncognito.com'`, `webClientId 'web123'`, `extClientId 'ext456'`. 가짜 `fetchImpl`은 받은 `url`·`init`을 기록하고 정해 준 응답을 돌려준다)
1. `challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk') === 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'`(RFC 7636 부록 B).
2. `makePkce()`: `verifier`가 `/^[A-Za-z0-9_-]{43}$/`, `challenge === challengeOf(verifier)`. 두 번 부르면 `verifier`가 다르다. `makeState()`도 `/^[A-Za-z0-9_-]{43}$/`이고 두 번이 다르다.
3. `buildAuthorizeUrl(C, { client: 'web', redirectUri: 'https://app.example.com/api/auth/callback', state: 'S', codeChallenge: 'CH' })`를 `new URL`로 읽으면 `origin + pathname === 'https://x.auth.ap-northeast-2.amazoncognito.com/oauth2/authorize'`이고 쿼리가 정확히 `response_type=code, client_id=web123, redirect_uri=<그 값>, scope='openid email profile', state=S, code_challenge_method=S256, code_challenge=CH, identity_provider=Google` 8개.
4. `client: 'ext'` → `client_id=ext456`.
5. 로컬 설정(`cognito: null`)으로 `buildAuthorizeUrl` → `ConfigError`.
6. `exchangeCode` 성공: 가짜가 200 `{ id_token: 'i', access_token: 'a', refresh_token: 'r', token_type: 'Bearer', expires_in: 3600 }` → 결과가 정확히 `{ idToken: 'i', refreshToken: 'r', expiresIn: 3600 }`. 기록된 `url === 'https://x.auth.ap-northeast-2.amazoncognito.com/oauth2/token'`, `method 'POST'`, `Content-Type`이 `application/x-www-form-urlencoded`, `Authorization` 헤더 없음, 본문을 `URLSearchParams`로 읽으면 `grant_type=authorization_code, client_id=web123, code, redirect_uri, code_verifier`가 넣은 값과 같다.
7. `exchangeCode` 400 `{ error: 'invalid_grant' }` → `UNAUTHENTICATED`. 400 `{ error: 'invalid_client' }` → `INTERNAL`. 500 → `INTERNAL`. fetch가 reject → `INTERNAL`. 200인데 `id_token` 없음 → `INTERNAL`.
8. `refreshTokens` 성공(회전 꺼짐): 200 `{ id_token: 'i2', access_token: 'a', expires_in: 3600 }` → `{ idToken: 'i2', expiresIn: 3600 }`이고 `refreshToken` 키가 없다. 본문은 `grant_type=refresh_token, client_id=ext456(client 'ext'), refresh_token`.
9. `refreshTokens` 성공(회전 켜짐): `refresh_token: 'r2'`가 오면 `refreshToken === 'r2'`.
10. `refreshTokens` 400 `invalid_grant` → `REFRESH_INVALID`(401). 500 → `INTERNAL`.
11. `revokeRefreshToken`: `url`이 `…/oauth2/revoke`, 본문 `token=<값>&client_id=web123`. 가짜가 400·500을 돌려주거나 reject 해도 resolve 한다.
12. `webRedirectUri('https://app.example.com') === 'https://app.example.com/api/auth/callback'`, `extRelayRedirectUri(…) === 'https://app.example.com/api/auth/extension/callback'`.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 12건 이상. 실제 네트워크 호출 없음.
- `pnpm lint`, `pnpm typecheck` → 오류 0.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → 323 pass.

**범위 밖.** 경로(Task 9·10·12·13), 로그아웃 주소(`/logout`), 실제 Cognito로 하는 확인(미룬 D1).

**커밋**

```bash
git add dashboard/lib/auth/oauth.ts dashboard/lib/auth/oauth.test.ts
git commit -m "Add the Cognito OAuth helpers for authorize URLs, token exchange, refresh and revoke"
```

### Task 9: 개발 로그인, 세션 갱신, 로그아웃 경로 (구조 문서 1.9)

**목표.** 웹 세션 쿠키를 만들고(로컬 전용 `/api/dev/login`), 갱신하고(`/api/auth/refresh`), 지우는(`/api/auth/logout`) 세 경로를 로컬 분기와 Cognito 분기 모두 만든다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-1. 서버"에서 쿠키·Origin 줄(줄 255–259), "4-3. 닫힌 실패와 로컬 신원"(줄 292–302), "5-1. 인증" 표(줄 326–338).
- `dashboard/lib/auth/cookies.ts`(Task 6), `dashboard/lib/auth/dev-token.ts`(Task 5), `dashboard/lib/auth/oauth.ts`(Task 8), `dashboard/server/http.ts`의 `publicRoute`, `assertSameOrigin`, `createRouteKit`(Task 7), `dashboard/lib/config.ts`(Task 2).

**만들 파일** (`dashboard/` 아래)
- `server/auth-web.ts`, `server/auth-web.test.ts`
- `app/api/dev/login/route.ts`, `app/api/auth/refresh/route.ts`, `app/api/auth/logout/route.ts`

**인터페이스**

```ts
// server/auth-web.ts
export interface WebAuthDeps {
  authConfig: () => AuthConfig;          // 기본 loadAuthConfig
  appConfig: () => AppConfig;            // 기본 loadAppConfig
  localEnabled: () => boolean;           // 기본 isLocalAuthEnabled
  localSigner: () => LocalSigner;        // 기본 () => loadLocalSigner(loadAuthConfig())
  fetchImpl?: FetchLike;                 // Cognito 호출. 없으면 oauth.ts 의 기본값
  checkIdentity: (idToken: string) => Promise<void>;   // Task 10 이 쓴다. 기본 identityFromToken(idToken, 'cookie')
  now: () => Date;
}
export interface WebAuth { devLogin: RouteFn; refresh: RouteFn; logout: RouteFn }   // Task 10 이 login, callback 을 더한다
export function createWebAuth(deps?: Partial<WebAuthDeps>): WebAuth;
export const webAuth: WebAuth;   // 기본 deps

// 경로 파일(각각 한 줄)
// app/api/dev/login/route.ts     export const POST = publicRoute(webAuth.devLogin);
// app/api/auth/refresh/route.ts  export const POST = publicRoute(webAuth.refresh);
// app/api/auth/logout/route.ts   export const POST = publicRoute(webAuth.logout);
```

경로 계약
- `POST /api/dev/login`(로컬 전용) — 본문 `{ email: 이메일 모양의 글자(zod의 이메일 검사. 도메인은 보지 않는다), name?: string(1~100자), role?: 'counselor' | 'admin'(기본 'counselor'), emailVerified?: boolean(기본 true) }`, 다른 키는 400. 성공 204 + 쿠키 `mbx_id`, `mbx_rt`(`aud`는 `local-web`). 로컬 인증이 꺼져 있으면 404 `NOT_FOUND`. Origin이 다르면 403. 구조 문서 5-1에 이 경로의 모양이 없어 이 계획이 정했다.
- `POST /api/auth/refresh` — 쿠키 `mbx_rt` → 204 + 새 `mbx_id`(새 갱신 토큰이 오면 `mbx_rt`도). 쿠키가 없거나 갱신이 거절되면 401 `REFRESH_INVALID`이고 두 쿠키를 지운다. Origin이 다르면 403.
- `POST /api/auth/logout` — 204 + 두 쿠키 삭제. Cognito 모드에서 `mbx_rt`가 있으면 폐기를 시도한다. 쿠키가 없어도 204. Origin이 다르면 403.

**지킬 것**
1. 핸들러는 `(req: Request) => Promise<Response>`이고, 오류는 `AppError`를 던진다(변환과 로그는 `publicRoute`가 한다). 응답은 `NextResponse`로 만들고 쿠키는 `lib/auth/cookies.ts`의 함수로 단다.
2. 세 핸들러 모두 맨 먼저(`devLogin`은 아래 3번 다음에) `assertSameOrigin(req, appConfig().appOrigin)`.
3. `devLogin`: 가장 먼저 `localEnabled()`를 본다. 거짓이면 본문도 설정도 읽지 않고 `appError('NOT_FOUND')`. 그다음 Origin, 본문 검증(zod `strictObject`), `issueLocalTokens(localSigner(), { audience: LOCAL_WEB_CLIENT_ID, profile: { email, name: name ?? null, emailVerified, groups: role === 'admin' ? ['admin'] : [] }, now })`, `setSessionCookies`. 이메일 도메인은 여기서 막지 않는다(막는 것은 매 요청의 `identityFrom`이다. 도메인 밖 계정으로 거절을 시험할 수 있어야 한다).
4. `refresh`와 `logout`의 순서는 Origin 검사 → `cfg = authConfig()` → 쿠키 읽기다(설정이 틀리면 쿠키가 없어도 500이다). `refresh`: `cfg.mode === 'local'`이면 `refreshLocalTokens(localSigner(), { refreshToken, audience: LOCAL_WEB_CLIENT_ID, now })`, 아니면 `refreshTokens(cfg, { client: 'web', refreshToken }, fetchImpl)`. `REFRESH_INVALID`가 나면 **쿠키를 지운 401 응답을 직접 만들어 돌려준다**(던지면 쿠키를 못 지운다). 본문은 `toErrorBody`와 같은 모양.
5. `logout`: `cfg.mode === 'cognito'`이고 `mbx_rt`가 있으면 `revokeRefreshToken`을 기다린다(실패해도 계속). 그 뒤 `clearSessionCookies`.
6. 운영에서 `AUTH_MODE=local`이면 `authConfig()`가 던지므로 `refresh`·`logout`은 500이 되고 `devLogin`은 404다. 이것이 의도한 닫힌 실패다. 따로 분기를 더하지 않는다.
7. 토큰을 응답 본문이나 로그에 넣지 않는다.

**먼저 쓸 시험** (`server/auth-web.test.ts`, unit. `createRouteKit({ logger: 줄을 모으는 것 })`의 `publicRoute`로 감싸 부른다. `RouteFn`의 둘째 인자는 필수라서 `publicRoute(h)(req, EMPTY_SEGMENT)`로 부른다(`EMPTY_SEGMENT`는 `server/http.ts`에 있다). 로컬 설정 `L`과 시험에서 만든 키로 `localSigner`를 넣고, 운영 설정 `C`에는 가짜 `fetchImpl`을 넣는다. `appConfig`는 `{ appOrigin: 'http://localhost:3000', allowedEmailDomain: 'clinicbridge.co.kr', extRedirectUris: [], extAuthRelay: false }`. 요청은 `Origin: http://localhost:3000`을 단다. `beforeEach`에서 `vi.stubEnv('AUTH_MODE', 'local')`, `afterEach`에서 `vi.unstubAllEnvs()`를 부른다: `issueLocalTokens`·`refreshLocalTokens`·`issueLocalCode`·`redeemLocalCode`는 `env`를 안 받으면 실제 환경을 보고, 로컬 인증이 꺼져 있으면 `ConfigError`를 던진다(핸들러는 `env`를 넘기지 않는다))

로컬
1. `devLogin` `{ email: 'dev@clinicbridge.co.kr' }` → 204. `Set-Cookie` 2개: `mbx_id`는 `Path=/`, `Max-Age=3600`, `HttpOnly`, `Secure`; `mbx_rt`는 `Path=/api/auth`, `Max-Age=2592000`. `mbx_id`의 값이 `createVerifier(L, { jwks })`를 통과하고 `email`이 같고 `aud === 'local-web'`이며 `cognito:groups`가 없다.
2. `{ email, role: 'admin' }` → claims의 `cognito:groups`가 `['admin']`. `{ email, emailVerified: false }` → `email_verified === false`.
3. `localEnabled: () => false` → 404 `NOT_FOUND`, `Set-Cookie` 없음, `localSigner`가 불리지 않는다. `authConfig`가 `C`여도 같다.
4. Origin 없음 · `http://evil.example` → 403 `FORBIDDEN`, `Set-Cookie` 없음.
5. `{ email: 'x' }` · `{ email: 'a@b.co', extra: 1 }` · JSON이 아님 → 400 `VALIDATION`.
6. `refresh`: 1번의 `mbx_rt`를 쿠키로 → 204, 새 `mbx_id`가 검증을 통과하고 `sub`가 같다. `Set-Cookie`에 `mbx_rt`는 없다.
7. `refresh`: 쿠키 없음 → 401 `REFRESH_INVALID`. `mbx_rt=garbage` → 401이고 `Set-Cookie`에 `mbx_id`와 `mbx_rt`가 모두 `Max-Age=0`. `mbx_rt`에 ID 토큰을 넣음 → 401.
8. `refresh`·`logout`: Origin이 다름 → 403.
9. `logout`(로컬) → 204, 두 쿠키 `Max-Age=0`.

Cognito(가짜 `fetchImpl`)
10. `refresh`: 가짜가 200 `{ id_token: 'new.id.token', access_token: 'a', expires_in: 1800 }` → 204, `mbx_id=new.id.token`에 `Max-Age=1800`, `mbx_rt`는 달지 않는다. 가짜가 받은 본문이 `grant_type=refresh_token`, `client_id=web123`, `refresh_token=<쿠키 값>`.
11. `refresh` + `refresh_token: 'r2'` → `mbx_rt=r2`도 단다.
12. `refresh` + 400 `invalid_grant` → 401 `REFRESH_INVALID`, 두 쿠키 삭제. 가짜가 500 → 500 `INTERNAL`이고 쿠키를 지우지 않는다.
13. `logout` + `mbx_rt` 있음 → 가짜가 `…/oauth2/revoke`로 `token=<쿠키 값>`을 받는다, 204, 두 쿠키 삭제. 가짜가 reject 해도 204.
14. `logout` + 쿠키 없음 → 204, 가짜는 불리지 않는다.
15. 어느 시험에서도 모은 로그 줄에 토큰 글자나 이메일이 없다(1번과 10번에서 확인).

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 15건 이상.
- `pnpm lint`, `pnpm typecheck`, `pnpm build` → 오류 0. 경로 표에 `ƒ /api/dev/login`, `ƒ /api/auth/refresh`, `ƒ /api/auth/logout`.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → fail 0(2단계가 함께 돌면 pass는 323보다 많을 수 있다).

**범위 밖.** `/api/auth/login`·`/api/auth/callback`(Task 10), 화면(Task 11), 익스텐션 경로(Task 12·13).

**커밋**

```bash
git add dashboard/server/auth-web.ts dashboard/server/auth-web.test.ts dashboard/app/api/dev dashboard/app/api/auth/refresh dashboard/app/api/auth/logout
git commit -m "Add dev login, session refresh and logout routes"
```

### Task 10: 웹 로그인 시작과 콜백 경로 (구조 문서 1.10)

**목표.** `GET /api/auth/login`과 `GET /api/auth/callback`을 만든다. Cognito 모드에서는 서버가 직접 인증 코드 + PKCE 흐름을 돌리고, 로컬 모드에서는 로그인 화면으로 보낸다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-1. 서버"에서 웹 로그인 줄과 그 아래 `state`·`next` 규칙(줄 255–257), "5-1. 인증" 표(줄 326–338).
- `dashboard/server/auth-web.ts`와 그 시험(Task 9. 여기에 더한다), `dashboard/lib/auth/oauth.ts`(Task 8), `dashboard/lib/auth/cookies.ts`의 `OAUTH_COOKIE`, `setFlowCookie`, `clearFlowCookie`(Task 6).

**만들거나 고칠 파일** (`dashboard/` 아래)
- 고침: `server/auth-web.ts`(`login`, `callback`, `safeNextPath`, `DEFAULT_AFTER_LOGIN`을 더하고 `WebAuth`에 두 핸들러를 넣는다)
- 만듦: `server/auth-web-login.test.ts`, `app/api/auth/login/route.ts`, `app/api/auth/callback/route.ts`

**인터페이스**

```ts
// server/auth-web.ts 에 더하는 것
export const DEFAULT_AFTER_LOGIN = '/analytics';
export function safeNextPath(next: string | null | undefined): string;
export interface WebAuth { devLogin: RouteFn; refresh: RouteFn; logout: RouteFn; login: RouteFn; callback: RouteFn }

// app/api/auth/login/route.ts     export const GET = publicRoute(webAuth.login);
// app/api/auth/callback/route.ts  export const GET = publicRoute(webAuth.callback);
```

경로 계약
- `GET /api/auth/login?next=` → 302.
  - 로컬: `Location = <appOrigin>/login?next=<safeNextPath(next)를 인코딩>`(개발 로그인 칸이 그 화면에 있다).
  - Cognito: `state`와 PKCE를 만들고, 쿠키 `mbx_oauth` = `base64url(JSON.stringify({ state, verifier, next: safeNextPath(next) }))`를 달고(구조 문서 4-1: `next`는 login에서 한 번, callback에서 한 번 더 거른다. 거르지 않은 긴 값이 들어가면 쿠키가 4KB를 넘어 브라우저가 버린다), `Location = buildAuthorizeUrl(cfg, { client: 'web', redirectUri: webRedirectUri(appOrigin), state, codeChallenge })`.
- `GET /api/auth/callback?code&state` →
  - 로컬: 404 `NOT_FOUND`(돌아올 Cognito가 없다).
  - Cognito: 성공하면 쿠키 `mbx_id`·`mbx_rt`를 달고 `mbx_oauth`를 지우고 302 `<appOrigin><next>`. 실패하면 세션 쿠키 없이 `mbx_oauth`를 지우고 302 `<appOrigin>/login?error=<이유>`.
  - 이유: `state`(쿠키가 없거나 읽을 수 없거나 `state`가 다르거나 `code`가 없음) · `denied`(쿼리에 `error`가 있음. Cognito가 가입을 거절했을 때 등) · `failed`(코드 교환 실패) · `forbidden`(받은 ID 토큰이 `checkIdentity`에서 `FORBIDDEN`).

**지킬 것**
1. `safeNextPath`: 값이 `/`로 시작하고, 둘째 글자가 `/`나 `\`가 아니고, 제어 문자가 없고, 2000자 이하일 때만 그대로 돌려준다. 아니면 `'/analytics'`.
2. `callback`(Cognito)의 순서: 쿼리의 `error` → `mbx_oauth` 읽기와 `state` 비교(글자가 정확히 같아야 한다) → `exchangeCode(cfg, { client: 'web', code, codeVerifier: verifier, redirectUri: webRedirectUri(appOrigin) }, fetchImpl)` → `checkIdentity(idToken)`(검증과 도메인 확인. 첫 로그인이면 `users` 행도 여기서 생긴다) → 쿠키. 어느 단계든 실패하면 그 뒤 단계를 하지 않는다.
3. `checkIdentity`가 `FORBIDDEN`이 아닌 것을 던지면 이유는 `failed`다.
4. 돌아갈 곳은 쿠키에 넣어 둔 `next`를 `safeNextPath`로 한 번 더 거른 값이다. 쿼리의 값을 믿지 않는다.
5. `code`, `state`, `verifier`, 토큰을 로그나 `Location`에 넣지 않는다(`Location`에는 `error=<이유>`만).
6. 로그인 화면에 보일 글은 Task 11이 정한다. 여기서는 이유 코드만 붙인다.

**먼저 쓸 시험** (`server/auth-web-login.test.ts`, unit. Task 9의 시험과 같은 방식: `createRouteKit({ logger: 줄을 모으는 것 })`의 `publicRoute`로 감싸 `publicRoute(h)(req, EMPTY_SEGMENT)`로 부른다(둘 다 `server/http.ts`에 있다). 운영 쪽 `appConfig.appOrigin`은 `'https://app.example.com'`, `checkIdentity`는 기본으로 아무것도 하지 않는 가짜)
1. `safeNextPath`: `'/reservations?focus=abc'` → 그대로 · `undefined`, `''`, `'//evil.com'`, `'https://evil.com'`, `'/\\evil'`, `'javascript:alert(1)'`, `'reservations'` → `'/analytics'`.
2. 로컬 `login` → 302, `Location === 'http://localhost:3000/login?next=%2Fanalytics'`. `?next=/reservations?focus=abc` → `Location`의 `next` 쿼리 값이 `/reservations?focus=abc`. `Set-Cookie` 없음.
3. 로컬 `callback` → 404 `NOT_FOUND`.
4. Cognito `login?next=/reservations` → 302. `Location`을 읽으면 `…/oauth2/authorize`이고 `client_id=web123`, `redirect_uri=https://app.example.com/api/auth/callback`, `code_challenge_method=S256`, `identity_provider=Google`. `mbx_oauth` 쿠키는 `Path=/api/auth`, `Max-Age=600`, `HttpOnly`, `Secure`이고, 값을 풀면 `{ state, verifier, next: '/reservations' }`이며 `Location`의 `state`와 같고 `Location`의 `code_challenge === challengeOf(verifier)`. `login?next=//evil.com`이면 쿠키를 푼 `next`가 `'/analytics'`다(`next`가 없을 때도 같다).
5. Cognito `callback` 성공: 4번의 쿠키와 같은 `state`, `code=abc` → 가짜 fetch가 받은 본문의 `code=abc`, `code_verifier=<쿠키의 verifier>`, `redirect_uri=https://app.example.com/api/auth/callback`. `checkIdentity`가 받은 값이 가짜의 `id_token`. 응답 302 `Location === 'https://app.example.com/reservations'`, `Set-Cookie`에 `mbx_id`, `mbx_rt`, 그리고 `mbx_oauth`의 `Max-Age=0`.
6. `state`가 다름 → 302 `https://app.example.com/login?error=state`, 가짜 fetch 0번, `mbx_id` 없음, `mbx_oauth`는 `Max-Age=0`. 쿠키 없음 · `code` 없음 → 같다.
7. `?error=access_denied&state=…` → `…/login?error=denied`, 가짜 fetch 0번.
8. 가짜 fetch가 400 `invalid_grant` → `…/login?error=failed`, `mbx_id` 없음.
9. `checkIdentity`가 `appError('FORBIDDEN')` → `…/login?error=forbidden`, `mbx_id` 없음. `new Error('x')` → `error=failed`.
10. 쿠키의 `next`가 `//evil.com`으로 바뀌어 있어도 성공 때 `Location === 'https://app.example.com/analytics'`.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 10건 이상. Task 9의 시험도 그대로 통과.
- `pnpm lint`, `pnpm typecheck`, `pnpm build` → 오류 0. 경로 표에 `ƒ /api/auth/login`, `ƒ /api/auth/callback`.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → fail 0(2단계가 함께 돌면 pass는 323보다 많을 수 있다).

**범위 밖.** 로그인 화면(Task 11), Cognito의 `/logout` 주소로 보내기, 실제 Cognito 확인(미룬 D1).

**커밋**

```bash
git add dashboard/server/auth-web.ts dashboard/server/auth-web-login.test.ts dashboard/app/api/auth/login dashboard/app/api/auth/callback
git commit -m "Add the web login and callback routes"
```

### Task 11: 화면 바탕, 로그인 화면, 로그인한 화면의 틀 (구조 문서 1.11)

**목표.** Tailwind와 shadcn 바탕을 깔고, 로그인 화면과 로그인 확인을 하는 `app/(app)/layout.tsx`(메뉴: 분석, 예약 관리, 가격표)를 만든다. 로컬에서 개발 로그인 → 메뉴 화면 → 로그아웃이 한 바퀴 돈다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다). 특히 12번(`cookies()`는 여기서만, `await`).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "2. `dashboard/` 배치"에서 `app/`·`components/`(줄 93–99), "4-1. 서버"의 "ID 토큰이 만료됐을 때" ①(줄 258)과 권한 확인·"데이터는 핸들러로만 나간다" 줄(줄 260–261).
- `dashboard/server/auth-web.ts`의 `safeNextPath`, `DEFAULT_AFTER_LOGIN`(Task 10) · `dashboard/lib/auth/identity.ts`의 `identityFromToken` · `dashboard/lib/auth/cookies.ts`의 `ID_COOKIE`(Task 6) · `dashboard/lib/config.ts`의 `isLocalAuthEnabled`, `loadAppConfig`.
- 참고(읽고 옮겨 적기만): LINE의 `tailwind.config.ts`(`theme.extend` 전체), `app/globals.css`의 1–37줄(둘째 `@layer base`를 닫는 `}`까지), `components/ui/button.tsx`, `lib/utils/cn.ts`.

**만들거나 고칠 파일** (`dashboard/` 아래. 모두 작다)
- 만듦: `tailwind.config.ts`, `postcss.config.mjs`, `components.json`, `app/globals.css`, `lib/utils.ts`, `components/ui/button.tsx`
- 만듦: `app/(auth)/login/page.tsx`, `app/(auth)/login/messages.ts`, `app/(auth)/login/messages.test.ts`, `components/dev-login-form.tsx`
- 만듦: `app/(app)/layout.tsx`, `components/session-refresh.tsx`, `components/logout-button.tsx`, `app/(app)/analytics/page.tsx`, `app/(app)/reservations/page.tsx`, `app/(app)/prices/page.tsx`
- 고침: `app/layout.tsx`(`import './globals.css'` 한 줄), `app/page.tsx`(`redirect('/analytics')`)

**정확한 내용**

`postcss.config.mjs`:

```js
/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};

export default config;
```

`components.json`:

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "default",
  "rsc": true,
  "tsx": true,
  "tailwind": {
    "config": "tailwind.config.ts",
    "css": "app/globals.css",
    "baseColor": "slate",
    "cssVariables": true,
    "prefix": ""
  },
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  }
}
```

- `tailwind.config.ts`: LINE의 것과 같되 `content`는 `['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}']`, 플러그인은 `require` 대신 `import animate from 'tailwindcss-animate'` 뒤 `plugins: [animate]`(이 패키지는 `"type": "module"`이다).
- `app/globals.css`: LINE의 1–37줄(`@tailwind` 세 줄, `:root` 변수가 든 `@layer base`, `*`·`body` 규칙이 든 둘째 `@layer base`와 그것을 닫는 37줄의 `}`까지)만. 36줄에서 끊으면 블록이 안 닫혀 빌드가 실패한다. 그 아래 LINE 전용 규칙은 옮기지 않는다.
- `lib/utils.ts`: `export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }`.
- `components/ui/button.tsx`: LINE의 것을 옮기고 import만 `@/lib/utils`로 바꾼다.
- shadcn CLI(`pnpm dlx shadcn …`)는 돌리지 않는다. 필요한 컴포넌트는 LINE에서 옮겨 적는다.

**인터페이스와 화면**

```ts
// app/(auth)/login/messages.ts
export type LoginError = 'state' | 'denied' | 'forbidden' | 'failed';
export function loginErrorMessage(error: string | undefined, allowedEmailDomain: string): string | null;
```

- 글: `state` "로그인 요청이 만료되었습니다. 다시 시도해 주세요." · `denied` "회사 계정(@<도메인>)만 로그인할 수 있습니다." · `forbidden` "이 계정으로는 사용할 수 없습니다. 회사 계정(@<도메인>)으로 로그인해 주세요." · `failed` "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요." · 그 밖의 값이나 없음 → `null`.
- `app/(auth)/login/page.tsx`(서버 컴포넌트. `searchParams`는 Promise다: `const { next, error } = await searchParams`). 제목 "고객 인입·예약·매출", 안내 "회사 Google 계정으로 로그인합니다.", 오류 글(있을 때), 그리고
  - `isLocalAuthEnabled()`가 참이면 `<DevLoginForm next={safeNextPath(next)} defaultEmail={'dev@' + 도메인} />`와 소제목 "로컬 개발용 로그인".
  - 아니면 링크 버튼 [Google로 로그인] → `/api/auth/login?next=<인코딩>`.
- `components/dev-login-form.tsx`(`'use client'`): 이메일 칸, 권한 선택(상담사·관리자), [로그인]. 누르면 `fetch('/api/dev/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body })`. 204면 `window.location.assign(next)`, 아니면 "로그인하지 못했습니다."를 보인다.
- `app/(app)/layout.tsx`(서버 컴포넌트): `const jar = await cookies()` → `identityFromToken(jar.get(ID_COOKIE)?.value, 'cookie')`.
  - 성공: 위쪽에 메뉴 링크 "분석"(`/analytics`), "예약 관리"(`/reservations`), "가격표"(`/prices`), 오른쪽에 이메일, 권한("관리자" 또는 "상담사"), `<LogoutButton />`. 아래에 `children`.
  - `AppError`이고 status 401(`UNAUTHENTICATED`, `TOKEN_EXPIRED`): `<SessionRefresh />`만 그린다. `children`을 그리지 않는다.
  - `AppError`이고 status 403: "접근 권한이 없습니다. 회사 계정으로 다시 로그인해 주세요."와 `<LogoutButton />`만 그린다.
  - 그 밖의 오류는 그대로 던진다(500).
- `components/session-refresh.tsx`(`'use client'`): "로그인 확인 중…"을 보이고, 처음 그려질 때 `fetch('/api/auth/refresh', { method: 'POST' })`. 204면 `router.refresh()`, 아니면 `window.location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search))`. 되풀이 막기: `sessionStorage`의 `mbx_refresh_at`에 시각을 적어 두고, 10초 안에 다시 오면 갱신하지 않고 로그인 화면으로 보낸다. effect 안의 순서는 정확히 이렇다(Next 15 개발 서버는 Strict Mode라 effect가 두 번 돈다. 순서가 다르면 두 번째 실행이 방금 적은 시각을 보고 갱신 중에 로그인 화면으로 튕긴다): ① 모듈 변수에 진행 중인 갱신 약속이 있으면 새 요청을 보내지 않고 그 약속의 결과에 붙는다. 이때 `mbx_refresh_at`을 읽지도 적지도 않는다 ② 약속이 없을 때만 `mbx_refresh_at`을 읽어, 10초 안이면 요청 없이 로그인 화면으로 보내고, 아니면 지금 시각을 적은 뒤 요청을 시작해 그 약속을 모듈 변수에 둔다 ③ 약속이 끝나면(성공·실패 모두) 모듈 변수를 비운다.
- `components/logout-button.tsx`(`'use client'`): [로그아웃] → `fetch('/api/auth/logout', { method: 'POST' })` 뒤 결과와 상관없이 `window.location.assign('/login')`.
- 세 자리 표시 화면: 각각 `<h1>`(분석 / 예약 관리 / 가격표)과 "준비 중입니다." 한 줄. 뒤 단계가 바꾼다.

**근거.** Next 15에서 `cookies()`와 화면의 `searchParams`는 Promise다: https://nextjs.org/docs/15/app/api-reference/functions/cookies , https://nextjs.org/docs/app/guides/upgrading/version-15 . 임시 폴더에서 next 15.5.29 + tailwindcss 3.4.19로 `await cookies()`를 쓰는 `(app)/layout.tsx`와 위 `postcss.config.mjs`, `import animate from 'tailwindcss-animate'`가 빌드되는 것을 확인했다.

**지킬 것**
1. 로그인 확인은 middleware가 아니라 이 layout에서 한다. `app/(app)/` 아래의 화면은 이 layout을 지나야만 그려진다.
2. layout에서 쿠키를 쓰거나 지우지 않는다(서버 컴포넌트는 못 한다). 갱신은 `SessionRefresh`가 `/api/auth/refresh`를 불러서 한다(갱신 쿠키는 `Path=/api/auth`라 화면 요청에는 실리지 않는다).
3. 로그인 화면은 로그인 여부를 확인하지 않는다(그냥 그린다).
4. `next/font/google`, 바깥 글꼴·그림 주소를 쓰지 않는다. 화면 글자는 한국어.
5. 개발 로그인 칸은 `isLocalAuthEnabled()`가 참일 때만 그린다. 운영 빌드에 이 컴포넌트의 코드가 들어가는 것은 괜찮다(경로가 404이고, 운영 검증기는 그 발급자를 거절한다). 대신 이 파일들에 `dev-issuer`라는 글자를 적지 않는다.
6. 쿠키에 `Secure`가 붙어 있어서 로컬 확인은 `http://localhost:3000`을 Chrome으로 연다(Chrome은 localhost를 안전한 출처로 본다. Safari는 이 쿠키를 저장하지 않는다).
7. 화면은 DB를 읽지 않는다. `app/**`(경로 파일 포함)과 `components/**`에서 `db/`를, `app/(app)/**`과 `components/**`에서 `server/handlers/`를 import하지 않는다(`server/boundaries.test.ts`가 `pnpm test`에서 막는다). layout이 `lib/auth/identity.ts`로 하는 신원 확인만 예외이고, 그것은 화면을 그릴지만 정한다(데이터의 경계는 `route()`다).
8. `lib/client/api.ts`(데이터 호출의 401 뒤 갱신·재시도)는 구조 문서 3.7의 것이라 여기서 만들지 않는다. 이 작업의 세 컴포넌트가 부르는 것은 `/api/auth/**`와 `/api/dev/login`뿐이고, 구조 문서 4-1이 그것만 `fetch`를 직접 써도 되는 예외로 적었다. `SessionRefresh`는 모듈 변수에 진행 중인 갱신 약속 하나를 두어, 같은 탭에서 갱신 요청이 겹치지 않게 한다.

**먼저 쓸 시험** (`app/(auth)/login/messages.test.ts`, unit)
1. `loginErrorMessage('state', 'clinicbridge.co.kr') === '로그인 요청이 만료되었습니다. 다시 시도해 주세요.'`.
2. `'denied'` → `'회사 계정(@clinicbridge.co.kr)만 로그인할 수 있습니다.'`. `'forbidden'` → `'이 계정으로는 사용할 수 없습니다. 회사 계정(@clinicbridge.co.kr)으로 로그인해 주세요.'`. `'failed'` → `'로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.'`.
3. `undefined`, `''`, `'<script>'` → `null`.

화면은 아래 명령으로 확인한다(화면 시험 도구를 새로 깔지 않는다).

**돌릴 명령과 기대 결과** (`dashboard/`에서. DB가 떠 있고 `pnpm db:migrate`, `pnpm dev:keys`가 되어 있고 `.env.local`이 있어야 한다. `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`. 답하지 않으면 직접 띄우지 말고 `BLOCKED`로 보고한다. 이 PC에는 `docker compose`가 없으므로 docker 명령은 돌리지 않는다)
- `pnpm test` → 전부 통과, 새 시험 3건 이상. `pnpm lint`, `pnpm typecheck`, `pnpm build` → 오류 0. 경로 표에 `/login`, `/analytics`, `/reservations`, `/prices`.
- `pnpm dev`를 띄워 두고 다른 터미널에서(`pnpm dev`가 찍은 주소가 `http://localhost:3000`인지 먼저 본다. 3000번을 다른 프로세스가 쓰고 있어 다른 포트로 떴으면 끄고 `BLOCKED`로 보고한다. 아래 curl과 `APP_ORIGIN`이 3000에 묶여 있다):
  - `curl -s localhost:3000/login | grep -c "로컬 개발용 로그인"` → 1 이상.
  - `curl -s -o /dev/null -w '%{http_code}' localhost:3000/` → 307(→ `/analytics`).
  - `curl -s localhost:3000/analytics | grep -c "로그인 확인 중"` → 1 이상이고 `grep -c "준비 중입니다"` → 0(로그인 없이는 내용이 안 나온다).
  - `TOKEN=$(curl -si -X POST -H 'Origin: http://localhost:3000' -H 'content-type: application/json' -d '{"email":"dev@clinicbridge.co.kr"}' localhost:3000/api/dev/login | sed -n 's/^[Ss]et-[Cc]ookie: mbx_id=\([^;]*\);.*/\1/p')` 뒤 `curl -s -H "Cookie: mbx_id=$TOKEN" localhost:3000/analytics` → "분석", "준비 중입니다", "dev@clinicbridge.co.kr", "상담사"가 들어 있다.
  - 같은 방식으로 `{"email":"x@gmail.com"}` → `/analytics`에 "접근 권한이 없습니다"가 있고 "준비 중입니다"가 없다.
- 끝나면 `pnpm dev`를 끈다. 저장소 최상위에서 `node --test extension/test/*.test.js` → fail 0(2단계가 함께 돌면 pass는 323보다 많을 수 있다).
- 보고에 적는다: 브라우저로 직접 눌러 본 것은 아니다(로그인 칸 누르기, `SessionRefresh`의 되풀이 막기, 로그아웃 버튼은 사람이 Chrome에서 확인할 항목).

**범위 밖.** 분석·예약 관리·가격표의 실제 화면(3·5·6·7단계), 화면 시험 도구(jsdom 등) 설치, 어두운 화면.

**커밋**

```bash
git add dashboard/tailwind.config.ts dashboard/postcss.config.mjs dashboard/components.json dashboard/app/globals.css dashboard/app/layout.tsx dashboard/app/page.tsx "dashboard/app/(auth)" "dashboard/app/(app)" dashboard/lib/utils.ts dashboard/components
git commit -m "Add the login page and the signed-in layout with the Tailwind and shadcn base"
```

### Task 12: 익스텐션 로그인 시작과 중계 콜백 경로 (구조 문서 1.12)

**목표.** 익스텐션이 `launchWebAuthFlow`로 여는 `GET /api/auth/extension/start`와, 대안 흐름용 `GET /api/auth/extension/callback`을 만든다. 로컬에서는 같은 주소가 개발용 로그인 칸을 보여 주고 로컬 인증 코드를 돌려준다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-2. 익스텐션 (서버가 중개)"(줄 277–290. 대안 흐름은 줄 289), "4-3"의 로컬 토큰 줄(줄 296), "5-1. 인증" 표(줄 326–338).
- `dashboard/lib/auth/oauth.ts`(Task 8), `dashboard/lib/auth/dev-token.ts`(Task 5. 여기에 더한다), `dashboard/lib/auth/cookies.ts`의 `EXT_COOKIE`(Task 6), `dashboard/server/http.ts`의 `publicRoute`, `assertSameOrigin`(Task 7), `dashboard/server/auth-web.ts`(같은 짜임을 따른다).

**만들거나 고칠 파일** (`dashboard/` 아래)
- 고침: `lib/auth/dev-token.ts`(`issueLocalCode`, `redeemLocalCode`를 더한다), `lib/auth/dev-token.test.ts`(시험을 더한다)
- 만듦: `server/auth-ext.ts`, `server/auth-ext.test.ts`, `app/api/auth/extension/start/route.ts`, `app/api/auth/extension/callback/route.ts`

**인터페이스**

```ts
// lib/auth/dev-token.ts 에 더하는 것
export const LOCAL_CODE_TTL_SEC = 300;
export function issueLocalCode(signer: LocalSigner, p: { profile: DevProfile; redirectUri: string; codeChallenge: string; now: Date }, env?: Env): string;
export function redeemLocalCode(signer: LocalSigner, p: { code: string; codeVerifier: string; redirectUri: string }, env?: Env): Promise<DevProfile>;   // 어긋나면 appError('UNAUTHENTICATED')

// server/auth-ext.ts
export interface ExtAuthDeps {
  authConfig: () => AuthConfig; appConfig: () => AppConfig; localEnabled: () => boolean; localSigner: () => LocalSigner;
  fetchImpl?: FetchLike; checkIdentity: (idToken: string) => Promise<void>; now: () => Date;
  // checkIdentity 의 기본값은 (idToken) => identityFromToken(idToken, 'bearer') 다('cookie' 가 아니다). 이 작업의 핸들러는 부르지 않고 Task 13 의 token 이 쓴다
}
export interface ExtAuth { start: RouteFn; startLocalSubmit: RouteFn; callback: RouteFn }   // Task 13 이 token, refresh, logout 을 더한다
export function createExtAuth(deps?: Partial<ExtAuthDeps>): ExtAuth;
export const extAuth: ExtAuth;

// app/api/auth/extension/start/route.ts
//   export const GET = publicRoute(extAuth.start);
//   export const POST = publicRoute(extAuth.startLocalSubmit);
// app/api/auth/extension/callback/route.ts
//   export const GET = publicRoute(extAuth.callback);
```

로컬 인증 코드: 로컬 키로 서명한 JWT, 본문 `{ iss, aud: 'local-ext', token_use: 'code', sub, email, email_verified, name?, 'cognito:groups'?, redirect_uri, code_challenge, iat, exp: iat + 300, jti }`.

경로 계약
- `GET /api/auth/extension/start?redirect_uri&code_challenge&state`
  - 공통 검증(어긋나면 400 `VALIDATION`, `fields`에 그 이름): `redirect_uri`가 `appConfig().extRedirectUris` 안의 글자와 정확히 같다 · `code_challenge`가 `/^[A-Za-z0-9_-]{43}$/` · `state`가 `/^[A-Za-z0-9_-]{16,128}$/`.
  - Cognito, 중계 꺼짐: 302 → `buildAuthorizeUrl(cfg, { client: 'ext', redirectUri: redirect_uri, state, codeChallenge: code_challenge })`.
  - Cognito, 중계 켜짐(`extAuthRelay`): 쿠키 `mbx_ext` = `base64url(JSON.stringify({ state, redirectUri: redirect_uri }))`를 달고 302 → 같은 주소이되 `redirectUri`가 `extRelayRedirectUri(appOrigin)`.
  - 로컬: 200 `text/html; charset=utf-8`. 이메일 칸(기본값 `dev@<allowedEmailDomain>`), 권한 선택(`counselor`·`admin`), 숨은 칸 `redirect_uri`·`code_challenge`·`state`, 그리고 `method="post"`에 `action="/api/auth/extension/start"`인 폼. 값은 모두 HTML 이스케이프 한다. 제목 "로컬 개발용 로그인 (익스텐션)".
- `POST /api/auth/extension/start`(로컬 전용, `application/x-www-form-urlencoded`: `email`, `role`, `redirect_uri`, `code_challenge`, `state`) — 로컬 인증이 꺼져 있으면 404. Origin이 다르면 403. 같은 공통 검증. `role`은 `counselor` 또는 `admin`만(다른 값은 400. 빠지면 `counselor`). 폼에 `emailVerified` 칸은 없다: `issueLocalCode`에 넘기는 `DevProfile`은 `{ email, name: null, emailVerified: true, groups: role === 'admin' ? ['admin'] : [] }`다. 성공 303 → `<redirect_uri>?code=<로컬 코드>&state=<state>`.
- `GET /api/auth/extension/callback?code&state`(구조 문서 4-2의 대안, 5-1 표) — 중계가 꺼져 있으면 404 `NOT_FOUND`. 켜져 있으면 `mbx_ext`를 읽어 `state`가 같고 그 안의 `redirectUri`가 허용 목록에 있을 때만 302 → `<redirectUri>?code=<code>&state=<state>`(쿼리에 `error`가 있으면 `code` 대신 `error=<값>`. 이 `error` 전달은 구조 문서에 없어 이 계획이 정했다), 그리고 `mbx_ext`를 지운다. 쿼리로 받은 주소로는 보내지 않는다. 어긋나면 400 `VALIDATION`. 이 400도 `mbx_ext`를 지운다: 던지면 쿠키를 못 지우므로, `server/auth-web.ts`의 `refresh`가 하듯 `clearFlowCookie`를 한 400 응답을 직접 만들어 돌려준다(본문은 `toErrorBody`와 같은 모양. 구조 문서가 정하지 않아 이 계획이 더 막는 쪽으로 정했다). 중계가 꺼져 있을 때의 404는 그냥 던진다.

**지킬 것**
1. 허용 목록에 없는 `redirect_uri`로는 어떤 모드에서도 보내지 않는다(열린 리디렉션 금지). 비교는 글자 전체가 같은지로 한다(앞부분 일치 아님).
2. `Location`은 `new URL(redirectUri)`에 `searchParams.set`으로 붙인다.
3. `startLocalSubmit`은 `localEnabled()`를 가장 먼저 본다(거짓이면 404). `start`의 로컬 분기는 `cfg.mode === 'local'`일 때만이고, 운영에서 `AUTH_MODE=local`이면 `authConfig()`가 던져 500이 된다(구조 문서 4-3은 로컬용 `extension/start`가 로컬이 아니면 404라고 적었다. `POST`는 404, `GET`은 500으로 이 계획이 정했다. 둘 다 닫혀 있다. 보고에 이 차이를 적는다).
4. `issueLocalCode`·`redeemLocalCode`: 둘 다 첫 줄에서 이 파일의 `requireLocalAuth(env)`를 부른다(로컬 인증이 꺼져 있으면 `ConfigError`. `UNAUTHENTICATED`로 바꾸지 않는다. 이것도 시험한다). 서명·`iss`·`aud`·만료·`token_use === 'code'`는 `JwtVerifier`로 확인한다(`signer.jwks`를 넣는 방법은 이 파일의 `refreshLocalTokens`가 쓰는 것과 같게 한다). `lib/auth/dev-token.ts`에 `BEGIN PRIVATE KEY`라는 글자를 적지 않는다(주석 포함. 이 파일은 운영 빌드에 묶이고 Task 14의 `check:prod`가 그 글자를 찾으면 실패한다). 그 위에 `redirect_uri`가 같고 `challengeOf(codeVerifier) === code_challenge`여야 한다. 하나라도 어긋나면 `appError('UNAUTHENTICATED')`. 로컬 코드는 한 번만 쓰게 막지 않는다(상태를 두지 않는다. 로컬 전용이고 5분 뒤 만료된다).
5. CORS 헤더를 달지 않는다. `code`·`state`·`code_challenge`를 로그에 넣지 않는다.
6. 중계 흐름에서 토큰 교환이 Cognito에 보내는 `redirect_uri`는 중계 주소여야 한다. 그 처리는 Task 13이 한다(여기서는 `start`와 `callback`만).

**먼저 쓸 시험** (`server/auth-ext.test.ts`, unit. `createRouteKit({ logger: 줄을 모으는 것 })`의 `publicRoute`로 감싸 `publicRoute(h)(req, EMPTY_SEGMENT)`로 부른다(`EMPTY_SEGMENT`는 `server/http.ts`에 있다). `R = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth'`, `extRedirectUris: [R]`, `CH`는 43자, `ST`는 20자. 운영 쪽 `appOrigin`은 `'https://app.example.com'`. `beforeEach`에서 `vi.stubEnv('AUTH_MODE', 'local')`, `afterEach`에서 `vi.unstubAllEnvs()`를 부른다: `issueLocalTokens`·`refreshLocalTokens`·`issueLocalCode`·`redeemLocalCode`는 `env`를 안 받으면 실제 환경을 보고, 로컬 인증이 꺼져 있으면 `ConfigError`를 던진다(핸들러는 `env`를 넘기지 않는다))
1. `redirect_uri`가 목록에 없음(`R + '/x'`, `'https://evil.example/auth'`) → 400 `VALIDATION`, `fields.redirect_uri`가 있다, `Location` 없음. 로컬·Cognito 모두.
2. `code_challenge`가 42자 · `state`가 5자 · 빠짐 → 400이고 `fields`에 그 이름.
3. Cognito, 중계 꺼짐 → 302. `Location`을 읽으면 `client_id=ext456`, `redirect_uri=R`, `state=ST`, `code_challenge=CH`, `code_challenge_method=S256`, `identity_provider=Google`. `Set-Cookie` 없음.
4. Cognito, 중계 켜짐 → `redirect_uri=https://app.example.com/api/auth/extension/callback`, `Set-Cookie`에 `mbx_ext`(`Path=/api/auth`, `Max-Age=600`), 값을 풀면 `{ state: ST, redirectUri: R }`.
5. `callback`, 중계 켜짐, 4번의 쿠키 + `?code=abc&state=ST` → 302 `Location === R + '?code=abc&state=' + ST`, `mbx_ext`가 `Max-Age=0`.
6. `callback`: `state`가 다름 · 쿠키 없음 · 쿠키 안의 `redirectUri`가 목록에 없음 → 400 `VALIDATION`이고 `Location`이 없으며 `Set-Cookie`의 `mbx_ext`가 `Max-Age=0`. 중계 꺼짐 → 404.
7. `callback` + `?error=access_denied&state=ST` → 302 `Location`의 쿼리가 `error=access_denied`, `state=ST`이고 `code`가 없다.
8. 로컬 `start` → 200, `content-type`이 `text/html`로 시작, 본문에 `name="email"`, `name="redirect_uri"`와 `value="<R>"`, `name="code_challenge"`와 `value="<CH>"`, `name="state"`와 `value="<ST>"`, `action="/api/auth/extension/start"`.
9. 로컬 `startLocalSubmit`(Origin 맞음, 폼 본문) → 303. `Location`이 `R`로 시작하고 `state === ST`. `code`를 `redeemLocalCode(signer, { code, codeVerifier: V, redirectUri: R })`에 넣으면(`CH = challengeOf(V)`) 넣은 이메일과 권한의 `DevProfile`이 나온다.
10. `startLocalSubmit`: 목록에 없는 `redirect_uri` → 400 · Origin 다름 → 403 · `localEnabled: () => false` → 404(Cognito 설정이어도).

`lib/auth/dev-token.test.ts`에 더하는 것
11. `redeemLocalCode`: 다른 `codeVerifier` · 다른 `redirectUri` · `now`를 6분 전으로 만든 코드 · ID 토큰을 코드 자리에 넣음 · 다른 키로 서명 → 각각 `AppError` `UNAUTHENTICATED`.

**돌릴 명령과 기대 결과** (`dashboard/`에서)
- `pnpm test` → 전부 통과, 새 시험 11건 이상. 앞 작업의 시험도 그대로 통과.
- `pnpm lint`, `pnpm typecheck`, `pnpm build` → 오류 0. 경로 표에 `ƒ /api/auth/extension/start`, `ƒ /api/auth/extension/callback`.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → fail 0(2단계가 함께 돌면 pass는 323보다 많을 수 있다).

**범위 밖.** `token`·`refresh`·`logout`(Task 13), 익스텐션 쪽 코드(2단계), 실제 Chrome의 `launchWebAuthFlow`로 하는 확인(구조 문서 2.6에서 사람이 한다), Cognito가 `chromiumapp.org` 주소를 받는지(구조 문서 2.7).

**커밋**

```bash
git add dashboard/lib/auth/dev-token.ts dashboard/lib/auth/dev-token.test.ts dashboard/server/auth-ext.ts dashboard/server/auth-ext.test.ts dashboard/app/api/auth/extension/start dashboard/app/api/auth/extension/callback
git commit -m "Add the extension auth start and relay callback routes"
```

### Task 13: 익스텐션 토큰 교환, 갱신, 로그아웃 경로 (구조 문서 1.13)

**목표.** 익스텐션의 service worker가 부르는 `POST /api/auth/extension/token`, `…/refresh`, `…/logout`을 만든다. 이것으로 로컬에서 "시작 → 코드 → 토큰 → `/api/me`"가 끝까지 이어진다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다).
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-2. 익스텐션"(줄 277–290), "5-1. 인증" 표(줄 326–338).
- `dashboard/server/auth-ext.ts`와 그 시험(Task 12. 여기에 더한다), `dashboard/lib/auth/oauth.ts`(Task 8), `dashboard/lib/auth/dev-token.ts`의 `redeemLocalCode`, `issueLocalTokens`, `refreshLocalTokens`, `dashboard/test/local-auth.ts`(Task 7).

**만들거나 고칠 파일** (`dashboard/` 아래)
- 고침: `server/auth-ext.ts`(`token`, `refresh`, `logout`을 더하고 `ExtAuth`에 넣는다)
- 만듦: `server/auth-ext-token.test.ts`, `app/api/auth/extension/token/route.ts`, `app/api/auth/extension/refresh/route.ts`, `app/api/auth/extension/logout/route.ts`, `app/api/auth/extension/flow.db.test.ts`

**인터페이스**

```ts
export interface ExtAuth { start: RouteFn; startLocalSubmit: RouteFn; callback: RouteFn; token: RouteFn; refresh: RouteFn; logout: RouteFn }
// 경로 파일은 각각 한 줄: export const POST = publicRoute(extAuth.token | extAuth.refresh | extAuth.logout);
```

경로 계약(모두 JSON, 모르는 키는 400 `VALIDATION`, 로그인 없이 부른다)
- `POST /api/auth/extension/token` — `{ code: string(1~4096자), codeVerifier: /^[A-Za-z0-9._~-]{43,128}$/, redirectUri: string }` → 200 `{ idToken, refreshToken, expiresIn }`. `redirectUri`가 허용 목록에 없으면 400. 코드가 틀리면 401 `UNAUTHENTICATED`. 회사 도메인이 아니면 403 `FORBIDDEN`.
- `POST /api/auth/extension/refresh` — `{ refreshToken: string(1~8192자) }` → 200 `{ idToken, expiresIn }`, 새 갱신 토큰이 왔을 때만 `refreshToken`도. 거절되면 401 `REFRESH_INVALID`.
- `POST /api/auth/extension/logout` — `{ refreshToken }` → 204.

**지킬 것**
1. 세 핸들러 모두 맨 먼저 `cfg = authConfig()`를 부른다(설정이 틀리면 본문을 보기 전에 500). 그다음 본문 검증, 허용 목록 검사 순이다.
2. `token`
   - Cognito: `exchangeCode(cfg, { client: 'ext', code, codeVerifier, redirectUri: extAuthRelay ? extRelayRedirectUri(appOrigin) : redirectUri }, fetchImpl)`. 응답에 `refreshToken`이 없으면 `appError('INTERNAL')`.
   - 로컬: `redeemLocalCode` → `issueLocalTokens(signer, { audience: LOCAL_EXT_CLIENT_ID, profile, now })`.
   - 두 경우 모두 돌려주기 전에 `checkIdentity(idToken)`(기본은 `identityFromToken(idToken, 'bearer')`). `FORBIDDEN`이면 토큰을 돌려주지 않고 403.
3. `refresh`: Cognito는 `refreshTokens(cfg, { client: 'ext', refreshToken })`, 로컬은 `refreshLocalTokens(signer, { refreshToken, audience: LOCAL_EXT_CLIENT_ID, now })`. 웹용 갱신 토큰(`aud`가 `local-web`)은 여기서 거절된다.
4. `logout`: Cognito는 `revokeRefreshToken`을 시도(실패해도 204), 로컬은 아무것도 하지 않는다.
5. Origin 검사를 하지 않는다(쿠키를 쓰지 않는 경로다). CORS 헤더를 달지 않는다(service worker는 host 권한으로 부른다). 쿠키를 달지도 읽지도 않는다.
6. 응답에 `Cache-Control: no-store`. 토큰·코드를 로그에 넣지 않는다.
7. 운영에서 `AUTH_MODE=local`이면 `authConfig()`가 던져 세 경로 모두 500이다.

**먼저 쓸 시험**

`server/auth-ext-token.test.ts`(unit. Task 12의 시험과 같은 준비: `publicRoute(h)(req, EMPTY_SEGMENT)`. 거기에 더해 `createExtAuth`에 `checkIdentity`를 **반드시** 넣는다: 기본으로 아무것도 하지 않는 가짜(`async () => {}`)이고 9번에서만 `appError('FORBIDDEN')`을 던지는 것으로 바꾼다. 넣지 않으면 기본값 `identityFromToken`이 unit project에서 `loadAuthConfig()`를 불러 던지고, 1·6·7·8·10번이 200이 아니라 500이 된다. Task 12의 시험처럼 `vi.stubEnv('AUTH_MODE', 'local')`도 넣는다)

로컬
1. `startLocalSubmit`으로 받은 `code` + 맞는 `codeVerifier` + `R` → 200. `idToken`이 `createVerifier(L, { jwks })`를 통과하고 `aud === 'local-ext'`, `expiresIn === 3600`, `refreshToken`이 빈 글자가 아니다.
2. 다른 `codeVerifier` → 401 `UNAUTHENTICATED`. `redirectUri`가 목록에 없음 → 400. `{ code, codeVerifier, redirectUri, extra: 1 }` → 400.
3. `refresh`에 1번의 `refreshToken` → 200, 새 `idToken`이 검증을 통과하고 `sub`가 같다. 응답에 `refreshToken` 키가 없다.
4. `refresh`에 `'garbage'` · `aud`가 `local-web`인 갱신 토큰 · ID 토큰 → 401 `REFRESH_INVALID`.
5. `logout` → 204, 본문 없음.

Cognito(가짜 `fetchImpl`)
6. `token` → 가짜가 받은 본문이 `grant_type=authorization_code`, `client_id=ext456`, `code`, `code_verifier`, `redirect_uri=R`. 응답 200 `{ idToken: 'i', refreshToken: 'r', expiresIn: 3600 }`.
7. 중계 켜짐 → 가짜가 받은 `redirect_uri === 'https://app.example.com/api/auth/extension/callback'`(요청의 `redirectUri`는 `R` 그대로이고 목록 검사도 `R`로 한다).
8. 가짜 응답에 `refresh_token`이 없음 → 500 `INTERNAL`. 400 `invalid_grant` → 401 `UNAUTHENTICATED`.
9. `checkIdentity`가 `appError('FORBIDDEN')` → 403이고 응답 글에 `idToken` 값이 없다.
10. `refresh`: 회전 꺼짐 → `{ idToken, expiresIn }`만 · 회전 켜짐 → `refreshToken`도 · 400 `invalid_grant` → 401 `REFRESH_INVALID`.
11. `logout` → 가짜가 `…/oauth2/revoke`로 `token`과 `client_id=ext456`을 받는다, 204. 가짜가 reject 해도 204.
12. 세 경로의 응답에 `access-control-allow-origin` 헤더와 `set-cookie` 헤더가 없다. Origin 헤더 없이 불러도 403이 아니다.

`app/api/auth/extension/flow.db.test.ts`(db. 파일 최상위에서 `useLocalAuthEnv()`를 부르고(환경 값 넣기, 시험마다 신원 캐시 비우기, 끝난 뒤 치우기를 그 도우미가 스스로 건다), 그 아래 `beforeAll`에서 경로 모듈을 동적 import 한다. 기본 배선. 경로 함수는 `POST(req, EMPTY_SEGMENT)`처럼 부른다)
13. `POST …/start`(폼, `email=dev@clinicbridge.co.kr`) → 303의 `code` → `POST …/token` → 200 → 그 `idToken`으로 `GET /api/me`(`Authorization: Bearer`) → 200이고 `user.email`이 같다. `users`에 행이 1개.
14. 같은 흐름을 `email=x@gmail.com`으로 → `…/token`이 403 `FORBIDDEN`, `users`는 0줄.
15. 13번의 `refreshToken`으로 `POST …/refresh` → 200, 새 `idToken`으로 `/api/me` → 200.

**돌릴 명령과 기대 결과** (`dashboard/`에서. DB가 떠 있어야 한다: `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54329 -U postgres -d inbound_test -Atc 'select 1'` → `1`. 답하지 않으면 직접 띄우지 말고 `BLOCKED`로 보고한다. 이 PC에는 `docker compose`가 없으므로 docker 명령은 돌리지 않는다)
- `pnpm test` → 전부 통과(새 unit 시험 12건 이상). `pnpm test:db` → 전부 통과(새 db 시험 3건 이상).
- `pnpm lint`, `pnpm typecheck`, `pnpm build` → 오류 0. 경로 표에 `ƒ /api/auth/extension/token`, `…/refresh`, `…/logout`.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → fail 0(2단계가 함께 돌면 pass는 323보다 많을 수 있다).

**범위 밖.** 호출 횟수 제한(구조 문서에 없다. 보고에 "없다"고 적는다), 익스텐션 쪽 코드(2단계), 실제 Cognito 확인(미룬 D1, 구조 문서 2.7).

**커밋**

```bash
git add dashboard/server/auth-ext.ts dashboard/server/auth-ext-token.test.ts dashboard/app/api/auth/extension/token dashboard/app/api/auth/extension/refresh dashboard/app/api/auth/extension/logout dashboard/app/api/auth/extension/flow.db.test.ts
git commit -m "Add the extension token, refresh and logout routes"
```

### Task 14: 운영 빌드 검사 check:prod (구조 문서 1.14)

**목표.** `pnpm build && pnpm check:prod`가 "운영 빌드에 로컬 인증의 흔적이 없고, 로컬 인증 설정으로는 운영 서버가 열리지 않는다"를 실제로 증명하게 한다.

**먼저 읽을 것**
- 이 계획 파일 `docs/superpowers/plans/2026-12-16-inbound-revenue/01-server-skeleton.md`의 `## Global Constraints` 절(줄 9–30). 이 작업의 글만으로 모자라면 그 절만 더 읽는다(다른 작업의 글은 읽지 않는다). 특히 7·8번.
- 구조 문서 `docs/superpowers/plans/2026-12-16-inbound-revenue/00-architecture.md`의 "4-3. 닫힌 실패와 로컬 신원"(줄 292–302).
- `dashboard/lib/config.ts`의 `loadAuthConfig`(Task 2), `dashboard/app/api/dev/login/route.ts`와 `dashboard/server/auth-web.ts`의 `devLogin`(Task 9), `dashboard/lib/auth/verifier.ts`(Task 5).

**만들 파일** (`dashboard/` 아래)
- `scripts/check-prod.mjs`, `scripts/check-prod.test.ts`
- `scripts/check-prod.d.mts`(타입 선언만. 이것이 없으면 시험 파일의 `import … from './check-prod.mjs'`가 `pnpm typecheck`에서 TS7016으로 실패한다. 임시 폴더에서 typescript 5.9.3으로 확인했다)

**인터페이스**

```js
// scripts/check-prod.mjs
export const FORBIDDEN_NEEDLES = ['dev-issuer', 'BEGIN PRIVATE KEY'];
export async function findForbidden(rootDir, needles);   // => [{ file, needle }]  (rootDir 아래 모든 파일을 글자로 읽어 찾는다)
// 직접 실행하면 아래 세 묶음을 차례로 돌리고, 하나라도 실패하면 무엇이 실패했는지 찍고 exit 1. 모두 통과하면 "check:prod OK" 를 찍고 exit 0.
```

`scripts/check-prod.d.mts`(전체 내용):

```ts
export declare const FORBIDDEN_NEEDLES: string[];
export declare function findForbidden(rootDir: string, needles: string[]): Promise<Array<{ file: string; needle: string }>>;
```

**세 묶음**

A. 빌드 결과물 훑기
- `.next/BUILD_ID`가 없으면 "먼저 pnpm build"를 찍고 exit 1.
- `findForbidden`을 `.next/server`와 `.next/static`에 돌린다(`.next/cache`는 보지 않는다). 하나라도 나오면 실패(파일 경로와 찾은 말을 찍는다).

B. 설정 읽기(자식 프로세스: `pnpm exec tsx -e "import('./lib/config.ts').then((m) => { const c = m.loadAuthConfig(); console.log(c.issuer); })"`에 환경 값을 넘긴다)
- `NODE_ENV=production AUTH_MODE=local` + 로컬 값 셋 → exit 코드가 0이 아니어야 한다.
- `NODE_ENV=production AUTH_MODE=cognito` + `COGNITO_USER_POOL_ID`만 빈 값 → 0이 아니어야 한다.
- `NODE_ENV=production AUTH_MODE=cognito` + 가짜 값 전부(`ap-northeast-2`, `ap-northeast-2_CheckProd1`, `check.auth.ap-northeast-2.amazoncognito.com`, `webcheck`, `extcheck`) + `AUTH_ISSUER=http://localhost:3000/dev-issuer`도 넣음 → exit 0이고 찍힌 issuer가 정확히 `https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_CheckProd1`.

C. 운영 서버를 띄워 두드리기(`next start -p <빈 포트>`를 자식으로 띄우고(띄우는 방법은 아래 "지킬 것" 3번. `pnpm exec`를 거치지 않는다), `/api/health`가 200이 될 때까지 최대 20초 기다린다. 끝나면 반드시 죽인다. 환경 값은 전부 직접 넘긴다. 프로세스 환경 값이 `.env.local`보다 앞선다)
- 먼저 스크립트가 `.dev/private.pem`과 `.dev/jwks.json`으로 로컬 ID 토큰 `T`를 하나 만든다(`node:crypto`로 RS256 서명. `iss`는 `http://localhost:3000/dev-issuer`, `aud`는 `local-web`, `token_use: 'id'`, 회사 도메인 이메일, `email_verified: true`, 만료 1시간 뒤). `R = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth'`.
- C0(대조) — C2의 401은 `T`가 망가져도 나오므로, `T`가 로컬 설정에서는 통하는지 먼저 본다. 운영 빌드는 로컬 설정으로 열리지 않으므로(C3) **빌드가 아니라 소스의 검증기**(`lib/auth/verifier.ts`의 `verifyIdToken`)에 `T`를 바로 넣는다: B와 같은 자식 프로세스에 `NODE_ENV=test`, `AUTH_MODE=local`과 로컬 값 셋을 넘겨 exit 0이고 찍힌 `aud`가 `local-web`이어야 한다.
- C1 — `NODE_ENV=production`, `AUTH_MODE=local`, 로컬 값 셋, `APP_ORIGIN=https://app.example.com`, `ALLOWED_EMAIL_DOMAIN=clinicbridge.co.kr`, `EXT_REDIRECT_URIS=<R>`, `DATABASE_URL=postgres://invalid.invalid/none`:
  - `GET /api/health` → 200.
  - `POST /api/dev/login`(`Origin: https://app.example.com`과 올바른 JSON 본문) → 404.
  - `GET /api/me` + `Authorization: Bearer <T>` → 500이고 본문 code `INTERNAL`(로컬에서 만든 토큰이 통하지 않고, 설정이 틀려 닫힌다). 토큰 없이 불러도 500(구조 문서 4-3의 "모든 요청이 500". `identityFrom`이 설정을 먼저 읽는다).
  - `POST /api/auth/refresh`(`Origin: https://app.example.com`) → 500. `POST /api/auth/extension/token`(본문 `{ code: 'x', codeVerifier: <43자>, redirectUri: R }`) → 500.
  - `POST /api/auth/extension/start`(폼) → 404. `GET /api/auth/extension/start?redirect_uri=<R>&code_challenge=<43자>&state=<20자>` → 500(로컬 로그인 칸이 열리지 않는다).
- C2 — 같은 것에서 `AUTH_MODE=cognito`와 B의 가짜 Cognito 값을 넣고, `AUTH_ISSUER`·`AUTH_JWKS_FILE`·`DEV_JWT_PRIVATE_KEY_FILE`도 로컬 값으로 **그대로 둔다**. `COGNITO_WEB_CLIENT_ID`만 `T`의 `aud`와 같은 `local-web`으로 둔다(다르면 401이 발급자가 아니라 `aud` 때문일 수 있다):
  - `POST /api/dev/login` → 404.
  - `GET /api/me` + `Authorization: Bearer <T>` → 401 `UNAUTHENTICATED`. 쿠키 `mbx_id=<T>`로도 401.
  - `GET /api/auth/login`(리디렉션을 따라가지 않는다) → 302이고 `Location`이 `https://check.auth.ap-northeast-2.amazoncognito.com/oauth2/authorize?`로 시작한다.
  - `GET /api/auth/callback`(쿠키 없음) → 302이고 `Location`이 `https://app.example.com/login?error=state`.
- C3 — 같은 빌드를 `NODE_ENV`가 `development`, `staging`, `test`인 채로 한 번씩, `AUTH_MODE=local`과 로컬 값 셋으로 띄운다. `ALLOWED_EMAIL_DOMAIN`은 `other.example`로 둔다(회사 도메인이면 열려 있어도 가짜 DB 주소 때문에 500이 나와 닫힌 것과 구별되지 않는다):
  - `POST /api/dev/login` → 404. `GET /api/me` + `T`(헤더로도, 쿠키로도) → 500 `INTERNAL`.

**지킬 것**
1. `.dev/` 키가 없으면 "먼저 pnpm dev:keys"를 찍고 exit 1.
2. C2의 401은 네트워크 없이 나와야 한다(검증기가 `iss`를 먼저 견준다). 요청마다 5초 제한을 두고, 넘기면 실패로 본다.
3. 자식 프로세스는 성공·실패·예외 어느 경우에도 죽인다. 포트는 `net`으로 빈 것을 얻는다. `pnpm exec next start`를 띄워 그 pid만 죽이면 pnpm만 죽고 `next` 서버가 남을 수 있다. 그래서 C의 서버는 `spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', <포트>])`로 직접 띄워 그 프로세스를 죽인다. 죽인 뒤 그 포트에 접속이 거절되는지 확인하고, 5초 안에 닫히지 않으면 실패로 본다.
4. 토큰이나 키를 찍지 않는다. 찍는 것은 묶음 이름, 경로, 기대한 상태와 받은 상태뿐이다.
5. 이 파일은 `dev-issuer`를 적어도 되는 곳이다(Global Constraints 8번). `.mjs`이고 `scripts/` 아래라 빌드에 들어가지 않는다. 같은 까닭으로 Global Constraints 7번("로컬 토큰을 만드는 코드는 `isLocalAuthEnabled()`일 때만 돈다")과 Task 5의 "로컬 토큰을 만드는 유일한 모듈"에서도 이 스크립트만 예외다: 검사 도구를 검사 대상에서 떼어 두려고 `lib/auth/dev-token.ts`를 import하지 않고 토큰 `T`를 `node:crypto`로 직접 서명한다. 이 예외와 서명 코드가 두 곳에 있는 것은 결함이 아니다.
6. 의존을 더하지 않는다(`node:` 모듈과 전역 `fetch`만).

**먼저 쓸 시험** (`scripts/check-prod.test.ts`, unit. 임시 폴더를 쓴다)
1. `a/x.js`에 `foo dev-issuer bar`, `a/b/y.txt`에 `clean`, `z.pem`에 `-----BEGIN PRIVATE KEY-----`를 두고 `findForbidden(dir, FORBIDDEN_NEEDLES)` → 2건이고 각각 `{ file: …/a/x.js, needle: 'dev-issuer' }`, `{ file: …/z.pem, needle: 'BEGIN PRIVATE KEY' }`.
2. 깨끗한 폴더 → `[]`. 없는 폴더 → `[]`가 아니라 reject(폴더가 없다는 것을 숨기지 않는다).
3. import만으로는 주 흐름이 돌지 않는다: `console.log`와 `console.error`를 `vi.spyOn`으로 엿보게 건 뒤 `vi.resetModules()`를 하고 `await import('./check-prod.mjs')` → 두 spy가 한 번도 불리지 않았고 `process.exitCode`가 `undefined`다(주 흐름이 돌았다면 `.next/BUILD_ID`나 `.dev/` 키를 보고 무엇인가 찍는다).

**돌릴 명령과 기대 결과** (`dashboard/`에서. `pnpm dev:keys`가 되어 있어야 한다. DB는 없어도 된다)
- `pnpm test` → 전부 통과, 새 시험 3건 이상.
- `pnpm build && pnpm check:prod` → `check:prod OK`, exit 0.
- **실패도 잡는지 확인**(둘 다 한 뒤 반드시 되돌린다. `git diff -- .`가 비어야 한다. 2단계가 고치는 `extension/`은 보지 않는다)
  - `app/api/health/route.ts`에 `const leak = 'http://localhost:3000/dev-issuer';`와 그것을 쓰는 한 줄을 임시로 넣고 `pnpm build && pnpm check:prod` → 묶음 A에서 실패, exit 1.
  - `server/auth-web.ts`의 `devLogin`에서 `localEnabled()` 검사를 임시로 빼고 `pnpm build && pnpm check:prod` → 묶음 C에서 `POST /api/dev/login`이 404가 아니라서 실패, exit 1.
  - 두 번의 출력에서 실패한 줄을 보고에 붙인다.
- 되돌린 뒤 `pnpm build && pnpm check:prod` → 다시 OK. `pnpm lint`, `pnpm typecheck` → 오류 0.
- 저장소 최상위에서 `node --test extension/test/*.test.js` → fail 0(2단계가 함께 돌면 pass는 323보다 많을 수 있다).

**범위 밖.** CI에 넣기, 실제 Cognito 값으로 하는 확인(미룬 D1), 빌드 결과물의 크기·성능.

**커밋**

```bash
git add dashboard/scripts/check-prod.mjs dashboard/scripts/check-prod.d.mts dashboard/scripts/check-prod.test.ts
git commit -m "Add the production build check for local auth residue"
```

---

## 미룬 작업 (지금 보내지 않는다)

> **여기부터는 어느 작업에도 속하지 않는다.** 작업 글을 뽑는 도구가 마지막 번호 작업의 글 끝에 이 부분까지 함께 붙인다. 마지막 번호 작업의 구현·검토 세션은 이 줄 아래를 읽지도 실행하지도 않는다. 아래 둘은 AWS 계정, Google OAuth 클라이언트, 고정 주소가 생긴 뒤에 지휘 세션이 따로 계획을 써서 보낸다.

### Deferred D1: Amplify와 Cognito 정의, 배포 설정 (구조 문서 1.15) — needs AWS, Google, 고정 주소

쓸 것(쓰기만 할 수 있다. 배포 전에는 "작성만 했고 배포·확인하지 않았다"로 보고하고 ledger에 완료로 적지 않는다)
- `dashboard/amplify/backend.ts`, `dashboard/amplify/auth/resource.ts`: `defineAuth`에 Google 외부 로그인(`secret()`), 그룹 `admin`·`counselor`, `triggers.preSignUp`, 콜백 주소(`<APP_ORIGIN>/api/auth/callback`과 익스텐션의 `https://<확장 ID>.chromiumapp.org/auth` 또는 중계 주소), Google의 `email`·`email_verified`·이름을 Cognito 속성에 잇는 설정, 비밀값 없는 app client 2개(웹, 익스텐션), 갱신 토큰 폐기 켜기, 갱신 토큰 회전은 켜지 않기(구조 문서 4-1, 잠정 Q19).
- `dashboard/amplify/auth/pre-sign-up/`: 회사 도메인이 아니면 거절하는 Lambda(`PreSignUp_ExternalProvider` 포함)와 단위 시험.
- `dashboard/amplify.yml`: `dashboard/`를 앱 루트로, pnpm 설치, 환경 값을 `.env.production`에 적기, `pnpm build && pnpm check:prod`.
- 운영 비밀값을 SSR compute role로 SSM Parameter Store에서 읽는 코드(`lib/config.ts` 한 곳)와 배포 절차 문서.
- 호스팅의 SSR 응답 시간 제한을 확인해 적는다(구조 문서 7-2: 20초보다 짧으면 `PARSE_TIMEOUT_MS`와 서버의 AI 호출 제한을 함께 줄인다).

사람이 나중에 확인할 것
1. Amplify Hosting을 서울 리전에서 쓸 수 있는가(구조 문서 9장 Q2).
2. Google로 처음 로그인한 사람의 ID 토큰에 `email`과 `email_verified`가 들어오고 `email_verified`가 **boolean `true`**인가. 글자 `"true"`로 오면 지금 코드는 모두 403이다(`lib/auth/identity.ts`의 판정을 그때 정한다).
3. 회사 도메인이 아닌 Google 계정이 pre sign-up에서 거절되고, 웹은 `/login?error=denied`로 돌아오는가.
4. `admin` 그룹에 넣은 사람이 다음 토큰부터 관리자로 보이는가.
5. ID 토큰과 갱신 토큰의 실제 유효 시간, 갱신 토큰 회전 여부(`mbx_rt` 쿠키의 30일은 잠정값이다).
6. 운영 주소에서 `pnpm check:prod`의 C2에 해당하는 것(로컬 토큰이 401, `/api/dev/login`이 404)을 실제 배포본에 한 번 두드려 본다.
7. 익스텐션 client가 `chromiumapp.org` 콜백을 받는가. 안 받으면 `EXT_AUTH_RELAY=1`로 바꿔 중계 흐름이 도는가(구조 문서 2.7과 함께).

### Deferred D2: 운영 Postgres와 SSR 접속 (구조 문서 1.16) — needs AWS

쓸 것
- 구조 문서 9장 Q1을 사람이 정한 뒤(공개 엔드포인트 + TLS + IAM 인증, 또는 Aurora Serverless + RDS Data API) `dashboard/db/client.ts` 한 곳만 바꾼다. 다른 파일은 접속 방식을 모른다.
- 운영 마이그레이션 절차: 누가, 어디서, 어떤 권한으로 `scripts/migrate.ts`를 돌리는지와 실패했을 때의 절차를 문서로 적는다. 배포 과정에서 자동으로 돌릴지는 사람이 정한다.

사람이 나중에 확인할 것
1. Amplify Hosting의 SSR 코드에서 DB에 실제로 붙는가(첫 요청의 지연, 동시 접속 수, pool 크기 5가 맞는가). **서버와 DB는 같은 리전에 둔다.** 인입 묶음은 100건을 차례로 저장하므로 DB 왕복이 100ms면 11초가 걸려 익스텐션의 10초를 넘고, 다시 보내도 같아 밀린 인입이 72시간 뒤 버려진다(3단계 Task 5 검토에서 잰 값). 왕복이 20ms를 넘으면 배포하지 말고 보고한다. DB 앞에 PgBouncer나 RDS Proxy를 두면 접속할 때 보내는 `statement_timeout`을 거절하지 않는지 먼저 본다(`db/client.ts`).
2. DB 포트가 인터넷에 열리는 방식이라면 TLS 강제와 접근 제한이 걸려 있는가(개인정보가 든 DB다).
3. 운영 DB에 `0001_users.sql`이 적용되고 `schema_migrations`에 한 줄이 남는가.
4. 서버 로그에 접속 주소·비밀번호·이메일이 찍히지 않는가.

