# 00. 구조와 규약: 고객 인입·예약·매출 분석

작성일 2026-12-16 · 같은 날 검토(`.superpowers/sdd/README/arch-review.md`)를 반영해 고침 · 2026-12-17 1단계 코드와 2단계 계획에 맞춰 고침(아래 표) · 기준 기획서 `docs/superpowers/specs/2026-12-15-inbound-revenue-analytics-design.md`(이하 "기획서 §n")
이 문서는 여러 구현 세션이 함께 지켜야 하는 이름·표·경로·메시지 종류를 한 번만 정한다. 기획서와 다르면 기획서가 기준이고, 이 문서를 고친 뒤 구현한다. 단계 계획(`NN-*.md`)은 이 문서의 이름을 그대로 쓴다.

상태 표기: **[확인]** 2026-12-16에 공식 문서에서 읽은 것 · **[미확인]** 읽지 못했거나 실제로 해 보지 않은 것 · **[잠정]** 사람이 정하면 바뀔 수 있는 것.
아무것도 배포하지 않았고, 실제 Cognito·Meta 화면에서 확인한 것은 없다.

## 바뀐 것 (2026-12-17)

1단계(`dashboard/`)와 2단계(`extension/`)에서 이미 만든 것은 실제 이름·경로·서명으로 고쳐 적었다. 절 번호, 제목, 8장의 작업 번호는 그대로이고 줄 번호만 밀렸다(다른 문서가 적은 "줄 nnn"은 절 이름으로 찾는다). 이 날 코드가 없던 것은 계획된 모양 그대로다: 2.4의 메시지 셋(`AUTH_LOGIN`, `AUTH_LOGOUT`, `GET_SERVER_STATUS`)과 2.5의 화면, 2.6, 3단계부터의 모든 것.

| 절 | 고친 것 |
| --- | --- |
| 1 | 1-2의 zod 4·Tailwind 3과 아직 없는 패키지, 1-3의 DB 띄우는 법·`lint`·`typecheck`·완료 기준 |
| 2 | 배치에 `server/reply.ts`, `auth-web.ts`, `auth-ext.ts`, `lib/auth/dev-token.ts`, `lib/client/session.ts`, 시험 도우미. `ctx`에서 `parser`를 뺌. `route.ts`가 가져오는 것 |
| 3 | `sum(bigint)`·`avg`·`extract`는 글자로 오므로 SQL에서 형을 바꿈, `jsonb`에 넣는 배열은 `JSON.stringify`, 접속 제한 5초 |
| 4 | 4-1: 서명 키를 못 받으면 500, 도메인은 정확히 같아야 함, `prompt=select_account`와 로그아웃의 뜻, `refreshOnce()`의 10초 막기, page는 데이터를 그리지 않음, 경계 시험 ①~⑦, 갱신 토큰 회전은 끈 채로. 4-2: 실제 함수 이름과 버리는 토큰의 폐기. 4-3: 운영 빌드면 닫힘, 로컬 토큰 경로 다섯의 404·500, `check:prod`의 C0~C3 |
| 5 | 공통에 `route()`의 입력 규칙, `created()`·`noContent()`·`rateLimited()`, `fields`의 글과 키, "일을 한 뒤 401을 던지지 않는다". 5-1 표에 `/api/dev/login`과 로컬용 extension/start, 콜백의 네 가지 이유. 5-2에 DB 접속 장애 때의 `retry` |
| 6 | `namedCells`의 시를 `::int`로 바꾼다는 것 하나 |
| 7 | 이미 만든 파일의 실제 이름·서명(7-1 `swenv.js`, 7-2, 7-3 기본값). 7-2에 "서버 호출" 계약. 7-4에 `LOGIN_FAILED`·`BAD_PATH`와 `lastFailCode`의 조건. 7-5의 다섯 곳은 `siteOrigins()`, 배지는 `background.js`가 그림, 끝난 이음매와 남은 이음매(③④는 계정을 함께 넘김), 서버 칩의 다섯 상태. 7-6은 `sw.slackReady`·`sw.liveInboxPaths`를 쓰고, 날짜를 못 읽은 이름과 401의 처리를 더함 |
| 8 | 3단계에 "먼저 할 일"(401 뒤 다른 계정으로 다시 보내는 문제)을 더하고 3.1·3.2·3.5·3.6·3.7의 파일과 의존을 고침. 2.3의 의존, 4.3·4.5·4.7·4.10·5.2·5.4·6.8·8.3의 파일. 1.15·1.16·2.7에 확인 목록 |
| 4단계 서버 계획(`04-1`) | 2장의 `lib/ai/index.ts`·가짜 폼·시험 도우미와 `Ctx`(`parser`를 더하지 않는다), 3장의 트랜잭션 규칙, 5장의 503·500, 5-3의 만들기·상태·상세·`parse`, 6장의 `amount`·`booking`·`reservation-patch`·`reservation-status`·`parse-post`, 7-4의 `RESV_CREATE`, 8장 4.1·4.3(4.2 다음이다)·4.4·4.6~4.8·6.2, 9장 Q11·Q12. 자동 방문완료(6.8)를 4단계로 당김: 2장의 `server/auto-visit.ts`, 3장의 `reservation_audit` 제약, 4-1의 `JOB_SECRET`, 5-3의 `auto-visit`, 8장 6.8·6.9. 구현 전 점검 반영: 5-3의 `status`·`PATCH`(오늘보다 뒤인 방문일)와 `parse`, 6장의 방문일 차례(기획서 §7-1과 다르다)와 `parse-post`, 7-4의 `existing` |
| 9 | Q19(회전은 끈 채로. 익스텐션도 견디지 못한다)를 고치고 Q22·Q23을 더함 |
| 3단계 계획(`03-inbound.md`)에 맞춰 | 5-2: 접속 실패로 보는 DB 오류와 23503. 7-3: `sentDate`, `pending`의 `assetId`. 7-4: `GET_SERVER_STATUS`의 `lastBeatOkAt`·`channelsOpen`. 7-5: 고쳐야 하는 기존 시험 둘. 7-6: 먼저 온 이름은 건수까지 모두 뺌, 72시간은 로그인과 상관없음, 시계가 뒤로 간 경우, 로그인과 서버 회복이 기다림을 끝냄, 감지 신호가 `lastFailCode`를 적음. 구현 전 점검에서: 5-2의 23 계열은 `retry`, 7-3의 기록은 이름 수가 아니라 `names`, 7-6의 `seen`과 시계 차이·비우기·500건 넘는 건수, Q21의 느린 PC, 배포 순서, 7.5의 도움말. 8장: 3.5–3.7, 4단계의 "서버로 보내는 것" 글 |
| 2단계 전체 검토와 실제 Chrome 확인(2026-12-17)에 맞춰 | 4-1: 토큰의 유효 시간. 4-2: 로그인 창을 열기 전의 `/api/health` 확인, 창이 뜬 뒤의 한계, Chrome에서 확인된 것. 7-2: `health` 경로, `redirect: 'error'`. 7-4: `AUTH_LOGIN`의 `SERVER_DOWN`. 7-5: 만료 화면의 [로그아웃], 만료와 Slack 오류가 겹친 풍선말, 못 읽었을 때의 6단계 글. 8장 2.7의 확인 목록 |

## 1. 스택과 이유

### 1-1. Amplify 세대: Gen 2 **[잠정]**

Amplify Hosting(Next.js SSR) + Gen 2 `defineAuth`(Cognito, Google 외부 로그인) + 따로 만든 Postgres. Amplify Data(AppSync)는 쓰지 않는다.

| 근거 | 상태 | 출처 |
| --- | --- | --- |
| Gen 3(2026-11-30 공개)는 Postgres 17 + Better Auth + PostgREST를 묶어 준다 | [확인] | docs.aws.amazon.com/amplify/latest/userguide/welcome.html, document-history.html |
| Gen 3 백엔드·SSR 리전에 서울이 없다(도쿄·뭄바이·시드니 등 9곳) | [확인] | …/userguide/quotas-chapter.md, ssr-supported-features.md |
| Gen 3 인증에는 이메일 도메인 제한 설정이 없고, 토큰에 권한 claim을 넣을 수 없다(관리자는 표로 관리) | [확인] | …/userguide/backend-auth-social.md, backend-rls.md |
| Gen 3는 `DATABASE_URL`을 주지 않는다(`@aws-amplifygen3/db-js` + IAM 토큰) | [확인] | …/userguide/backend-database-connect.md |
| Gen 3에서 쿠키 없는 클라이언트가 앱의 route handler에 bearer로 인증하는 방법 | [미확인] 문서에 적혀 있지 않다 | …/userguide/backend-auth-server-side.md, backend-auth-sessions.md |
| Gen 2 `defineAuth`에 Google(`secret()`), `groups`, `triggers.preSignUp`이 있다 | [확인] | docs.amplify.aws/nextjs/build-a-backend/auth/concepts/external-identity-providers/, …/user-groups/, …/functions/examples/email-domain-filtering/ |
| pre sign-up 트리거는 외부 로그인 첫 로그인에도 불리고(`PreSignUp_ExternalProvider`) 거절할 수 있다 | [확인] | docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-pre-sign-up.html, cognito-user-pools-working-with-lambda-triggers.html |
| `email`은 ID 토큰에만, `cognito:groups`는 ID·access 토큰 둘 다에 있다. ID 토큰으로 자기 서버에 인증해도 된다 | [확인] | …/developerguide/amazon-cognito-user-pools-using-the-id-token.html, …-using-the-access-token.html |
| Node 서버의 토큰 검증은 `aws-jwt-verify`를 권한다 | [확인] | …/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html |
| Amplify Hosting compute는 Next.js 12~15만 지원한다(16 없음). 스트리밍·on-demand ISR 미지원 | [확인] | docs.aws.amazon.com/amplify/hosting/userguide/ssr-amplify-support.html |
| Amplify Hosting의 SSR 코드는 고객 VPC 안의 자원에 닿지 못한다 | [확인] | …/amplify/latest/userguide/amplify-gen3-vs-amplify-hosting.md |
| SSR 실행 환경은 콘솔 환경 변수를 기본으로 못 읽는다(`amplify.yml`에서 `.env.production`에 적어야 함). 비밀값은 환경 변수 대신 SSR compute role을 권한다 | [확인] | …/hosting/userguide/ssr-environment-variables.html, amplify-SSR-compute-role.html |
| `@aws-amplify/adapter-nextjs`는 Next `<16`, HttpOnly 쿠키 방식은 "experimental" | [확인] | docs.amplify.aws/nextjs/build-a-backend/server-side-rendering/ |
| Gen 2 예약 실행은 `defineFunction({ schedule })`(EventBridge). cron의 시간대는 그 쪽에 적혀 있지 않다 | [확인]/[미확인] | docs.amplify.aws/nextjs/build-a-backend/functions/scheduling-functions/ |
| Amplify Hosting을 서울에서 쓸 수 있다 | [미확인] | 일반 참조에 서울 API 엔드포인트만 있다(docs.aws.amazon.com/general/latest/gr/amplify.html) |
| Gen 2의 "기존 Postgres 연결"은 AppSync + SQL Lambda 경유다. 쓰지 않는다 | [확인] | docs.amplify.aws/nextjs/build-a-backend/data/connect-to-existing-data-sources/connect-postgres-mysql-database/ |
| Gen 2 secrets 문서 | [미확인] | 주소가 404였다 |

결론: 기획서의 요구(서울, 도메인 제한, 그룹 권한)는 Gen 3로는 채울 수 없고 Gen 2 + Cognito로는 채운다. 대신 Gen 2는 DB를 주지 않고 SSR 코드가 VPC에 못 들어가므로 **DB 연결 방식이 남은 위험**이다(9장 Q1).

**세대가 바뀌어도 싼 구조**: 앱 코드는 ① Postgres 접속(`db/client.ts` 한 곳), ② 토큰 검증기(`lib/auth/verifier.ts` 한 곳), ③ 환경 값(`lib/config.ts` 한 곳)만 안다. Amplify에 묶인 파일은 `dashboard/amplify/`와 `dashboard/amplify.yml`뿐이다. `domain/`은 순수 TypeScript다.

### 1-2. 나머지 선택

| 항목 | 선택 | 이유 |
| --- | --- | --- |
| 프레임워크 | Next.js 15.x(App Router), React 19, TypeScript strict | Hosting이 15까지 지원 [확인]. LINE 대시보드는 16이라 버전은 따라가지 않는다 |
| 패키지 관리 | pnpm, `dashboard/` 안에 독립 `package.json` | LINE과 같다. `extension/`은 지금처럼 package.json 없음 |
| DB 접근 | Kysely + `pg`(쿼리 빌더). 집계는 `sql` 템플릿 | ORM 없이 SQL이 드러난다. dialect만 바꾸면 접속 방식이 바뀐다 |
| 마이그레이션 | `db/migrations/NNNN_name.sql`(순수 SQL) + `scripts/migrate.ts`(`schema_migrations` 표) | LINE의 `supabase/migrations/NNN_*.sql`, Gen 3의 `migrations/`와 같은 모양 |
| 검증 | zod 4 (요청·응답·AI 출력 모두) | 양쪽이 베끼는 계약을 코드로 고정 |
| 시험 | vitest. `unit`(DB 없음), `db`(로컬 Postgres, 직렬) 두 project | LINE과 같다(`vitest.config.ts`) |
| UI | Tailwind 3.x + shadcn/ui + lucide-react, 차트는 recharts | LINE과 같다. 요일×시간 표는 CSS grid로 그린다 |
| 엑셀·CSV | exceljs(가격표 올리기, 5단계) | LINE과 같다 |
| AI | Anthropic API, `@anthropic-ai/sdk`, 강제 tool use로 JSON 받기. 모델은 "최신 Haiku급 기본, Sonnet급 대체"이고 id는 구현 시점에 공식 문서로 확인해 `AI_MODEL`·`AI_FALLBACK_MODEL`에 넣는다 | LINE `lib/services/claude-service.ts`와 같은 방식. `FormParser` 인터페이스 뒤에 두고 시험은 `FakeFormParser`. "입력을 학습에 쓰지 않는 요금제"인지는 4.8에서 약관으로 확인 [미확인] |
| 버전 고정 | 설치 시점의 안정판을 `package.json`에 정확한 버전으로 적는다 | 지금 버전은 `package.json`을 본다. `lucide-react`, `recharts`, `exceljs`, `@anthropic-ai/sdk`, DOM 시험 도구는 아직 없다. 처음 쓰는 작업이 더한다 |

### 1-3. 로컬 명령

```bash
cd dashboard
docker compose up -d db      # postgres:17, localhost:54329, DB: inbound_dev, inbound_test
                             # 지금 쓰는 PC 는 docker 대신 저장소 최상위에서 .superpowers/sdd/README/db-up.sh 로 같은 주소에 띄운다
pnpm install
pnpm dev:keys                # .dev/private.pem, .dev/jwks.json 생성(로컬 서명 키, git 제외)
pnpm db:migrate              # inbound_dev 에 적용. pnpm db:migrate:test 는 inbound_test
pnpm test                    # vitest --project unit
pnpm test:db                 # vitest --project db (DB 가 떠 있어야 한다. 한 번에 하나만 돌린다)
pnpm lint && pnpm typecheck
pnpm dev                     # http://localhost:3000 (AUTH_MODE=local, AI_PROVIDER=fake)
pnpm build && pnpm check:prod   # 운영 빌드 + 로컬 인증 흔적 검사(4-3). dev:keys 가 되어 있어야 한다
cd .. && node --test extension/test/*.test.js   # 익스텐션. fail 0 이어야 한다(시작할 때 323건, 단계마다 는다)
```

서버 작업은 `pnpm test`와 `pnpm test:db`를 **둘 다** 돌려야 끝난 것이다(권한·도메인 판정과 경로 연결의 시험 일부가 db 쪽에 있다).

## 2. `dashboard/` 배치

```
dashboard/
  package.json  pnpm-lock.yaml  pnpm-workspace.yaml  next.config.ts  tsconfig.json  vitest.config.ts  eslint.config.mjs
  tailwind.config.ts  postcss.config.mjs  components.json
  docker-compose.yml  .env.example  .gitignore(.dev/, .env*.local)  amplify.yml
  amplify/            # Gen 2 정의: backend.ts, auth/resource.ts, auth/pre-sign-up/, jobs/auto-visit/  [배포 전용]
  db/
    init/             # 01-create-test-db.sql(docker compose 가 처음 뜰 때 inbound_test 를 만든다)
    migrations/       # 0001_users.sql, 0002_inbound.sql, 0003_reservations.sql, 0004_price_items.sql
    client.ts         # Kysely 인스턴스 만들기(접속 방식은 여기만)
    types.ts          # 표의 TypeScript 타입(손으로 적는다, 3장과 같아야 함)
    repos/            # 표별 쿼리 함수(inbound.ts, reservations.ts, price-items.ts, analytics.ts, users.ts)
  domain/             # 순수 함수. import 는 zod 와 domain/ 안쪽만. Date.now() 금지(now 는 인자)
    schemas/          # 5장 요청·응답의 zod 스키마(inbound.ts, reservation.ts, price.ts, analytics.ts, 함께 쓰는 날짜·시각은 date.ts). 타입은 z.infer 로 낸다
  server/
    handlers/         # (ctx, input) => output. ctx = { identity, db, now }. HTTP 를 모른다
    http.ts           # route(minRole, schema, handler): 인증·검증·오류 변환·로그. publicRoute(fn): 신원 확인 없이 오류 변환·로그만(5장의 예외 경로. ctx 를 주지 않는다)
    reply.ts          # 200 이 아닌 성공: created(body) 201, noContent() 204
    errors.ts         # AppError, appError(code, message?, fields?), rateLimited(초)
    auth-web.ts       # 웹 로그인 경로(/api/auth/*, /api/dev/login)의 본문
    auth-ext.ts       # 익스텐션 로그인 경로(/api/auth/extension/*)의 본문
    auto-visit.ts     # /api/jobs/auto-visit: 비밀값 확인과 매일의 자동 방문완료(신원 없는 { db, now }, 4-1)
    boundaries.test.ts  # import·export 경계(4-1)
  lib/
    config.ts         # 환경 값 읽기와 닫힌 실패(4-3)
    auth/             # verifier.ts, identity.ts, cookies.ts(쿠키 이름·속성 한 곳), oauth.ts(Cognito 주소·토큰 교환), dev-token.ts(로컬 토큰을 만드는 유일한 모듈)
    ai/               # form-parser.ts(인터페이스와 시간 한도), fake.ts, anthropic.ts(요청·대체 모델), prompt.ts, index.ts(설정에 맞는 파서)
    client/session.ts # 브라우저의 갱신(refreshOnce)과 /api/auth/** 요청
    client/api.ts     # 브라우저 쪽 API 호출 한 곳(401 뒤 갱신·재시도, 4-1). 3.7 이 만든다
    log.ts            # 허용 목록 방식 로그(키 이름이나 값의 모양이 목록에 없으면 버린다, 4-3)
  app/
    (auth)/login/page.tsx
    (app)/layout.tsx  # 로그인 확인 + 메뉴(분석, 예약 관리, 가격표)
    (app)/analytics/  (app)/reservations/  (app)/prices/   # 데이터는 lib/client/api.ts 로 /api/** 에서만 받는다(4-1)
    api/**/route.ts   # 5장의 경로. server/http.ts 의 감싸개로 server/ 의 핸들러를 감싼 것만 export 한다(로직을 두지 않는다)
  components/ui/      # shadcn
  components/         # 화면 조각
  scripts/            # migrate.ts, dev-keys.ts, check-prod.mjs, ai-fixtures.ts
  test/               # setup-db.ts(getTestDb), db-guard.ts, local-auth.ts(로컬 키로 로그인한 요청), web-auth-fakes.ts, db-race.ts(겹침·끊김을 만든다, 4.3), reservation-sample.ts, fixtures/forms.ts(가짜 폼 열한 가지와 바른 답, 4.6)
```

- `route.ts` 한 줄의 모양: `export const GET = route('counselor', null, meHandler);`(`app/api/me/route.ts`). 감싸개는 `@/server/http`에서, 핸들러는 `@/server/handlers/…`에서 가져온다.
- 시험 파일은 대상 옆에 `*.test.ts`(unit), DB를 쓰는 것은 `*.db.test.ts`. DB 시험은 시험마다 모든 표를 비운다(truncate). 되돌리기(rollback)에 기대지 않으므로 핸들러가 스스로 트랜잭션을 열어도 된다.
- 저장소 최상위 `.gitignore`에 `data/`, `dist/`, `logs/`가 있어 **어느 깊이에서든** 그 이름의 폴더는 git에 안 올라간다. `dashboard/` 안에 그 이름의 폴더를 만들지 않는다.
- 화면 글자는 한국어. 금액은 `11,000,000원` 형식만 쓴다(기획서 §8-1).

## 3. DB

