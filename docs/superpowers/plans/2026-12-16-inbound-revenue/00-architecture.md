# 00. 구조와 규약: 고객 인입·예약·매출 분석

작성일 2026-12-16 · 기준 기획서 `docs/superpowers/specs/2026-12-15-inbound-revenue-analytics-design.md`(이하 "기획서 §n")
이 문서는 여러 구현 세션이 함께 지켜야 하는 이름·표·경로·메시지 종류를 한 번만 정한다. 기획서와 다르면 기획서가 기준이고, 이 문서를 고친 뒤 구현한다. 단계 계획(`NN-*.md`)은 이 문서의 이름을 그대로 쓴다.

상태 표기: **[확인]** 2026-12-16에 공식 문서에서 읽은 것 · **[미확인]** 읽지 못했거나 실제로 해 보지 않은 것 · **[잠정]** 사람이 정하면 바뀔 수 있는 것.
아무것도 배포하지 않았고, 실제 Cognito·Meta 화면에서 확인한 것은 없다.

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
| 검증 | zod (요청·응답·AI 출력 모두) | 양쪽이 베끼는 계약을 코드로 고정 |
| 시험 | vitest. `unit`(DB 없음), `db`(로컬 Postgres, 직렬) 두 project | LINE과 같다(`vitest.config.ts`) |
| UI | Tailwind + shadcn/ui + lucide-react, 차트는 recharts | LINE과 같다. 요일×시간 표는 CSS grid로 그린다 |
| 엑셀·CSV | exceljs(가격표 올리기, 5단계) | LINE과 같다 |
| AI | Anthropic API, `@anthropic-ai/sdk`, 강제 tool use로 JSON 받기. 모델은 "최신 Haiku급 기본, Sonnet급 대체"이고 id는 구현 시점에 공식 문서로 확인해 `AI_MODEL`·`AI_FALLBACK_MODEL`에 넣는다 | LINE `lib/services/claude-service.ts`와 같은 방식. `FormParser` 인터페이스 뒤에 두고 시험은 `FakeFormParser`. "입력을 학습에 쓰지 않는 요금제"인지는 4.6에서 약관으로 확인 [미확인] |
| 버전 고정 | 설치 시점의 안정판을 `package.json`에 정확한 버전으로 적는다 | 이 문서는 Next 15 외에는 버전을 정하지 않는다 |

### 1-3. 로컬 명령

```bash
cd dashboard
docker compose up -d db      # postgres:17, localhost:54329, DB: inbound_dev, inbound_test
pnpm install
pnpm dev:keys                # .dev/private.pem, .dev/jwks.json 생성(로컬 서명 키, git 제외)
pnpm db:migrate              # inbound_dev 에 적용. pnpm db:migrate:test 는 inbound_test
pnpm test                    # vitest --project unit
pnpm test:db                 # vitest --project db
pnpm dev                     # http://localhost:3000 (AUTH_MODE=local, AI_PROVIDER=fake)
pnpm build && pnpm check:prod   # 운영 빌드 + 로컬 인증 흔적 검사(4-3)
cd .. && node --test extension/test/*.test.js   # 익스텐션(기준선 323건)
```

## 2. `dashboard/` 배치

```
dashboard/
  package.json  pnpm-lock.yaml  next.config.ts  tsconfig.json  vitest.config.ts
  docker-compose.yml  .env.example  .gitignore(.dev/, .env*.local)  amplify.yml
  amplify/            # Gen 2 정의: backend.ts, auth/resource.ts, auth/pre-sign-up/, jobs/auto-visit/  [배포 전용]
  db/
    migrations/       # 0001_users.sql, 0002_inbound.sql, 0003_reservations.sql, 0004_price_items.sql
    client.ts         # Kysely 인스턴스 만들기(접속 방식은 여기만)
    types.ts          # 표의 TypeScript 타입(손으로 적는다, 3장과 같아야 함)
    repos/            # 표별 쿼리 함수(inbound.ts, reservations.ts, price-items.ts, analytics.ts, users.ts)
  domain/             # 순수 함수. import 는 zod 와 domain/ 안쪽만. Date.now() 금지(now 는 인자)
  server/
    handlers/         # (ctx, input) => output. ctx = { identity, db, now, parser }. HTTP 를 모른다
    http.ts           # route(minRole, schema, handler): 인증·검증·오류 변환·로그
    errors.ts         # AppError(code, status, message, fields)
  lib/
    config.ts         # 환경 값 읽기와 닫힌 실패(4-3)
    auth/             # verifier.ts, identity.ts, cookies.ts, oauth.ts(Cognito 주소·토큰 교환)
    ai/               # form-parser.ts(인터페이스), fake.ts, anthropic.ts, prompt.ts
    log.ts            # 허용 목록 방식 로그(키 이름이 목록에 없으면 버린다)
  app/
    (auth)/login/page.tsx
    (app)/layout.tsx  # 로그인 확인 + 메뉴(분석, 예약 관리, 가격표)
    (app)/analytics/  (app)/reservations/  (app)/prices/
    api/**/route.ts   # 5장의 경로. route.ts 는 server/http.ts 만 부른다
  components/ui/      # shadcn
  components/         # 화면 조각
  scripts/            # migrate.ts, dev-keys.ts, check-prod.mjs, ai-fixtures.ts
  test/               # db 시험 도우미(setup-db.ts), 가짜 폼 묶음(fixtures/forms/*.txt)
```

- 시험 파일은 대상 옆에 `*.test.ts`(unit), DB를 쓰는 것은 `*.db.test.ts`.
- 저장소 최상위 `.gitignore`에 `data/`, `dist/`, `logs/`가 있어 **어느 깊이에서든** 그 이름의 폴더는 git에 안 올라간다. `dashboard/` 안에 그 이름의 폴더를 만들지 않는다.
- 화면 글자는 한국어. 금액은 `11,000,000원` 형식만 쓴다(기획서 §8-1).

## 3. DB

규칙
- 시각은 `timestamptz`, 날짜는 `date`(항상 KST 달력 날짜), 금액은 원 단위 `bigint`(pg의 int8 파서를 Number로 맞춘다. `numeric`을 쓰지 않는다).
- **KST 날짜 규칙**: `kst_date`, `registered_date`, `visit_date`는 DB가 아니라 앱이 `domain/kst.ts`의 `kstDateOf(instant)`로 계산해 넣는다(UTC+9 고정, 서머타임 없음). DB 시험 하나가 `kst_date = (first_detected_at at time zone 'Asia/Seoul')::date`를 확인한다. 인입의 날짜는 서버가 받은 시각이 아니라 익스텐션이 감지한 시각(`detectedAt`)에서 나온다(기획서 §5-3).
- 배열 열을 쓰지 않는다(접속 방식을 바꿀 때 걸린다). 목록은 `jsonb`.
- 채널 값은 익스텐션과 같은 `'instagram_direct' | 'wec'`를 DB·API·코드에서 그대로 쓴다. 화면에서만 "인스타그램", "왓츠앱"으로 바꾼다.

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
create index on inbound_unnamed (asset_id, kst_date);
create table detection_heartbeats (            -- 감지 신호. 시각은 서버가 받은 시각
  id bigint generated always as identity primary key,
  asset_id text not null, received_at timestamptz not null default now(),
  ig_open boolean not null, wa_open boolean not null,
  reported_by uuid not null references users(id)
);
create index on detection_heartbeats (asset_id, received_at);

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
  preferred1_at timestamptz, preferred1_raw text not null default '',
  preferred2_at timestamptz, preferred2_raw text not null default '',
  preferred3_at timestamptz, preferred3_raw text not null default '',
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
  check (source = 'web' or (asset_id is not null and thread_id is not null))
);
create index on reservations (asset_id, thread_id) where thread_id is not null;
create index on reservations (registered_date);
create index on reservations (visit_date);
create index on reservations (status);
create table reservation_audit (               -- 예약 변경 기록
  id bigint generated always as identity primary key,
  reservation_id uuid not null,                 -- FK 없음(삭제 뒤에도 삭제 기록이 남는다)
  at timestamptz not null default now(),
  actor_id uuid references users(id),           -- 자동이면 null
  actor_kind text not null check (actor_kind in ('user','auto')),
  origin text not null check (origin in ('web','inbox','system')),
  action text not null check (action in
    ('created','fields_changed','status_changed','confirmed_at_changed','items_changed','deleted')),
  changes jsonb not null default '{}'           -- {"<field>": {"old": …, "new": …}}. items_changed 는 amount, itemCount 만
);
create index on reservation_audit (reservation_id, at);
create table ai_parse_calls (                  -- 호출 제한용. 글은 저장하지 않는다
  id bigint generated always as identity primary key,
  user_id uuid not null references users(id),
  at timestamptz not null default now(),
  source text not null, ok boolean not null, char_count integer not null
);
create index on ai_parse_calls (user_id, at);

