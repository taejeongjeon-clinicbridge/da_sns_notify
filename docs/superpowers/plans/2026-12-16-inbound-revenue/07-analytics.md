# 07. 분석 화면 구현 계획

[기획서 §5·8·13](../../specs/2026-12-15-inbound-revenue-analytics-design.md), [웹 목업](../../mockups/inbound-revenue-mockup.html), [구조 문서 §5-2·5-4·6·8](00-architecture.md), [6단계 기간 계산](06-reservation-admin.md#61-기간-계산)을 따른다. 상담사와 관리자가 로그인한 웹에서 인입·예약·매출과 감지 시간을 조회한다.

로컬 개발 서버는 기존 메모리 저장소를 쓴다. 서버를 내리면 데이터가 사라진다. Vercel과 Supabase 배포는 별도 진행한다. 아래 시험은 구현할 회귀 사례다. 일반 구현 후 시험 실행은 사용자 작업 지침을 따른다. 저장소·경로 시험은 메모리 연결을 사용한다. 작업별로 변경 경로를 명시해 로컬 커밋한다. 이하 코드 경로는 모두 `dashboard/` 기준이다.

## 날짜와 API 계약

`GET /api/analytics`는 `route('counselor', analyticsQuerySchema, analyticsHandler)`로 연결한다. `preset=last7|last30|thisMonth|last60|week|custom`, `unit=day|week`, `basis=registered|visit`, `channel=all|instagram_direct|wec`, `funnelMode=current|reached`를 받는다. 기본값은 최근 30일 · 일별 · 등록일 · 통합 · 지금 상태다.

- `week`의 `from`은 고른 주에 든 날짜다. 화면은 월요일을 보내며 생략 시 이번 주다. `custom`에는 `from/to` 둘 다 필요하다. 다른 프리셋에 날짜를 보내거나 알 수 없는 필드·옵션·잘못된 날짜를 보내면 입력 항목별 한국어 오류와 400을 반환한다. 날짜 형식과 지원 연도는 기존 `dateSchema`를 쓴다.
- 날짜 양 끝을 포함한다. 서버는 `kstDateOf(ctx.now)`를 오늘로 두고 6.1의 `resolvePeriod`를 미래 선택 없이 사용한다. 직접 지정은 역순이면 바꾼 뒤 오늘까지만 적용한다. 양 끝이 미래면 오늘 하루다. 미래 주를 고르면 이번 주로 돌아간다. 최근 N일은 데이터가 없는 날도 포함한다.
- 전기는 6.1의 `previousPeriod`를 쓴다. 주차 선택은 7일 전 같은 요일, 이번 달은 지난달 같은 일자(없는 일자는 말일), 나머지는 바로 앞 같은 길이다. 날짜 지원 범위 밖이면 비교를 생략한다. 이전 범위 안에 선택 채널의 인입·이름 미확인·등록 예약·해당 기준의 방문완료 또는 공통 감지 신호가 하나라도 있으면 비교한다. 전기 계산용 양쪽 여유 구간의 신호는 이 판정에서 제외한다. 전기에 자료가 없으면 `previousRange: null`과 비교 없음으로 답한다. 구조 문서 Q14에 따라 데이터 시작 직후에도 전기 자료가 있으면 방문일 기준 실적 비교를 표시한다.
- 기존 `GET /api/analytics/inbound-daily`의 366일 한도와 응답을 유지한다. 새 경로는 기존 `namedCells`, `unnamedDays`, `beats`, `inboundDays`를 직접 사용한다.

### 응답

`domain/metrics.ts`를 공통 타입의 진입점으로 둔다. 날짜 범위는 `{ from, to, dayCount }`다. 비율은 나눗셈 원래 값이고 분모가 0이면 `null`이다. 금액 합계는 정수로 누적해 1원까지 유지하고 JSON에는 십진 정수 문자열로 담는다. 평균 금액은 마지막에 원 단위로 반올림하며, 비교에는 반올림 전 값을 쓴다. 응답에는 예약 원본 행과 고객 식별자를 포함하지 않는다.

| 키 | 값 |
| --- | --- |
| `range`, `previousRange` | 각각 날짜 범위, 날짜 범위 또는 null |
| `cards` | `{ inbound, instagram, whatsapp, registered, bookingRate, revenueOccurred, revenueOccurrenceRate, visited, revenue, paidVisits, averageTicket }` |
| `deltas` | `inbound, registered, bookingRate, visited, revenue, averageTicket` 각각 `{ kind: 'percent' \| 'percentagePoint', value, previousValue } \| null`. `value`는 % 또는 %p 단위. `previousValue`의 자료형은 해당 카드와 같다. |
| `notices` | `{ unnamed, visitsWithoutAmount, pendingVisits, lowDetectionDays }` |
| `series` | `{ inbound, performance }`. 이른 순. 각 인입 묶음에는 `instagram, whatsapp, unnamed, lowDetectionDays`, 실적 묶음에는 `visited, revenue, visitsWithoutAmount`가 있다. |
| `heatmap` | `{ weekdays, total, peak, busiestWeekday, overnight }`. 월~일 순으로 `{ weekday, days, counts, averages, total, average }`. 배열 `counts/averages`는 0~23시 순. `peak`는 `{ weekday, hour, average }`, 최고 요일은 `{ weekday, average }`이며 둘 다 인입 0건이면 null. `overnight`는 `{ count, rate }`. |
| `funnel` | 단계 순서의 `{ key, count, denominator, rate }[]`. 키는 `inbound, registered, confirmed, revenueOccurred, visited`. 분모는 기준 단계 키 또는 null. |
| `breakdowns` | `{ nationality, procedure, channel, demographic }`. 행의 정의는 7.3을 따른다. |
| `table` | 최근순 묶음. `instagram, whatsapp, inbound, unnamed, detectedMinutes, averageDetectedMinutes, lowDetectionDays, registered, visited, revenue`를 담는다. |

시계열과 표는 같은 공통 묶음 `{ key, from, to, dayCount, partial, ongoing, week }`을 쓴다. 일별 키는 날짜, 주별 키는 월요일이다. `week`는 일별이면 null, 주별이면 6.1의 `monthWeekOf` 결과다. `from/to`는 선택 범위에 잘린 실제 날짜다. 진행 중은 묶음이 오늘로 끝나고 일요일이 아직 남은 주다.

## 7.1 카드·비교·단계별 인원

**선행** 6.1. **파일** `domain/metrics.ts`, `domain/metrics.test.ts`.

- `AnalyticsRow`는 `Reservation`에서 `id, channel, status, registeredDate, visitDate, amount, items, nationality, gender, birthDate, interpreterRequired, cancelReason, everConfirmed, everVisited`만 가져온다. `AnalyticsInput = { reservations: AnalyticsRow[], cells: InboundCell[], unnamed: UnnamedDay[], beats: Date[] }`. 필터는 `{ from, to, basis, channel }`.
- `basisDateOf(r, basis)`, `hasPaidAmount(r)`(1원 이상), `ratio(n,d)`, `cards(input, filter)`, `deltas(cur, prev, filter)`, `funnel(input, filter, mode)`를 구현한다. 등록 범위의 예약과 선택 기준 범위의 방문완료를 고르는 판정을 카드·시계열·나눠 보기가 공통으로 쓴다.
- 인입은 이름 있는 건수, 예약은 기간에 등록한 모든 카드, 매출 발생은 그중 현재 확정·방문완료이며 금액이 양수인 예약이다. 실적은 기준일이 기간 안인 방문완료만 쓴다. 매출은 저장 금액 합, 객단가는 금액이 양수인 방문완료 수로 나눈다. `null`은 미입력이고 0원은 입력 완료다. 0원은 객단가의 분모에 넣지 않는다. 할인은 저장 금액대로 합산한다. 방문 전 안내는 기간에 등록된 검토중·확정 건수다.
- 전기 대비는 건수·금액이면 `(현재 - 전기) / 전기 × 100`, 인입 대비 예약률은 두 비율 차이에 100을 곱한다. 전기 값 0의 증감률과 어느 한쪽 분모가 0인 %p는 표시하지 않는다. 실적 비교는 방문일 기준에서만 나온다. 매출 발생률 카드에는 비교를 붙이지 않는다.
- 단계는 인입→등록→확정→매출 발생→방문완료다. 취소는 지금 상태의 등록에만 포함한다. 도달 기준에서는 확정·방문완료에 `everConfirmed/everVisited`를 쓰며 발생은 지금 상태로 센다. 비율 분모는 등록→인입, 확정→등록, 발생·방문완료→확정이다. 예약과 인입을 직접 연결하지 않으므로 등록 ÷ 인입에는 실제 100% 초과값이 나올 수 있다. 확정 이후의 단계별 비율은 예약 집합의 포함 관계에 따라 100% 이하다. 화면 막대의 폭은 최대 100%다.
- **시험** 기준 변경은 실적에만 적용, 확정 양수·방문완료 0원·미입력·할인·취소, 방문완료 뒤 노쇼 취소와 도달 기준, 0 분모와 전기 0, %p와 방문일 비교, 인입보다 등록이 많은 날, 안전한 숫자 표현 범위를 넘는 금액 합산.

## 7.2 좁은 예약 조회

**선행** 7.1, 4.1. **파일** `db/repos/analytics.ts`, `db/repos/analytics.memory.test.ts`.

- `analyticsRows(db: Db, from, to): Promise<AnalyticsRow[]>`는 두 날짜 열 중 하나가 양 끝 포함 범위에 드는 행을 조회한다. 기존 날짜 인덱스를 쓰며 OR 조건으로 양쪽 날짜가 들더라도 한 행만 읽는다. 지정 열만 camelCase로 바꾸고 상태·채널·금액 조건은 순수 함수에 둔다. 기존 JSON 시술 목록·금액 열·도달 열을 쓰고 마이그레이션은 추가하지 않는다.
- **시험** `MemoryDialect`와 `openMemoryDb`로 실제 SQL을 사용하는 격리 시험을 작성한다. 두 날짜 중 하나만 포함·둘 다 포함·둘 다 제외·방문일 없음, 양 끝, 미입력·0원·할인·시술 목록·도달 값 자료형과 지정 열만 반환하는지를 다룬다. 각 시험에서 연 연결을 닫는다.

## 7.3 네 가지 나눠 보기

**선행** 7.1. **파일** `domain/breakdowns.ts`, `domain/breakdowns.test.ts`.

- `byNationality`, `byProcedure`, `byChannel`, `byDemographic`를 구현한다. 국적 행은 `{ label, registered, share, interpreterRequired, visited, revenue, averageTicket }`. 성별·연령 행은 통역 건수를 뺀 같은 모양이며 응답은 `{ gender, age }`. 등록 비중은 표별 등록 건수로 나눈다. 방문완료·매출·객단가는 카드와 같은 기준이다.
- 국적은 예약 수, 매출 내림차순과 이름 순으로 정렬한다. 실제 국적 10개 이상에서 앞 8개국을 보이고 나머지는 ‘그 외 N개국’으로 묶는다. 모름은 별도다. 묶음의 객단가는 금액과 양수 금액 방문을 합친 뒤 다시 계산한다. 통역은 기간 안에 등록된 `yes` 건수다.
- 시술 응답은 `{ rows, totalRevenue }`. 행은 `{ label, kind, reservations, quantity, revenue, share, averageUnitPrice, eventCount }`. 위 기준의 방문완료에 저장된 시술 목록을 쓴다. 가격표 항목은 이름별, 직접 항목은 음수 단가→현장 할인, 나머지 중 이름에 ‘추가’ 포함→현장 추가, 그 밖의 직접 항목 순으로 분류한다. `kind`는 `catalog | discount | addition | manual`. 같은 예약에서 같은 묶음이 여러 줄이면 예약 수는 한 번, 이벤트 건수는 월이 있는 줄마다 센다. 직접 항목의 수량·평균 단가는 null이다. 가격표 시술이 먼저이며 각 그룹의 순서는 매출 내림차순과 이름 순이다. 비중은 순매출 양수일 때 표시한다.
- 채널 행은 `{ channel, inbound, registered, bookingRate, visited, revenue, averageTicket, revenuePerInbound }`. 인스타그램·왓츠앱·통합 세 줄을 항상 돌려준다. 인입당 매출 분자는 등록일 기준의 방문완료 매출이다. 성별은 여·남·모름, 나이는 20대 이하·30대·40대·50대 이상·모름 순이다. 만 나이는 `ageOn`을 사용하고 미래·미입력 생년월일은 모름이다.
- **시험** 9/10개국 경계와 모름, 그 외 객단가, 중복 시술과 이벤트·현장 할인·추가·0원, 가격표 변경 이후에도 저장 금액 사용, 채널 선택 중 3행과 인입당 매출의 날짜, 만 30·40·50세 경계와 미래 생일. 국적 및 성별·연령 각각의 등록·실적 합과 시술 매출 합이 카드와 같은지 확인한다.

## 7.4 경로·시계열 조립

**선행** 7.1~7.3, 3.2. **파일 묶음 A** `domain/schemas/analytics.ts`, `domain/analytics-series.ts`, 각 순수 시험. **파일 묶음 B** `server/handlers/analytics.ts`, `app/api/analytics/route.ts`, `app/api/analytics/route.memory.test.ts`.

- 날짜별 인입은 `inboundDays`, 등록 수·실적은 7.1에서 판정한 예약을 날짜별로 한 번 모은 값이다. `bucketsOf`의 날짜·주 묶음을 카드·그래프의 계열과 표에서 함께 사용한다. 주별 감지 시간의 평균 분모는 범위에 든 일수다. 신호 없는 날짜는 0분이고 240분 미만 날짜는 낮은 감지 일수로 센다. 요일 표는 같은 `namedCells`와 `kstWeekdayOf`를 쓴다. 칸 평균의 분모는 그 요일이 기간에 든 횟수다. 피크 동점은 월~일, 이른 시간 우선이다. 야간은 22시 이상 또는 8시 미만이다.
- 핸들러는 전기 시작부터 현재 끝까지 읽은 뒤 현재와 전기의 실제 범위를 구분한다. 채널별 표를 위해 읽을 때는 채널 제한을 붙이지 않는다. 감지는 `beatWindow`와 `coveredMinutesByDay`를 사용한다. 모든 구역은 한 차례 읽은 동일한 입력으로 조립하고 저장소 오류가 나면 공통 오류 처리로 전체 요청을 종료한다.
- **긴 기간 처리** 3단계 문서에 기록된 긴 조회의 연결 경합을 줄이기 위해 새 경로는 저장소 질의를 순차 실행한다. 장기 트랜잭션이나 동시 요청 제한을 추가하지 않는다. 내부 날짜 범위가 366일을 넘으면 겹치지 않는 최대 366일 구간을 차례로 읽는다. 등록일과 방문일이 서로 다른 구간에 들어 중복으로 반환된 예약은 ID로 한 번만 남긴다. 인입은 날짜 경계가 겹치지 않아 그대로 이어 붙인다. 감지 신호는 전체 조회 양 끝만 넓히고 내부 KST 자정을 경계로 타임스탬프 조회를 나눈다. 경계 중복은 다음 쪽에 한 번만 둔 뒤 신호를 이어서 감지 시간을 구하므로 자정을 넘는 간격도 계산한다. 응답은 사용자 선택 기간 전체를 반영한다. 웹 화면에서는 구간 개수만큼 추가 요청을 보내지 않는다. 시간과 메모리 사용량은 실제 행 수와 기간에 따라 늘며, 운영 집계·보존 방법은 운영 저장소 결정 때 다룬다.
- **시험 A** 기본·잘못된 날짜·알 수 없는 키와 날짜 조합, KST 자정, 미래·역순·윤년과 짧은 지난달, 11/30~12/06과 12/28~01/03, 부분·진행 중 주, 239/240분, 요일 분모와 22시·08시 경계, 인입 없는 기간.
- **시험 B** 메모리 저장소와 인증 시험 도우미를 사용한다. 상담사·관리자 200, 미인증 401, 필드 오류 400, `no-store`, 카드·그래프·표의 인입·방문·매출 합 일치, 앞 기간 공백과 0 값. 현재와 전기를 합쳐 366일을 넘긴 경우 및 직접 지정 자체가 366일을 넘긴 경우에 분할 경계 예약·자정 신호·빈 구간을 확인한다. 저장소 지연을 흉내 내 한 요청에서 질의가 겹치지 않고, 오류 뒤 재시도는 전체 범위를 읽는지 다룬다.

## 7.5 화면 진입·필터·카드

**선행** 7.4. **파일** `app/(app)/analytics/page.tsx`, `components/analytics/analytics-view.tsx`, `analytics-filters.tsx`, `analytics-cards.tsx`, `analytics-view.dom.test.tsx`.

- 기존 분석 페이지와 인증 레이아웃에서 새 본문을 열고 `lib/client/api.ts`의 `api.get`을 쓴다. 기존 일별 검증 표 대신 본문에서 분석 응답을 한 번 읽어 각 구역에 넘긴다. 날짜 도우미와 6단계의 공통 기간 UI가 있으면 재사용하고 두 화면의 선택 상태는 각각 유지한다.
- 목업 순서대로 기간, 일별·주별, 등록일·방문일, 채널을 둔다. 주차는 월차와 실제 범위, 다른 해이면 연도까지 표시한다. 오래된 주는 직접 지정에서도 볼 수 있다. 직접 지정은 날짜 입력과 [적용] 또는 Enter로 확정한다. 날짜를 입력하는 동안에는 조회하지 않는다. 적용한 시작·끝·일수와 전기 범위를 보여 준다.
- 문의·전환 네 카드와 실적 세 카드, 이름 미확인·미입력 방문·방문 전 예약·감지 4시간 미만 안내를 표시한다. 발생률과 객단가 아래에 각각 분모와 건수를 설명한다. 기준 변경의 적용 범위와 등록일 실적에서 비교가 빠지는 이유를 보여 준다. 비교 툴팁은 키보드로도 읽을 수 있게 한다.
- 동명이인은 1건, 같은 날 이름을 바꾸면 2건, 계정·채널·날짜별 구분, 이름 미확인 제외를 인입 도움말에 적는다. 전액 원 표시와 천 단위 쉼표를 공통 형식으로 쓰고 빈 비율은 ‘–’로 보인다. 이전 요청이 늦게 답해도 최신 필터의 화면을 덮지 않게 한다. 로그인 갱신은 공통 API가 맡는다. 오류는 재시도를 제공하며 빈 기간은 성공 상태의 0건으로 표시한다.
- **시험** 기본 선택, 직접 지정 적용 전과 Enter, 늦은 응답 무시, 카드 기준과 전기, 재시도와 빈 기간, 0원/미입력, 11,000,000원 표시, 키보드 필터와 설명.

## 7.6 인입·요일 시간표·매출 그래프

**선행** 7.5. **파일** `components/analytics/analytics-charts.tsx`, `analytics-heatmap.tsx`, `analytics-charts.dom.test.tsx`, 처음 쓰는 차트 도구의 패키지와 잠금 파일.

- 채널별 인입과 이름 미확인(합계 제외)을 쌓은 막대로 그린다. 감지 부족은 일별 배경 음영, 주별 상단 띠로 표시한다. 요일×시간 표는 CSS grid로 그리고 색은 하루 평균에 맞춘다. 요일별 합계·평균과 피크·야간 비율을 적고, 빈 인입에 피크를 표시하지 않는다.
- 매출·방문 그래프의 제목에 기준을 표시하고 옆 금액 목록과 기간 합계에 같은 계열을 쓴다. 축·목록·도움말은 전액 원 단위로 쓴다. 차트 좌표에 숫자가 필요하면 좌표만 숫자로 변환하고 금액 텍스트는 응답 값으로 표시한다. 막대 위 금액은 공간이 충분할 때 보인다.
- 묶음이 60개를 넘으면 날짜 범위를 적고 최근 60개부터 앞뒤 표시 구간을 선택하게 한다. 두 그래프와 옆 금액 목록의 표시 구간은 같다. 숫자 카드와 요일 표·기간 합계는 전체 기간을 반영한다. 필터가 바뀌면 최근 구간으로 돌아간다. 작은 화면에서 표가 눌리지 않게 가로 스크롤을 제공한다.
- **시험** 주별 띠·일부·진행 중, 옆 목록 합계와 카드, 채널 범례, 60/61개와 표시 구간 이동, 0/음수 매출·큰 금액, 빈 인입과 키보드 탐색.

## 7.7 단계별 인원·나눠 보기·아래쪽 표

**선행** 7.5. **파일** `components/analytics/analytics-funnel.tsx`, `analytics-breakdowns.tsx`, `analytics-period-table.tsx`, `analytics-details.dom.test.tsx`, `analytics-view.tsx` 연결.

- 단계별 인원의 제목에 등록일을 표시하고 분모를 설명한다. 지금 상태와 도달 기준을 바꾸면 `funnelMode`만 바꿔 조회한다. 도달 후 노쇼 취소의 방문완료는 남을 수 있고 매출 발생은 지금 상태를 센다고 안내한다.
- 국적을 기본으로 시술, 채널, 성별·연령의 네 탭을 만든다. 탭 이동은 현재 응답에서 처리한다. 예약 열은 등록일, 방문완료·매출·객단가는 선택 기준을 표시한다. 시술의 직접 항목과 합계, 채널의 세 행과 인입당 매출의 등록일, 성별과 연령의 구분을 보인다.
- 아래쪽 표는 기본으로 접고 펼치면 날짜·인스타그램·왓츠앱·통합·이름 미확인·감지 시간·예약 등록·방문완료·매출을 최근순으로 보인다. 주별 감지 시간은 하루 평균과 4시간 미만 일수다. 60행을 넘으면 전체 묶음을 최근순으로 60개씩 이동해 읽을 수 있게 한다.
- **시험** 도달 전환과 등록일 분모 설명·인입 0, 네 탭과 키보드 조작, 상위/그 외와 채널 세 행, 접힘·역순·주간 감지·장기 표시 구간, 카드·그래프와 같은 데이터 범위.