규칙
- 시각은 `timestamptz`, 날짜는 `date`(항상 KST 달력 날짜), 금액은 원 단위 `bigint`(`numeric` 열을 쓰지 않는다).
- **pg가 돌려주는 형**(`db/client.ts`에서 정했다): `bigint`(int8)는 Number, `date`는 `'YYYY-MM-DD'` 글자, `timestamptz`는 `Date`다. 이 변환은 **홑값에만** 닿는다(`array_agg` 등으로 만든 `int8[]`은 글자 배열로, `date[]`는 서버 시간대의 `Date` 배열로 온다. 둘 다 쓰지 않는다).
  - `sum(bigint)`, `avg(…)`, `extract(hour from …)`은 `numeric`이라 **글자로** 온다(`"11000005"`). SQL에서 `::bigint`나 `::int`로 바꾼다. kysely의 `fn.sum<number>`는 이것을 숫자라고 잘못 말하므로 믿지 않는다. `sum(integer)`와 `count(*)`는 `bigint`라 Number로 온다.
  - `jsonb` 열에 배열을 그대로 넘기면 `22P02`로 실패한다. `JSON.stringify`해서 넣는다.
- 접속은 5초 안에 안 되면 실패한다(`connectionTimeoutMillis`, pool은 5). 질의 하나도 서버 쪽 3초(`statement_timeout`), 답이 오지 않으면 이쪽 4초에 실패하고 그 접속은 버린다(접속 5초 + 질의 4초 = 9초로 익스텐션의 10초 안이다). `scripts/migrate.ts`는 자기 접속을 쓰므로 걸리지 않는다. 없으면 잠긴 표나 끊긴 망 앞에서 요청 다섯 개가 접속을 끝없이 쥐고 다른 API도 모두 멈춘다. 질의 중에 연결이 끊겨도 프로세스가 죽지 않아야 한다. 접속 실패가 요청에 어떻게 보이는지는 5-2의 `retry`를 본다.
- **KST 날짜 규칙**: `kst_date`, `registered_date`, `visit_date`는 DB가 아니라 앱이 `domain/kst.ts`의 `kstDateOf(instant)`로 계산해 넣는다(UTC+9 고정, 서머타임 없음). DB 시험 하나가 `kst_date = (first_detected_at at time zone 'Asia/Seoul')::date`를 확인한다. 인입의 날짜는 서버가 받은 시각이 아니라 익스텐션이 감지한 시각(`detectedAt`)에서 나온다(기획서 §5-3).
- 배열 열을 쓰지 않는다(접속 방식을 바꿀 때 걸린다). 목록은 `jsonb`.
- 채널 **값**은 익스텐션과 같은 `'instagram_direct' | 'wec'`를 DB·API·코드에서 그대로 쓴다. 화면에서만 "인스타그램", "왓츠앱"으로 바꾼다. 이름에 채널이 들어간 열(`ig_open`, `wa_open`)과 응답 키(5-2의 `instagram`, `whatsapp`, `unnamedInstagram`, `unnamedWhatsapp`)는 이 규칙 밖이고 여기 적힌 그대로 쓴다.
- 규칙에 쓰이는 시각(변경 기록·호출 제한·감지 신호의 `at`·`received_at`, 예약의 `registered_at`)은 핸들러가 `ctx.now`로 넣고 DB 기본값을 두지 않는다(가짜 시각을 쓰는 시험에서 순서와 60초·24시간 창이 어긋나지 않게). `default now()`가 남은 열(`created_at`, `last_seen_at`, `updated_at`)은 표시용이고 어떤 규칙도 읽지 않는다.

```sql
-- 0001_users.sql (1단계)
create table users (
  id uuid primary key default gen_random_uuid(),
  auth_sub text not null unique,              -- 토큰의 sub
  email text not null, name text,
  role text not null check (role in ('counselor','admin')),   -- 마지막으로 본 토큰의 값(표시용). 권한 판단은 매 요청의 토큰으로 한다
  created_at timestamptz not null default now(), last_seen_at timestamptz not null default now()
);

-- 0002_inbound.sql (3단계)
create table inbound_named (                   -- 이름 있는 인입
  id bigint generated always as identity primary key,
  kst_date date not null, asset_id text not null,
  channel text not null check (channel in ('instagram_direct','wec')),
  sender_name text not null check (char_length(sender_name) between 1 and 200),   -- 앞뒤 공백만 정리, 가리지 않음. 200자 초과는 API 가 거절
  first_detected_at timestamptz not null,      -- 같은 열쇠가 다시 오면 least(기존, 새 값)
  reported_by uuid not null references users(id), created_at timestamptz not null default now(),
  unique (kst_date, asset_id, channel, sender_name)             -- 중복 제거이자 멱등 열쇠
);
create table inbound_unnamed (                 -- 이름 미확인 인입
  id bigint generated always as identity primary key,
  client_id uuid not null unique,              -- 익스텐션이 만든 번호. 멱등 열쇠
  kst_date date not null, asset_id text not null,
  channel text not null check (channel in ('instagram_direct','wec')),
  count integer not null check (count between 1 and 500),
  detected_at timestamptz not null,
  reported_by uuid not null references users(id), created_at timestamptz not null default now()
);
create index on inbound_unnamed (kst_date);
create table detection_heartbeats (            -- 감지 신호. 시각은 서버가 받은 시각(ctx.now)
  id bigint generated always as identity primary key,
  asset_id text not null, received_at timestamptz not null,
  ig_open boolean not null, wa_open boolean not null,
  reported_by uuid not null references users(id)
);
create index on detection_heartbeats (received_at);

-- 0003_reservations.sql (4단계)
create table reservations (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('inbox_bubble','inbox_paste','web')),   -- 등록 경로
  channel text not null check (channel in ('instagram_direct','wec')),
  asset_id text, thread_id text,                -- thread_id = selected_item_id. 웹 등록은 둘 다 null
  thread_customer_name text,                    -- 읽을 수 있을 때만(0단계 확인)
  name text not null check (char_length(btrim(name)) between 1 and 200),         -- 여권 영문 이름, 고객이 쓴 그대로
  nationality text not null default '', birth_date date, phone text not null default '',
  phone_digits text generated always as (regexp_replace(phone, '\D', '', 'g')) stored,
  gender text not null default 'unknown' check (gender in ('female','male','unknown')),
  consult_required text not null default 'unknown' check (consult_required in ('yes','no','unknown')),
  interpreter_required text not null default 'unknown' check (interpreter_required in ('yes','no','unknown')),
  concerns text not null default '',            -- 원문 그대로
  preferred1_date date, preferred1_at timestamptz, preferred1_raw text not null default '',   -- 아래 "희망 일시" 규칙
  preferred2_date date, preferred2_at timestamptz, preferred2_raw text not null default '',
  preferred3_date date, preferred3_at timestamptz, preferred3_raw text not null default '',
  referral_category text not null default 'unknown'
    check (referral_category in ('instagram','google','friend','tiktok','youtube','other','unknown')),
  referral_raw text not null default '',
  status text not null default 'reviewing' check (status in ('reviewing','confirmed','visited','cancelled')),
  confirmed_at timestamptz, visit_date date,
  cancel_reason text check (cancel_reason in ('no_show','customer_request','schedule_unavailable','other')),
  memo text not null default '',
  items jsonb not null default '[]',            -- 가격표 값을 복사해 둔 것. [{name, unitPrice, qty, eventMonth, custom, priceItemId}]
  amount bigint,                                -- items 합계. items 가 비면 null(= 금액 미입력). 0 과 다르다
  raw_text text not null default '',            -- 마지막으로 읽힌 원문
  auto_visited boolean not null default false,
  ever_confirmed boolean not null default false, ever_visited boolean not null default false,   -- 도달 기준(기획서 §8-1)
  registered_at timestamptz not null, registered_date date not null,   -- 둘 다 핸들러의 ctx.now 하나에서 만든다(DB 시계 안 씀)
  created_by uuid not null references users(id),
  updated_at timestamptz not null default now(), updated_by uuid references users(id),
  check ((jsonb_array_length(items) = 0) = (amount is null)),
  check (status <> 'confirmed' or confirmed_at is not null),
  check (status <> 'visited' or visit_date is not null),
  check (status = 'cancelled' or cancel_reason is null),
  check (source = 'web' or (asset_id is not null and thread_id is not null)),
  check (preferred1_at is null or preferred1_date is not null),
  check (preferred2_at is null or preferred2_date is not null),
  check (preferred3_at is null or preferred3_date is not null)
);
create index on reservations (asset_id, thread_id) where thread_id is not null;
create index on reservations (registered_date);
create index on reservations (visit_date);
create index on reservations (status);
create table reservation_audit (               -- 예약 변경 기록
  id bigint generated always as identity primary key,
  reservation_id uuid not null,                 -- FK 없음(삭제 뒤에도 삭제 기록이 남는다)
  at timestamptz not null,                      -- ctx.now
  actor_id uuid references users(id),           -- 자동이면 null
  actor_kind text not null check (actor_kind in ('user','auto')),
  origin text not null check (origin in ('web','inbox','system')),
  action text not null check (action in
    ('created','fields_changed','status_changed','confirmed_at_changed','items_changed','deleted')),
  changes jsonb not null default '{}',           -- {"<field>": {"old": …, "new": …}}. items_changed 는 amount, itemCount 만
  check ((actor_kind = 'auto') = (actor_id is null))   -- 자동으로 바뀐 줄에는 사람이 없고, 사람이 바꾼 줄에는 반드시 있다
);
create index on reservation_audit (reservation_id, at);
create table ai_parse_calls (                  -- 호출 제한용. 글은 저장하지 않는다
  id bigint generated always as identity primary key,
  user_id uuid not null references users(id),
  at timestamptz not null,                      -- ctx.now
  source text not null, ok boolean not null, char_count integer not null
);
create index on ai_parse_calls (user_id, at);

-- 0004_price_items.sql (5단계)
create table price_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  price bigint not null check (price between 0 and 1000000000),
  keywords jsonb not null default '[]',         -- 찾는 말. trim 한 문자열 배열
  event_month text check (event_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),   -- null = 공통
  updated_at timestamptz not null default now(),
  updated_by uuid not null references users(id)
);
create unique index price_items_name_month on price_items (name, coalesce(event_month, ''));
```

- 인입과 예약은 잇지 않는다(기획서 §9-1).
- 예약 삭제(관리자)는 행을 실제로 지운다. 같은 트랜잭션에서 그 예약의 변경 기록을 지우고 `deleted` 기록 한 줄(값 없음)만 남긴다 **[잠정, 9장 Q6]**.
- **트랜잭션**(예약의 만들기·고치기·지우기, AI 호출 자리 적기): 핸들러가 열고 저장소 함수는 받은 `trx`로만 질의한다. 첫 문이 잠금이고(`for update`, 만들기는 `insert … on conflict`), 안에서는 DB 호출과 `domain/`의 순수 함수만 부른다(AI·`fetch`·`ctx.db` 금지). 가운데서 끊기면 모두 되돌려지지만 처음 오류의 `code`가 가려지므로 안에서 난 SQLSTATE로 원인을 가르지 않는다. 커밋의 답만 잃으면 저장되고도 실패로 보인다: 만들기는 같은 `id`, 고치기는 "바뀐 것이 없으면 쓰지 않는다"로 다시 보내도 같다.
- `visit_date`는 상태가 `reviewing`·`confirmed`인 동안 `kstDateOf(confirmed_at)`를 따라간다(기획서 §7-3).
- **희망 일시**(순위마다 `date`, `at`, `raw` 세 값): 날짜와 시각을 다 읽었으면 `at` = 그 KST 시각, `date = kstDateOf(at)`. 날짜만 읽었으면 `date`만 넣고 `at`은 null. 못 읽었으면 둘 다 null이고 `raw`만 남는다. 저장할 때(만들기·`PATCH`) 서버는 `at`이 있으면 `date`를 `kstDateOf(at)`로 덮어쓴다. 예약일·응대 지연·이벤트 달은 `preferred1_date`만 본다. 시각은 `at`이 있을 때만 보이고 쓴다(자정으로 채워 넣지 않는다). 기획서 §6-2의 "못 읽으면 원문"을 날짜만 읽힌 경우에 한해 넓힌 것이다(9장 Q17).

## 4. 인증

### 4-1. 서버

- **토큰 하나, 검증기 하나.** 웹(쿠키)과 익스텐션(`Authorization: Bearer`) 모두 **Cognito ID 토큰**을 낸다. `lib/auth/verifier.ts`의 `verifyIdToken(jwt): Promise<Claims>`가 서명(JWKS), `iss`, `aud ∈ 허용 client id`, `token_use === 'id'`, 만료를 본다. 어긋나면 던진다. 로컬과 운영 모두 `aws-jwt-verify`의 `JwtVerifier` 하나를 쓴다.
- `lib/auth/identity.ts`의 `identityFrom(req): Promise<Identity>`가 유일한 입구다. `Authorization` 헤더가 있으면 그것만 본다(모양이 틀려도 쿠키로 넘어가지 않는다). 헤더가 없을 때만 `mbx_id` 쿠키를 본다. 익스텐션의 `sw/server.js`는 `credentials: 'omit'`으로 부른다.

```ts
type Role = 'counselor' | 'admin';
interface Identity { userId: string; sub: string; email: string; name: string | null; role: Role; via: 'cookie' | 'bearer' }
```

1. 토큰이 없거나 검증 실패 → 401 `UNAUTHENTICATED`(만료는 `TOKEN_EXPIRED`). **토큰 탓이 아닌 실패는 500이다**: 서명 키(JWKS)를 받지 못하거나 읽지 못함, 설정 오류(설정은 토큰보다 먼저 읽으므로 토큰이 없어도 500). 다른 발급자의 토큰은 JWKS를 받으러 나가기 전에 거절한다.
2. `email`의 `@`가 하나가 아니거나, `@` 뒤가 `ALLOWED_EMAIL_DOMAIN`과 정확히 같지 않거나(둘 다 소문자로 바꾼 뒤 견준다. 하위 도메인도 거절), `email_verified`가 boolean `true`가 아니면(글자 `"true"`도) → 403 `FORBIDDEN`. pre sign-up 트리거와 별개로 **매 요청** 검사한다. claim이 없어도 거절하므로, Google의 `email`·`email_verified`를 Cognito 속성에 연결하는 설정을 1.15에 넣는다(Gen 2 문서에 Google 예시가 없었다 [미확인]. 연결이 안 되면 Google 사용자가 모두 막힌다).
3. 권한: `cognito:groups`에 `admin`이 있으면 `admin`, 아니면 `counselor`. 처음 로그인한 사람은 그룹이 없으므로 상담사다. 관리자는 Cognito 콘솔에서 `admin` 그룹에 넣는다(다음 토큰 갱신부터 적용).
4. `users` 행을 `auth_sub`로 upsert하고 `userId`를 채운다. 인스턴스 메모리의 10분 캐시는 DB 쓰기만 줄인다(도메인·권한 판정은 매 요청의 토큰으로 한다).

- 웹 로그인은 서버가 직접 하는 인증 코드 + PKCE 흐름이다(`@aws-amplify/adapter-nextjs`는 쓰지 않는다, 1-1). 쿠키: `mbx_id`(ID 토큰), `mbx_rt`(갱신 토큰, `Path=/api/auth`, 30일 **[잠정]**). 둘 다 `HttpOnly; Secure; SameSite=Lax`.
  - **계정 고르기와 로그아웃**: authorize 주소에 `prompt=select_account`를 붙여 로그인할 때마다 계정을 고르게 한다(웹과 익스텐션이 같은 함수를 쓴다. 공용 PC에서 앞사람 계정으로 이어지는 것을 막는다). 로그아웃은 우리 쿠키와 갱신 토큰만 끝내고 **Cognito와 Google의 세션은 끝내지 않는다**. 이 값은 managed login에서만 쓸 수 있다 [미확인](1.15에서 맨 먼저).
  - **`state`·`code_verifier`·`next` 보관**: login이 쿠키 `mbx_oauth`(`HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600`)에 셋을 함께 넣는다. callback은 쿼리의 `state`가 쿠키의 것과 글자까지 같을 때만 토큰을 바꾸고, 성공하든 실패하든 `mbx_oauth`를 지운다. 쿠키가 없거나 어긋나면 토큰을 바꾸지 않고 `/login?error=state`로 302 한다(그 밖의 이유는 5-1). 교환 응답에 갱신 토큰이 없으면 앞사람의 `mbx_rt`를 지운다(남겨 두면 다음 갱신에서 앞사람으로 바뀐다).
  - **`next` 검사**: `/`로 시작하고, 둘째 글자가 `/`나 `\`가 아니고, 제어 문자가 없고, 2000자 이하이고, 점 구간을 풀어도(`/.//evil.com`) `//`로 시작하지 않는 값만 받는다. 아니면 `/analytics`. login에서 한 번, callback이 쿠키에서 꺼낼 때 한 번 더 거른다. 돌아갈 곳은 `APP_ORIGIN + next`뿐이다.
  - **ID 토큰이 만료됐을 때**: ① 화면을 열 때 — `(app)/layout.tsx`는 `mbx_id`의 신원 확인이 401(`UNAUTHENTICATED`·`TOKEN_EXPIRED`)이면 `children`을 그리지 않고, 브라우저 쪽에서 `lib/client/session.ts`의 `refreshOnce()`로 `POST /api/auth/refresh`를 한 번 부른다. 204면 다시 그리고, 아니면 `/login?next=<지금 경로와 쿼리>`로 보낸다(403이면 `children` 없이 안내와 로그아웃만 보인다). 메뉴로 옮길 때는 layout이 다시 돌지 않으므로 그 사이의 만료는 ②가 잡는다. ② 화면의 API 호출 — 모두 `lib/client/api.ts`(3.7) 한 곳을 지난다(로그인·갱신·로그아웃 버튼이 `/api/auth/**`와 `/api/dev/login`을 직접 `fetch`하는 것만 예외다). 401을 받으면 code가 `TOKEN_EXPIRED`든 `UNAUTHENTICATED`든(`mbx_id` 쿠키는 토큰과 함께 만료돼 사라지므로 만료가 "토큰 없음"으로 보인다) ①과 **같은** `refreshOnce()`를 부른 뒤 원 요청을 **한 번** 다시 보낸다. 같은 탭의 갱신은 진행 중 약속 하나로 합친다(함께 기다린 호출은 같은 결과를 본다). `refreshOnce()`는 앞 갱신에서 10초(`sessionStorage`의 `mbx_refresh_at`) 안에 다시 부르면 **성공한 뒤라도** 요청 없이 `false`를 돌려준다. 그러니 `false`를 갱신 실패로 읽지 않고 원 요청을 한 번 다시 보내 본다(401은 핸들러가 돌기 전에 나므로 다시 보내도 두 번 처리되지 않는다). 다시 보낸 요청이 또 401이면 `/login?next=…`로 보낸다(쓰던 내용을 잃는 것은 이 경우뿐이다).
- 쿠키로 인증된 GET 아닌 요청은 `Origin === APP_ORIGIN`이어야 한다(아니면 403). bearer 요청에는 적용하지 않는다. CORS 헤더는 어디에도 달지 않는다(익스텐션 service worker는 host 권한으로 호출한다).
- 권한 확인은 middleware가 아니라 `server/http.ts`의 `route()`에서 한다. `(app)/layout.tsx`의 확인은 화면을 그릴지만 정하고, 데이터의 경계가 아니다.
- **데이터는 핸들러로만 나간다.** `server/handlers/**`는 검증된 `Identity`가 든 `ctx`를 받아야 돌고, 시험 밖에서 `ctx`를 만드는 곳은 `route()`뿐이다(하나뿐인 예외는 `/api/jobs/auto-visit`: `publicRoute`에는 `ctx`가 없으므로, 비밀값을 확인한 뒤 `server/` 안에서 신원 없는 `{ db, now }`를 만들어 자동 방문완료 함수 하나만 부른다). 화면(page, layout, 컴포넌트, 서버 컴포넌트 포함)은 DB를 읽지 않고 `lib/client/api.ts`로 `/api/**`만 부른다. layout이 하는 신원 확인(`lib/auth/identity.ts`)만 예외다.
  - **`page.tsx`는 서버에서 데이터를 그리지 않고, 화면에 적힌 글자도 공개된 것으로 친다.** layout이 `children`을 그리지 않아도 Next는 page의 내용을 응답(RSC 데이터)에 실어, 로그인하지 않은 사람도 받는다.
  - **지키는 곳**은 `server/boundaries.test.ts`(1.7) 하나이고, 소스를 typescript 구문 트리로 읽어 확인한다: ① `app/**`, `components/**`, `lib/**`는 `db/`를 import하지 않는다(타입도. `lib/auth/identity.ts`만 예외. `db/`를 쓰는 곳은 `server/**`, `scripts/`, 시험이다) ② `app/(app)/**`과 `components/**`는 `server/handlers/`를 import하지 않는다 ③ `app/` 아래의 모든 route 파일은 5장의 예외 목록 밖에서 `route()`로 감싼 것만 export 하고, `app/**`에서 `createRouteKit`을 쓰지 않는다 ④ page·layout 등 화면 파일과 `components/**`에서 import를 끝까지 따라가도(`lib/`, `domain/` 포함. `import type`은 건너뛴다) `db/`, `server/handlers/`, `pg`, `kysely`에 닿지 않는다(예외 셋: `app/(app)/layout.tsx` → `server/errors`·`lib/auth/identity`, `app/(auth)/login/page.tsx` → `server/auth-web`) ⑤ `'use server'`를 쓰지 않는다 ⑥ `next/headers`는 `app/(app)/layout.tsx`만 쓴다 ⑦ `pages/`를 두지 않는다. 새 공개 경로나 예외가 필요하면 이 시험의 목록과 이 문서를 함께 고친다.