-- 0004_price_items.sql (5단계)
create table price_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  price bigint not null check (price >= 0),
  keywords jsonb not null default '[]',         -- 찾는 말. trim 한 문자열 배열
  event_month text check (event_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),   -- null = 공통
  updated_at timestamptz not null default now(),
  updated_by uuid not null references users(id)
);
create unique index price_items_name_month on price_items (name, coalesce(event_month, ''));
```

- 인입과 예약은 잇지 않는다(기획서 §9-1).
- 예약 삭제(관리자)는 행을 실제로 지운다. 같은 트랜잭션에서 그 예약의 변경 기록을 지우고 `deleted` 기록 한 줄(값 없음)만 남긴다 **[잠정, 9장 Q6]**.
- `visit_date`는 상태가 `reviewing`·`confirmed`인 동안 `kstDateOf(confirmed_at)`를 따라간다(기획서 §7-3).

## 4. 인증

### 4-1. 서버

- **토큰 하나, 검증기 하나.** 웹(쿠키)과 익스텐션(`Authorization: Bearer`) 모두 **Cognito ID 토큰**을 낸다. `lib/auth/verifier.ts`의 `verifyIdToken(jwt): Promise<Claims>`가 서명(JWKS), `iss`, `aud ∈ 허용 client id`, `token_use === 'id'`, 만료를 본다. 어긋나면 던진다. 라이브러리는 `aws-jwt-verify`(정확한 API는 1단계 계획에서 라이브러리 문서로 확인. 로컬 발급자에 못 쓰면 `jose` 하나로 통일).
- `lib/auth/identity.ts`의 `identityFrom(req): Promise<Identity>`가 유일한 입구다.

```ts
type Role = 'counselor' | 'admin';
interface Identity { userId: string; sub: string; email: string; name: string | null; role: Role; via: 'cookie' | 'bearer' }
```

1. 토큰이 없거나 검증 실패 → 401 `UNAUTHENTICATED`(만료는 `TOKEN_EXPIRED`).
2. `email`이 `@${ALLOWED_EMAIL_DOMAIN}`로 끝나지 않거나 `email_verified !== true` → 403 `FORBIDDEN`. pre sign-up 트리거와 별개로 **매 요청** 검사한다. claim이 없어도 거절하므로, Google의 `email`·`email_verified`를 Cognito 속성에 연결하는 설정을 1.8에 넣는다(Gen 2 문서에 Google 예시가 없었다 [미확인]. 연결이 안 되면 Google 사용자가 모두 막힌다).
3. 권한: `cognito:groups`에 `admin`이 있으면 `admin`, 아니면 `counselor`. 처음 로그인한 사람은 그룹이 없으므로 상담사다. 관리자는 Cognito 콘솔에서 `admin` 그룹에 넣는다(다음 토큰 갱신부터 적용).
4. `users` 행을 `auth_sub`로 upsert하고(인스턴스 메모리에 10분 캐시) `userId`를 채운다.

- 웹 로그인은 서버가 직접 하는 인증 코드 + PKCE 흐름이다(`@aws-amplify/adapter-nextjs`는 쓰지 않는다, 1-1). 쿠키: `mbx_id`(ID 토큰), `mbx_rt`(갱신 토큰, `Path=/api/auth`). 둘 다 `HttpOnly; Secure; SameSite=Lax`.
- 쿠키로 인증된 GET 아닌 요청은 `Origin === APP_ORIGIN`이어야 한다(아니면 403). bearer 요청에는 적용하지 않는다. CORS 헤더는 어디에도 달지 않는다(익스텐션 service worker는 host 권한으로 호출한다).
- 권한 확인은 middleware가 아니라 `server/http.ts`의 `route()`와 `(app)/layout.tsx`에서 한다.
- Cognito 구성: user pool 1개(서울), Google IdP, 그룹 `admin`·`counselor`, pre sign-up 트리거(도메인 밖이면 거절), 비밀값 없는 app client 2개(웹, 익스텐션). 토큰 유효 시간은 Cognito 기본값을 쓴다(값은 이번에 문서로 확인하지 않았다 [미확인]. 코드는 응답의 `expiresIn`만 믿는다).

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
| `JOB_SECRET` | `/api/jobs/auto-visit` | 임의 값 |

### 4-2. 익스텐션 (서버가 중개)

익스텐션은 **서버 주소 하나만** 안다. Cognito 도메인과 client id는 서버 환경 값에만 둔다. 그래서 host 권한은 서버 주소 1곳만 늘고(기획서 §4의 "5곳"), 로컬 서버로도 같은 흐름을 그대로 시험한다.

1. service worker가 `code_verifier`, `state`를 만들고 `chrome.identity.launchWebAuthFlow({ interactive: true, url: SERVER_BASE_URL + '/api/auth/extension/start?redirect_uri=…&code_challenge=…&state=…' })`를 부른다. `redirect_uri = chrome.identity.getRedirectURL('auth')` = `https://<확장 ID>.chromiumapp.org/auth`.
2. 서버는 `redirect_uri`가 `EXT_REDIRECT_URIS`에 있을 때만 Cognito `/oauth2/authorize`(익스텐션 client, `identity_provider=Google`, S256)로 302 한다.
3. Cognito가 `chromiumapp.org` 주소로 `code`, `state`를 붙여 돌려보내고, Chrome이 그 주소를 가로채 service worker에 준다.
4. service worker가 `POST /api/auth/extension/token`으로 `code`, `codeVerifier`, `redirectUri`를 보내고, 서버가 Cognito `/oauth2/token`과 바꿔 `{ idToken, refreshToken, expiresIn }`을 돌려준다.
5. 토큰은 `chrome.storage.local`의 `auth`에 둔다(이미 `TRUSTED_CONTEXTS`라 content script는 못 읽는다). 만료 5분 전이면 `POST /api/auth/extension/refresh`로 바꾼다(1분 알람과 서버 호출 직전). 갱신이 `REFRESH_INVALID`면 `auth.state = 'expired'`.

- Cognito 콜백 규칙은 "절대 URI, 미리 등록, fragment 없음, localhost 외에는 HTTPS"이고 `chromiumapp.org` 주소는 이 규칙에 맞는다 [확인: …/developerguide/user-pool-settings-client-apps.html]. 실제로 받아들이는지, 두 번째 PC에서 확장 ID가 같은지는 [미확인](2.5).
- **대안(기획서 §4)**: 받아들여지지 않으면 서버 설정만 바꾼다. Cognito 콜백을 `APP_ORIGIN/api/auth/extension/callback`으로 등록하고, 이 경로가 `code`·`state`를 그대로 붙여 `chromiumapp.org` 주소로 302 한다. `code_verifier`는 익스텐션만 가지고 있으므로 중간에서 `code`를 봐도 쓸 수 없다. 익스텐션 코드는 그대로다(`EXT_AUTH_RELAY=1`).
- `launchWebAuthFlow`를 MV3 service worker에서 부를 수 있는지는 Chrome 문서에 적혀 있지 않다 [미확인](2.5). 안 되면 설정 화면(options)에서 부르고 결과만 service worker에 넘긴다.

### 4-3. 닫힌 실패와 로컬 신원

