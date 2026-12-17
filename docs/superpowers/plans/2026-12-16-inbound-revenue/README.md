# 구현 지휘 문서: 고객 인입·예약·매출 분석

## 2026-12-17 사용자 결정

로컬은 테스트 전용으로 개발 서버의 메모리만 쓴다. 별도 DB 서버를 설치하거나 시작하지 않는다. 개발 서버가 종료되면 입력 데이터도 사라진다. 기존 SQL과 저장소는 메모리에서 동작하는 코드에 재사용한다. 운영 저장소는 미정이며 Amplify 연결과 배포는 보류한다. 아래의 PostgreSQL 운영 구성과 별도 DB 시험 절차는 이전 설계 기록이다. 이 결정이 이전 계획보다 우선한다.

- 기획서(기준): `docs/superpowers/specs/2026-12-15-inbound-revenue-analytics-design.md`
- 핸드오프: `docs/superpowers/handoffs/2026-12-16-inbound-revenue-handoff.md`
- 목업(확정, 고치지 않음): `docs/superpowers/mockups/inbound-revenue-mockup.html`, `docs/superpowers/mockups/extension-update-mockup.html`
- 진행 기록(ledger): `.superpowers/sdd/README/progress.md` (git에 올라가지 않는 작업 폴더)
- 이 폴더의 문서: `00-architecture.md`(구조·규약), `NN-<단계>.md`(단계별 구현 계획)

새 세션이 이어받을 때는 이 문서 → ledger → `00-architecture.md` → 다음 단계 계획 순서로 읽는다. ledger에 `complete`로 적힌 작업은 다시 시키지 않는다.

## 역할 (사용자 지시, 2026-12-17)

| 역할 | 모델 |
| --- | --- |
| 지휘 | Astra 6.3 (`gpt-6.3-astra`) |
| 서브에이전트(계획·구현·검토) | Sol 6.2 (`gpt-6.2-sol`) |

- 서브에이전트를 보낼 때마다 모델을 명시한다.
- 구현은 작업 단위로 나누고, 작업 하나는 새 세션(서브에이전트) 하나가 맡는다.
- **어느 세션도 context의 50%를 넘기지 않는다.** 작업은 그 안에 끝나도록 작게 나눈다(대략 파일 3~5개, 새 코드와 시험 합쳐 600줄 안팎). 구현 세션이 절반에 가까워지면 지금까지 한 일을 보고 파일에 적고 `PARTIAL`로 끝내며, 지휘 세션이 새 세션에 이어서 시킨다. 지휘 세션도 절반에 가까워지면 ledger와 이어받기 메모를 남기고 새 세션으로 넘긴다.

## 모든 작업에 적용하는 규칙

1. 사용자에게는 한국어로 답한다. 화면 글자는 한국어다.
2. `app/`, `web/`, `chrome-extension/`, `mac/`은 동결된 옛 코드다. 건드리지 않는다.
3. `PRODUCT.md`, `docs/etc/` 아래 기획서, 두 목업은 8단계 전에는 고치지 않는다.
4. LINE 대시보드(`/Users/jeontaejeong/Documents/Coding/CB/CB_LINE_MANAGE/linemessagedashboard/`)는 읽기만 한다.
5. 커밋은 `feat/meta-inbox-extension` 브랜치에 로컬로만 한다(사용자 허락, 2026-12-16). 구현 세션이 작업 단위로 커밋하고, 검토에서 나온 수정은 새 커밋으로 더한다. **푸시는 하지 않는다.** `.pem` 같은 비밀 파일은 커밋하지 않는다.
6. Dev note에 쓰지 않는다. 사용자 이름·이메일·프로젝트 내용을 외부 서비스로 보내지 않는다.
7. 익스텐션 금지 사항(기획서 4장·10장): 상담사가 누르지 않은 말풍선을 읽지 않는다. 대화를 자동으로 열거나 누르거나 스크롤하지 않는다. Meta DOM을 바꾸지 않는다. 외부 요청은 service worker만 한다. AI 키는 익스텐션에 넣지 않는다.
8. 서버가 죽거나 로그인이 없어도 Slack 알림, 번역, 번역 전송은 그대로 돌아야 한다. 기존 시험(`node --test extension/test/*.test.js`, 기준선 323건 통과)이 계속 통과해야 한다.
9. 로그인 검사는 닫힌 쪽으로 실패한다. 개발용 우회는 운영 빌드에서 닿을 수 없어야 한다. 서버 로그에 폼 원문, 이름, 전화번호를 남기지 않는다.
10. 로컬에서만 시험한 것은 "배포하지 않았고 실제 Cognito·Meta 화면에서 확인하지 않았다"고 보고한다. 끝났다고 적지 않는다.

## 단계 (기획서 12장)

| 단계 | 내용 | 계획 파일 | 막힌 것 |
| --- | --- | --- | --- |
| 0 | 실제 Meta 화면 확인 | (사용자) | 실제 화면이 있어야 한다 |
| 1 | 서버 뼈대 | `01-server-skeleton.md` | 배포는 AWS 계정·Google OAuth·고정 주소가 있어야 한다(2026-12-16 현재 넷 다 없음. 로컬에서 먼저 만든다) |
| 2 | 익스텐션 로그인 | `02-extension-login.md` | Cognito 주소·클라이언트 번호, 고정 주소, `key` |
| 3 | 인입 | `03-inbound.md` | |
| 4 | 예약 등록 | `04-1-reservation-server.md`(서버, 구조 문서 4.1–4.8과 6.8) · `04-2-reservation-sidebar.md`(익스텐션, 4.9–4.16) | AI 키(실제 읽기 확인) |
| 5 | 가격표 | `05-price-table.md` | |
| 6 | 예약 관리 화면 | `06-reservation-admin.md` | |
| 7 | 분석 화면 | `07-analytics.md` | |
| 8 | 기획서·운영 가이드 갱신 | `08-docs.md` | |

단계 계획은 그 단계를 시작하기 직전에 쓴다(앞 단계에서 만든 코드를 보고 써야 하므로).