- Cognito 구성: user pool 1개(서울), Google IdP, 그룹 `admin`·`counselor`, pre sign-up 트리거(도메인 밖이면 거절), 비밀값 없는 app client 2개(웹, 익스텐션). 갱신 토큰의 유효 시간은 사람이 정한다(2단계 계획의 D1). 기본값은 **로그인한 때부터 30일**이고 회전을 켜도 늘지 않으며, 60분에서 10년까지 정할 수 있다 [확인: docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html]. 기본값이면 30일마다 모든 브라우저에서 로그인이 풀린다. ID 토큰의 유효 시간은 5분보다 길어야 한다(5분 이하면 알람마다, 요청마다 갱신한다). 코드는 응답의 `expiresIn`만 믿는다. 갱신 토큰 회전은 **끈 채로 둔다**(9장 Q19). 켜면 웹에서는 여러 탭이 동시에 갱신할 때 한쪽이, 익스텐션에서는 새 갱신 토큰을 저장하기 전에 service worker가 죽었을 때 로그인이 풀린다.

환경 값(`dashboard/.env.example`에 전부 적는다. 읽는 곳은 `lib/config.ts`뿐)

| 이름 | 쓰는 곳 | 로컬 값 |
| --- | --- | --- |
| `DATABASE_URL`, `DATABASE_URL_TEST` | `db/client.ts`, `scripts/migrate.ts`, DB 시험 | `postgres://postgres:postgres@localhost:54329/inbound_dev`, `…/inbound_test` |
| `AUTH_MODE` | `local` 또는 `cognito` | `local` |
| `APP_ORIGIN`, `ALLOWED_EMAIL_DOMAIN` | Origin 검사·콜백 주소, 도메인 검사 | `http://localhost:3000`, `clinicbridge.co.kr` |
| `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_DOMAIN`, `COGNITO_WEB_CLIENT_ID`, `COGNITO_EXT_CLIENT_ID` | 운영의 발급자·JWKS·로그인 주소·허용 `aud` | 비움 |
| `EXT_REDIRECT_URIS`, `EXT_AUTH_RELAY` | 익스텐션 콜백 허용 목록(쉼표), 4-2 대안 스위치 | 개발용 확장 ID의 주소, 비움 |
| `AUTH_ISSUER`, `AUTH_JWKS_FILE`, `DEV_JWT_PRIVATE_KEY_FILE` | 로컬 발급자(운영에서는 읽지 않음) | `http://localhost:3000/dev-issuer`, `.dev/jwks.json`, `.dev/private.pem` |
| `AI_PROVIDER`, `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_FALLBACK_MODEL` | `lib/ai/` | `fake`, 비움 |
| `JOB_SECRET` | `/api/jobs/auto-visit`. 운영에서는 32자 이상(짧으면 없는 것으로 본다) | 임의 값 |

### 4-2. 익스텐션 (서버가 중개)

익스텐션은 **서버 주소 하나만** 안다. Cognito 도메인과 client id는 서버 환경 값에만 둔다. 그래서 host 권한은 서버 주소 1곳만 늘고(기획서 §4의 "5곳"), 로컬 서버로도 같은 흐름을 그대로 시험한다.

1. service worker가 `AUTH_LOGIN`(`sw/auth.js`)에서 먼저 사이트 액세스를 보고, 꺼졌으면 요청 없이 `PERMISSION_OFF`로 끝낸다. 켜져 있으면 `GET /api/health`로 서버가 답하는지 본다(한도 10초, 직렬 큐 밖, 로그인 버튼을 누른 때에만). 답하지 않으면 창을 열지 않고 `SERVER_DOWN`으로 끝낸다(묻는 사이 사이트 액세스가 꺼졌으면 `PERMISSION_OFF`). 답하면 `code_verifier`, `state`를 만들고 `chrome.identity.launchWebAuthFlow({ interactive: true, url: SERVER_BASE_URL + '/api/auth/extension/start?redirect_uri=…&code_challenge=…&state=…' })`를 부른다. `redirect_uri = chrome.identity.getRedirectURL('auth')` = `https://<확장 ID>.chromiumapp.org/auth`.
2. 서버는 `redirect_uri`가 `EXT_REDIRECT_URIS`의 것과 글자까지 같을 때만 Cognito `/oauth2/authorize`(익스텐션 client, `identity_provider=Google`, S256, `prompt=select_account`)로 302 한다. 로컬은 같은 주소가 개발용 로그인 폼을 보이고, 폼의 답이 3번의 주소로 보낸다(5-1).
3. Cognito가 `chromiumapp.org` 주소로 `code`, `state`를 붙여 돌려보내고, Chrome이 그 주소를 가로채 service worker에 준다. 익스텐션은 돌아온 주소의 `?`·`#` 앞이 `redirect_uri`와 정확히 같고 `state`가 같을 때만 이어 간다.
4. service worker가 `POST /api/auth/extension/token`으로 `code`, `codeVerifier`, `redirectUri`를 보내고, 서버가 Cognito `/oauth2/token`과 바꿔 `{ idToken, refreshToken, expiresIn }`을 돌려준다.
5. 토큰은 `chrome.storage.local`의 `auth`에 둔다(이미 `TRUSTED_CONTEXTS`라 content script는 못 읽는다. Chrome for Testing 159에서 확인). 만료 5분 전이면 `POST /api/auth/extension/refresh`로 바꾼다(1분 알람과 서버 호출 직전).
6. **갱신은 한 번에 하나다.** 갱신을 보내는 곳은 `sw/auth.js`의 `refreshOnce()`뿐이고, 진행 중이면 새로 보내지 않고 같은 약속을 돌려준다. 동시에 부른 쪽은 모두 같은 결과를 본다(성공이면 새 토큰으로 이어 가고, 실패면 같은 code를 받는다). 결과별 처리: 200 → 토큰을 저장하고 `state = 'in'`. 401 `REFRESH_INVALID` → 저장소의 `refreshToken`을 다시 읽어, 보낸 값과 다르면(service worker가 다시 뜨는 사이 다른 흐름이 이미 바꿨다) 실패로 치지 않고 저장된 토큰으로 이어 가고, 같으면 `auth.state = 'expired'`. 네트워크·시간 초과·5xx·429 → `state`를 바꾸지 않고 `SERVER_DOWN`을 돌려준다(다음 알람에 다시 한다). 응답을 기다리는 사이 로그아웃했거나 다시 로그인했으면 그 응답은 버리고, 응답에 든 새 갱신 토큰은 서버에서 한 번 폐기한다. `expired`로 바꾸는 곳은 이 한 군데뿐이다.

- Cognito 콜백 규칙은 "절대 URI, 미리 등록, fragment 없음, localhost 외에는 HTTPS"이고 `chromiumapp.org` 주소는 이 규칙에 맞는다 [확인: …/developerguide/user-pool-settings-client-apps.html]. 실제로 받아들이는지, 두 번째 PC에서 확장 ID가 같은지는 [미확인](2.7).
- **대안(기획서 §4)**: 받아들여지지 않으면 서버 설정만 바꾼다. Cognito 콜백을 `APP_ORIGIN/api/auth/extension/callback`으로 등록한다. start가 `state`와 검사를 지난 `redirect_uri`를 쿠키 `mbx_ext`(`mbx_oauth`와 같은 속성)에 넣고, callback은 쿼리의 `state`가 쿠키의 것과 같고 쿠키의 `redirect_uri`가 `EXT_REDIRECT_URIS`에 있을 때만 `code`(또는 Cognito의 `error`)와 `state`를 붙여 **그 주소로만** 302 한다(쿼리로 받은 주소로는 보내지 않는다. 어긋나면 400). 어느 쪽이든 쿠키를 지운다. `code_verifier`는 익스텐션만 가지고 있으므로 중간에서 `code`를 봐도 쓸 수 없다. 익스텐션 코드는 그대로다(`EXT_AUTH_RELAY=1`).
- **한계**: 로그인 창을 부른 뒤에는 시간 제한을 두지 않는다(6분 넘게 머문 로그인도 되어야 한다). 그래서 서버는 답하는데 창의 첫 화면이 멈추면(예: Cognito가 답하지 않음) 로그인이 여전히 풀리지 않는다. Chrome은 첫 화면을 받기 전에는 창을 보이지 않아 사용자가 닫을 창도 없다.
- `launchWebAuthFlow`를 MV3 service worker에서 부를 수 있는지는 Chrome 문서에 적혀 있지 않지만, Chrome for Testing 159와 로컬 서버에서는 된다(2026-12-17에 로그인 한 바퀴를 확인). 사용자가 쓰는 Chrome과 실제 Cognito에서는 [미확인](2.7). 안 되면 2단계 계획의 D2대로 설정 화면(options)이 로그인 창만 열고, verifier와 토큰은 service worker에만 둔다.

### 4-3. 닫힌 실패와 로컬 신원

- **우회 코드는 없다.** 로컬과 시험도 같은 `verifyIdToken`을 지난다. 다른 것은 발급자뿐이다: 로컬은 `pnpm dev:keys`가 만든 키로 서명한 토큰(`iss = http://localhost:3000/dev-issuer`), 운영은 Cognito.
- **운영의 판정**(`lib/config.ts`의 `isProduction`): 운영 빌드이거나 `NODE_ENV === 'production'`이면 운영이다. 운영 빌드인지는 `next build`가 글자로 굳히는 상수 `PRODUCTION_BUILD`로 알므로, 운영 빌드는 실행할 때의 `NODE_ENV`와 상관없이 로컬 인증이 닫힌다.
- `lib/config.ts`의 `loadAuthConfig()`: 운영이면 발급자와 JWKS 주소를 `COGNITO_REGION`·`COGNITO_USER_POOL_ID`로만 만든다. `AUTH_MODE`가 `cognito`가 아니거나 값이 하나라도 비면 던진다(모든 요청이 500, 열리지 않는다). `AUTH_ISSUER`, `AUTH_JWKS_FILE`, `DEV_JWT_PRIVATE_KEY_FILE`은 운영에서 읽지 않는다.
- 로컬 토큰을 만드는 코드는 `lib/auth/dev-token.ts` 하나이고, 부를 때마다 "운영이 아니고 `AUTH_MODE === 'local'`"인지 먼저 본다. 쓰는 경로는 다섯이다. 로컬에만 있는 둘(`POST /api/dev/login`, `POST /api/auth/extension/start`)은 로컬이 아니면 404다. 로컬과 운영이 함께 쓰는 셋(`/api/auth/refresh`, `/api/auth/extension/token`, `…/refresh`)은 로컬에서만 로컬 토큰을 내고, 운영에서 `AUTH_MODE=local`이면 설정이 던져 404가 아니라 **500**이다. 설령 로컬 토큰이 나가도 운영 검증기는 그 발급자를 거절한다.
- `pnpm check:prod`(`scripts/check-prod.mjs`. `pnpm build`와 `pnpm dev:keys` 뒤에 돌린다): A. 빌드 결과물에 `dev-issuer`와 개인 키 머리글이 없다. B. 운영에서 `AUTH_MODE=local`이거나 값이 비면 설정을 읽다가 던진다. C. 운영 빌드를 띄워 두드린다 — C0 대조(검사에 쓰는 로컬 토큰이 소스의 검증기에서는 통한다), C1 `AUTH_MODE=local`이면 닫힌다, C2 `AUTH_MODE=cognito`면 로컬 토큰이 401이다, C3 `NODE_ENV`를 `development`·`staging`·`test`로 띄워도 로컬 인증이 열리지 않는다.
- 핸들러 시험은 `Identity`를 직접 넣어 부른다. `route()` 시험은 로컬 키로 서명한 토큰을 쓴다.
- 로그(`lib/log.ts`)는 허용한 키만, 값의 모양까지 맞을 때만 적는다: `route, method, status, ms, userId, code, count`(`ms`와 `count`는 정수, `code`는 대문자로 시작하는 낱말. 소수나 다른 모양은 조용히 빠진다). 요청 본문, 이름, 전화번호, 폼 글, 토큰은 키가 없어 적을 수 없다. `console.log`를 `server/`, `app/api/`에서 쓰지 않는다(lint 규칙).
  - `route`는 `new URL(req.url).pathname`이다. `req.url`, 쿼리 문자열, 본문에서 나온 값을 넣지 않는다. 그래서 이름·전화번호·폼 글은 경로와 쿼리에 싣지 않는다(5장 공통).
  - 던져진 오류의 글(`message`·`detail`·stack)은 응답과 운영 로그 어디에도 넣지 않는다(Postgres의 제약 위반 글에는 이름·전화번호가 든 행이 통째로 들어간다). 운영이 아닐 때 `log.debugError(err)`가 개발자 콘솔에 stack을 내는 것만 예외다. 화면 쪽에서 던질 때도 같다: Next가 오류의 글을 서버 로그에 찍으므로 글이 정해진 새 오류로 바꿔 던진다(`app/(app)/layout.tsx`가 그렇게 한다).
- 운영 비밀값(`ANTHROPIC_API_KEY`, `JOB_SECRET`, DB 접속 정보)은 SSR compute role로 SSM Parameter Store에서 읽는다 [미확인](1.15). 로컬은 `.env.local`.

## 5. API 계약

공통
- JSON, camelCase. 시각은 ISO 8601 UTC(`2026-12-16T05:00:00.000Z`), 날짜는 KST `YYYY-MM-DD`, 달은 `YYYY-MM`, 금액은 정수(원).
- 이름·전화번호·폼 글은 본문으로만 보낸다. 경로와 쿼리에는 날짜·채널·탭 같은 조건과 id만 싣는다(주소는 호스팅의 접근 기록과 브라우저 방문 기록에 남는다). 웹 화면의 주소(`/reservations?…`)도 같다: 검색어는 화면 상태에만 두고 주소에 싣지 않는다.
- `route()`를 지나지 않는 경로는 다음뿐이다: `publicRoute`로 감싼 `/api/auth/**`, `/api/dev/login`, `/api/jobs/auto-visit`(비밀값을 스스로 확인), 그리고 감싸지 않은 `/api/health`(`{ ok: true }`, 데이터 없음). 그 밖의 `app/api/**/route.ts`는 모두 `route()`를 쓴다(`server/boundaries.test.ts`가 확인, 4-1).
- **`route(minRole, schema, handler)`의 입력**(`server/http.ts`): 신원 → Origin(쿠키이고 GET이 아닐 때) → 권한 → 입력 → 핸들러 순서다. GET·HEAD·DELETE는 쿼리를, 그 밖은 JSON 객체 본문을 읽고, 거기에 경로의 값(`:id`)을 덮어 합쳐 `schema`로 검사한다. 쿼리와 경로의 값은 모두 글자이므로 숫자는 스키마가 바꾼다(`z.coerce`). `schema`가 `null`이면 아무것도 읽지 않는다. multipart는 읽지 못하고 400이 된다(5.4가 넓힌다).
- **성공**: 핸들러가 객체를 돌려주면 200이다. 201은 `created(body)`, 204는 `noContent()`를 돌려준다(`server/reply.ts`. 아무것도 돌려주지 않는 핸들러는 typecheck에서 걸린다). 모든 응답에 `Cache-Control: no-store`가 붙는다.
- 오류: `{ "error": { "code": string, "message": string(한국어), "fields"?: { [name]: string } } }`. 핸들러는 `appError(code, message?, fields?)`를, 429는 `rateLimited(초)`를 던진다(`server/errors.ts`. `Retry-After`를 함께 낸다). `fields`의 키는 항목 경로를 점으로 이은 것(`items.0.name`), 모르는 키는 `_`다.
- `fields`의 글은 zod의 한국어 기본 글이다(`server/http.ts`의 `z.config(z.locales.ko())`). 화면에 그대로 보일 글은 스키마에 직접 적는다(적은 글이 앞선다). 422 다섯 code의 기본 `message`는 모두 "요청을 처리할 수 없습니다."이므로 그 글도 던지는 쪽이나 화면이 정한다.
- **핸들러는 일을 한 뒤에 401을 던지지 않는다.** 웹과 익스텐션 모두 401을 받으면 갱신하고 같은 요청을 한 번 더 보내므로, 그렇게 하면 `POST`가 두 번 처리된다. `route()` 안에서 `UNAUTHENTICATED`·`TOKEN_EXPIRED`·`REFRESH_INVALID`를 던지는 곳은 신원 확인뿐이다.

| HTTP | code | 뜻 |
| --- | --- | --- |
| 400 | `VALIDATION` | 본문·쿼리 형식 오류(`fields`에 항목별 이유) |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `REFRESH_INVALID` | |
| 403 | `FORBIDDEN` | 도메인 밖, 권한 부족, Origin 불일치 |
| 404 | `NOT_FOUND` | |
| 409 | `DUPLICATE` | 가격표의 같은 이름·적용 월 |
| 422 | `CONFIRM_NEEDS_DATETIME`, `CONFIRM_NEEDS_NEW_DATETIME`, `VISIT_NEEDS_DATE`, `ITEMS_LOCKED_CANCELLED`, `CHANNEL_REQUIRED` | 규칙 위반 |
| 429 | `RATE_LIMITED` | `Retry-After` 초 |
| 503 | `AI_UNAVAILABLE` | AI 호출 실패, AI 설정이 없거나 틀림(까닭은 로그의 code로만) |
| 500 | `INTERNAL` | 예상 못 한 오류, 설정 오류(AI 설정은 503), 서명 키(JWKS)를 받지 못함(4-1) |

권한: **C** = 상담사 이상(로그인한 직원 전부), **A** = 관리자.

### 5-1. 인증

| 경로 | 요청 → 응답 |
| --- | --- |
| `GET /api/auth/login?next=` | 302 → Cognito(`mbx_oauth` 쿠키를 단다). 로컬은 302 `/login?next=` |
| `GET /api/auth/callback?code&state` | 쿠키 설정 후 302 `next`. 실패하면 302 `/login?error=<이유>`: `state`(쿠키가 없거나 어긋남), `denied`(Cognito가 `error`를 돌려줌), `forbidden`(회사 밖), `failed`(그 밖). 로컬은 404. `next`와 `state`의 규칙은 4-1 |
| `POST /api/dev/login` | **로컬에서만**(아니면 404). `{ email, name?, role? = 'counselor', emailVerified? = true }` → 204와 세션 쿠키. 로그인 화면의 로컬 칸과 손 시험이 쓴다 |
| `POST /api/auth/refresh` | 쿠키 → 204(새 쿠키) 또는 401 `REFRESH_INVALID`(세션 쿠키를 지운다) |
| `POST /api/auth/logout` | 204(쿠키 삭제, 갱신 토큰 폐기 시도) |
| `GET /api/auth/extension/start?redirect_uri&code_challenge&state` | 302 → Cognito. `redirect_uri`가 허용 목록의 것과 글자까지 같지 않거나, `code_challenge`가 43자가 아니거나, `state`가 `[A-Za-z0-9_-]{16,128}`이 아니면 400. 로컬은 로그인 폼 HTML 200 |
| `POST /api/auth/extension/start` | **로컬에서만**(아니면 404). 위 폼(`redirect_uri, code_challenge, state, email, role`) → 303 `redirect_uri?code&state` |
| `GET /api/auth/extension/callback?code&state` | `EXT_AUTH_RELAY`가 꺼져 있으면 404. 켜져 있으면 4-2의 대안 규칙대로 302 또는 400 |
| `POST /api/auth/extension/token` | `{ code, codeVerifier, redirectUri }`(모르는 키는 400) → `{ idToken, refreshToken, expiresIn }`. 회사 밖이면 토큰을 주지 않고 403 |
| `POST /api/auth/extension/refresh` | `{ refreshToken }` → `{ idToken, expiresIn, refreshToken? }`(회전이 켜져 있을 때만 새 갱신 토큰) |
| `POST /api/auth/extension/logout` | `{ refreshToken }` → 204 |
| `GET /api/me` (C) | → `{ user: { id, email, name, role }, serverTime }` |

refresh·logout·dev login은 쿠키를 다루므로 `Origin === APP_ORIGIN`이어야 하고(아니면 403), `…/extension/*`의 JSON 세 경로는 쿠키를 쓰지 않으므로 Origin을 보지 않는다.

### 5-2. 인입 (C, 익스텐션)

`POST /api/inbound/batch`