- **우회 코드는 없다.** 로컬과 시험도 같은 `verifyIdToken`을 지난다. 다른 것은 발급자뿐이다: 로컬은 `pnpm dev:keys`가 만든 키로 서명한 토큰(`iss = http://localhost:3000/dev-issuer`), 운영은 Cognito.
- `lib/config.ts`의 `loadAuthConfig()`: `NODE_ENV === 'production'`이면 발급자와 JWKS 주소를 `COGNITO_REGION`·`COGNITO_USER_POOL_ID`로만 만든다. `AUTH_MODE`가 `cognito`가 아니거나 값이 하나라도 비면 던진다(모든 요청이 500, 열리지 않는다). `AUTH_ISSUER`, `AUTH_JWKS_FILE`, `DEV_JWT_PRIVATE_KEY_FILE`은 운영에서 읽지 않는다.
- 로컬 토큰을 만드는 곳은 `app/api/dev/login/route.ts`와 로컬용 `extension/start` 분기뿐이다. 둘 다 `NODE_ENV !== 'production' && AUTH_MODE === 'local'`이 아니면 404이고, 설령 닿아도 운영 검증기는 그 발급자를 거절한다.
- `pnpm check:prod`(`scripts/check-prod.mjs`): 운영 빌드 결과물에 문자열 `dev-issuer`가 없는지, `NODE_ENV=production AUTH_MODE=local`로 설정을 읽으면 던지는지 확인한다. 단위 시험도 같은 것을 본다.
- 핸들러 시험은 `Identity`를 직접 넣어 부른다. `route()` 시험은 로컬 키로 서명한 토큰을 쓴다.
- 로그(`lib/log.ts`)는 허용한 키만 적는다: `route, method, status, ms, userId, code, count`. 요청 본문, 이름, 전화번호, 폼 글, 토큰은 키가 없어 적을 수 없다. `console.log`를 `server/`, `app/api/`에서 쓰지 않는다(lint 규칙).
- 운영 비밀값(`ANTHROPIC_API_KEY`, `JOB_SECRET`, DB 접속 정보)은 SSR compute role로 SSM Parameter Store에서 읽는다 [미확인](1.8). 로컬은 `.env.local`.

## 5. API 계약

공통
- JSON, camelCase. 시각은 ISO 8601 UTC(`2026-12-16T05:00:00.000Z`), 날짜는 KST `YYYY-MM-DD`, 달은 `YYYY-MM`, 금액은 정수(원).
- 오류: `{ "error": { "code": string, "message": string(한국어), "fields"?: { [name]: string } } }`

| HTTP | code | 뜻 |
| --- | --- | --- |
| 400 | `VALIDATION` | 본문·쿼리 형식 오류(`fields`에 항목별 이유) |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `REFRESH_INVALID` | |
| 403 | `FORBIDDEN` | 도메인 밖, 권한 부족, Origin 불일치 |
| 404 | `NOT_FOUND` | |
| 409 | `DUPLICATE` | 가격표의 같은 이름·적용 월 |
| 422 | `CONFIRM_NEEDS_DATETIME`, `CONFIRM_NEEDS_NEW_DATETIME`, `VISIT_NEEDS_DATE`, `ITEMS_LOCKED_CANCELLED`, `CHANNEL_REQUIRED` | 규칙 위반 |
| 429 | `RATE_LIMITED` | `Retry-After` 초 |
| 503 | `AI_UNAVAILABLE` | AI 호출 실패 |
| 500 | `INTERNAL` | |

권한: **C** = 상담사 이상(로그인한 직원 전부), **A** = 관리자.

### 5-1. 인증

| 경로 | 요청 → 응답 |
| --- | --- |
| `GET /api/auth/login?next=` | 302 → Cognito. `GET /api/auth/callback?code&state` → 쿠키 설정 후 302 `next` |
| `POST /api/auth/refresh` | 쿠키 → 204(새 쿠키) 또는 401 `REFRESH_INVALID` |
| `POST /api/auth/logout` | 204(쿠키 삭제, 갱신 토큰 폐기 시도) |
| `GET /api/auth/extension/start?redirect_uri&code_challenge&state` | 302. `redirect_uri`가 허용 목록에 없으면 400 |
| `POST /api/auth/extension/token` | `{ code, codeVerifier, redirectUri }` → `{ idToken, refreshToken, expiresIn }` |
| `POST /api/auth/extension/refresh` | `{ refreshToken }` → `{ idToken, expiresIn, refreshToken? }`(회전이 켜져 있을 때만 새 갱신 토큰) |
| `POST /api/auth/extension/logout` | `{ refreshToken }` → 204 |
| `GET /api/me` (C) | → `{ user: { id, email, name, role }, serverTime }` |

### 5-2. 인입 (C, 익스텐션)

`POST /api/inbound/batch`

```jsonc
// 요청: items 1~100개
{ "items": [
  { "id": "uuid", "kind": "named",   "assetId": "123", "channel": "instagram_direct", "name": "Emily Carter", "detectedAt": "…Z" },
  { "id": "uuid", "kind": "unnamed", "assetId": "123", "channel": "wec", "count": 2, "detectedAt": "…Z" } ] }
// 응답 200
{ "results": [ { "id": "uuid", "status": "accepted" }, { "id": "uuid", "status": "duplicate" },
               { "id": "uuid", "status": "rejected", "reason": "TOO_OLD" } ] }   // reason: TOO_OLD | IN_FUTURE | INVALID
```

- 항목마다 따로 처리한다. `accepted`·`duplicate`·`rejected` 모두 익스텐션이 대기열에서 지운다. 요청 전체가 실패(네트워크, 401, 5xx)했을 때만 다시 보낸다.
- named: `name`을 trim 하고 `kst_date = kstDateOf(detectedAt)`로 upsert. 이미 있으면 `duplicate`(`first_detected_at`은 더 이른 값으로). unnamed: `client_id = id`가 이미 있으면 `duplicate`.
- `detectedAt` 허용 범위: 서버 시각 기준 과거 80시간 ~ 미래 10분. 벗어나면 `rejected`(날짜가 이 값에서 나오므로 막는다).
- trim 한 이름이 비었거나 200자를 넘으면 `rejected`/`INVALID`. 한 항목에서 DB 오류가 나도 그 항목만 `rejected`/`INVALID`로 돌려주고 요청은 200이다(한 항목 때문에 대기열 전체가 72시간 동안 다시 보내지는 일을 막는다).
- 미리보기 문구는 받지 않는다(스키마에 없는 키는 400).

`POST /api/inbound/heartbeat`: `{ "assetId": "123", "channelsOpen": ["instagram_direct","wec"] }` → `{ "ok": true, "serverTime": "…Z" }`. 멱등 열쇠 없음(보관·재전송하지 않는다).

`GET /api/analytics/inbound-daily?from&to&channel=all|instagram_direct|wec` → `{ "days": [ { "date", "instagram", "whatsapp", "unnamedInstagram", "unnamedWhatsapp", "detectedMinutes" } ] }`. 3단계 확인 화면과 7단계가 함께 쓴다.

### 5-3. 예약

```ts
type Item = { name: string; unitPrice: number; qty: number; eventMonth: string | null; custom: boolean; priceItemId: string | null };
type Preferred = { at: string | null; raw: string };            // 길이 3 고정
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
type Origin = 'web' | 'inbox';
type ReservationAdminSummary = {                                 // 기간·기준·채널만 반영(검색·탭 무시)
  revenue: { total: number; visited: number; confirmed: number };             // 확정 + 방문완료
  paidCount: number; avgTicket: number | null;                                // 금액 있는 확정·방문완료, 매출 ÷ 그 수
  noAmountCount: number; reviewing: { count: number; amount: number };
  reviewingOutsideRange: number; noBookingDateCount: number; lateCount: number;
  statusBar: { visited: number; confirmed: number; reviewing: number; cancelled: number; noShow: number; total: number };
  noShowRate: number | null; cancelRate: number | null };
```

