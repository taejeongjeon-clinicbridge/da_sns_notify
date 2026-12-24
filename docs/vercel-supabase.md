# Vercel과 Supabase 운영 연결

**운영 설정을 준비한 상태다.** 실제 프로젝트 연결, 운영 데이터 이전, 로그인 시험과 배포는 아직 진행하지 않았다. 평소 개발에는 [로컬 안내](inbound-revenue-guide.md)를 사용한다. `pnpm dev`는 메모리에만 저장하며 서버를 재시작하면 테스트 자료가 사라진다.

| 담당 | 설정 |
| --- | --- |
| 웹·API | Vercel의 Next.js 프로젝트. Root Directory는 `dashboard`, 함수 기본 리전은 서울 `icn1` |
| 인증 | Supabase Auth의 Google 로그인. 회사 이메일을 확인하고 별도 지정이 없으면 상담사로 처리 |
| 데이터 | Supabase PostgreSQL의 `sns_notify` 스키마. 고객 자료는 서버 API를 통해서만 접근 |
| 예약 방문완료 | Vercel Cron에서 매일 한국 시간 00시 05분 실행 요청. 로컬에서는 자동으로 실행하지 않음 |

## 1. Supabase 프로젝트와 데이터

새 프로젝트는 Vercel 함수와 가까운 지역에 둔다. [Supabase 연결 안내](https://supabase.com/docs/guides/database/connecting-to-postgres)에 따라 Connect에서 용도별 URL을 구한다. 프로젝트가 제공하는 원래 호스트 이름을 사용하고 TLS 인증서 검증을 유지한다. 비밀번호에 포함된 특수문자는 URL 인코딩한다.

- `DATABASE_URL`은 Vercel 서버가 쓰는 Transaction pooler 주소다. 기본 포트는 6543이다.
- `DIRECT_URL`은 스키마를 적용할 때만 쓰는 직접 연결 주소다. IPv4만 가능하면 5432 Session pooler를 쓴다. 암호는 명령 이력에 남지 않게 비밀값 관리 도구로 설정한다.
- 운영 DB를 적용할 환경에서 대상 프로젝트와 호스트를 확인한 뒤 `dashboard/`에서 `pnpm db:migrate`를 한 번 실행한다. Vercel 빌드마다 자동 실행하지 않는다. 기존 메모리나 다른 DB의 자료는 복사되지 않는다.
- `sns_notify`와 `sns_notify_auth`를 [Data API 공개 스키마](https://supabase.com/docs/guides/api/securing-your-api)에 추가하지 않는다. DB 암호와 비밀키는 확장 프로그램이나 공개 환경 변수에 넣지 않는다.

## 2. Google 로그인과 권한

1. [Google 로그인 설정](https://supabase.com/docs/guides/auth/social-login/auth-google)에서 Google의 승인된 리디렉션 주소를 Supabase가 표시한 `https://<프로젝트 ID>.supabase.co/auth/v1/callback`으로 지정한다. Google 클라이언트 ID와 비밀값은 Supabase의 Google 제공자 설정에 넣는다. 회사용 Google 로그인만 활성화하고 사용하지 않는 이메일·익명 가입은 끈다.
2. [가입 전 검사 SQL](../dashboard/supabase/before-user-created.sql)의 도메인과 서버의 `ALLOWED_EMAIL_DOMAIN`을 일치시킨다. SQL Editor에서 적용하고 [Before User Created 훅](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)으로 `sns_notify_auth.before_user_created`를 지정한다. SQL만 적용하면 훅은 실행되지 않는다.
3. Site URL은 고정된 Vercel 운영 주소로 정한다. [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)에 아래 두 패턴을 실제 도메인으로 바꿔 등록한다. 로그인 시도마다 바뀌는 state 값에만 와일드카드를 사용한다. 확장 프로그램용 주소는 서버가 확인한다.

```text
https://dashboard.example.com/api/auth/callback?state=*
https://dashboard.example.com/api/auth/extension/callback?state=*
```

4. 관리자에게만 신뢰할 수 있는 관리 도구에서 Supabase Auth 사용자의 `app_metadata.role`을 `admin`으로 지정한다. 사용자가 수정할 수 있는 `user_metadata`에는 권한을 두지 않는다. 권한 변경 후 다시 로그인한다. 기존 인증 서비스의 계정은 이메일만으로 합치지 않으므로 자료를 옮길 때 사용자 식별자와 변경 이력을 매핑한다.

## 3. Vercel 프로젝트 설정

[환경 변수 예시](../dashboard/.env.vercel.example)를 참고해 Production 환경에 값을 등록한다. `APP_ORIGIN`은 끝에 슬래시가 없는 HTTPS 주소이며 `SUPABASE_URL`은 프로젝트의 HTTPS 주소다. `SUPABASE_PUBLISHABLE_KEY`에는 해당 프로젝트의 공개용 키를 사용한다. 로컬 개발 키와 운영 비밀값을 섞지 않는다. 미리보기 배포에는 테스트 전용 프로젝트를 분리한다.

[자동 방문완료 일정](../dashboard/vercel.json)은 UTC 15시 05분에 `GET /api/jobs/auto-visit`을 호출한다. `CRON_SECRET`에 예측할 수 없는 32자 이상의 값을 설정한다. [Vercel이 보내는 인증 헤더](https://vercel.com/docs/cron-jobs/manage-cron-jobs)를 확인한 뒤 처리한다. 수동 POST는 별도로 설정한 `JOB_SECRET`과 `x-job-secret`을 쓴다. 실패한 경우 실행 기록을 확인하고 재호출한다. 이미 방문완료인 예약은 다시 변경하지 않는다.

### 외부 매출 조회 API

`GET /api/external/revenue`는 Apps Script 같은 외부 프로그램에 매출 합계와 날짜별 매출을 돌려준다. 고객 정보는 포함하지 않는다. Production에 32자 이상의 `REVENUE_API_KEY`를 등록하고 `Authorization: Bearer <키>` 헤더로 호출한다. 키를 주소에 넣지 않는다.

| 조건 | 값 | 생략하면 |
| --- | --- | --- |
| `from`, `to` | `YYYY-MM-DD`, 함께 지정하며 최대 366일 | 이번 달 1일부터 오늘까지(한국 시간) |
| `basis` | `visit` 방문일, `registered` 등록일 | `visit` |
| `channel` | `all`, `instagram_direct`, `wec` | `all` |

`total.revenue`는 분석 화면과 같이 방문완료 예약의 금액만 더한다. 분석 화면의 기본 기준은 등록일이므로 비교할 때 기준을 맞춘다. 확정 예약의 금액과 건수는 `total.confirmedRevenue`, `total.confirmed`에 따로 담는다. `basis=registered`일 때 `revenue + confirmedRevenue`가 예약 관리 화면(등록일 기준)의 매출과 같다.

## 4. 확장 프로그램과 배포 전 확인

저장소 최상위에서 아래 예시의 주소를 실제 운영 주소로 바꿔 실행한다. 고정 ID가 필요하면 배포할 확장 프로그램의 공개 키와 설치 방식을 먼저 확정한다.

```sh
node extension/tools/make-dev-build.mjs --server https://dashboard.example.com --out dist/extension-vercel
```

Chrome에서 사본을 불러온 뒤 `EXT_REDIRECT_URIS`에 `https://<실제 확장 ID>.chromiumapp.org/auth`를 등록한다. 주소가 여러 개면 쉼표로 구분한다. 변경한 환경 변수는 새 배포에 적용한다.

배포할 때는 빌드·유형 검사·자동 시험과 운영 인증 차단 검사를 거친 뒤 [수동 확인 목록](etc/meta-inbox-extension-manual-checks.md)으로 실제 흐름을 확인한다. 회사 외 계정 거부, 상담사와 관리자 권한 차이, 로그인 갱신과 로그아웃, 예약 저장 후 재조회, 중복 등록, 예약일 경계, Cron 인증을 포함한다. 실제 AI 호출은 별도 연결 작업이 남아 있다.