```jsonc
// 요청: items 1~100개
{ "items": [
  { "id": "uuid", "kind": "named",   "assetId": "123", "channel": "instagram_direct", "name": "Emily Carter", "detectedAt": "…Z" },
  { "id": "uuid", "kind": "unnamed", "assetId": "123", "channel": "wec", "count": 2, "detectedAt": "…Z" } ] }
// 응답 200. results 는 items 와 길이·순서가 같다(i번째 결과가 i번째 항목의 것). id 는 받은 값 그대로이고 글자가 아니면 null
{ "serverTime": "…Z",
  "results": [ { "id": "uuid", "status": "accepted" }, { "id": "uuid", "status": "duplicate" },
               { "id": "uuid", "status": "rejected", "reason": "TOO_OLD" },      // reason: TOO_OLD | INVALID
               { "id": "uuid", "status": "retry" } ] }
```

- **요청 수준에서는 겉모양만 본다**: 본문이 JSON 객체이고 `items`가 1~100개짜리 배열인지. 아니면 400 `VALIDATION`. `route()`에 주는 스키마는 이 겉모양뿐이고, 항목은 핸들러가 하나씩 검사한다. 항목 안의 모든 형식 오류(모르는 키, uuid가 아닌 `id`, 틀린 `kind`·`channel`, trim 한 이름이 비었거나 200자 초과, 범위 밖 `count`, 읽을 수 없는 `detectedAt`)는 **그 항목만** `rejected`/`INVALID`다. 미리보기 문구는 받지 않는다(모르는 키이므로 그 항목이 `INVALID`).
- **항목마다 따로 저장한다**(항목 하나에 문 하나. 묶음 전체를 감싸는 트랜잭션은 없다). 결과는 넷 중 하나이고, 익스텐션이 대기열에서 지우는 것은 앞의 셋뿐이다.

| status | 서버가 돌려주는 때 | 익스텐션 |
| --- | --- | --- |
| `accepted` | 저장했다 | 지운다 |
| `duplicate` | 이미 있다(named: 같은 열쇠의 행, `first_detected_at`은 더 이른 값으로 고친다. unnamed: 같은 `client_id`) | 지운다 |
| `rejected` | 다시 보내도 결과가 같다. `INVALID` = 형식 오류, 또는 저장하다 값 때문에 난 DB 오류(SQLSTATE 22 계열). `TOO_OLD` = 아래 | 지우고 `inboundState.rejected`를 올린다 |
| `retry` | 그 항목을 저장하다 난 그 밖의 모든 오류(DB 접속·시간 초과·알 수 없는 예외). 다른 항목은 계속 처리한다. 다만 DB에 접속하지 못한 것이면 남은 항목은 시도하지 않고 모두 `retry`로 답한다 | 그대로 둔다 |

- 접속하지 못한 것을 따로 다루는 까닭: 접속 시도 하나가 5초까지 걸려(3장) 항목마다 시도하면 익스텐션의 10초를 넘고, 그러면 이미 저장한 항목의 결과도 전하지 못한다. 접속 실패로 보는 오류: SQLSTATE가 없는 것(접속 거절·시간 초과·끊긴 연결), 08 계열, 28 계열(로그인 거절)과 3D000(DB 없음), 57014(질의 시간 초과), 57P 계열(서버가 내려가거나 뜨는 중), 53300(접속이 가득 참). `TypeError` 같은 JS 언어 오류는 SQLSTATE가 없어도 접속 실패가 아니라 코드의 버그이므로 그 항목만 `retry`다: 접속 실패로 보면 한 항목이 뒤의 모든 항목을 72시간 막는다. 23 계열(빈 값·제약·외래 열쇠)은 값 탓으로 보지 않고 그 항목만 `retry`다: 표의 제약은 스키마가 먼저 보므로 여기까지 왔으면 서버나 migration의 잘못이고, `INVALID`로 답하면 모든 브라우저가 대기열을 지운다.
- **시각 규칙**(`domain/inbound.ts`의 `resolveDetectedAt`): `effective = min(detectedAt, 서버 시각)`. 미래의 값은 거절하지 않고 서버 시각으로 당긴다(PC 시계가 빠른 경우). `서버 시각 − detectedAt > 80시간`이면 `rejected`/`TOO_OLD`. `kst_date`, `first_detected_at`, `detected_at`은 모두 `effective`에서 나온다.
- named: `name`을 trim 하고 `kst_date = kstDateOf(effective)`로 upsert. unnamed: `client_id = id`.
- `serverTime`은 날짜 계산에 쓰지 않는다. 익스텐션이 `inboundState.clockSkewMs = serverTime − Date.now()`로 적어 두고, 5분 이상 어긋나면 설정 화면에 "PC 시계가 서버와 N분 다릅니다"를 보이는 데와, 7-6의 `seen`에 적을지 정하는 데만 쓴다.

`POST /api/inbound/heartbeat`: `{ "assetId": "123", "channelsOpen": ["instagram_direct","wec"] }` → `{ "ok": true, "serverTime": "…Z" }`(`serverTime`은 위와 같은 용도). 멱등 열쇠 없음(보관·재전송하지 않는다).

`GET /api/analytics/inbound-daily?from&to&channel=all|instagram_direct|wec` → `{ "days": [ { "date", "instagram", "whatsapp", "unnamedInstagram", "unnamedWhatsapp", "detectedMinutes" } ] }`. 3단계 확인 화면과 7단계가 함께 쓴다.

### 5-3. 예약

```ts
type Item = { name: string; unitPrice: number; qty: number; eventMonth: string | null; custom: boolean; priceItemId: string | null };
type Preferred = { date: string | null; at: string | null; raw: string };   // 길이 3 고정. date 는 KST 날짜, at 은 시각까지 읽혔을 때만(3장 "희망 일시")
type ReservationFields = {                                       // AI 가 채우고 상담사가 고치는 것
  name: string; nationality: string; birthDate: string | null; phone: string;
  gender: 'female' | 'male' | 'unknown'; consultRequired: 'yes' | 'no' | 'unknown'; interpreterRequired: 'yes' | 'no' | 'unknown';
  concerns: string; preferred: [Preferred, Preferred, Preferred];
  referral: { category: 'instagram' | 'google' | 'friend' | 'tiktok' | 'youtube' | 'other' | 'unknown'; raw: string } };
type Reservation = ReservationFields & {
  id: string; source: 'inbox_bubble' | 'inbox_paste' | 'web'; channel: 'instagram_direct' | 'wec';
  assetId: string | null; threadId: string | null; threadCustomerName: string | null;
  status: 'reviewing' | 'confirmed' | 'visited' | 'cancelled';
  confirmedAt: string | null; visitDate: string | null;
  cancelReason: 'no_show' | 'customer_request' | 'schedule_unavailable' | 'other' | null;
  memo: string; items: Item[]; amount: number | null; rawText: string;
  autoVisited: boolean; everConfirmed: boolean; everVisited: boolean;
  registeredAt: string; registeredDate: string; bookingDate: string | null;   // bookingDate 는 계산값(6장)
  createdBy: { id: string; name: string | null }; updatedAt: string };
type Origin = 'web' | 'inbox';                                   // 본문으로 받지 않는다. 서버가 identity.via 로 정한다: 'bearer' → 'inbox', 'cookie' → 'web'
type ReservationAdminSummary = {                                 // 기간·기준·채널만 반영(검색·탭 무시)
  maxBookingDate: string | null;                                 // 조건과 상관없이 모든 예약 중 가장 늦은 예약일(직접 지정의 끝 날짜용)
  revenue: { total: number; visited: number; confirmed: number };             // 확정 + 방문완료
  paidCount: number; avgTicket: number | null;                                // 금액 있는 확정·방문완료, 매출 ÷ 그 수
  noAmountCount: number; reviewing: { count: number; amount: number };
  reviewingOutsideRange: number; noBookingDateCount: number; lateCount: number;
  statusBar: { visited: number; confirmed: number; reviewing: number; cancelled: number; noShow: number; total: number };
  noShowRate: number | null; cancelRate: number | null };
```

| 경로 | 권한 | 요청 → 응답 · 규칙 |
| --- | --- | --- |
| `POST /api/reservations/parse` | C | `{ text(1~20000자), source }` → `{ fields: ReservationFields, flags: { [field]: string }, formLike: boolean, freeText: boolean, itemsDraft: Item[] }`. `flags`의 키는 `name, nationality, birthDate, phone, gender, consultRequired, interpreterRequired, concerns, preferred1~3, referral`. `itemsDraft`는 5단계 전에는 `[]`. 두 사람 이상의 예약이 든 글은 첫 사람만 읽고 `flags.name`에 알린다. 제한: 사용자당 60초에 20회, 24시간에 300회(`ai_parse_calls`로 센다. 그 사람의 `users` 행을 잠그고 AI를 부르기 **전에** 한 줄을 적으며, 실패한 호출도 센다) → 429. 글은 저장도 기록도 하지 않는다. 시간: 서버의 AI 호출은 대체 모델까지 합쳐 20초(`AI_TOTAL_TIMEOUT_MS = 20000`) 안에 끝내고 넘으면 503 `AI_UNAVAILABLE`. 익스텐션은 이 경로만 25초를 기다린다(7-2). 서버 값이 항상 더 짧아야 한다 |
| `GET /api/reservations/by-thread?assetId&threadId` | C | → `{ reservations: Reservation[] }`(등록 최신순). 조회는 `repos/reservations.ts`의 `findByThread(assetId, threadId)` **한 함수**만 한다(0단계 결과로 바뀔 수 있음. 이름·전화번호로 찾게 되면 그 경로는 POST 본문으로 받는다) |
| `POST /api/reservations` | C | `ReservationFields & { id, source, channel, assetId?, threadId?, threadCustomerName?, rawText, items, confirmedAt?, memo? }` → 201 `{ reservation }`. `id`는 클라이언트가 만든 uuid이고, 같은 `id`의 예약이 이미 있으면 새로 만들지 않고 처음 저장된 그 예약을 200으로 돌려준다(시간 초과 뒤 [저장]을 다시 눌러도 한 건. 이번에 보낸 값은 쓰지 않으므로 화면은 200과 201을 갈라 알린다, 7-4). 항상 `reviewing`. `source !== 'web'`이면 `assetId`·`threadId` 필수, `web`이면 둘 다 없어야 한다. 등록 경로와 로그인한 길이 다르거나(`web`인데 bearer, `inbox_*`인데 쿠키) 생년월일이 오늘보다 뒤면 400(생년월일은 `PATCH`도). 채널이 없으면 422 `CHANNEL_REQUIRED`. `confirmedAt`을 주면 `visitDate`도 채운다 |
| `POST /api/reservations/list` | C | 본문 `{ from, to, basis: 'booking' \| 'registered', channel: 'all' \| …, tab: 'all' \| 'reviewing' \| 'confirmed' \| 'visited' \| 'cancelled' \| 'no_amount' \| 'late', q?, page?, focusId? }` → `{ rows: Reservation[], total, page, pageSize: 20, tabCounts: { [tab]: number }, focus: { found: boolean, registeredDate: string \| null } \| null }`. 검색어 `q`(이름·전화번호)가 있어 GET이 아니다. `q`가 있으면 기간·기준을 무시한다. `late`는 기간을 무시한다(기획서 §7-3). **순서**: 기준 날짜(`basis`가 `booking`이면 `bookingDate`, 아니면 `registeredDate`) 내림차순, 날짜가 없는 것은 맨 뒤, 같으면 `registeredAt` 내림차순, 그래도 같으면 `id` 내림차순. `late` 탭은 `registeredAt` 오름차순, 같으면 `id` 오름차순. **`focusId`**: 그 예약이 지금 조건의 결과에 있으면 그 예약이 든 쪽을 돌려주고 `focus.found = true`. 없으면 1쪽과 `focus = { found: false, registeredDate: 그 예약의 등록일(예약 자체가 없으면 null) }`을 돌려주고, 화면이 기준을 등록일로, 기간을 그 등록일~오늘로 바꿔 다시 부른다. `focusId`를 안 주면 `focus`는 null |
| `GET /api/reservations/summary?from&to&basis&channel` | C | → `ReservationAdminSummary`(6장) |
| `GET /api/reservations/:id` | C | → `{ reservation, audit: { at, actorName, actorKind, origin, action, changes }[] }`. `audit`은 쓴 순서(`id`)대로, 오래된 것부터 |
| `PATCH /api/reservations/:id` | C | `Partial<ReservationFields & { channel, confirmedAt, visitDate, cancelReason, memo }>` → `{ reservation }`. `status`는 받지 않는다. `confirmedAt` 변경은 `confirmed_at_changed`로 기록한다. **상태별 규칙**(DB의 check에 걸려 500이 나지 않게 핸들러가 먼저 막는다): `confirmed`에서 `confirmedAt: null` → 422 `CONFIRM_NEEDS_DATETIME`. `visited`에서 `visitDate: null`이거나 바꾼 `visitDate`가 오늘보다 뒤 → 422 `VISIT_NEEDS_DATE`(글로 가른다). `cancelled`가 아닌데 null이 아닌 `cancelReason` → 400 `VALIDATION`. `reviewing`·`confirmed`에서는 본문의 `visitDate`를 무시하고 `visitDate = confirmedAt ? kstDateOf(confirmedAt) : null`로 맞춘다. `visited`·`cancelled`에서는 `confirmedAt`을 바꿔도 `visitDate`가 따라가지 않고, 본문의 `visitDate`를 그대로 쓴다. 바꾼 뒤 `shouldAutoVisit`가 참이면(확정 예약의 일시를 지난 날짜로 고침) 같은 요청에서 방문완료(자동)가 된다. 고치는 세 경로(`PATCH`, `status`, `items`) 모두 행을 잠그고 읽은 뒤 규칙을 계산하고, 바뀐 것이 없으면 행도 기록도 쓰지 않는다 |
| `POST /api/reservations/:id/status` | C | `{ to, confirmedAt?, visitDate?, cancelReason? }` → `{ reservation }`. 그 상태에 쓰지 않는 열쇠는 400(`confirmedAt`은 `confirmed`, `visitDate`는 `visited`, `cancelReason`은 `cancelled`에서만). `visitDate`가 오늘보다 뒤면 422 `VISIT_NEEDS_DATE`. 규칙은 6장 `applyStatusChange` |
| `PUT /api/reservations/:id/items` | C | `{ items: Item[] }` → `{ reservation }`. 서버가 `amount`를 다시 계산한다. 취소 상태면 422 `ITEMS_LOCKED_CANCELLED` |
| `DELETE /api/reservations/:id` | A | → 204. 상담사는 403. 삭제 기록은 3장 |
| `POST /api/jobs/auto-visit` | 헤더 `x-job-secret` | → `{ changed: number }`. `JOB_SECRET`이 비었거나(운영에서는 32자보다 짧아도) 다르면 401(해시로 길이를 맞춰 `crypto.timingSafeEqual`로 비교). 50건씩 잠그고 바꾸고 저장하며 다 할 때까지 되풀이한다. 사람이 고치는 중인 행은 건너뛰지 않고 기다렸다가 고친 값으로 다시 판단한다. 가운데서 실패하면 앞 묶음은 남고 다시 부르면 나머지를 한다. 여러 번, 동시에 불러도 같다. 자동으로 바뀐 예약의 `updated_by`와 기록의 `actor_id`는 null이다 |

### 5-4. 가격표와 분석

```ts
type PriceItem = { id: string; name: string; price: number; keywords: string[]; eventMonth: string | null; updatedAt: string };
type PriceRow = Omit<PriceItem, 'id' | 'updatedAt'>;
```

| 경로 | 권한 | 요청 → 응답 |
| --- | --- | --- |
| `GET /api/price-items` | C | → `{ items: PriceItem[] }` |
| `POST /api/price-items` | A | `PriceRow` → 201 `{ item }` / 409 `DUPLICATE` |
| `PATCH /api/price-items/:id`, `DELETE …/:id` | A | `Partial<PriceRow>` → `{ item }` / 204 |
| `POST /api/price-items/bulk` | A | `{ rows: PriceRow[] }`(1~500) → `{ inserted: number, skipped: { index, reason: 'DUPLICATE' }[], invalid: { index, reason }[] }` |
| `POST /api/price-items/parse-file` | A | multipart `file`(xlsx·csv, 1MB 이하) → `{ rows: PriceRow[], invalid: { line, reason }[] }`. 저장하지 않는다 |
| `POST /api/price-items/match` | C | `{ concerns, bookingMonth }` → `{ items: Item[] }` |
| `GET /api/analytics` | C | 쿼리 `preset=last7\|last30\|thisMonth\|last60\|week\|custom, from, to, unit=day\|week, basis=registered\|visit, channel, funnelMode=current\|reached` → `{ range, previousRange, cards, deltas, notices, series, heatmap, funnel, breakdowns: { nationality, procedure, channel, demographic }, table }`. 각 키의 모양은 7단계 계획이 `domain/metrics.ts`의 타입으로 정한다 |

## 6. 도메인 모듈 (`dashboard/domain/`, 본문 없이 시그니처만)

**계산 규칙을 맡는 층.** 규칙 하나는 한 곳에만 쓴다. 카드와 그래프·표가 같은 입력과 같은 판정 함수에서 나오므로 합계가 어긋날 수 없다. `repos/`의 SQL에는 아래 표에 적힌 것 말고는 조건·묶기를 넣지 않는다.

| 숫자 묶음 | SQL(`db/repos/`)이 하는 것 | 순수 함수(`domain/`)가 하는 것 |
| --- | --- | --- |
| 예약 관리: 목록·탭 건수·쪽·`focus`·요약(5-3의 `list`, `summary`) | `reservations.ts`의 `adminRows()`: 조건 없이 **모든 예약**의 좁은 행 `AdminRow`(원문·고민 글·메모 제외). 그 쪽에 든 id만 `findByIds(ids)`로 다시 읽는다 | 기간·기준·채널·탭·검색 거르기, 순서, 쪽, 요약 전부. `reservation-admin.ts`와 `booking.ts`만 규칙을 안다 |
| 분석의 예약·매출: 숫자 카드, 날짜별 매출과 방문, 단계별 인원, 나눠 보기, 아래쪽 표, 알림 줄 | `analytics.ts`의 `analyticsRows(from, to)`: `registered_date` 또는 `visit_date`가 [앞 기간 시작, 기간 끝]에 드는 예약의 좁은 행 `AnalyticsRow`. 상태·금액·채널 조건 없음 | 기준일, 상태·금액·채널 조건, 날짜·주 묶기, 합계 전부(`metrics.ts`, `breakdowns.ts`). 기준일은 `basisDateOf(r, basis)`, 금액 조건은 `hasPaidAmount(r)`(1원 이상) 한 함수씩이고 카드·그래프·표가 같이 쓴다 |
| 인입: 인입 카드, 날짜별 인입, 요일×시간 표, 아래쪽 표, `inbound-daily` | `inbound.ts`의 `namedCells(from, to)`: `(kst_date, KST 시, channel)`별 건수(`group by`, 시는 `first_detected_at`에서. `extract`는 `::int`로 바꾼다, 3장). `unnamedDays(from, to)`: `(kst_date, channel)`별 `sum(count)`. 그 밖의 조건 없음 | 채널 고르기, 날짜·주·요일 묶기, 합계(`inbound.ts`의 `inboundDays`, `metrics.ts`). 인입 카드와 요일×시간 표의 합계는 같은 `namedCells` 결과의 합이다 |
| 감지 시간 | `inbound.ts`의 `beats(window)`: `detection.ts`의 `beatWindow(range)`가 정한 시각 범위의 `received_at` 그대로 | `detection.ts` |

- 행 타입은 `domain/`에 적고(`domain/`은 `db/`를 import하지 못한다) `repos/`가 그 타입으로 돌려준다. `InboundCell`·`UnnamedDay`는 `inbound.ts`(3.1), `AdminRow`는 `reservation-admin.ts`(6.2), `AnalyticsRow`는 `metrics.ts`(7.1)에 둔다. 열은 여기 적힌 것이 전부다(이름은 camelCase, 뜻은 3장의 같은 열).
  - `AdminRow = { id, channel, status, name, phoneDigits, registeredAt, registeredDate, confirmedAt, visitDate, preferred1Date, amount, cancelReason }`
  - `AnalyticsRow = { id, channel, status, registeredDate, visitDate, amount, items, nationality, gender, birthDate, interpreterRequired, cancelReason, everConfirmed, everVisited }`
- DB 시험 하나가 `namedCells`의 시가 `kstHourOf(first_detected_at)`과 같은지 확인한다(3장의 `kst_date` 시험과 같은 방식).
- 예약 관리는 요청마다 모든 예약의 좁은 행을 읽는다. 예약이 5만 건을 넘으면 다시 정한다(9장 Q20).