| 경로 | 권한 | 요청 → 응답 · 규칙 |
| --- | --- | --- |
| `POST /api/reservations/parse` | C | `{ text(1~20000자), source }` → `{ fields: ReservationFields, flags: { [field]: string }, formLike: boolean, freeText: boolean, itemsDraft: Item[] }`. `flags`의 키는 `name, nationality, birthDate, phone, gender, consultRequired, interpreterRequired, concerns, preferred1~3, referral`. `itemsDraft`는 5단계 전에는 `[]`. 제한: 사용자당 60초에 20회, 24시간에 300회(`ai_parse_calls`로 센다) → 429. 글은 저장도 기록도 하지 않는다 |
| `GET /api/reservations/by-thread?assetId&threadId` | C | → `{ reservations: Reservation[] }`(등록 최신순). 조회는 `repos/reservations.ts`의 `findByThread(assetId, threadId)` **한 함수**만 한다(0단계 결과로 바뀔 수 있음) |
| `POST /api/reservations` | C | `ReservationFields & { source, channel, assetId?, threadId?, threadCustomerName?, rawText, items, confirmedAt?, memo? }` → 201 `{ reservation }`. 항상 `reviewing`. `source !== 'web'`이면 `assetId`·`threadId` 필수. 채널이 없으면 422 `CHANNEL_REQUIRED`. `confirmedAt`을 주면 `visitDate`도 채운다 |
| `GET /api/reservations` | C | 쿼리 `from, to, basis=booking\|registered, channel=all\|…, tab=all\|reviewing\|confirmed\|visited\|cancelled\|no_amount\|late, q, page, focusId` → `{ rows: Reservation[], total, page, pageSize: 20, tabCounts: { [tab]: number } }`. `focusId`가 있으면 그 예약이 든 쪽을 돌려준다. `q`가 있으면 기간·기준을 무시한다. `late`는 기간을 무시한다(기획서 §7-3) |
| `GET /api/reservations/summary?from&to&basis&channel` | C | → `ReservationAdminSummary`(6장) |
| `GET /api/reservations/:id` | C | → `{ reservation, audit: { at, actorName, actorKind, origin, action, changes }[] }` |
| `PATCH /api/reservations/:id` | C | `Partial<ReservationFields & { channel, confirmedAt, visitDate, cancelReason, memo }> & { origin }` → `{ reservation }`. `status`는 받지 않는다. `confirmedAt` 변경은 `confirmed_at_changed`로 기록하고 `visitDate`를 따라 바꾼다. 바꾼 뒤 `shouldAutoVisit`가 참이면(확정 예약의 일시를 지난 날짜로 고침) 같은 요청에서 방문완료(자동)가 된다 |
| `POST /api/reservations/:id/status` | C | `{ to, confirmedAt?, visitDate?, cancelReason?, origin }` → `{ reservation }`. 규칙은 6장 `applyStatusChange` |
| `PUT /api/reservations/:id/items` | C | `{ items: Item[], origin }` → `{ reservation }`. 서버가 `amount`를 다시 계산한다. 취소 상태면 422 `ITEMS_LOCKED_CANCELLED` |
| `DELETE /api/reservations/:id` | A | → 204 |
| `POST /api/jobs/auto-visit` | 헤더 `x-job-secret` | → `{ changed: number }`. `JOB_SECRET`이 비었거나 다르면 401. 여러 번 불러도 같다 |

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

| 파일 | 시그니처 | 규칙(기획서) |
| --- | --- | --- |
| `kst.ts` | `kstDateOf(i: Date): string` · `kstStartOf(date: string): Date` · `kstWallToInstant(wall: string): Date`(`YYYY-MM-DDTHH:mm`) · `addDays(date, n): string` · `kstHourOf(i): number` · `kstWeekdayOf(date): 0..6`(월=0) · `ageOn(birth, today): number` | 날짜는 모두 KST(§8-2). 23:59와 00:01 경계(§13) |
| `period.ts` | `resolvePeriod(preset, today, opts): { from, to }` · `monthWeekOf(date): { year, month, week, start, end }` · `monthWeeksAround(today, n): MonthWeek[]` · `previousPeriod(preset, range): { from, to }` · `bucketsOf(range, unit): { key, from, to, partial }[]` | 주는 월~일, 목요일이 든 달의 주(§8-1). 예: 2026-11-30~12-06 = 12월 1주, 2026-12-28~2027-01-03 = 12월 5주. 앞 기간: 주차는 7일 전, 이번 달은 지난달 같은 날짜, 그 밖은 바로 앞 같은 길이 |
| `inbound.ts` | `normalizeName(s): string` · `classifyDetectedAt(detectedAt, now): 'ok' \| 'TOO_OLD' \| 'IN_FUTURE'` · `namedKey(item): { kstDate, assetId, channel, name }` | 하루·계정·채널·이름으로 1건(§5-1). 이름은 trim만 |
| `detection.ts` | `coveredMinutesByDay(beats: Date[], range, gapMin = 15): Map<string, number>` · `lowDetectionDays(map, thresholdMin = 240): string[]` | 신호가 15분 넘게 비면 중단, 4시간 미만인 날 표시(§5-4) |
| `amount.ts` | `validateItems(items): Item[]`(수량 ≥ 1 정수, 단가 음수 허용) · `amountOf(items): number \| null` · `addItem(items, item): Item[]`(같은 시술이면 수량 +1) | §7-2, §7-4 |
| `reservation-status.ts` | `applyStatusChange(r, req: { to, confirmedAt?, visitDate?, cancelReason?, origin }, today): { patch, audit } \| { error }` · `shouldAutoVisit(r, today): boolean` · `autoVisitPatch(r): { patch, audit }` | 아래 |
| `booking.ts` | `bookingDateOf(r): string \| null` · `isLate(r, today): boolean` · `hasNoAmount(r): boolean` | 예약일: 방문완료는 방문일, 확정 일시가 있으면 그 날짜, 없으면 희망 1순위, 둘 다 없으면 null. 응대 지연: 검토중이고 등록 3일 이상이거나 희망 1순위 날짜가 지남(§7-3). 6단계 계획에서 웹 목업의 같은 함수와 대조한다 |
| `reservation-admin.ts` | `summarize(rs, filter: { from, to, basis, channel }, today): ReservationAdminSummary` · `pageOf(ids, focusId, size = 20): number` | 매출 = 확정 + 방문완료 금액 합, 객단가 = 매출 ÷ 금액 있는 확정·방문완료, 금액 미입력, 검토중 건수·금액, 기간 밖 검토중, 예약일 없는 예약, 현황 막대(방문완료·확정·검토중·취소·노쇼), 노쇼율 = 노쇼 ÷ (방문완료 + 노쇼), 취소율(§7-3, §8-2) |
| `price-match.ts` | `matchItems(concerns, prices: PriceItem[], bookingMonth): Item[]` · `bookingMonthOf(r, today): string` | 시술명이나 찾는 말이 글에 들어 있으면 넣는다(대소문자 무시). 같은 이름에 그 달 이벤트 행이 있으면 이벤트 가격만, 없으면 공통, 공통도 없으면 넣지 않는다. 이벤트 행의 찾는 말이 비면 공통 행의 것으로 찾는다(§7-4) |
| `price-import.ts` | `parsePriceLines(text): { rows: PriceRow[], invalid: { line, reason }[] }` · `dedupeAgainst(rows, existing): { fresh, skipped }` | 탭 또는 쉼표, 마지막 칸이 `YYYY-MM`이면 적용 월, 이름 + 적용 월이 같으면 건너뜀(§7-4) |
| `metrics.ts` | `cards(input, filter): Cards` · `deltas(cur, prev, filter): Deltas` · `funnel(rs, inbound, mode): Funnel` · `ratio(n, d): number \| null` | 인입, 예약 등록, 방문완료·매출·객단가(위쪽 기준), 매출 발생 = 기간에 등록되고 지금 확정·방문완료이며 금액 ≥ 1(등록일 고정), 단계별 인원과 도달 기준, 나누는 수 0이면 null(§8-1, §8-2). 실적 전기 대비는 방문일 기준에서만 |
| `breakdowns.ts` | `byNationality` · `byProcedure` · `byChannel` · `byDemographic` | §8-1 "나눠 보기". 상위 8개국 + 그 외, 직접 항목 묶음, 만 나이 |
| `parse-post.ts` | `postProcess(raw: unknown, today): { fields, flags, formLike, freeText }` · `resolveBirthDate(s)` · `resolvePreferred(s, today)` · `classifyReferral(s)` | 없는 값은 지어내지 않고 빈 값 + 표시, 생년월일이 두 가지로 읽히면 표시, 연도 없는 희망 일시는 오늘 이후 가장 가까운 날짜, 읽힌 항목이 2개 이하면 `formLike = false`(§6-2) |

`applyStatusChange` 규칙(§7-1과 확정된 결정)
- 어느 상태에서든 어느 상태로 간다. 같은 상태로는 아무것도 하지 않는다.
- `confirmed`로: 쓸 확정 일시 = `req.confirmedAt ?? r.confirmedAt`. 없으면 `CONFIRM_NEEDS_DATETIME`. `req.confirmedAt` 없이 기존 확정 일시의 날짜가 오늘보다 앞이면 `CONFIRM_NEEDS_NEW_DATETIME`. `req.confirmedAt`의 날짜가 오늘보다 앞이면 **같은 요청에서** `visited` + `auto_visited = true`가 되고 기록은 `confirmed`(사용자)와 `visited`(자동) 두 줄이다. 그 밖에는 `confirmed`, `visit_date = kstDateOf(confirmedAt)`, `ever_confirmed = true`.
- `visited`로: `visit_date = req.visitDate ?? kstDateOf(r.confirmedAt) ?? (origin === 'inbox' ? today : 오류 VISIT_NEEDS_DATE)`. `ever_visited = true`, `auto_visited = false`.
- `cancelled`로: `cancel_reason = req.cancelReason ?? null`. 그 밖의 상태로 가면 `cancel_reason = null`. 금액과 시술 목록은 어느 전환에서도 지우지 않는다.
- `shouldAutoVisit(r, today) = r.status === 'confirmed' && r.visitDate !== null && r.visitDate < today`. 예약 작업과 위의 즉시 전환이 이 함수 하나를 쓴다. 사람이 취소·검토중으로 바꾼 예약은 조건에 안 맞으므로 다시 바뀌지 않는다.

## 7. 익스텐션

### 7-1. 모듈 방식(지금과 같게)

- 번들러·package.json 없음. 모든 파일은 `(function (root) { … })(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));` 모양이다.
- `lib/*.js`는 순수 함수(DOM·chrome API 없음), `node --test`가 `require`로 읽는다. content script는 `fetch`와 `chrome.storage`를 쓰지 않는다.
- service worker 배선은 새 폴더 `extension/sw/`에 두고 `background.js` 끝에서 `importScripts`로 읽는다. 시험은 `test/background.test.js`의 vm 방식(`makeEnv`)을 그대로 쓴다.

### 7-2. 새 파일

| 파일 | 하는 일 | 읽는 곳 |
| --- | --- | --- |
| `lib/serverconfig.js` | `SERVER_BASE_URL`, `SERVER_ORIGIN_PATTERN`, 경로·한도 상수 | SW, options |
| `lib/kst.js` | `kstDateOf(ms)`, `kstWallToMs`, `msToKstWall`, 표시용 포맷 | SW, content, options |
| `lib/pkce.js` | `makeVerifier(rand)`, `challengeOf(verifier, sha256)`, `buildStartUrl(base, p)`, `parseRedirect(url, state)` | SW |
| `lib/authstate.js` | `authStatus(auth, now): 'out' \| 'in' \| 'expired'`, `needsRefresh(auth, now)`, `applyTokens(auth, res, now)`, `claimsForDisplay(idToken)`(표시용, 검증 아님) | SW, options |
| `lib/inboundq.js` | 대기열: `enqueue`, `seenToday`, `pickBatch`, `applyResults`, `applyFailure`, `dropExpired` | SW |
| `lib/unnamed.js` | 이름 미확인 기록: `onBadge`, `onCandidate`, `closeDue` | SW |
| `lib/sidebarstate.js` | 사이드바 상태와 전이(reducer) | content |
| `lib/resvform.js` | 등록 폼 검증, 확정 일시 입력값 변환, 시술 합계, 카드 표시 문구 | content |
| `sw/server.js` | 서버 호출 한 곳: 토큰 붙이기, 10초 시간 제한, 오류 → `{ ok: false, code }`, 401이면 갱신 후 1회 재시도 | SW |
| `sw/auth.js` | `AUTH_LOGIN`, `AUTH_LOGOUT`, `GET_SERVER_STATUS`, 갱신, 배지 | SW |
| `sw/inbound.js` | 인입 넣기, 보내기, 감지 신호 | SW |
| `sw/reservations.js` | `RESV_*`, `PRICE_*`, `OPEN_WEB` | SW |
| `content/sidebar.js` | 사이드바 틀: `mbx-root` 아래 호스트, 열기·접기, 가장자리 탭, 대화 바뀜·Meta 대화상자 처리, 조회 | content |
| `content/sidebar-views.js` | 화면 그리기: 목록·카드, 카드 상세, 붙여넣기, 등록 폼, 시술·금액 수정 | content |
| `tools/make-dev-build.mjs` | `dist/extension-dev/`에 서버 주소를 `http://localhost:3000`으로 바꾼 사본을 만든다(git 제외 폴더) | 개발자 |

**설정 상수가 사는 곳**: `extension/lib/serverconfig.js`의 `SERVER_BASE_URL` 한 줄과 `extension/manifest.json`의 `host_permissions` 한 줄, 두 곳뿐이다. 지금 값은 자리 표시 `https://inbound.invalid`이고 사용자가 주소를 주면 2.5에서 바꾼다. `test/manifest.test.js`가 두 값이 같은 주소인지 확인한다. Cognito 도메인과 client id는 익스텐션에 없다(4-2). 서버 주소는 설정 화면에서 바꿀 수 없다.

### 7-3. `chrome.storage.local` 새 열쇠 (`defaultState()`에 더한다)

| 열쇠 | 모양 |
| --- | --- |
| `auth` | `{ state: 'out' \| 'in' \| 'expired', idToken, refreshToken, expiresAt, email, name, role, updatedAt }` 기본 `{ state: 'out' }` |
| `inboundQueue` | `[{ id, kind, assetId, channel, name?, count?, detectedAt, createdAt }]` 최대 2000건(넘으면 가장 오래된 것부터 버리고 `dropped`를 올린다) |
| `inboundState` | `{ attempts, nextTryAt, lastOkAt, lastFailAt, lastFailCode, sentNamed, sentUnnamed, dropped, seen: { date, keys: [] }, lastBeatAt, lastBeatOkAt }` |
| `inboundLedger` | `{ entries: [{ id, assetId, channel, count, named, at, closeAt }], pending: [{ channel, at }] }` |
| `priceCache` | `{ items: PriceItem[], fetchedAt }`(10분) |
| `uiPrefs` | `{ sidebarOpen: boolean }` 기본 `false` |

### 7-4. 메시지 종류

응답은 지금처럼 `{ ok: true, … }` 또는 `{ ok: false, code, message? }`. 새 code: `LOGIN_REQUIRED`(auth가 `in`이 아님), `SERVER_DOWN`(네트워크·시간 초과·5xx), `PERMISSION_OFF`, 그리고 서버의 code 그대로(`VALIDATION`, `RATE_LIMITED`, `AI_UNAVAILABLE`, `CONFIRM_NEEDS_DATETIME` 등. `fields`도 그대로).