| 파일 | 시그니처 | 규칙(기획서) |
| --- | --- | --- |
| `kst.ts` | `kstDateOf(i: Date): string` · `kstStartOf(date: string): Date` · `kstWallToInstant(wall: string): Date`(`YYYY-MM-DDTHH:mm`) · `addDays(date, n): string` · `kstHourOf(i): number` · `kstWeekdayOf(date): 0..6`(월=0) · `ageOn(birth, today): number` | 날짜는 모두 KST(§8-2). 23:59와 00:01 경계(§13) |
| `period.ts` | `resolvePeriod(preset, today, opts): { from, to }` · `monthWeekOf(date): { year, month, week, start, end }` · `monthWeeksAround(today, n): MonthWeek[]` · `previousPeriod(preset, range): { from, to }` · `bucketsOf(range, unit): { key, from, to, partial }[]` | 주는 월~일, 목요일이 든 달의 주(§8-1). 예: 2026-11-30~12-06 = 12월 1주, 2026-12-28~2027-01-03 = 12월 5주. 앞 기간: 주차는 7일 전, 이번 달은 지난달 같은 날짜, 그 밖은 바로 앞 같은 길이 |
| `inbound.ts` | `normalizeName(s): string` · `resolveDetectedAt(detectedAt: Date, now: Date): { at: Date } \| { reject: 'TOO_OLD' }` · `namedKey(item): { kstDate, assetId, channel, name }` · `inboundDays(cells: InboundCell[], unnamed: UnnamedDay[], minutesByDay, range): InboundDay[]` | 하루·계정·채널·이름으로 1건(§5-1). 이름은 trim만. 시각은 5-2의 시각 규칙. `InboundCell = { date, hour, channel, count }`, `UnnamedDay = { date, channel, count }` |
| `detection.ts` | `coveredMinutesByDay(beats: Date[], range, gapMin = 15): Map<string, number>` · `lowDetectionDays(map, thresholdMin = 240): string[]` | 신호가 15분 넘게 비면 중단, 4시간 미만인 날 표시(§5-4). 채널별 감지 시간은 이번에 내지 않는다(`ig_open`·`wa_open`은 저장만 한다) |
| `amount.ts` | `amountOf(items): number \| null` · `addItem(items, item): Item[]`(같은 시술이면 수량 +1. 쓰는 화면이 생기는 5단계가 더한다) | §7-2, §7-4. 줄의 검사(수량 1 이상의 정수, 음수 단가 허용)는 `schemas/reservation.ts`의 `itemSchema`가 한다 |
| `reservation-status.ts` | `applyStatusChange(r, req: { to, confirmedAt?, visitDate?, cancelReason?, origin }, today): { patch, audit: AuditEntry[] } \| { error }` · `shouldAutoVisit(r, today): boolean` · `autoVisitPatch(r): { patch, audit: AuditEntry[] }` · `withAutoVisit(after, audit, today)`(바꾼 뒤 지난 날의 확정이면 방문완료를 이어 붙인다) · `dateOfInstant(iso \| null): string \| null` | 아래. `origin`은 핸들러가 `identity.via`로 정해 넘긴다(5-3) |
| `reservation-patch.ts` | `applyPatch(r, input, origin, today): { patch, audit: AuditEntry[] } \| { error }` | 5-3의 `PATCH` 상태별 규칙. 바뀐 항목만 남긴다 |
| `booking.ts` | `bookingDateOf(r): string \| null` · `isLate(r, today): boolean` · `hasNoAmount(r): boolean` | `bookingDateOf`는 4.1, 나머지 둘은 6.2가 만든다. 예약일: 방문완료는 방문일, 확정 일시가 있으면 그 날짜, 없으면 희망 1순위의 `date`, 둘 다 없으면 null. 응대 지연: 검토중이고 등록 3일 이상이거나 희망 1순위의 `date`가 오늘보다 앞(§7-3). 시각 없이 날짜만 읽힌 희망 일시도 여기에 든다. 6단계 계획에서 웹 목업의 같은 함수와 대조한다 |
| `reservation-admin.ts` | `summarize(rows: AdminRow[], filter: { from, to, basis, channel }, today): ReservationAdminSummary` · `listPage(rows: AdminRow[], query, today, size = 20): { ids: string[], total, page, tabCounts, focus }`(`query`는 5-3 `list`의 본문) | 매출 = 확정 + 방문완료 금액 합, 객단가 = 매출 ÷ 금액 있는 확정·방문완료, 금액 미입력, 검토중 건수·금액, 기간 밖 검토중, 예약일 없는 예약, 현황 막대(방문완료·확정·검토중·취소·노쇼), 노쇼율 = 노쇼 ÷ (방문완료 + 노쇼), 취소율(§7-3, §8-2). 거르기·순서·쪽·`focus`는 5-3의 `list` 규칙 그대로이고 탭 판정은 `booking.ts`의 함수를 쓴다 |
| `price-match.ts` | `matchItems(concerns, prices: PriceItem[], bookingMonth): Item[]` · `bookingMonthOf(r, today): string`(= `(bookingDateOf(r) ?? today)`의 달) | 시술명이나 찾는 말이 글에 들어 있으면 넣는다(대소문자 무시). 같은 이름에 그 달 이벤트 행이 있으면 이벤트 가격만, 없으면 공통, 공통도 없으면 넣지 않는다. 이벤트 행의 찾는 말이 비면 공통 행의 것으로 찾는다(§7-4) |
| `price-import.ts` | `parsePriceLines(text): { rows: PriceRow[], invalid: { line, reason }[] }` · `dedupeAgainst(rows, existing): { fresh, skipped }` | 탭 또는 쉼표, 마지막 칸이 `YYYY-MM`이면 적용 월, 이름 + 적용 월이 같으면 건너뜀(§7-4) |
| `metrics.ts` | `cards(input: AnalyticsInput, filter): Cards` · `deltas(cur, prev, filter): Deltas` · `funnel(input, filter, mode): Funnel` · `basisDateOf(r, basis): string \| null` · `hasPaidAmount(r): boolean` · `ratio(n, d): number \| null`. `AnalyticsInput = { reservations: AnalyticsRow[], cells: InboundCell[], unnamed: UnnamedDay[], beats: Date[] }` | 인입, 예약 등록, 방문완료·매출·객단가(위쪽 기준), 매출 발생 = 기간에 등록되고 지금 확정·방문완료이며 금액 ≥ 1(등록일 고정), 단계별 인원과 도달 기준, 나누는 수 0이면 null(§8-1, §8-2). 실적 전기 대비는 방문일 기준에서만. 객단가의 나누는 수는 금액이 1원 이상인 방문완료 수다. 인입당 매출 = 기간에 등록된 예약 중 방문완료의 금액 합 ÷ 인입. 도달 기준에서도 매출 발생은 지금 상태로 센다. 인입 대비 매출 발생률에는 전기 대비를 붙이지 않는다 |
| `breakdowns.ts` | `byNationality` · `byProcedure` · `byChannel` · `byDemographic` | §8-1 "나눠 보기". 상위 8개국 + 그 외, 직접 항목 묶음, 만 나이 |
| `parse-post.ts` | `postProcess(raw: unknown, text, today): { fields, flags, formLike, freeText }` · `resolveBirthDate(s, today): { date, flag }` · `resolvePreferred(s, today): { date, at, flag }`(모두 `string \| null`) · `classifyReferral(s)` | AI는 글의 대목을 옮겨 적기만 하고(`raw`) 날짜와 분류는 여기서 정한다. 옮겨 적은 낱말이 `text`에 낱말째로 없으면 표시(뒤의 표시가 지우지 않는다), 두 사람 이상의 글이면(`raw.layout === 'several'`) 이름에 표시, 없는 값은 지어내지 않고 빈 값 + 표시, 생년월일이 두 가지로 읽히면 표시, 연도 없는 희망 일시는 오늘 이후 가장 가까운 날짜(내년이 되어 180일 넘게 뒤면 표시), 읽힌 항목이 2개 이하면(희망 2·3순위는 세지 않는다) `formLike = false`(§6-2). 희망 일시에서 날짜만 읽히거나 시각 곁에 모르는 말이 있으면 `date`만 채우고 `at`은 null, `flags.preferredN = '시각 확인 필요'`(3장 "희망 일시") |

`applyStatusChange` 규칙(§7-1과 확정된 결정)
- 어느 상태에서든 어느 상태로 간다. 같은 상태로는 아무것도 하지 않는다.
- `confirmed`로: 쓸 확정 일시 = `req.confirmedAt ?? r.confirmedAt`. 없으면 `CONFIRM_NEEDS_DATETIME`. `req.confirmedAt` 없이 기존 확정 일시의 날짜가 오늘보다 앞이면 `CONFIRM_NEEDS_NEW_DATETIME`. `visit_date = kstDateOf(confirmedAt)`. `req.confirmedAt`의 날짜가 오늘보다 앞이면 **같은 요청에서** `visited` + `auto_visited = true`가 되고 기록은 `confirmed`(사용자)와 `visited`(자동) 두 줄이다. 그 밖에는 `confirmed`.
- `visited`로: `visit_date`는 `req.visitDate`(오늘보다 뒤면 오류 `VISIT_IN_FUTURE`, 응답은 422 `VISIT_NEEDS_DATE`). 주지 않았으면 `kstDateOf(r.confirmedAt)`, 취소가 남겨 둔 `r.visitDate`의 차례로 **오늘이거나 지난** 첫 날짜. 둘 다 앞날이면 오늘. 아는 날짜가 하나도 없으면 `origin === 'inbox' ? today : 오류 VISIT_NEEDS_DATE`. 방문완료인데 방문일이 앞날인 예약은 생기지 않는다(기획서 §7-1과 다르다. 지휘 세션 결정, 2026-12-17).
- `reviewing`으로: `visit_date = r.confirmedAt ? kstDateOf(r.confirmedAt) : null`(3장의 "따라간다" 규칙을 되돌릴 때도 지킨다).
- `cancelled`로: `cancel_reason = req.cancelReason ?? null`. 그 밖의 상태로 가면 `cancel_reason = null`. 금액과 시술 목록은 어느 전환에서도 지우지 않는다.
- **`ever_*`와 `auto_visited`**(위의 모든 갈래와 `autoVisitPatch`에 똑같이 적용한다): 끝난 뒤 상태가 `confirmed`이거나 `visited`면 `ever_confirmed = true`. 끝난 뒤 상태가 `visited`면 `ever_visited = true`(사람이 바꾼 것, 지난 날짜로 확정해 곧바로 넘어간 것, 예약 작업 모두. 검토중에서 바로 방문완료로 가도 `ever_confirmed`가 선다). 한 번 선 `ever_*`는 내리지 않는다. `auto_visited`는 자동으로 `visited`가 된 두 갈래에서만 true이고, 그 밖의 모든 전환(사람이 `visited`로 바꾼 것, `visited`가 아닌 상태로 가는 것)에서 false다. 그래서 도달 기준의 방문완료 수는 확정 수를 넘지 않는다(기획서 §13).
- `shouldAutoVisit(r, today) = r.status === 'confirmed' && r.visitDate !== null && r.visitDate < today`. 예약 작업과 위의 즉시 전환이 이 함수 하나를 쓴다. 사람이 취소·검토중으로 바꾼 예약은 조건에 안 맞으므로 다시 바뀌지 않는다. `autoVisitPatch`의 기록은 `status_changed`, `actor_kind = 'auto'`, `origin = 'system'` 한 줄이다.

## 7. 익스텐션

### 7-1. 모듈 방식(지금과 같게)

- 번들러·package.json 없음. 모든 파일은 `(function (root) { … })(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));` 모양이다.
- `lib/*.js`는 순수 함수(DOM·chrome API 없음), `node --test`가 `require`로 읽는다. content script는 `fetch`와 `chrome.storage`를 쓰지 않는다.
- service worker 배선은 새 폴더 `extension/sw/`에 둔다. 새 `lib/*.js`와 `sw/*.js`는 `background.js` 첫 줄의 `importScripts`가 아니라 끝의 `SW_EXTRA_FILES` 목록(한 줄 배열)에 넣고, 거기서 하나씩 따로 try/catch로 읽는다(7-5 ②). 순서가 곧 읽는 순서이므로 쓰는 파일보다 앞에 둔다.
- **배선 시험의 가짜 `chrome` 환경**은 `extension/test/swenv.js` 하나다(2.2가 만들었다. 이름이 `.test.js`로 끝나지 않아 `test/*.test.js` 글롭에 잡히지 않는다). `background.test.js`를 포함한 모든 배선 시험이 여기의 `makeEnv(initial, opts)`를 `require`해서 쓰고 베끼지 않는다. 함께 내보내는 것: `EXT_ID, OPTIONS_SENDER, fakeJwt, baseSettings, heartbeat, badgeReport, becomeOwner, readySystemItem`.
  - `opts`: `routes`(주소 앞부분 → `(url, init) => { status, json, headers? }`), `overrideFiles`(파일 경로 → 대신 실행할 글자, 또는 없는 파일을 흉내 내는 `null`), `timers: true`(`setTimeout`을 모아 `runTimers`로 돌린다). 돌려주는 것에 `calls`(Slack·DeepL이 아닌 곳으로 간 요청), `titles`, `tabsCreated`, `authFlows`·`setAuthFlow`, `fireAlarm`, `setLocal`, `deny`, `settle`이 있다.
  - **가짜는 실제처럼 엄격하다**(인자를 안 줘도 그렇다): 저장소는 나중 차례에 답해 그 사이에 다른 코드가 끼어들고, `routes`에 없는 서버 주소는 `calls`에 남은 뒤 네트워크 오류가 되고, 답할 리스너가 없는 메시지는 reject 된다. 뒤 작업이 가짜를 더 넣어야 하면 실제보다 너그럽지 않게 이 파일에 더한다.

### 7-2. 새 파일

| 파일 | 하는 일 | 읽는 곳 |
| --- | --- | --- |
| `lib/serverconfig.js` | `SERVER_BASE_URL`, `serverOriginPattern(url)`, `SERVER_ORIGIN_PATTERN`, `SERVER_TIMEOUT_MS`(10000), `PARSE_TIMEOUT_MS`(25000), `LOGOUT_TIMEOUT_MS`(3000), `AUTH_REDIRECT_PATH`(`'auth'`), `SERVER_PATHS`(지금은 `authToken, authRefresh, authLogout, me, health`. 3·4·5단계가 자기 경로를 더하고 다른 파일에는 경로를 적지 않는다) | SW, options |
| `lib/kst.js` | `kstDateOf(ms)`(읽을 수 없는 값이면 `''`), `kstWallToMs(wall)`(아니면 `null`), `msToKstWall(ms)`, 표시용 `kstMdHm(ms)`·`kstHm(ms)` | SW, content, options |
| `lib/pkce.js` | `makeVerifier(rand)`, `challengeOf(verifier, sha256): Promise<string>`, `buildStartUrl(base, { redirectUri, codeChallenge, state })`, `parseRedirect(url, state): { ok: true, code } \| { ok: false, reason, error? }` | SW |
| `lib/authstate.js` | `authStatus(auth, now): 'out' \| 'in' \| 'expired'`(`now`는 판정에 쓰지 않는다. 만료 시각이 지나도 `'in'`이고, `'expired'`는 갱신이 거절됐을 때만 저장된다, 4-2의 6번), `needsRefresh(auth, now)`(만료 5분 전부터), `applyTokens(auth, res, now)`(저장할 `auth`, 쓸 수 없는 응답이면 `null`), `claimsForDisplay(idToken): { email, name, role }`(표시용, 검증 아님. `sub`는 주지 않는다) | SW(설정 화면은 저장소의 `auth`를 읽지 않고 `GET_SERVER_STATUS`의 `email`·`role`만 쓴다) |
| `lib/inboundq.js` | 대기열: `enqueue`, `seenToday`, `pickBatch`(대기열 항목 → 5-2의 요청 항목: `createdAt`을 빼고 `detectedAt`을 ISO 글자로), `applyResults`, `applyFailure`, `dropExpired`. 규칙은 7-6 | SW |
| `lib/unnamed.js` | 이름 미확인 기록: `onBadge`, `onCandidate`, `closeDue` | SW |
| `lib/sidebarstate.js` | 사이드바 상태와 전이(reducer) | content |
| `lib/resvform.js` | 등록 폼 검증, 확정 일시 입력값 변환, 시술 합계, 카드 표시 문구. 희망 일시는 `at`이 있으면 날짜와 시각을, `date`만 있으면 날짜만 보인다. 확정 일시 칸은 희망 1순위의 `at`으로 미리 채우고, `date`만 있으면 날짜만 채워 시각은 비워 둔다(시각이 비면 확정할 수 없다) | content |
| `sw/server.js` | 서버 호출 한 곳 `MBX.sw.server = { raw, request }`. 계약은 아래 "서버 호출" | SW |
| `sw/auth.js` | `MBX.sw.auth = { refreshOnce }`(4-2), `onTick`에 1분마다의 갱신 확인, `AUTH_LOGIN`·`AUTH_LOGOUT`·`GET_SERVER_STATUS` 핸들러. 배지와 풍선말은 그리지 않는다: `auth`를 저장하면 `background.js`가 `chrome.storage.onChanged`를 보고 그린다(7-5 ⑥) | SW |
| `sw/inbound.js` | 인입 넣기, 보내기, 감지 신호 | SW |
| `sw/reservations.js` | `RESV_*`, `PRICE_*`, `OPEN_WEB`, `GET_UI_PREFS`, `SET_UI_PREFS` | SW |
| `content/sidebar.js` | 사이드바 틀: `mbx-root` 아래 호스트, 열기·접기, 가장자리 탭, 대화 바뀜·Meta 대화상자 처리, 조회 | content |
| `content/sidebar-views.js` | 화면 그리기: 목록·카드, 카드 상세, 붙여넣기, 등록 폼, 시술·금액 수정 | content |
| `options/server.js` | 로그인 카드 조작 `createServerCard({ els, send, H, onChanged })`. 2.5가 만든다 | options |
| `extension/tools/make-dev-build.mjs` | 저장소 최상위 `dist/extension-dev/`(git 제외)에 서버 주소를 `http://localhost:3000`으로, host를 포트 없는 `http://localhost/*`로 바꾼 사본을 만든다. 2.6이 만든다 | 개발자 |

**서버 호출**(`sw/server.js`)
- `raw(req)`는 로그인을 보지 않는다(`sw/auth.js`가 `/api/auth/extension/*`와 `/api/health`에만 쓴다). 그 밖의 모든 호출은 `request(req)`다. `req = { method, path, body?, timeoutMs? }`. 둘 다 직렬 큐 **밖에서만** 부르고, 어떤 경우에도 reject 하지 않는다.
- 결과: `{ ok: true, status, json }`(204면 `json`이 `null`) 또는 `{ ok: false, code, status, message?, fields?, retryAfterSec? }`(응답이 없으면 `status`가 0. code는 7-4). `retryAfterSec`는 429의 `Retry-After`다.
- 시간 제한은 `timeoutMs`, 없으면 `SERVER_TIMEOUT_MS`이고 본문을 다 읽을 때까지 잰다. `POST /api/reservations/parse`만 `PARSE_TIMEOUT_MS`를 준다. `credentials: 'omit'`, `redirect: 'error'`(다른 주소로 넘기는 응답을 따라가면 307·308에서 갱신 토큰이 든 본문이 새 주소로 다시 나간다. 넘기는 응답은 `SERVER_DOWN`이 된다).
- `request`의 순서: `auth.state !== 'in'`이면 보내지 않고 `LOGIN_REQUIRED` → 만료 5분 전이면 먼저 `refreshOnce()` → 보낸다 → 401이면 저장된 토큰이 그 사이 바뀌었을 때는 갱신 없이 그 토큰으로, 아니면 `refreshOnce()` 뒤 **한 번만** 다시 보낸다 → 또 401이면 `LOGIN_REQUIRED`. 갱신이 실패하면 그 code를 돌려준다.
- **로그인한 사람이 바뀌면 보내지 않는다(3단계 Task 1에서 고쳤다)**: `request`가 처음 읽은 토큰의 `sub`와 보내려는 토큰의 `sub`가 다르면 보내지 않고 `LOGIN_REQUIRED`를 돌려준다. 갱신을 먼저 한 뒤와 401 뒤, 두 곳 모두에 적용한다. `lib/authstate.js`의 `loginKey(auth)`로 견준다(`sub`, 읽을 수 없으면 이메일. 견주는 데만 쓰고 `auth`에 저장하지 않는다). 파일: `sw/server.js`, `lib/authstate.js`, 그 둘의 시험.
- 서버가 멀쩡한 토큰을 계속 401로 거절하면 `request` 한 번에 갱신 한 번과 전송 두 번이 나간다. 되풀이해서 부르는 쪽(7-6의 보내기)은 401에서도 재시도 간격을 늘린다.

**설정 상수가 사는 곳**: `extension/lib/serverconfig.js`의 `SERVER_BASE_URL` 한 줄과 `extension/manifest.json`의 `host_permissions` 한 줄, 두 곳뿐이다(`extension/test/`와 `make-dev-build.mjs`에는 시험과 바꿔 넣기에 쓰는 자리 표시가 있다). 지금 값은 자리 표시 `https://inbound.invalid`이고 사용자가 주소를 주면 2.7에서 바꾼다. `test/manifest.test.js`가 두 값이 같은 주소인지 확인한다. Cognito 도메인과 client id는 익스텐션에 없다(4-2). 서버 주소는 설정 화면에서 바꿀 수 없다.