| type | 보내는 곳 | payload → 응답 |
| --- | --- | --- |
| `GET_UI_PREFS` / `SET_UI_PREFS` | content | `{}` → `{ sidebarOpen }` / `{ sidebarOpen }` |
| `RESV_LIST` | content | `{ assetId, threadId }` → `{ reservations }` |
| `RESV_PARSE` | content | `{ text, source: 'inbox_bubble' \| 'inbox_paste' }` → `{ fields, flags, formLike, freeText, itemsDraft }` |
| `RESV_CREATE` | content | `{ input }`(5-3의 POST 본문) → `{ reservation }` |
| `RESV_STATUS` | content | `{ id, to, confirmedAt? }` → `{ reservation }`(`origin: 'inbox'`는 SW가 붙인다) |
| `RESV_SET_CONFIRMED_AT` | content | `{ id, confirmedAt }` → `{ reservation }` |
| `RESV_SET_ITEMS` | content | `{ id, items }` → `{ reservation }` |
| `PRICE_LIST` | content | `{}` → `{ items, fetchedAt }` |
| `PRICE_MATCH` | content | `{ concerns, bookingMonth }` → `{ items }` |
| `OPEN_WEB` | content | `{ path }`(`/reservations` 또는 `/reservations?focus=<id>`만) → 새 탭 |
| `AUTH_LOGIN` / `AUTH_LOGOUT` | options | `{}` → `{ email, role }` / `{}` |
| `GET_SERVER_STATUS` | options, content | `{}` → `{ auth: 'out' \| 'in' \| 'expired', email, role, queued, oldestQueuedAt, sentNamed, sentUnnamed, lastOkAt, lastFailCode, permission: boolean }` |

- 서버 경로: `RESV_LIST` → `GET …/by-thread`, `RESV_PARSE` → `POST …/parse`, `RESV_CREATE` → `POST /api/reservations`, `RESV_STATUS` → `POST …/:id/status`, `RESV_SET_CONFIRMED_AT` → `PATCH …/:id`(`{ confirmedAt, origin: 'inbox' }`), `RESV_SET_ITEMS` → `PUT …/:id/items`, `PRICE_LIST` → `GET /api/price-items`, `PRICE_MATCH` → `POST …/match`.
- `lib/settings.js`의 `CONTENT_TYPES`·`OPTIONS_TYPES`·`BOTH_TYPES`에 더한다. 토큰은 어떤 응답에도 넣지 않는다.
- **`UNQUEUED_TYPES`에 넣는 것**: `RESV_*`, `PRICE_*`, `AUTH_LOGIN`, `AUTH_LOGOUT`. 서버 호출이나 로그인 창을 기다리는 동안 직렬 큐(Slack 경로가 쓰는 큐)를 잡지 않는다. 저장소 읽기·쓰기만 짧게 `runSerial` 안에서 한다(`SEND_TEST_SLACK`과 같은 방식).
- 기존 `OPEN_OPTIONS`의 `OPTIONS_SECTIONS`에 `'account'`를 더한다(메뉴 "로그인·기록").

### 7-5. 기존 코드에서 건드리는 곳

| 파일 | 바꾸는 것 | 바꾸지 않는 것 |
| --- | --- | --- |
| `background.js` | ① `defaultState()`에 7-3의 열쇠 ② `MBX.sw = { handlers, runSerial, loadState, saveState, readFullSettings, slackReady, liveInboxPaths, onTick: [], onHandled: [] }`를 만들고 끝에서 `importScripts('sw/…')` ③ `handlers.LIST_CANDIDATE`에서 검증 뒤, `onListCandidate` **앞에** `MBX.sw.inbound.onCandidate(…)` 한 줄(try/catch) ④ `compareBadges`의 이벤트 반복문에서 `onBadgeEvent` 앞에 `MBX.sw.inbound.onBadge(ev)` 한 줄(try/catch) ⑤ 메시지 처리 사슬과 1분 알람 처리의 `releaseAndFlush` 호출 뒤에 `onHandled`·`onTick`을 부르는 한 줄씩(아래 직렬 큐 규칙) ⑥ `setActionBadge`가 Slack 쪽 값을 기억하고 실제 표시는 `Slack 값 \|\| (auth.state === 'expired' ? '!' : '')`, 풍선말은 `chrome.action.setTitle`("로그인 필요") ⑦ `UNQUEUED_TYPES`, `OPTIONS_SECTIONS` | `routeInQueue`, `onBadgeEvent`, `onListCandidate`, `enqueue`, `flushPass`, `flushQueue`, `releaseAndFlush`의 본문. `lib/combine.js`, `lib/slack.js`, `lib/badge.js` 전체 |
| `lib/settings.js` | 메시지 허용 목록 | 나머지 |
| `lib/status.js` | `HOST_ORIGINS`에 서버(5곳), `serverStatus(st)` 칩, `startSteps`에 `login`(6단계). 로그인한 브라우저에서는 `account` 단계를 건너뛸 수 없다 | 기존 세 칩의 판정 |
| `options/*` | 메뉴 "로그인·기록"(`sec-account`), 서버 칩, 6단계, 5곳 | 기존 메뉴의 동작 |
| `content/composer.js` | 도구 막대에 [예약] 버튼과 건수, `root.sidebar.toggle()` 호출 | 전송·번역 흐름 |
| `content/bubbles.js` | 액션 줄에 [예약 등록], 누르면 그 말풍선 글만 읽어 `root.sidebar.fromBubble(id, text)` | 번역·복사 |
| `manifest.json` | `permissions`에 `identity`, `host_permissions`에 서버, `key`, `content_scripts.js`에 새 파일 | 클립보드 읽기 권한은 더하지 않는다 |

- **직렬 큐 규칙**(어기면 교착되거나 Slack 경로가 10초씩 밀린다)
  - ③ ④의 `inbound.onCandidate`, `inbound.onBadge`는 직렬 큐 **안에서** 불린다. `loadState`·`saveState`만 쓴다. `fetch`와 `runSerial`을 부르지 않는다.
  - `MBX.sw.onHandled`(메시지 하나를 처리하고 응답을 보낸 뒤)와 `MBX.sw.onTick`(1분 알람)의 함수들은 직렬 큐 **밖에서**, 기존 `releaseAndFlush`를 부른 다음 기다리지 않고 부른다. `flushInbound`, 토큰 갱신, 감지 신호, `closeDue`는 여기서만 돈다. 저장소를 만질 때만 스스로 `runSerial`을 짧게 쓴다.
  - 서버 호출의 실패는 이 안에서 삼킨다. 기존 처리 사슬로 예외가 올라가지 않는다.
- 고쳐야 하는 기존 시험(같은 작업에서 고친다): `test/manifest.test.js`(권한·host 목록, 2.4), `test/status.test.js`(`startSteps` 5→6, 2.3), `test/options-helpers.test.js`(`SECTIONS`, 2.3), `test/settings.test.js`(허용 목록, 2.2), `test/bubbles.test.js`·`test/toolbar.test.js`(버튼 추가, 4.9·4.11). 그 밖의 기존 시험은 한 줄도 고치지 않고 통과해야 한다. 로그인한 적 없는 상태(`auth.state === 'out'`)에서는 배지와 Slack 동작이 지금과 완전히 같다.

### 7-6. 인입

- **이름 있는 인입**: `LIST_CANDIDATE`가 검증을 지나면 Slack 설정과 관계없이 `{ kind: 'named', assetId, channel, name: sender.trim(), detectedAt: at }`을 넣는다. 조건은 `auth.state`가 `in` 또는 `expired`인 것 하나다(`out`이면 보낼 곳이 없으므로 넣지 않는다). 같은 `kstDate|assetId|channel|name`이 오늘 이미 들어갔으면(`inboundState.seen`) 넣지 않는다. 미리보기는 넣지 않는다.
- **알림 담당 브라우저** = `MBX.slackConfigState(settings) === 'ok'`. 이름 미확인과 감지 신호는 이 브라우저만 다룬다. 이름 미확인 기록도 `auth.state`가 `out`이면 만들지 않는다.
- **이름 미확인 기록**(`lib/unnamed.js`): Slack 대기열을 읽지 않고, 같은 두 신호를 따로 센다. 기록은 알림이 만들어질 때(배지 이벤트가 올 때) 생기고 Slack 전송 성공 여부와 무관하다.
  - `onBadge(ev)`, `kind !== 'away'`: `{ count, named: 0, closeAt: now + HOLD_MS + SUPPLEMENT_WINDOW_MS }`를 만든다. 같은 채널에 `HOLD_MS` 안의 `pending` 이름이 있으면 하나를 가져와 `named = 1`로 시작한다.
  - `onBadge(ev)`, `kind === 'away'`: `{ count, named: 0, closeAt: now }`. 이름을 받지 않는다.
  - `onCandidate(c)`: 같은 채널의 열린 기록 중 가장 오래되고 `named < count`인 것에 `named += 1`. 없으면 `pending`에 넣는다(`HOLD_MS` 뒤 버림). 그 이름이 오늘 이미 들어가(`seen`) 대기열에 넣지 않는 경우에도 이 계산은 한다.
  - `closeDue(now)`: `closeAt`이 지난 기록마다 `count - named`가 1 이상이면 `{ kind: 'unnamed', count: 그 값, detectedAt: at }`을 대기열에 넣고 기록을 지운다.
  - 기획서 §5-2의 네 예: 건수 3 + 2분 안 이름 1 → 2 / 건수 3과 이름 1이 처음부터 합쳐짐 → 2 / 자리 비운 사이 N → N / 이름만 → 0.
  - `closeDue`는 메시지를 처리할 때마다, 1분 알람마다, service worker가 뜰 때 부른다(타이머에 기대지 않는다).
- **보내기**(`sw/inbound.js`): 넣은 직후와 1분 알람마다 `flushInbound()`를 부른다. 자기만의 진행 중 약속 하나로 합치고, `releaseAndFlush`가 기다리지 않는다. 한 번에 100건, 10초 제한. 실패하면 `INBOUND_RETRY_DELAYS_MS = [30000, 120000, 600000, 1800000, 3600000]`(이후 1시간 반복)으로 `nextTryAt`을 민다. `createdAt`에서 72시간(`INBOUND_TTL_MS = 259200000`)이 지난 항목은 버린다.
- **감지 신호**: 1분 알람에서 `now - lastBeatAt >= 5분`이고, 알림 담당 브라우저이고, `auth.state === 'in'`이고, 감지 담당 탭이 살아 있을 때(`now - watcherState.lastHeartbeat <= OWNER_TIMEOUT_MS`)만 보낸다. `channelsOpen`은 대상 계정의 살아 있는 수신함 탭 경로에서 낸다: `instagram_direct` → 인스타그램, `wec` → 왓츠앱, `all` → 둘 다(`content/watcher.js`의 `LIST_PATHS`와 같다). 실패해도 보관하지 않는다.

### 7-7. 사이드바

```js
// content 메모리에만 둔다(탭을 닫으면 사라진다). 대화는 최근 50개까지.
state = { open, hiddenByDialog, threads: { [assetId + '|' + threadId]: thread } }
thread = {
  view: 'list' | 'detail' | 'paste' | 'form' | 'items',
  list: { status: 'idle' | 'loading' | 'ok' | 'login' | 'error', items: Reservation[], fetchedAt },
  detailId, cardUi: { [id]: { confirmOpen, confirmedAtInput, busy, error } },
  paste: { text, error } | null,
  form: { source, rawText, fields, flags, formLike, freeText, items, confirmedAtInput, memo, channel, busy, error } | null,
  pendingBubble: { text } | null,        // 폼을 쓰는 중에 다른 말풍선을 눌렀을 때의 세 가지 선택
  itemsEdit: { id, items, busy, error } | null }
```

- 조회는 `content/sidebar.js`의 `lookup(assetId, threadId)` 한 함수만 한다(0단계 결과에 따라 이름·전화번호 검색으로 바뀔 수 있다). 부르는 때: 사이드바가 열려 있고 대화가 바뀌었을 때, 접혀 있다가 열었을 때, 저장·상태 변경 뒤, [다시 시도]. 접혀 있으면 부르지 않는다. [예약] 버튼과 가장자리 탭의 숫자는 `list.status === 'ok'`인 대화에만 붙인다.
- Meta 대화상자(`sel.dialogOpen()`)가 열리면 호스트와 가장자리 탭을 `hidden`으로만 바꾸고 상태는 그대로 둔다. 로그인·보안 확인 화면(`sel.blockedScreen()`)이면 지운다.
- 그리는 곳은 `util.host()`(`mbx-root`의 Shadow DOM) 안의 `position: fixed` 요소, 너비 340px. `inject.shieldEvents`를 건다.
- 채널은 `sel.channelFromPath`로 읽고, `all`이면 폼에서 고르게 한다(고르지 않으면 저장 불가).
- 화면 문구와 배치는 익스텐션 목업(`extension-update-mockup.html`의 `mode`: `view`, `loading`, `fail`, `paste`, `form`, `edit`)을 따른다.

## 8. 단계별 작업 개요

작업 하나 = 구현 세션 하나(파일 3~5개, 코드와 시험 합쳐 600줄 안팎). 꼬리표: `[local]` 로컬에서 끝까지 확인 가능, `[needs: …]` 그것이 있어야 확인 가능. 순서: 모든 `[local]`을 번호 순으로 먼저 하고, `[needs]`는 준비되는 대로 한다. `[needs]` 작업도 코드와 설정은 지금 써 둘 수 있다. 그때는 "작성만 했고 배포·확인하지 않았다"로 보고하고 ledger에 완료로 적지 않는다. 단계 계획 작성자는 이 목록을 그대로 쪼개거나 합치되 파일 이름과 계약은 바꾸지 않는다.

**1단계 서버 뼈대 (9)**
1.1 [local] `dashboard/` 뼈대: Next 15, pnpm, vitest 두 project, lint, docker compose, `.env.example`, `/api/health` — 의존 없음
1.2 [local] `db/client.ts`, `scripts/migrate.ts`, `0001_users.sql`, `db/types.ts`, DB 시험 도우미 — 1.1
1.3 [local] `domain/kst.ts`와 시험 — 1.1
1.4 [local] `lib/config.ts`, `lib/auth/verifier.ts`, `identity.ts`, `server/errors.ts`, `server/http.ts`, `lib/log.ts`, `scripts/dev-keys.ts`. 닫힌 실패 시험 — 1.2
1.5 [local] 로컬 로그인: `/api/dev/login`, `/api/auth/{login,callback,refresh,logout}`의 로컬 분기, `/api/me`, `repos/users.ts`, 로그인 화면과 `(app)/layout.tsx` — 1.4
1.6 [local] `lib/auth/oauth.ts`(Cognito 주소 만들기, 토큰 교환·갱신)와 가짜 HTTP 시험, `scripts/check-prod.mjs` — 1.4
1.7 [local] `/api/auth/extension/{start,token,refresh,logout,callback}`와 로컬 분기 — 1.6
1.8 [needs: AWS, Google, hostname] `amplify/`(defineAuth, Google, 그룹, pre sign-up), `amplify.yml`, 비밀값 읽기, 배포 절차. 작성만 하고 "배포하지 않음"으로 보고 — 1.7
1.9 [needs: AWS] Postgres 만들기와 SSR에서 접속 확인(9장 Q1), 운영 마이그레이션 절차 — 1.8

**2단계 익스텐션 로그인 (5)**
2.1 [local] `lib/serverconfig.js`, `lib/pkce.js`, `lib/authstate.js`, `lib/kst.js`와 시험
2.2 [local] `background.js`의 `MBX.sw`·배지·`defaultState`, `sw/server.js`, `sw/auth.js`, `lib/settings.js` — 2.1
2.3 [local] 설정 화면 "로그인·기록", 서버 칩, 6단계·5곳, `lib/status.js`, `options/helpers.js` — 2.2
2.4 [local] `manifest.json`(`identity`, 자리 표시 host), `test/manifest.test.js`, `tools/make-dev-build.mjs`. 로컬 서버(1.7)와 실제 Chrome으로 하는 로그인 한 바퀴는 사람이 확인할 항목으로 적어 둔다(구현 세션은 하지 못한다) — 2.2, 1.7
2.5 [needs: hostname, AWS, Google] `key` 만들기(개인 키는 저장소 밖), 실제 주소 넣기, Cognito가 `chromiumapp.org` 콜백을 받는지와 두 번째 PC의 ID 확인, 안 되면 `EXT_AUTH_RELAY`