**AI 읽기의 시간 제한**: Chrome은 `fetch()` 응답이 30초 넘게 오지 않으면 service worker를 끝낸다 [확인: developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle]. 그래서 `PARSE_TIMEOUT_MS`는 25초이고 서버의 AI 호출은 20초 안에 끝낸다(5-3). 호스팅의 SSR 응답 제한은 확인하지 못했다 [미확인](1.15). 20초보다 짧으면 두 값을 함께 줄이되 서버 쪽이 더 짧게 둔다.

### 7-3. `chrome.storage.local` 새 열쇠 (`defaultState()`에 더한다)

이미 `background.js`의 `defaultState()`에 들어 있다(2.3). 기본값도 거기 적힌 것을 쓴다: 숫자는 0, 목록은 `[]`, `lastFailCode`는 `null`, `seen`은 `{ date: '', keys: [] }`.

| 열쇠 | 모양 |
| --- | --- |
| `auth` | `{ state: 'out' \| 'in' \| 'expired', idToken, refreshToken, expiresAt, email, name, role, updatedAt }` 기본 `{ state: 'out' }`. `expired`면 토큰은 빈 글자, `expiresAt`은 0이고 `email`·`name`·`role`은 남는다 |
| `inboundQueue` | `[{ id, kind, assetId, channel, name?, count?, detectedAt, createdAt }]`(`detectedAt`·`createdAt`은 밀리초 숫자) 최대 2000건(넘으면 가장 오래된 것부터 버리고 `dropped`를 올린다) |
| `inboundState` | `{ attempts, nextTryAt, lastOkAt, lastFailAt, lastFailCode, sentDate, sentNamed, sentUnnamed, dropped, rejected, clockSkewMs, seen: { date, keys: [] }, lastBeatAt, lastBeatOkAt }`. `sentNamed`·`sentUnnamed`는 `sentDate`(KST 날짜. 처음 보내기 전에는 없다) 하루의 수이고 날짜가 바뀌면 0부터 센다. `dropped` = 72시간·2000건 한도로 버린 수, `rejected` = 서버가 `rejected`로 돌려줘 지운 수. `seen`은 오늘 것만 두고 날짜가 지나면 비운다(7-6) |
| `inboundLedger` | `{ entries: [{ id, assetId, channel, count, names: [], at, closeAt }], pending: [{ assetId, channel, name, at }] }`. 이름은 마감(125초)이 지난 뒤의 첫 메시지나 알람에 지워진다(로그아웃해도) |
| `priceCache` | `{ items: PriceItem[], fetchedAt }`(10분) |
| `uiPrefs` | `{ sidebarOpen: boolean }` 기본 `false` |

### 7-4. 메시지 종류

응답은 지금처럼 `{ ok: true, … }` 또는 `{ ok: false, code, message? }`. 새 code: `LOGIN_REQUIRED`(auth가 `in`이 아님, 갱신 뒤에도 401, 기다리는 사이 로그인한 사람이 바뀜), `SERVER_DOWN`, `PERMISSION_OFF`, `LOGIN_FAILED`(로그인 창을 닫음·취소, 돌아온 주소가 틀림, 코드 교환 거절. `AUTH_LOGIN`에서만), `BAD_PATH`(`sw/server.js`에 `/api/`로 시작하지 않는 경로를 줌. 익스텐션의 버그일 때만), 그리고 서버의 code 그대로(`VALIDATION`, `RATE_LIMITED`, `AI_UNAVAILABLE`, `CONFIRM_NEEDS_DATETIME` 등. `fields`도 그대로). 가르는 순서: 네트워크 오류·시간 초과 → `SERVER_DOWN`(사이트 액세스가 꺼져 있으면 `PERMISSION_OFF`). 응답이 왔고 본문에 `error.code`가 있으면 상태 코드와 상관없이 그 code(503 `AI_UNAVAILABLE` 포함. 401만은 `sw/server.js`가 먼저 갱신·재시도한다, 7-2). 본문에 쓸 수 있는 code가 없는 실패와 그 밖의 읽을 수 없는 응답 → `SERVER_DOWN`.

| type | 보내는 곳 | payload → 응답 |
| --- | --- | --- |
| `GET_UI_PREFS` / `SET_UI_PREFS` | content | `{}` → `{ sidebarOpen }` / `{ sidebarOpen }` |
| `RESV_LIST` | content | `{ assetId, threadId }` → `{ reservations }` |
| `RESV_PARSE` | content | `{ text, source: 'inbox_bubble' \| 'inbox_paste' }` → `{ fields, flags, formLike, freeText, itemsDraft }` |
| `RESV_CREATE` | content | `{ input }`(5-3의 POST 본문. `input.id`는 등록 폼을 열 때 content가 `crypto.randomUUID()`로 만들어 `form.id`에 두고, 다시 저장해도 같은 값을 보낸다) → `{ reservation, existing }`. `existing`은 서버가 200으로 답했을 때 true다: 이미 저장된 예약이고 이번 값은 쓰이지 않았다. 화면은 [이번 내용으로 고치기]를 보이고, 누르면 `PATCH`와 `PUT …/items`를 부른다(그 메시지는 `04-2`가 정한다) |
| `RESV_STATUS` | content | `{ id, to, confirmedAt? }` → `{ reservation }` |
| `RESV_SET_CONFIRMED_AT` | content | `{ id, confirmedAt }` → `{ reservation }` |
| `RESV_SET_ITEMS` | content | `{ id, items }` → `{ reservation }` |
| `PRICE_LIST` | content | `{}` → `{ items, fetchedAt }` |
| `PRICE_MATCH` | content | `{ concerns, bookingMonth }` → `{ items }` |
| `OPEN_WEB` | content | `{ path }`(`/reservations` 또는 `/reservations?focus=<id>`만) → 새 탭 |
| `AUTH_LOGIN` / `AUTH_LOGOUT` | options | `{}` → `{ email, role }`(실패 code는 `LOGIN_FAILED`, `FORBIDDEN`, `SERVER_DOWN`, `PERMISSION_OFF` 넷. 서버가 `/api/health`에 답하지 않아 창을 열지 않았을 때와 코드 교환이 500 이상일 때 `SERVER_DOWN`) / `{}`(서버가 죽어도 성공. 이 기기에 저장하지 못했을 때만 `INTERNAL`) |
| `GET_SERVER_STATUS` | options, content | `{}` → `{ auth: 'out' \| 'in' \| 'expired', email, role, queued, oldestQueuedAt, sentNamed, sentUnnamed, dropped, rejected, clockSkewMs, lastOkAt, lastFailCode, lastBeatOkAt, channelsOpen: Channel[], permission: boolean }`. `sentNamed`·`sentUnnamed`는 오늘(KST)의 수이고 `sentDate`가 오늘이 아니면 0이다. `lastBeatOkAt`·`channelsOpen`(지금 열린 채널)은 설정 화면의 "감지 신호" 줄이 쓴다(3.6). `auth`가 `out`이면 `email`·`role`은 null. `lastFailCode`는 `lastFailAt > lastOkAt`일 때만 그 code이고 아니면 null(7-6은 묶음이 성공해도 저장된 `lastFailCode`를 지우지 않는다). `permission`은 서버 주소의 사이트 액세스 |

- 서버 경로: `RESV_LIST` → `GET …/by-thread`, `RESV_PARSE` → `POST …/parse`, `RESV_CREATE` → `POST /api/reservations`, `RESV_STATUS` → `POST …/:id/status`, `RESV_SET_CONFIRMED_AT` → `PATCH …/:id`(`{ confirmedAt }`), `RESV_SET_ITEMS` → `PUT …/:id/items`, `PRICE_LIST` → `GET /api/price-items`, `PRICE_MATCH` → `POST …/match`. `origin`은 보내지 않는다(서버가 bearer 요청을 `inbox`로 적는다, 5-3).
- `lib/settings.js`의 `CONTENT_TYPES`·`OPTIONS_TYPES`·`BOTH_TYPES`에 더한다. 토큰은 어떤 응답에도 넣지 않는다.
- **`UNQUEUED_TYPES`에 넣는 것**: `AUTH_LOGIN`, `AUTH_LOGOUT`(이미 있다), `RESV_*`(4.10), `PRICE_*`(5.5). `GET_SERVER_STATUS`는 저장소만 읽으므로 큐 안에서 돈다. 서버 호출이나 로그인 창을 기다리는 동안 직렬 큐(Slack 경로가 쓰는 큐)를 잡지 않는다. 저장소 읽기·쓰기만 짧게 `runSerial` 안에서 한다(`SEND_TEST_SLACK`과 같은 방식).
- 기존 `OPEN_OPTIONS`의 `OPTIONS_SECTIONS`에 `'server'`가 있다(메뉴 "로그인·기록"). `'account'`라고 부르지 않는다: `startSteps`의 `account`는 알림 대상 계정을 지정하는 기존 단계의 id다.
- `AUTH_LOGIN`은 한 번에 하나다(진행 중이면 같은 결과를 돌려준다). 로그인 중에 로그아웃이 오면 그 로그인은 저장하지 않는다.
- `AUTH_LOGOUT`은 먼저 `auth`를 `{ state: 'out' }`으로 되돌리고 `priceCache`를 비운 뒤, 갱신 토큰의 폐기를 최대 3초(`LOGOUT_TIMEOUT_MS`) 기다린다. `inboundQueue`·`inboundLedger`·`inboundState`는 그대로 둔다(남은 항목은 다음에 로그인한 사람의 이름으로 나간다. 보고한 사람은 보낸 시점의 사용자다).

### 7-5. 기존 코드에서 건드리는 곳

| 파일 | 바꾸는 것 | 바꾸지 않는 것 |
| --- | --- | --- |
| `background.js` | **①②⑤⑥⑦은 2.3에서 끝났고 ③④는 3.5의 몫이다.** ① `defaultState()`에 7-3의 열쇠 ② `MBX.sw = { handlers, runSerial, loadState, saveState, readFullSettings, slackReady, liveInboxPaths, onTick: [], onHandled: [] }`를 만들고 끝에서 `SW_EXTRA_FILES`(`lib/serverconfig.js, lib/kst.js, lib/pkce.js, lib/authstate.js, sw/server.js, sw/auth.js`)를 **하나씩 따로** `try { importScripts(f) } catch`로 읽는다(한 파일이 없거나 던져도 service worker와 Slack 경로는 뜬다. 파일을 만드는 작업이 이 목록에 자기 것을 더한다) ③ `handlers.LIST_CANDIDATE`에서 검증 뒤, `onListCandidate` **앞에** `MBX.sw.inbound.onCandidate({ assetId: msg.asset_id, channel, sender, at })` 한 줄(`MBX.sw.inbound`가 있을 때만, try/catch) ④ `compareBadges`의 이벤트 반복문에서 `onBadgeEvent` 앞에 `MBX.sw.inbound.onBadge(ev, targetOf(full))` 한 줄(같은 조건, try/catch. `ev`는 `{ channel, count, badgeValue, kind, manualHint, at }`이고 **계정이 없으므로** 그 함수가 이미 읽어 둔 알림 대상 계정을 함께 넘긴다) ⑤ 메시지 처리 사슬과 1분 알람 처리의 `releaseAndFlush` 호출 뒤에 `runHooks('onHandled', type)`·`runHooks('onTick', Date.now())`(아래 직렬 큐 규칙) ⑥ `setActionBadge`가 Slack 쪽 값을 기억하고 실제 표시는 `Slack 값 \|\| (auth.state === 'expired' ? '!' : '')`, 풍선말은 `expired`일 때 "Meta Inbox Helper · 로그인 필요", 그때 Slack 쪽 값도 있으면 "Meta Inbox Helper · 로그인 필요 · Slack 알림 확인 필요"(만료가 아니면 Slack 오류가 있어도 기본 글이다). 그리는 곳은 이 파일뿐이고 `chrome.storage.onChanged`의 `auth`를 보고 따라간다 ⑦ `UNQUEUED_TYPES`, `OPTIONS_SECTIONS` | `routeInQueue`, `onBadgeEvent`, `onListCandidate`, `enqueue`, `flushPass`, `flushQueue`, `releaseAndFlush`의 본문. `lib/combine.js`, `lib/slack.js`, `lib/badge.js` 전체 |
| `lib/settings.js` | 메시지 허용 목록 | 나머지 |
| `lib/status.js` | `siteOrigins()`(5곳 = `HOST_ORIGINS` + `SERVER_ORIGIN_PATTERN`), `serverStatus(st)` 칩, `startSteps`에 `login`(6단계, 맨 끝). 칩은 위에서부터 처음 맞는 것이다: 응답을 못 읽음 → 회색 "확인 불가", `auth !== 'in'` → 빨강 "로그인 필요"(한 번도 로그인하지 않은 브라우저도), 사이트 액세스 꺼짐 → 빨강 "권한 필요", `lastFailCode === 'SERVER_DOWN'` → 빨강 "연결 안 됨"(이 값을 쓰는 코드는 3.5가 만든다), 그 밖 → 초록 "로그인됨"(서버는 답하는데 저장을 못 한 `ITEM_RETRY`·`INTERNAL` 등은 칩이 아니라 3.6의 "보내지 못한 인입" 줄에 보인다). 누르면 `'server'` 메뉴이고 "권한 필요"만 `'start'`로 간다. 로그인한 브라우저에서는 `account` 단계를 건너뛸 수 없다. 두 함수의 입력은 지금처럼 `st` 하나이고, 설정 화면이 `GET_STATUS` 응답에 `GET_SERVER_STATUS` 응답을 `st.server`로, 서버 주소의 허용 여부(`GET_SERVER_STATUS.permission`)를 `st.permissions`에 붙여 넘긴다(`options/helpers.js`의 `withServer`. `GET_STATUS`의 모양은 바꾸지 않는다) | 기존 세 칩의 판정, `HOST_ORIGINS` 네 곳(`GET_STATUS`가 쓰고 기존 시험이 정확히 네 곳인지 본다) |
| `options/*` | 메뉴 "로그인·기록"(`sec-server`)과 로그인 카드(만료 상태에는 [Google로 다시 로그인] 옆에 [로그아웃]도 있다. 다시 로그인하지 않고 아이콘의 "!"를 끄는 길이다), 서버 칩, 6단계(서버 상태를 못 읽었을 때의 설명은 "로그인 상태를 확인하지 못했습니다."), 5곳, "현재 상태" 카드의 "로그인" 줄(2.5). 인입에 관한 줄·카드·글은 3.6. 설정 화면은 `fetch`도 저장소의 `auth`도 직접 쓰지 않는다 | 기존 메뉴의 동작 |
| `content/composer.js` | 도구 막대에 [예약] 버튼과 건수, `root.sidebar.toggle()` 호출 | 전송·번역 흐름 |
| `content/bubbles.js` | 액션 줄에 [예약 등록], 누르면 그 말풍선 글만 읽어 `root.sidebar.fromBubble(id, text)` | 번역·복사 |
| `manifest.json` | `permissions`에 `identity`, `host_permissions`에 서버(2.6), `key`(2.7), `content_scripts.js`에 새 파일(4단계) | 클립보드 읽기 권한은 더하지 않는다. content script에 `serverconfig.js`·`authstate.js`·`pkce.js`·`sw/*`를 넣지 않는다 |

- **직렬 큐 규칙**(어기면 교착되거나 Slack 경로가 10초씩 밀린다)
  - ③ ④의 `inbound.onCandidate`, `inbound.onBadge`는 직렬 큐 **안에서** 불린다. `loadState`·`saveState`(와 그것만 쓰는 `sw.slackReady()`)만 쓴다. `fetch`, `sw.server.*`, `sw.auth.refreshOnce`, `runSerial`을 부르지 않는다(`runSerial`에는 시간 제한이 없어 한 번 걸리면 Slack 전송이 멈춘다).
  - `MBX.sw.onHandled`(메시지 하나를 처리하고 응답을 보낸 뒤)와 `MBX.sw.onTick`(1분 알람)의 함수들은 직렬 큐 **밖에서**, 기존 `releaseAndFlush`를 부른 다음 기다리지 않고 부른다. `onTick`의 함수는 `(now)`, `onHandled`의 함수는 `(type)`을 받고, 하나가 던지거나 reject 해도 나머지는 불린다. `flushInbound`, 토큰 갱신, 감지 신호, `closeDue`는 여기서만 돈다. 저장소를 만질 때만 스스로 `runSerial`을 짧게 쓴다.
  - 서버 호출의 실패는 이 안에서 삼킨다. 기존 처리 사슬로 예외가 올라가지 않는다.
  - `sw.slackReady(): Promise<boolean>`은 지금 설정이 `slackConfigState(…) === 'ok'`인지, `sw.liveInboxPaths(now): Promise<string[]>`은 알림 대상 계정의 살아 있는 수신함 탭 경로(`/latest/inbox/…`, 중복 없음)다. 둘 다 저장소를 읽기만 하고 `runSerial`을 쓰지 않는다.
- 고쳐야 하는 기존 시험(같은 작업에서 고친다): `test/background.test.js`(`makeEnv` 정의를 `require` 한 줄로 바꾸는 것만, 2.2. 7-1), `test/manifest.test.js`(권한·host 목록, 2.6. `SW_EXTRA_FILES` 목록, 3.5·4.10), `test/serverconfig.test.js`(`SERVER_PATHS`, 3.5·4.10·5.5), `test/options-page.test.js`(설정 화면의 요소, 3.6), `test/sw-refresh.test.js`(`onTick`에 걸린 함수의 수를 보는 한 줄, 3.5), `test/sw-auth.test.js`(72시간이 지난 대기열 항목 한 줄, 3.5. `GET_SERVER_STATUS`의 열쇠 둘, 3.6), `test/status.test.js`(`startSteps` 5→6, 2.5), `test/options-helpers.test.js`(`SECTIONS`, 2.5), `test/settings.test.js`(허용 목록, 2.4·4.10·5.5), `test/toolbar.test.js`(버튼 추가, 4.11), `test/bubbles.test.js`(버튼 추가, 4.14). 그 밖의 기존 시험은 한 줄도 고치지 않고 통과해야 한다. 로그인한 적 없는 상태(`auth.state === 'out'`)에서는 배지와 Slack 동작이 지금과 완전히 같고, `sw/*.js`는 사용자가 로그인 버튼을 누르기 전까지 `fetch`를 한 번도 부르지 않는다.

### 7-6. 인입

- **이름 있는 인입**: `LIST_CANDIDATE`가 검증을 지나면 Slack 설정과 관계없이 `{ kind: 'named', assetId, channel, name: sender.trim(), detectedAt: at }`을 넣는다. 조건은 `auth.state`가 `in` 또는 `expired`인 것 하나다(`out`이면 보낼 곳이 없으므로 넣지 않는다). 같은 `kstDate|assetId|channel|name`이 오늘 이미 들어갔으면(`inboundState.seen`) 넣지 않는다. PC 시계가 서버보다 빠르면(`clockSkewMs < 0`) `kstDateOf(at + clockSkewMs)`도 오늘일 때만 `seen`에 적는다(서버는 자정 직전의 것을 전날로 넣으므로, 적으면 다음 날 그 이름이 막힌다). 오늘이 아닌 `seen`은 `dropExpired`가 비운다. `kstDateOf(at)`이 `''`(날짜로 읽을 수 없는 시각)이면 빈 날짜를 열쇠로 쓰지 않는다(그 시각을 `Date.now()`로 바꾸는 쪽을 권한다). 미리보기는 넣지 않는다.
- **알림 담당 브라우저** = `sw.slackReady()`가 참(`MBX.slackConfigState(settings) === 'ok'`). 이름 미확인과 감지 신호는 이 브라우저만 다룬다. 이름 미확인 기록도 `auth.state`가 `out`이면 만들지 않는다.
- **이름 미확인 기록**(`lib/unnamed.js`): Slack 대기열을 읽지 않고, 같은 두 신호를 따로 센다. 기록은 알림이 만들어질 때(배지 이벤트가 올 때) 생기고 Slack 전송 성공 여부와 무관하다.
  - 배지 이벤트와 이름 후보에는 계정이 없으므로 부르는 쪽이 `assetId`를 함께 넘긴다(7-5의 ③ ④). 기록(`inboundLedger.entries`)에 그 값을 적는다.
  - `onBadge(ev)`, `kind !== 'away'`: `{ count, names: [], closeAt: now + HOLD_MS + SUPPLEMENT_WINDOW_MS }`를 만든다. 같은 계정·채널에 `HOLD_MS` 안의 `pending` 이름이 있으면 오래된 것부터 `count`까지 모두 가져와 `names`를 시작한다(뒤에 오는 이름을 `count`까지 세는 것과 같다).
  - `onBadge(ev)`, `kind === 'away'`: `{ count, names: [], closeAt: now }`. 이름을 받지 않는다.
  - `onCandidate(c)`: 같은 계정·채널의 열린 기록 중 `names.length < count`이고 그 이름이 아직 없는 가장 오래된 것에 이름을 더한다. 없으면 `pending`에 넣는다(같은 이름은 새것으로 바꾼다. `HOLD_MS` 뒤 버림). 한 고객이 여러 번 쓰거나 같은 목록의 탭이 둘이어도 기록 하나에서 한 번만 센다(배지는 읽지 않은 대화 수다). 그 이름이 오늘 이미 들어가(`seen`) 대기열에 넣지 않는 경우에도 이 계산은 한다.
  - `closeDue(now)`: `closeAt`이 지난 기록마다 `count - names.length`가 1 이상이면 `{ kind: 'unnamed', count: 그 값, detectedAt: at }`을 대기열에 넣고 기록을 지운다. 500(서버의 한도)이 넘으면 나눠 넣는다.
  - 기획서 §5-2의 네 예: 건수 3 + 2분 안 이름 1 → 2 / 건수 3과 이름 1이 처음부터 합쳐짐 → 2 / 자리 비운 사이 N → N / 이름만 → 0.
  - `closeDue`는 메시지를 처리할 때마다, 1분 알람마다, service worker가 뜰 때 부른다(타이머에 기대지 않는다).
- **보내기**(`sw/inbound.js`): 넣은 직후와 1분 알람마다 `flushInbound()`를 부른다. 자기만의 진행 중 약속 하나로 합치고, `releaseAndFlush`가 기다리지 않는다. `auth.state !== 'in'`이거나 `now < nextTryAt`이면 보내지 않는다(실패로 세지 않는다). 다만 지금이 `lastFailAt`보다 앞이면 PC 시계가 뒤로 간 것이므로 `nextTryAt`을 기다리지 않는다. 순서: `dropExpired`(로그인과 상관없이 한다. `createdAt`에서 72시간, `INBOUND_TTL_MS = 259200000`이 지난 항목을 버리고 `dropped`를 올린다. 오늘이 아닌 `seen`도 비운다) → `pickBatch`(오래된 순 100건) → `sw.server.request({ method: 'POST', path: SERVER_PATHS의 인입 경로, body: { items } })`(10초).
  - **항목이 대기열에서 사라지는 길은 셋뿐이다**: 서버가 `accepted`·`duplicate`로 답함, 서버가 `rejected`로 답함(`rejected`를 올림), 72시간·2000건 한도로 버림(`dropped`를 올림). 뒤의 두 수는 설정 화면의 인입 기록 카드에 보인다. 그 밖의 어떤 실패에도 지우지 않는다.

  | 받은 것 | 대기열 | 상태 |
  | --- | --- | --- |
  | 200이고 `results`의 길이가 보낸 수와 같다 | i번째 결과를 보낸 순서의 i번째 항목에 적용한다(5-2의 표). `retry`는 남긴다 | `sentNamed`·`sentUnnamed`는 `accepted`만 센다. `clockSkewMs`를 적는다. `retry`가 하나도 없으면 **성공**: `attempts = 0`, `nextTryAt = 0`, `lastOkAt = now`, 남은 항목이 있으면 곧바로 다음 100건을 보낸다. `retry`가 하나라도 있으면 **실패**로 세고 `lastFailCode = 'ITEM_RETRY'` |
  | 그 밖의 전부: 네트워크 오류, 시간 초과, 5xx, 429, 401(갱신하고 다시 보낸 뒤에도), 403, 400, 그 밖의 상태, `results`가 없거나 길이가 다름 | 하나도 지우지 않는다 | **실패**: `lastFailCode` = 7-4의 code |

  - 실패하면 `attempts += 1`, `lastFailAt = now`, `nextTryAt = now + INBOUND_RETRY_DELAYS_MS[attempts − 1]`. `INBOUND_RETRY_DELAYS_MS = [30000, 120000, 600000, 1800000, 3600000]`이고 그 뒤로는 1시간을 되풀이한다. 429면 `retryAfterSec`(7-2)과 이 간격 중 긴 쪽을 쓴다. 401이 이어질 때도 같은 간격을 지킨다(부를 때마다 토큰 갱신이 함께 나가기 때문이다). 400은 익스텐션의 버그일 때만 나오지만(요청 수준에서는 겉모양만 보므로) 그때도 지우지 않고 72시간 한도에 맡긴다.
  - 기다림을 일찍 끝내는 것은 둘이다. ① 로그인: `onHandled('AUTH_LOGIN')` 때 `auth.state`가 `'in'`이면 `attempts = 0`, `nextTryAt = 0`으로 되돌리고 보낸다. ② 서버 회복: 감지 신호가 성공했는데 그 전의 `lastFailCode`가 `'SERVER_DOWN'`이나 `'PERMISSION_OFF'`이면 `nextTryAt = 0`으로 하고 보낸다. `attempts`는 그대로 둔다(묶음만 계속 실패하는 서버라면 5분에 한 번만 다시 시도하게). 감지 신호를 보내지 않는 브라우저는 서버가 돌아와도 다음 시도까지 최대 1시간을 기다린다.
- **감지 신호**: 1분 알람에서 `now - lastBeatAt >= 5분`이고, 알림 담당 브라우저이고, `auth.state === 'in'`이고, 감지 담당 탭이 살아 있을 때(`now - watcherState.lastHeartbeat <= OWNER_TIMEOUT_MS`)만 보낸다. `channelsOpen`은 `sw.liveInboxPaths(now)`가 돌려주는 경로의 `/latest/inbox/` 뒤 낱말에서 낸다: `instagram_direct` → 인스타그램, `wec` → 왓츠앱, `all` → 둘 다(`content/watcher.js`의 `LIST_PATHS`와 같다). 실패해도 보관하지 않는다. 보내기 전에 `lastBeatAt`을 적는다(죽은 서버에도 5분에 한 번만). `lastBeatAt`이 지금보다 뒤면(PC 시계가 뒤로 감) 보낸다.
  - 신호의 답도 서버에 닿는지를 적는다(보낼 인입이 없는 동안 서버가 꺼져도 서버 칩이 "연결 안 됨"이 되게): 성공이면 `lastBeatOkAt = now`이고 `lastFailCode`가 `'SERVER_DOWN'`·`'PERMISSION_OFF'`이면 `null`로(다른 code는 그대로), 실패 code가 `'SERVER_DOWN'`이면 `lastFailAt`·`lastFailCode`를 적는다. `attempts`와 `lastOkAt`은 바꾸지 않고, `nextTryAt`은 위 ②에서만 바꾼다. 감지 신호를 보내지 않는 브라우저는 대기열이 빈 동안 서버가 꺼진 것을 모른다(칩이 "로그인됨"으로 남는다).

### 7-7. 사이드바

```js
// content 메모리에만 둔다(탭을 닫으면 사라진다). 대화는 최근 50개까지. 넘으면 form·paste·itemsEdit 가 모두 null 인 대화 중
// 가장 오래 안 본 것부터 버린다. 쓰던 내용이 있는 대화는 버리지 않는다(그런 대화만 남으면 50개를 넘겨 둔다).
state = { open, hiddenByDialog, threads: { [assetId + '|' + threadId]: thread } }
thread = {
  view: 'list' | 'detail' | 'paste' | 'form' | 'items',
  list: { status: 'idle' | 'loading' | 'ok' | 'login' | 'error', items: Reservation[], fetchedAt },
  detailId, cardUi: { [id]: { confirmOpen, confirmedAtInput, busy, error } },
  paste: { text, error } | null,
  form: { id, source, rawText, fields, flags, formLike, freeText, items, confirmedAtInput, memo, channel, busy, error } | null,   // id = 저장할 예약의 uuid(7-4)
  pendingBubble: { text } | null,        // 폼을 쓰는 중에 다른 말풍선을 눌렀을 때의 세 가지 선택
  itemsEdit: { id, items, busy, error } | null }
```

- 조회는 `content/sidebar.js`의 `lookup(assetId, threadId)` 한 함수만 한다(0단계 결과에 따라 이름·전화번호 검색으로 바뀔 수 있다). 부르는 때: 사이드바가 열려 있고 대화가 바뀌었을 때, 접혀 있다가 열었을 때, 저장·상태 변경 뒤, [다시 시도]. 접혀 있으면 부르지 않는다. [예약] 버튼과 가장자리 탭의 숫자는 `list.status === 'ok'`인 대화에만 붙인다.
- **대화를 알 수 없을 때**(`assetId`나 `threadId`가 null. 주소에 `selected_item_id`가 없는 화면 등): 조회·읽기·저장을 하나도 보내지 않는다. 사이드바에는 "대화를 선택하면 예약이 보입니다"만 보이고, [예약 등록]을 누르면 같은 글을 알림으로 보인다. 이 상태는 `threads`에 넣지 않고 [예약] 버튼에 숫자를 붙이지 않는다.
- Meta 대화상자(`sel.dialogOpen()`)가 열리면 호스트와 가장자리 탭을 `hidden`으로만 바꾸고 상태는 그대로 둔다. 로그인·보안 확인 화면(`sel.blockedScreen()`)이면 지운다.
- 그리는 곳은 `util.host()`(`mbx-root`의 Shadow DOM) 안의 `position: fixed` 요소, 너비 340px. `inject.shieldEvents`를 건다.
- 채널은 `sel.channelFromPath`로 읽고, `all`이면 폼에서 고르게 한다(고르지 않으면 저장 불가). `'other'`(메신저·댓글 등 두 채널이 아닌 수신함 경로)에서는 [예약] 버튼, 가장자리 탭, 사이드바, 말풍선의 [예약 등록]을 **그리지 않는다**(예약의 채널은 두 값뿐이라 틀린 채널로 저장하게 두지 않는다. 열려 있던 사이드바는 숨기기만 하고 상태는 둔다) **[잠정, 9장 Q18]**.
- 화면 문구와 배치는 익스텐션 목업(`extension-update-mockup.html`의 `mode`: `view`, `loading`, `fail`, `paste`, `form`, `edit`)을 따른다.

## 8. 단계별 작업 개요

작업 하나 = 구현 세션 하나(파일 3~5개, 코드와 시험 합쳐 600줄 안팎). 꼬리표: `[local]` 로컬에서 끝까지 확인 가능, `[needs: …]` 그것이 있어야 확인 가능. 순서: 모든 `[local]`을 번호 순으로 먼저 하고, `[needs]`는 준비되는 대로 한다. `[needs]` 작업도 코드와 설정은 지금 써 둘 수 있다. 그때는 "작성만 했고 배포·확인하지 않았다"로 보고하고 ledger에 완료로 적지 않는다. 단계 계획 작성자는 이 목록을 그대로 쪼개거나 합치되 파일 이름과 계약은 바꾸지 않는다.

- 번호는 2026-12-16 검토 뒤 다시 매겼다(1·2·4단계). 옛 번호와의 대응은 `.superpowers/sdd/README/arch-fix-notes.md`에 있다.
- 표를 더하는 작업(3.1, 4.1, 5.1)은 `db/types.ts`에 그 표의 타입을, `domain/schemas/`에 그 단계의 스키마 파일을 함께 더한다.
- 서버 경로를 만드는 작업은 핸들러(`server/handlers/`)와 `app/api/**/route.ts`를 함께 만든다. 200이 아닌 성공은 `created()`·`noContent()`로 돌려준다(5장 공통).
- `extension/lib/*.js`·`extension/sw/*.js`를 service worker에 더하는 작업(3.5, 4.10)은 `background.js`의 `SW_EXTRA_FILES`와 `lib/serverconfig.js`의 `SERVER_PATHS`에 자기 것을 더하고, 그 목록을 글자까지 견주는 `test/manifest.test.js`(2.6이 더하는 시험)와 `test/serverconfig.test.js`를 같은 커밋에서 고친다.

**1단계 서버 뼈대 (16)**
1.1 [local] `dashboard/` 뼈대: Next 15, pnpm, vitest 두 project, lint, `.env.example`, `/api/health` — 의존 없음
1.2 [local] `lib/config.ts`, `lib/log.ts`, `server/errors.ts`. 닫힌 실패 시험 — 1.1
1.3 [local] docker compose, `db/client.ts`, `scripts/migrate.ts`, `0001_users.sql`, `db/types.ts`, DB 시험 도우미 — 1.1, 1.2
1.4 [local] `domain/kst.ts`와 시험 — 1.1
1.5 [local] `scripts/dev-keys.ts`, 로컬 토큰 서명, `lib/auth/verifier.ts` — 1.2
1.6 [local] `db/repos/users.ts`, `lib/auth/cookies.ts`, `lib/auth/identity.ts`(헤더 우선, 도메인 소문자 비교) — 1.3, 1.5
1.7 [local] `server/http.ts`(`route`, `publicRoute`), `/api/me`, 경로 시험 도우미, `server/boundaries.test.ts`(4-1) — 1.6
1.8 [local] `lib/auth/oauth.ts`(Cognito 주소 만들기, 토큰 교환·갱신·폐기)와 가짜 HTTP 시험 — 1.2
1.9 [local] `/api/dev/login`, `/api/auth/refresh`, `/api/auth/logout`. 로컬 분기와 Cognito 분기 둘 다(Cognito 쪽은 가짜 HTTP로 시험) — 1.5, 1.6, 1.7, 1.8
1.10 [local] `/api/auth/login`, `/api/auth/callback`. 두 분기, `mbx_oauth`, `next` 검사(4-1) — 1.9
1.11 [local] Tailwind·shadcn 바탕, 로그인 화면, `(app)/layout.tsx`(만료 때 갱신, 4-1) — 1.9, 1.10
1.12 [local] `/api/auth/extension/start`, `…/callback`(중계, `mbx_ext`). 두 분기 — 1.5, 1.7, 1.8
1.13 [local] `/api/auth/extension/token`, `…/refresh`, `…/logout`. 두 분기 — 1.12
1.14 [local] `scripts/check-prod.mjs` — 1.1~1.13
1.15 [needs: AWS, Google, hostname] `amplify/`(defineAuth, Google, 그룹, pre sign-up), `amplify.yml`, 비밀값 읽기, SSR 응답 제한 확인(7-2), 배포 절차. 작성만 하고 "배포하지 않음"으로 보고. 확인할 것은 아래 목록 — 1.14
1.16 [needs: AWS] Postgres 만들기와 SSR에서 접속 확인(9장 Q1), 운영 마이그레이션 절차. 확인할 것은 아래 목록 — 1.15

**1.15·1.16에서 확인할 것**(1단계 계획 `01-server-skeleton.md`의 D1·D2에 적힌 것에 더한다. 배포한 뒤에는 첫 로그인부터 본다)
- **첫 로그인**: Cognito 도메인을 managed login으로 만들고 로그인이 되는지 맨 먼저 본다. authorize 주소의 `prompt=select_account`(4-1)는 managed login에서만 쓸 수 있고, 옛 hosted UI가 오류로 답하면 모든 로그인이 실패한다. 이어서 로그아웃한 뒤 다시 로그인하면 계정 고르는 화면이 나오는지, 개인 계정으로 막힌 뒤 회사 계정을 고를 수 있는지 본다.
- **빌드**: `amplify.yml`은 `pnpm install --frozen-lockfile` → `pnpm dev:keys` → `pnpm build && pnpm check:prod` 순서다(`check:prod`는 `.dev/`의 키가 없으면 실패한다). lockfile 설치는 Linux에서 해 보지 않았다. 실행할 때의 `NODE_ENV` 값도 적어 둔다.
- **토큰의 내용**: Google 사용자의 ID 토큰에 `email`이 있고 `email_verified`가 boolean `true`인지(글자 `"true"`면 모두 403이다. 속성 연결과 두 app client의 읽기 권한에 `email_verified`를 넣는다). 교환 응답의 `expires_in`이 정수인지(아니면 로그인이 실패한다), `refresh_token`이 오는지(없으면 익스텐션은 로그인이 실패하고, 웹은 ID 토큰이 끝날 때 로그인이 풀린다). 웹에서 받은 갱신 토큰을 익스텐션 client가 거절하는지.
- **갱신 토큰 회전이 꺼져 있는지**: 두 app client 모두 본다. 켜져 있으면 익스텐션과 웹에서 로그인이 저절로 풀릴 수 있다(9장 Q19). 갱신 응답에 `refresh_token`이 새로 오면 켜진 것이다.
- **막힌 이유**: 도메인 거절이 콜백에 어떤 `error` 값으로 오는지. Cognito는 시간 초과와 서버 오류도 `invalid_request`·`server_error`로 돌려주는데, 지금 콜백은 모든 `error`를 "회사 계정만 로그인할 수 있습니다"(`error=denied`)로 보인다. 실제 값을 보고 나누고, 그 낱말을 로그에 남길지 정한다.
- **로그인 없이 본문을 읽는 세 경로**(`/api/auth/extension/token`, `…/refresh`, `…/logout`)의 횟수 제한과 본문 크기 한도(9장 Q22).
- **주소**: 호스팅이 `//`로 시작하는 경로에 어떻게 답하는지. 배포 도메인을 정할 때 형제 하위 도메인이 우리 쿠키를 심을 수 있는지.
- **배포 순서**: migration → 서버 → 익스텐션. 인입 항목에 열쇠를 더하는 변경도 같다(옛 서버는 모르는 열쇠를 `INVALID`로 답하고, 그러면 익스텐션이 그 인입을 지운다).
- **DB(1.16)**: 접속이 PgBouncer transaction 방식을 지나면 `scripts/migrate.ts`의 advisory lock(`pg_advisory_lock`)이 듣지 않는다. 마이그레이션은 직접 접속으로 돌린다. 동시 접속 수(지금 pool은 5), 첫 요청 지연, 접속 시간 제한 5초(3장)가 맞는지 본다.

**2단계 익스텐션 로그인 (7)**
2.1 [local] `lib/serverconfig.js`, `lib/pkce.js`, `lib/authstate.js`, `lib/kst.js`와 시험
2.2 [local] 시험 도구만: `makeEnv`를 `test/swenv.js`로 옮기고 가짜를 더한다(7-1). `test/background.test.js`는 정의를 `require` 한 줄로 바꾸는 것뿐. 제품 코드는 건드리지 않는다 — 의존 없음
2.3 [local] `background.js`의 이음매(7-5의 ① ② ⑤ ⑥ ⑦)와 배선 시험: `out` 상태에서 배지·Slack이 지금과 같음, `sw/` 파일이 없거나 던져도 뜸, `expired`면 "!"와 풍선말 — 2.1, 2.2
2.4 [local] `sw/server.js`, `sw/auth.js`, `lib/settings.js` 허용 목록, 시험(동시에 부른 갱신 둘이 요청 하나로 합쳐짐, `REFRESH_INVALID`의 두 갈래, 갱신 중 서버 끊김은 `expired`가 아님) — 2.1, 2.3
2.5 [local] 설정 화면 "로그인·기록"(`'server'`), 서버 칩, 6단계·5곳(`siteOrigins()`), `lib/status.js`, `options/server.js`, `options/helpers.js`, `test/options-page.test.js` — 2.4
2.6 [local] `manifest.json`(`identity`, 자리 표시 host), `test/manifest.test.js`, `extension/tools/make-dev-build.mjs`. 로컬 서버(1.13)와 실제 Chrome으로 하는 로그인 한 바퀴는 사람이 확인할 항목으로 적어 둔다(구현 세션은 하지 못한다) — 2.4, 1.13
2.7 [needs: hostname, AWS, Google] `key` 만들기(개인 키는 저장소 밖), 실제 주소 넣기, Cognito가 `chromiumapp.org` 콜백을 받는지와 두 번째 PC의 ID 확인, 안 되면 `EXT_AUTH_RELAY`. 확인할 것은 아래 목록 — 2.6, 1.15

**2.7에서 확인할 것**(2단계 계획 `02-extension-login.md`의 "사람이 확인할 것"과 D1에 적힌 것에 더한다)
- service worker의 `launchWebAuthFlow` 호출로 로그인 창이 뜨는지(Chrome for Testing 159에서는 뜬다. 사용자가 쓰는 Chrome에서 본다). 안 뜨면 같은 계획의 D2(설정 화면에서 창만 연다).
- 로컬 로그인 폼의 303(`chromiumapp.org` 주소로 보냄)을 Chrome이 가로채는지(Chrome for Testing 159에서 확인).
- 깔려 있던 익스텐션을 새 버전으로 바꿀 때 host 권한이 늘어 Chrome이 익스텐션을 꺼 두는지(꺼지면 Slack 알림도 멈춘다). Chrome for Testing 159에서 폴더를 새 판으로 바꾸고 새로고침하면 켜진 채이고, 서버 주소를 바꿔도 같다. **새로고침 없이 Chrome을 다시 켠 경우는 확인하지 못했다.** 실제 주소로 바꿀 때 한 번 더 본다.
- 실제 Chrome에서 실패한 `importScripts`가 try/catch로 잡혀 Slack 경로가 그대로 뜨는지(7-5 ②).
- 실제 주소를 넣을 때 `extension/test/`와 `extension/tools/make-dev-build.mjs`에 적힌 자리 표시 `https://inbound.invalid`도 함께 바꾼다.