**3단계 인입 (8)**
3.1 [local] `0002_inbound.sql`, `domain/inbound.ts`, `repos/inbound.ts`, `POST /api/inbound/batch`와 시험(중복, KST 경계, 같은 번호 두 번) — 1.4
3.2 [local] `POST /api/inbound/heartbeat`, `domain/detection.ts`, `GET /api/analytics/inbound-daily` — 3.1
3.3 [local] `lib/inboundq.js`와 시험(재시도, 72시간, 오늘 본 이름) — 2.1
3.4 [local] `lib/unnamed.js`와 시험(네 예, 마감, pending 만료) — 2.1
3.5 [local] `sw/inbound.js`와 `background.js`의 두 줄, 배선 시험(Slack 끈 브라우저도 이름 있는 인입을 보냄, 알림 담당만 미확인·감지 신호, 서버가 죽어도 Slack 알림이 그대로) — 3.3, 3.4, 2.2
3.6 [local] 설정 화면의 인입 기록 카드와 "서버로 보내는 것" 안내 — 3.5, 2.3
3.7 [local] 웹 확인 화면: 날짜별 인입 표(`(app)/analytics`의 첫 판) — 3.2, 1.5
3.8 [needs: real Meta screen, hostname] 실제 수신함에서 인입이 쌓이는지, 인스타그램 탭에서 이름이 잡히는지(0단계)

**4단계 예약 등록 (13)**
4.1 [local] `0003_reservations.sql`, `db/types.ts`, `domain/amount.ts`, 예약 zod 스키마 — 1.4
4.2 [local] `domain/reservation-status.ts`와 시험(자동 방문완료 경계, 지난 날짜 확정, 다시 확정) — 4.1
4.3 [local] `repos/reservations.ts`(`findByThread` 포함), 만들기·대화 조회·상세 핸들러와 경로, 변경 기록 — 4.1
4.4 [local] 상태 변경·`PATCH`·시술 넣기 핸들러와 경로, 변경 기록 시험 — 4.2, 4.3
4.5 [local] `lib/ai/form-parser.ts`, `fake.ts`, `prompt.ts`, `domain/parse-post.ts`, 가짜 폼 묶음 10종(기획서 §13), 호출 제한, `POST /api/reservations/parse` — 4.1
4.6 [needs: AI key] `lib/ai/anthropic.ts`, 약관 확인, `scripts/ai-fixtures.ts`로 실제 읽기 확인 — 4.5
4.7 [local] `lib/sidebarstate.js`, `lib/resvform.js`와 시험 — 2.1
4.8 [local] `sw/reservations.js`와 허용 목록, 시험 — 2.2, 4.4
4.9 [local] `content/sidebar.js` 틀, [예약] 버튼(`composer.js`), 가장자리 탭, 대화상자에서 숨김, 조회 규칙 시험 — 4.7, 4.8
4.10 [local] `content/sidebar-views.js` 목록·카드·상태 버튼·확정 일시 칸, 로그인 전·서버 끊김 화면 — 4.9
4.11 [local] 붙여넣기 화면과 등록 폼, [예약 등록](`bubbles.js`), 세 가지 선택, 이어 붙이기 — 4.10
4.12 [local] 카드 상세, [웹에서 열기], [웹 예약 관리 열기] — 4.10
4.13 [needs: real Meta screen] 사이드바가 무엇을 덮는지, 좁은 창, 받은·보낸 말풍선 구분, 고객 이름 읽기(0단계)

**5단계 가격표 (5)**
5.1 [local] `0004_price_items.sql`, `domain/price-match.ts`, `domain/price-import.ts`와 시험 — 4.1
5.2 [local] 가격표 API 전부와 `parse` 응답의 `itemsDraft` 연결 — 5.1, 4.5
5.3 [local] 웹 가격표 화면: 표에서 고치기, 필터, 검색, 한 줄 추가, 여러 줄 붙여넣기 — 5.2
5.4 [local] 엑셀·CSV 올리기(`parse-file`) — 5.3
5.5 [local] 익스텐션: `PRICE_LIST`·`PRICE_MATCH`, 등록 폼의 시술·매출 칸, [시술·금액 수정] 화면 — 5.2, 4.11

**6단계 예약 관리 화면 (9)**
6.1 [local] `domain/period.ts`와 시험(주차 예시 두 개 포함) — 1.3
6.2 [local] `domain/booking.ts`, `domain/reservation-admin.ts`와 시험 — 6.1, 4.1
6.3 [local] `GET /api/reservations`(탭, 검색, 쪽 나눔, `focusId`), `GET …/summary` — 6.2, 4.3
6.4 [local] 웹: 위쪽 필터, 숫자 카드, 예약 현황 막대 — 6.3
6.5 [local] 웹: 목록 표, 상태 탭, 검색, 쪽 나눔 — 6.4
6.6 [local] 웹: 예약 상세(항목 수정, 상태, 취소 사유, 원문, 변경 기록), 삭제(관리자) — 6.5, 4.4
6.7 [local] 웹: 시술·매출 편집, 웹 등록(폼 붙여넣기 → 등록 패널 → 저장 뒤 그 예약 열기) — 6.6, 5.2
6.8 [local] `/api/jobs/auto-visit` 핸들러와 시험(경계, 여러 번 불러도 같음, 비밀값 없으면 401) — 4.2
6.9 [needs: AWS] `amplify/jobs/auto-visit`(매일 00:05 KST에 6.8의 경로를 부른다) — 6.8, 1.8

**7단계 분석 화면 (7)**
7.1 [local] `domain/metrics.ts`와 시험(등록일·방문일, 0으로 나누기, 매출 발생, 전기 대비) — 6.1
7.2 [local] `repos/analytics.ts`: 날짜별 인입·미확인·예약·매출, 요일×시간, 감지 시간 — 3.2, 4.1
7.3 [local] `domain/breakdowns.ts`와 쿼리 — 7.2
7.4 [local] `GET /api/analytics` 조립과 시험 — 7.1, 7.3
7.5 [local] 웹: 필터, 숫자 카드 두 묶음, 알림 줄 — 7.4
7.6 [local] 웹: 날짜별 인입 막대(음영), 날짜별 매출과 방문, 요일×시간 표 — 7.5
7.7 [local] 웹: 단계별 인원, 나눠 보기 네 탭, 아래쪽 표 — 7.5

**8단계 문서 (3)**
8.1 [local] `PRODUCT.md`, `docs/etc/meta-inbox-extension-implementation-spec.md`(기획서 §10의 표)
8.2 [local] `docs/etc/meta-inbox-extension-ui-revision-spec.md`, `…-manual-checks.md`(기획서 §13)
8.3 [local] 운영 가이드: 설치와 ID가 바뀌는 점, 탭 두 개 열기, 붙여넣기 주의, 관리자 지정

**막혀 있는 것**(7개): 1.8, 1.9, 2.5, 3.8, 4.6, 4.13, 6.9. 나머지 52개는 로컬에서 끝까지 간다. 0단계(실제 화면 확인)는 사용자가 한다.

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
| Q11 | 읽힌 항목이 2개 이하면 "예약폼으로 보이지 않습니다" | 2개. 4단계 계획에서 목업과 대조 |
| Q12 | 여러 곳에서 같은 예약을 동시에 고치면 나중 것이 이긴다(버전 검사 없음) | 그대로 둔다 |
| Q13 | 예약 작업의 cron 시간대(UTC로 보고 `5 15 * * ? *`) | 배포 때 확인 |
| Q14 | 실적 전기 대비를 데이터 시작 14일 안에는 숨길지(기획서 §8-1) | 숨기지 않는다. 앞 기간 데이터가 없을 때만 뺀다 |
| Q15 | `GET /api/analytics` 응답의 안쪽 모양은 이 문서가 정하지 않았다(최상위 키만 고정) | 7단계 계획이 `domain/metrics.ts`의 타입으로 정한다. 웹만 쓰므로 익스텐션과 맞출 것이 없다 |
| Q16 | Cognito 도메인과 client id를 익스텐션에 두지 않고 서버에만 둔다(지휘 문서의 상수 목록과 다르다) | 서버에만 둔다(4-2). 익스텐션의 설정 상수는 서버 주소 하나 |