**3단계 인입 (8)**
먼저 할 일(번호 없음. 3단계 계획의 첫 Task) [local] `extension/sw/server.js`의 `request`가 기다리는 사이 로그인한 사람이 바뀌면 보내지 않게 고친다. 고치기 전에는 401이나 갱신을 기다리는 동안 다른 계정으로 로그인하면 앞 사람의 요청이 새 사람의 토큰으로 나갔다(`sendWithLogin`. 커밋 43c9ca8에서 고침). 규칙과 파일은 7-2의 "서버 호출" — 2.4
3.1 [local] `0002_inbound.sql`, `db/types.ts`, `domain/schemas/inbound.ts`, `domain/inbound.ts`(`resolveDetectedAt` 등), `repos/inbound.ts`의 저장, `POST /api/inbound/batch`와 시험(중복, KST 경계, 같은 번호 두 번, 항목 하나의 형식 오류가 나머지를 막지 않음, 미래 시각은 서버 시각으로, 저장 중 DB 오류는 `retry`, DB에 접속하지 못하면 남은 항목을 시도하지 않음(5-2)). 핸들러의 DB 시험은 `users` 행이 있어야 하므로(`reported_by`가 참조한다) `users` 행을 넣고 `Ctx`를 돌려주는 도우미 하나를 `test/`에 둔다. 뒤 단계의 핸들러 시험도 이것을 쓴다 — 1.7
3.2 [local] `POST /api/inbound/heartbeat`, `domain/detection.ts`, `repos/inbound.ts`의 `namedCells`·`unnamedDays`·`beats`(시와 건수는 SQL에서 형을 바꾼다, 3장), `inboundDays`, `GET /api/analytics/inbound-daily` — 3.1
3.3 [local] `lib/inboundq.js`와 시험(결과별 처리, `retry`는 남김, 재시도 간격, 72시간, 오늘 본 이름) — 2.1
3.4 [local] `lib/unnamed.js`와 시험(네 예, 마감, pending 만료) — 2.1
3.5 [local] `sw/inbound.js`와 `background.js`의 두 줄(③ ④), `SW_EXTRA_FILES`에 `lib/inboundq.js`·`lib/unnamed.js`·`sw/inbound.js`, `SERVER_PATHS`에 인입 경로 둘, `test/manifest.test.js`·`test/serverconfig.test.js`의 그 목록. 배선 시험(Slack 끈 브라우저도 이름 있는 인입을 보냄, 알림 담당만 미확인·감지 신호, 서버가 죽어도 Slack 알림이 그대로, 5xx·400에 대기열이 그대로, 401이 이어져도 재시도 간격이 늘어남, 서버를 끄면 서버 칩이 "연결 안 됨"이 되는 `lastFailCode`·`lastFailAt`, 로그인과 서버 회복이 기다림을 끝냄). `test/sw-refresh.test.js`·`test/sw-auth.test.js`의 한 줄씩 — 먼저 할 일, 3.3, 3.4, 2.4, 2.6
3.6 [local] 설정 화면: "현재 상태" 카드의 "마지막 서버 전송"·"보내지 못한 인입" 줄, "인입 기록" 카드(보낸 수, 보관 중, 버린 수·거절된 수, 시계 어긋남), "서버로 보내는 것" 카드, Slack·도움말 메뉴에 더해지는 글(목업). 값은 모두 `GET_SERVER_STATUS`(2.4)에서 온다(여기에 `lastBeatOkAt`·`channelsOpen`을 더한다, 7-4). 파일은 `sw/auth.js`, `options/options.html`·`options.js`·`options.css`·`helpers.js`와 `test/options-page.test.js`·`options-helpers.test.js`·`sw-auth.test.js` — 3.5, 2.5
3.7 [local] `lib/client/api.ts`와 시험(4-1의 갱신·재시도. `lib/client/session.ts`의 `refreshOnce`를 함께 쓰고, 10초 막기로 돌아온 `false`를 실패로 읽지 않는다. 메뉴로 옮기는 사이의 만료도 여기서 잡는다), 웹 확인 화면: 날짜별 인입 표(`(app)/analytics`의 첫 판. `page.tsx`는 서버에서 데이터를 그리지 않는다, 4-1). 첫 `.tsx` 시험이므로 `vitest.config.ts`에 `oxc: { jsx: { runtime: 'automatic' } }`를 넣는다. 새 의존은 넣지 않는다: `react-dom/server`의 `renderToStaticMarkup`으로 본다. 누르고 입력하는 시험이 많아지는 5단계(5.3)에서 DOM 도구를 정한다. 함께: 한국어 404·500 화면(지금은 Next의 영어 기본 화면), 화면마다의 제목(지금은 모두 같다) — 3.2, 1.11
3.8 [needs: real Meta screen, hostname] 실제 수신함에서 인입이 쌓이는지, 인스타그램 탭에서 이름이 잡히는지(0단계)

**4단계 예약 등록 (16)**
함께 고칠 것(번호 없음. 4.11과 같은 커밋) [local] 설정 화면 "서버로 보내는 것" 카드(3.6, `options/options.html`)의 "아래 셋뿐입니다"에는 예약 조회(대화를 열 때 나가는 대화 번호·계정, 기획서 §10)가 없다. 조회가 생길 때 글과 `test/options-page.test.js`를 고친다 — 3.6
4.1 [local] `0003_reservations.sql`, `db/types.ts`, `domain/amount.ts`, `domain/booking.ts`(`bookingDateOf`만), `domain/schemas/date.ts`, `domain/schemas/reservation.ts` — 1.7
4.2 [local] `domain/reservation-status.ts`와 시험(자동 방문완료 경계, 지난 날짜 확정, 다시 확정. 검토중 → 방문완료 직행·지난 날짜 확정·예약 작업 세 경우의 `ever_confirmed`·`ever_visited`) — 4.1
4.3 [local] `repos/reservations.ts`(`findByThread`, 변경 기록 쓰기), 만들기(같은 `id`를 두 번 보내도 한 건. 새로 만들면 `created()`로 201, 이미 있으면 200)·대화 조회·상세 — 4.2
4.4 [local] 상태 변경과 `PATCH`(`domain/reservation-patch.ts`, 상태별 규칙, 5-3), 변경 기록 시험 — 4.2, 4.3
4.5 [local] 시술 넣기(`PUT …/items`)와 삭제(`DELETE`: `noContent()`로 204, 삭제 기록 한 줄, 상담사는 403) — 4.3
4.6 [local] `lib/ai/form-parser.ts`, `fake.ts`, `domain/parse-post.ts`, 가짜 폼 묶음 11종(`test/fixtures/forms.ts`, 기획서 §13의 열과 두 사람의 폼)과 시험(생년월일, 연도 없는 날짜, 날짜만 읽힌 희망 일시, 유입 경로) — 4.1
4.7 [local] `lib/ai/prompt.ts`, `anthropic.ts`(요청 모양, 대체 모델, 답 검사. 보내는 함수는 밖에서 받는다), `lib/ai/index.ts`(설정에 맞는 파서), 호출 제한(`repos/ai-calls.ts`, `rateLimited(초)`), `POST /api/reservations/parse`. `lib/config.ts`에 `AI_*`를 읽는 함수를 더한다(`.env.example`의 이름은 이미 있다) — 4.3, 4.6
4.8 [needs: AI key] SDK로 보내는 함수와 `lib/ai/index.ts`의 `anthropic` 갈래, 약관 확인, `scripts/ai-fixtures.ts`로 실제 읽기 확인 — 4.7
4.9 [local] `lib/sidebarstate.js`, `lib/resvform.js`와 시험 — 2.1
4.10 [local] `sw/reservations.js`(`RESV_*`, `OPEN_WEB`, `GET_UI_PREFS`·`SET_UI_PREFS`)와 허용 목록, `SW_EXTRA_FILES`·`SERVER_PATHS`·`UNQUEUED_TYPES`와 그 목록을 견주는 시험, 시험 — 2.4, 4.4, 4.5
4.11 [local] `content/sidebar.js` 틀, [예약] 버튼(`composer.js`), 가장자리 탭, 대화상자에서 숨김, 조회 규칙·대화를 알 수 없을 때·`'other'` 경로 시험 — 4.9, 4.10
4.12 [local] `content/sidebar-views.js` 목록·카드·상태 버튼·확정 일시 칸, 로그인 전·서버 끊김 화면 — 4.11
4.13 [local] 붙여넣기 화면과 등록 폼(AI로 읽기, 다시 읽기, 저장, 채널 고르기) — 4.12, 4.7
4.14 [local] 말풍선의 [예약 등록](`bubbles.js`), 폼을 쓰는 중의 세 가지 선택, 붙여넣기 화면에 이어 붙이기 — 4.13
4.15 [local] 카드 상세, [웹에서 열기], [웹 예약 관리 열기] — 4.12
4.16 [needs: real Meta screen] 사이드바가 무엇을 덮는지, 좁은 창, 받은·보낸 말풍선 구분, 고객 이름 읽기(0단계)

**5단계 가격표 (5)**
5.1 [local] `0004_price_items.sql`, `db/types.ts`, `domain/schemas/price.ts`, `domain/price-match.ts`, `domain/price-import.ts`와 시험 — 4.1
5.2 [local] 가격표 API 전부(201은 `created()`, 204는 `noContent()`)와 `parse` 응답의 `itemsDraft` 연결 — 5.1, 4.7
5.3 [local] 웹 가격표 화면(누르고 입력하는 첫 화면이므로 DOM 시험 도구를 여기서 정한다, 3.7): 표에서 고치기, 필터, 검색, 한 줄 추가, 여러 줄 붙여넣기 — 5.2, 3.7
5.4 [local] 엑셀·CSV 올리기(`parse-file`). `route()`는 지금 multipart를 읽지 못하므로(400 `VALIDATION`) `server/http.ts`의 `readInput`을 넓힌다. 파일 크기 한도도 여기서 건다 — 5.3
5.5 [local] 익스텐션: `PRICE_LIST`·`PRICE_MATCH`, 등록 폼의 시술·매출 칸, [시술·금액 수정] 화면 — 5.2, 4.13, 4.15

**6단계 예약 관리 화면 (9)**
6.1 [local] `domain/period.ts`와 시험(주차 예시 두 개 포함) — 1.4
6.2 [local] `domain/booking.ts`(`isLate`, `hasNoAmount`), `domain/reservation-admin.ts`와 시험(순서의 끝 동점, `focus`, 날짜만 있는 희망 일시의 예약일·응대 지연) — 6.1, 4.1
6.3 [local] `repos/reservations.ts`의 `adminRows`·`findByIds`, `POST /api/reservations/list`, `GET …/summary` — 6.2, 4.3
6.4 [local] 웹: 위쪽 필터, 숫자 카드, 예약 현황 막대 — 6.3, 3.7
6.5 [local] 웹: 목록 표, 상태 탭, 검색, 쪽 나눔 — 6.4
6.6 [local] 웹: 예약 상세(항목 수정, 상태, 취소 사유, 원문, 변경 기록), 삭제 버튼(관리자에게만 보임. 경로는 4.5) — 6.5, 4.4, 4.5
6.7 [local] 웹: 시술·매출 편집, 웹 등록(폼 붙여넣기 → 등록 패널 → 저장 뒤 그 예약 열기) — 6.6, 5.2
6.8 [local] **(4단계에서 먼저 한다: `04-1`의 Task 9)** `/api/jobs/auto-visit`(`server/auto-visit.ts`)과 시험(경계, 여러 번·동시에 불러도 같음, 사람이 고치는 중인 행, 묶음, 비밀값 없으면 401, `ever_*`와 변경 기록). `publicRoute`는 `ctx`를 주지 않으므로 `{ db, now }`를 만드는 곳을 `server/` 안에 두고(`app/`은 `db/`를 import하지 못한다), `lib/config.ts`에 `JOB_SECRET`을 읽는 함수를 더한다 — 4.4
6.9 [needs: AWS] `amplify/jobs/auto-visit`(매일 00:05 KST에 6.8의 경로를 부르고, 실패하면 다시 부른다. 이것이 배포되기 전까지는 확정 예약이 저절로 방문완료가 되지 않는다) — 6.8, 1.15

**7단계 분석 화면 (7)**
7.1 [local] `domain/metrics.ts`와 시험(등록일·방문일, 0으로 나누기, 매출 발생, 전기 대비, 단계별 비율이 100%를 넘지 않음) — 6.1
7.2 [local] `repos/analytics.ts`의 `analyticsRows`와 DB 시험(6장의 층 규칙. `AnalyticsRow`는 7.1의 것) — 7.1, 4.1
7.3 [local] `domain/breakdowns.ts`와 시험(합계가 카드와 같음) — 7.1
7.4 [local] `GET /api/analytics` 조립과 시험(카드 = 그래프·표의 합) — 7.1, 7.2, 7.3, 3.2
7.5 [local] 웹: 필터, 숫자 카드 두 묶음, 알림 줄, 도움말(동명이인은 1건으로, 하루 안에 이름을 바꾼 고객은 2건으로 센다. 기획서 §5-1) — 7.4
7.6 [local] 웹: 날짜별 인입 막대(음영), 날짜별 매출과 방문, 요일×시간 표 — 7.5
7.7 [local] 웹: 단계별 인원, 나눠 보기 네 탭, 아래쪽 표 — 7.5

**8단계 문서 (3)**
8.1 [local] `PRODUCT.md`, `docs/etc/meta-inbox-extension-implementation-spec.md`(기획서 §10의 표)
8.2 [local] `docs/etc/meta-inbox-extension-ui-revision-spec.md`, `…-manual-checks.md`(기획서 §13)
8.3 [local] 운영 가이드: 설치와 ID가 바뀌는 점, 탭 두 개 열기, 붙여넣기 주의, 관리자 지정, 로그아웃이 끝내는 것과 남기는 것(4-1), 퇴사자 처리(Google 계정을 막는 것과 함께 Cognito 사용자도 막는다. 갱신 토큰으로 이어 쓰는 동안에는 Google을 다시 거치지 않는 것으로 안다 [미확인])

**막혀 있는 것**(7개): 1.15, 1.16, 2.7, 3.8, 4.8, 4.16, 6.9. 나머지 64개는 로컬에서 끝까지 간다. 0단계(실제 화면 확인)는 사용자가 한다.

## 9. 사람이 정할 것과 확인하지 못한 것

| # | 내용 | 지금 가정한 기본값 |
| --- | --- | --- |
| Q1 | Gen 2에서 SSR 코드가 Postgres에 닿는 방법. Hosting은 VPC 안 자원에 못 닿는다 [확인]. ⓐ 공개 엔드포인트 + TLS 강제 + IAM DB 인증(compute role) ⓑ Aurora Serverless + RDS Data API(Kysely dialect 교체) | ⓐ. 개인정보가 든 DB의 포트가 인터넷에 열리므로 사람이 정해야 한다. 둘 다 문서로 끝까지 확인하지 못했다 |
| Q2 | 리전. Gen 3를 쓰려면 도쿄여야 한다. Amplify Hosting을 서울에서 쓸 수 있는지는 문서로 확인하지 못했다 | 서울 + Gen 2. 서울에서 Hosting이 안 되면 다시 정한다 |
| Q3 | bearer로 access 토큰이 아니라 ID 토큰을 쓴다 | ID 토큰(이메일과 그룹이 함께 있고 문서가 허용) |
| Q4 | Cognito가 `chromiumapp.org` 콜백을 받는지, 두 번째 PC의 확장 ID, service worker에서 `launchWebAuthFlow` | 된다고 보고 만든다. 안 되면 4-2의 대안 |
| Q5 | 계정(알림 대상 계정)을 지정하지 않은 브라우저는 인입을 하나도 보내지 않는다(지금 코드가 그렇다) | 그대로 둔다. 로그인하면 계정 지정을 필수 단계로 보인다 |
| Q6 | 예약 삭제를 실제 삭제로 하고 변경 기록도 지운다 | 실제 삭제 + 삭제 기록 한 줄 |
| Q7 | 이름 미확인 계산이 Slack 알림의 합치기와 한 가지 다르다: 처음부터 합쳐진 알림에도 2분 동안 이름이 더 붙는다 | 이 규칙. 기획서 규칙보다 수가 커지는 일은 없다 |
| Q8 | "로그인 필요" 배지는 갱신에 실패했을 때만 뜬다. 한 번도 로그인하지 않은 브라우저에는 뜨지 않는다 | 이 규칙 |
| Q9 | 전화번호 검색을 공백만이 아니라 숫자가 아닌 글자를 모두 빼고 견준다 | 숫자만 견준다 |
| Q10 | AI: Anthropic API 직접 호출. 약관(학습 미사용)과 국외 이전 검토는 하지 않았다 | Anthropic API. 같은 계정의 Bedrock으로 바꿔도 `FormParser` 구현 하나만 바뀐다 |
| Q11 | 읽힌 항목이 2개 이하면 "예약폼으로 보이지 않습니다" | 2개(목업과 같다). 희망 2·3순위는 세지 않는다 |
| Q12 | 여러 곳에서 같은 예약을 동시에 고치면 나중 것이 이긴다(버전 검사 없음) | 그대로 둔다. 보낸 항목만 쓰므로 서로 다른 항목은 둘 다 남는다 |
| Q13 | 예약 작업의 cron 시간대(UTC로 보고 `5 15 * * ? *`) | 배포 때 확인 |
| Q14 | 실적 전기 대비를 데이터 시작 14일 안에는 숨길지(기획서 §8-1) | 숨기지 않는다. 앞 기간 데이터가 없을 때만 뺀다 |
| Q15 | `GET /api/analytics` 응답의 안쪽 모양은 이 문서가 정하지 않았다(최상위 키만 고정) | 7단계 계획이 `domain/metrics.ts`의 타입으로 정한다. 웹만 쓰므로 익스텐션과 맞출 것이 없다 |
| Q16 | Cognito 도메인과 client id를 익스텐션에 두지 않고 서버에만 둔다(지휘 문서의 상수 목록과 다르다) | 서버에만 둔다(4-2). 익스텐션의 설정 상수는 서버 주소 하나 |
| Q17 | 시각 없이 날짜만 읽힌 희망 일시("Dec 20", "12/20 morning")를 날짜로 저장한다. 기획서 §6-2는 "못 읽으면 원문 글자"라고만 적었다 | 날짜는 `preferredN_date`에 넣고 시각은 비운다(3장). 예약일·응대 지연·이벤트 달에 쓰이고, 화면에는 날짜와 "시각 확인 필요"만 보인다 |
| Q18 | 두 채널이 아닌 수신함 경로(메신저, 댓글 등)에서의 예약 기능. 기획서에 없다 | [예약] 버튼·사이드바·[예약 등록]을 그리지 않는다(7-7). 예약의 채널이 두 값뿐이라서다 |
| Q19 | Cognito의 갱신 토큰 회전 | **끈 채로 둔다**(4-1). 켜면 웹에서는 여러 탭이 동시에 갱신할 때 한쪽이 로그인 화면으로 간다. 익스텐션도 견디지 못한다: 서버가 토큰을 바꾼 뒤 새 갱신 토큰이 저장되지 않으면(service worker 종료, 10초 시간 초과, 저장 실패) 다음 갱신이 이미 못 쓰는 옛 토큰을 보내 `expired`가 된다(2단계 Task 6 검토가 유예 시간이 없는 서버를 흉내 내 재현했다). 배포할 때 꺼져 있는지 본다(1.15) |
| Q20 | 예약 관리의 목록·요약을 요청마다 모든 예약의 좁은 행을 읽어 메모리에서 계산한다(6장) | 이 방식. 규칙이 한 곳에만 있다. 예약이 5만 건을 넘으면 저장된 예약일 열과 SQL 거르기로 바꿀지 다시 정한다 |
| Q21 | PC 시계가 서버보다 빠른 브라우저의 인입은 감지 시각이 아니라 서버가 받은 시각으로 들어간다(5-2). 서버·로그인이 끊겼다가 나중에 보내면 그만큼 날짜가 밀릴 수 있다. 느린 PC에서는 자정 직후의 문의가 전날 것이 된다(감지 시각을 그대로 쓴다). 빠른 PC가 자정 직전에 보낸 것의 답을 받지 못해 자정 뒤에 다시 보내면 두 날짜에 한 건씩 들어간다(서버 시각으로 당겨진 날짜가 바뀐다) | 이 규칙. 거절해서 잃는 것보다 낫다고 보았다. 설정 화면에 시계가 어긋났다고 보인다 |
| Q22 | 로그인 없이 본문을 읽는 세 경로(`/api/auth/extension/token`, `…/refresh`, `…/logout`)의 횟수 제한과 본문 크기 한도. 지금은 둘 다 없다 | 배포 전에 정한다(1.15). 호스팅 앞단의 제한으로 되는지 먼저 본다 |
| Q23 | 익스텐션에서 요청을 기다리는 사이 다른 계정으로 로그인한 경우 | 보내지 않고 `LOGIN_REQUIRED`(7-2). 예약의 등록자가 바뀌는 것보다 다시 누르는 편이 낫다고 보았다. 인입은 대기열에 남아 다음에 새 사람의 이름으로 나간다(7-4) |
