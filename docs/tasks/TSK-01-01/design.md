# TSK-01-01 설계 — 메뉴 데이터 및 조건 필터·추첨 엔진

- 작업: `TSK-01-01` (WP-01 병렬 4모듈 중 1번) · 브랜치 `agent/5ed21fda-menu-engine`
- 게이트 기준선: `npm test` → **tests 1 / failures 0**. 게이트 = 기준선 대비 신규 실패 0 + 테스트 총수 미감소.
- 에이전트 프롬프트(`agent_prompt`): 없음 (state.json·spec 어디에도 없다). 따라서 인용할 위임 지시가 없고, 제약은 spec 과 `CLAUDE.md` 뿐이다.
- 복잡도 판정(한 줄): depends 0 → 0점 · 보안/아키텍처 키워드 없음 → 0점 · category dev → 합계 0 → sonnet (state.json 의 model 과 일치).
- 이 문서는 **다음 Phase(Build·Verify)와 TSK-02-01 작업자에게 컨텍스트의 전부**다. 공개 계약·결정 사항·불변 규칙이 여기에 확정돼 있다.

---

## 접근 방식

`src/menu-engine.mjs` 를 **의존성 0, 부작용 0 의 순수 함수 모듈**로 만든다. `import` 문이 하나도 없고(Node 내장도 쓰지 않는다), 모듈 로드 시 I/O·타이머·전역 변경이 없다. 세 export 가 전부다 — 데이터 `DEFAULT_MENUS`, 필터 `filterMenus`, 추첨 `pickWeightedMenu`. 필터와 추첨은 **서로 독립**이다: `pickWeightedMenu` 는 필터를 하지 않고, `filterMenus` 는 추첨을 하지 않는다. 통합 작업(TSK-02-01)이 `pickWeightedMenu(filterMenus(DEFAULT_MENUS, 조건), { recentIds, random })` 로 합성한다. 책임을 쪼개 두면 테스트가 함수별로 작고 결정적이며, 통합 쪽이 UI 조건(전체 분류, 비어 있는 예산 칸)을 번역하는 지점도 명확해진다.

추첨은 고전적인 **누적 가중치(룰렛 휠 선택)** 로 구현한다: 메뉴별 가중치(recentIds 에 있으면 0.25, 아니면 1)를 구하고, `target = random() * 총가중치` 를 만든 뒤, 입력 순서대로 누적하다가 **`target < 누적합` 이 처음 참이 되는 메뉴**를 돌려준다. 이 방식을 고른 이유는 (1) 가중치가 정확히 확률 비례라 spec 의 "0.25 대 1" 을 글자 그대로 구현하고, (2) 난수 하나(`random()` 1회 호출)로 끝나 주입된 `random` 을 결정적 스텁으로 바꾸기 쉬우며, (3) 가중치 0.25·1 의 합은 이진 부동소수로 **정확히 표현**되어(0.25 = 2^-2) 경계값 테스트가 반올림 오차 없이 성립하기 때문이다. 테스트는 실제 난수에 전혀 기대지 않는다 — `random` 에 고정값 스텁을 주입하거나, 0~1 구간의 **균등 격자(i/800)** 를 훑어 선택 횟수를 정확히 센다(확률적 검정이 아니라 결정적 적분).

필터는 세 조건(category·maxPrice·excludeIds)을 **AND** 로 결합하고 입력을 건드리지 않는 새 배열을 돌려준다. 잘못된 입력은 spec 이 명시한 `TypeError` 계열로 일관되게 처리한다(RangeError 등 다른 오류 클래스를 섞지 않는다). `DEFAULT_MENUS` 는 깊이 동결(deep freeze)해 통합 코드가 실수로 공유 데이터를 오염시키지 못하게 한다.

---

## 변경 파일 목록

| 구분 | 경로 | 비고 |
|---|---|---|
| 생성 | `src/menu-engine.mjs` | 구현 (Build). 현재 `src/` 에는 `.gitkeep` 뿐 — `.gitkeep` 은 지우지 않는다 |
| 생성 | `tests/menu-engine.test.mjs` | 테스트 (Build 에서 **먼저** 작성). `npm test` 글롭 `tests/*.test.mjs` 에 걸리도록 `tests/` 바로 아래에 둔다 |
| 생성 | `docs/tasks/TSK-01-01/design.md` | 이 문서 (Design) |
| 생성(후속 Phase) | `docs/tasks/TSK-01-01/` 아래 verify·완료 기록 | 이 디렉터리 안에서만 |
| 수정 금지 | `docs/tasks/TSK-01-01/spec.md`, `state.json` | 오케스트레이터 소유 |
| 수정 금지 | `package.json`, `.claude/`, 다른 작업(`TSK-01-02/03/04`, `TSK-02-01`)의 파일, `.env`, `tests/baseline.test.mjs` | 변경 범위 규칙(`CLAUDE.md`) |

기존 파일을 수정하는 항목은 없다(전부 신규 생성). 외부 npm 패키지를 추가하지 않는다.

---

## 공개 계약

모두 ES module **named export**. default export 없음. 추가 export 도 두지 않는다(상수 `RECENT_WEIGHT` 등은 모듈 내부 `const`).

### 시그니처 요약

| export | 시그니처 | 반환 | 던지는 오류 |
|---|---|---|---|
| `DEFAULT_MENUS` | `ReadonlyArray<Menu>` (깊이 동결) | 16개 메뉴 | — |
| `filterMenus` | `filterMenus(menus, options = {})` | 조건을 만족하는 메뉴의 **새 배열** (입력 순서·원소 참조 유지) | `TypeError` |
| `pickWeightedMenu` | `pickWeightedMenu(menus, options = {})` | 선택된 **메뉴 객체(입력 원소와 같은 참조)**, `menus` 가 빈 배열이면 `null` | `TypeError` |

`Menu = { id: string, name: string, category: '한식'|'중식'|'일식'|'양식'|'분식', price: number, tags: string[] }`

### 인자별 기본값·의미

`filterMenus(menus, options)`

| 인자 | 기본값 | 의미·검증 |
|---|---|---|
| `menus` | (필수) | `Array.isArray` 가 참이어야 한다. 아니면 `TypeError`. |
| `options` | `{}` | `undefined`/`null` → `{}` 로 취급. 그 외에 객체가 아니거나 배열이면 `TypeError`. |
| `options.category` | `undefined` | `undefined`/`null` → 분류 필터 없음. 그 외에는 `menu.category === category` 정확 일치(대소문자·공백 정규화 없음). 없는 분류는 빈 배열(오류 아님). |
| `options.maxPrice` | `undefined` | `undefined`/`null` → 예산 제한 없음. 그 외에는 **`typeof === 'number'` 이고 유한하며 `>= 0`** 이어야 한다(아니면 `TypeError`). 통과하면 `menu.price <= maxPrice`(경계 **포함**). |
| `options.excludeIds` | `[]` | `undefined`/`null` → `[]`. 그 외에 배열이 아니면 `TypeError`. `menu.id` 가 (strict equal 로) 포함된 메뉴를 제외. |

`pickWeightedMenu(menus, options)`

| 인자 | 기본값 | 의미·검증 |
|---|---|---|
| `menus` | (필수) | 배열이어야 한다(아니면 `TypeError`). 빈 배열이면 `null`. |
| `options` | `{}` | `filterMenus` 와 같은 규칙(`undefined`/`null` → `{}`, 객체 아니거나 배열이면 `TypeError`). |
| `options.recentIds` | `[]` | `undefined`/`null` → `[]`. 배열이 아니면 `TypeError`. `menu.id` 가 포함되면 가중치 **0.25**, 아니면 **1**. |
| `options.random` | `Math.random` | `undefined`/`null` → `Math.random`(호출 시점에 평가). 함수가 아니면 `TypeError`. `[0, 1)` 의 수를 돌려줘야 하며 **추첨 1회당 정확히 1번, 인자 없이** 호출된다. |

### 구현 스케치 (Build 참고용 — 형태를 강제하지 않되 계산식은 불변 규칙을 따른다)

```js
const RECENT_WEIGHT = 0.25
const NORMAL_WEIGHT = 1

export function pickWeightedMenu(menus, options) {
  // 1) menus 배열 검증  2) options 정규화·검증(recentIds 배열, random 함수)  — 빈 배열 판정보다 먼저
  if (menus.length === 0) return null            // random 호출 없음
  const recent = new Set(recentIds)
  const weights = menus.map((m) => (recent.has(m.id) ? RECENT_WEIGHT : NORMAL_WEIGHT))
  const total = weights.reduce((a, b) => a + b, 0)
  const target = random() * total                // random 정확히 1회
  let acc = 0
  for (let i = 0; i < menus.length; i += 1) {
    acc += weights[i]
    if (target < acc) return menus[i]            // 엄격한 <
  }
  return menus[menus.length - 1]                 // 꼬리 가드(random >= 1, NaN 등)
}
```

### `DEFAULT_MENUS` 확정 데이터 (16건 — id·name·category·price·tags)

id 는 **ASCII 소문자 kebab-case 슬러그**이며 히스토리 저장소(TSK-01-04)가 `recentIds` 로 저장·재사용하므로 **한 번 확정되면 바꾸지 않는다**. price 는 원화(KRW) 양의 정수. 원소 순서도 아래와 같다.

| # | id | name | category | price | tags |
|---|---|---|---|---|---|
| 1 | `kimchi-jjigae` | 김치찌개 | 한식 | 9000 | `['찌개','매운맛','국물']` |
| 2 | `bibimbap` | 비빔밥 | 한식 | 9000 | `['밥','채소','든든']` |
| 3 | `bulgogi-jeongsik` | 불고기 정식 | 한식 | 11000 | `['고기','정식','든든']` |
| 4 | `sundae-gukbap` | 순대국밥 | 한식 | 9000 | `['국밥','국물','든든']` |
| 5 | `samgyetang` | 삼계탕 | 한식 | 16000 | `['보양','국물']` |
| 6 | `jjajangmyeon` | 짜장면 | 중식 | 7000 | `['면','달콤']` |
| 7 | `jjamppong` | 짬뽕 | 중식 | 9000 | `['면','매운맛','국물']` |
| 8 | `tangsuyuk` | 탕수육 정식 | 중식 | 12000 | `['튀김','달콤']` |
| 9 | `chobap-set` | 초밥 세트 | 일식 | 15000 | `['초밥','생선']` |
| 10 | `tonkatsu` | 돈카츠 | 일식 | 11000 | `['튀김','고기']` |
| 11 | `udon` | 우동 | 일식 | 8000 | `['면','국물']` |
| 12 | `carbonara` | 까르보나라 | 양식 | 13000 | `['파스타','크림']` |
| 13 | `burger-set` | 수제버거 세트 | 양식 | 12000 | `['버거','패스트']` |
| 14 | `mushroom-risotto` | 버섯 리조또 | 양식 | 13000 | `['쌀','크림']` |
| 15 | `tteokbokki` | 떡볶이 세트 | 분식 | 6000 | `['매운맛','간식']` |
| 16 | `gimbap-ramyeon` | 김밥&라면 | 분식 | 7000 | `['김밥','라면','간식']` |

분류 분포: 한식 5 · 중식 3 · 일식 3 · 양식 3 · 분식 2 (다섯 분류 모두 1건 이상). 가격 범위 6000~16000, 9000 이 3건(경계 시험에 유용하나 **테스트는 DEFAULT_MENUS 의 가격이 아니라 자체 픽스처에 의존**한다 — 데이터 조정이 필터 테스트를 깨지 않게 하기 위해).

구현은 `Object.freeze` 를 배열·각 원소·각 `tags` 배열에 모두 적용한다(`deepFreeze` 소형 헬퍼 또는 리터럴마다 freeze — 내부 헬퍼는 export 하지 않는다).

---

## spec 이 정하지 않은 지점의 결정

원칙: spec 이 명시한 동작은 글자 그대로, 명시하지 않은 곳은 통합 작업자(TSK-02-01)가 가장 덜 놀랄 동작. spec 에 없는 기능은 추가하지 않는다.

| # | 지점 | 택한 해석 | 근거 | 다른 선택지 |
|---|---|---|---|---|
| S1 | 메뉴 수 "16개"(요구사항) vs "16건 이상"(수용 기준) | 구현은 **정확히 16건**, 테스트는 **`>= 16`** 으로 검증 | 요구사항 본문은 16개를 명시, 수용 기준은 하한. 둘 다 만족하며 데이터 증감에 테스트가 덜 취약 | 정확히 `=== 16` 단언: 하한 문구와 어긋나 불필요하게 취약 |
| S2 | `maxPrice` 경계(`price == maxPrice`) | **포함** (`price <= maxPrice`) | "예산 N원 이하"의 일상 의미. "최대 가격"이라는 이름도 상한 포함을 시사 | 미만(`<`): "N원 미만" 의미가 되어 사용자가 예산 만원이면 정확히 만원짜리가 빠져 놀람 |
| S3 | `maxPrice === 0` | 유효한 한도 → `price <= 0` → 보통 **빈 배열** (오류 아님) | spec 은 "음수/비유한" 만 오류로 정함. 0 은 음수가 아님. `if (maxPrice)` 같은 truthy 검사로 0 이 "제한 없음"이 되는 버그를 막기 위해 명시 | 0 을 TypeError: spec 이 허용한 값을 막는 것이라 위배 |
| S4 | `maxPrice` 가 `null` | **생략과 동일(제한 없음)** | UI 의 빈 칸을 `null` 로 흘려보내기 쉽다. `undefined` 와 `null` 을 같이 "미지정"으로 보는 것이 JS 관례. 단 `''`, `'5000'`, `true` 는 숫자가 아니므로 `TypeError` | `null` 을 TypeError: 엄격하나 통합 쪽 부담 증가 |
| S5 | `maxPrice` 타입 | **`typeof 'number'` 만 허용** — 숫자 문자열 `'5000'`·불리언·객체는 `TypeError` | spec "비유한 숫자"의 가장 가까운 해석(`Number.isFinite('5000')` 도 false). 암묵 변환을 허용하면 `''`→0, `true`→1 같은 함정 | 문자열 숫자를 변환 허용: 편하지만 `''` → 0 으로 전부 빈 결과가 되는 놀람 |
| S6 | 잘못된 `maxPrice` 의 검증 시점 | menus 가 비었거나 다른 조건이 있어도 **항상 먼저 검증**해 던진다 | 입력 검증은 데이터와 무관해야 예측 가능. 빈 배열에서만 통과해 나중에 터지는 지연 버그 방지 | 필터링 중 지연 검증 |
| S7 | `category` 미지정/알 수 없는 값 | 미지정(`undefined`/`null`)은 필터 없음. 목록에 없는 값(`'태국식'`)·부분 문자열·빈 문자열 `''` 은 **빈 배열**(오류 아님). 정규화·부분 일치 없음 | spec 은 category 오류를 정의하지 않았다. 알 수 없는 분류에 오류를 만들면 spec 에 없는 요구사항. `''` 를 "전체"로 보는 암묵 규칙도 만들지 않는다(전체 = 생략, 통합 쪽이 번역) | 알 수 없는 분류 TypeError: 범위 확장 |
| S8 | `excludeIds` / `recentIds` 가 배열이 아닐 때 | **`TypeError`** (`null`/`undefined` 는 기본값 `[]`). `Set`·문자열도 거부 | 수용 기준 "잘못된 입력 TypeError" 의 정신과 일치. 조용히 무시하면 `recentIds: 'abc'` 같은 버그가 감점 없이 통과해 발견이 어려움. 요소 비교는 strict equal(`Set#has`), 형 변환 없음 | 조용히 무시: 은폐. Set 허용: spec 에 없음 |
| S9 | `options` 자체가 잘못됨(문자열·숫자·배열) | **`TypeError`**. `undefined`/`null` 은 `{}` | 구조 분해가 던지는 모호한 네이티브 오류 대신 일관된 TypeError. 알 수 없는 키는 무시(향후 확장 여지) | 무시: 오타 은폐 |
| S10 | 입력 불변성 | **입력 배열·원소를 변경하지 않는다.** `filterMenus` 는 항상 **새 배열**(옵션이 없어도 `result !== menus`)이되 원소는 **같은 참조**(복제 안 함). `pickWeightedMenu` 는 입력 원소 자체를 반환 | spec: "필터링한 새 배열". 원소 복제는 비용·동일성(`===` 로 recentIds 비교, UI 선택 상태) 측면에서 손해이고 spec 이 요구하지 않음 | 깊은 복제: 불필요. 옵션 없을 때 같은 배열 반환: spec "새 배열" 위배 |
| S11 | 필터 결과 순서 | **입력 순서 유지**(정렬하지 않음) | 안정성·예측성. spec 에 정렬 언급 없음 | 가격순 등 정렬: 범위 확장 |
| S12 | 가격이 숫자가 아닌 원소 + `maxPrice` | 해당 원소는 **제외**(`typeof price === 'number' && price <= maxPrice`) | 느슨한 비교(`'5000' <= 10000` 참)로 잘못된 데이터가 통과하는 것을 막는다. 값 하나가 오염돼도 필터가 자기 책임으로 보수적으로 동작 | 느슨 비교 허용. (원소 자체가 `null` 인 경우 등 **스키마 위반 원소의 처리는 미정의** — 테스트하지 않음) |
| S13 | 가중치 계산식·경계 | 총가중치 `W = Σw`, `target = random() * W`, **`target < 누적합` 이 처음 참인 인덱스**(엄격 `<`, 입력 순서 누적). `random()` 이 0 → 첫 메뉴, `0.999…` → 마지막 | 고전적 반개구간 `[누적_i-1, 누적_i)` 배정. `<=` 로 하면 `random() = 0` 이 정확히 경계일 때와 어긋나 첫 메뉴 편향·마지막 구간 미세 축소가 생긴다. 0.25·1 은 이진 정확 → 경계 시험 가능 | `Math.floor` 후 인덱스 맵핑, 역순 누적: 동치지만 입력 순서 의미를 해침 |
| S14 | `random()` 이 범위를 벗어남(`>= 1`, `NaN`, 음수) | 검증하지 않는다. 루프가 끝나면 **마지막 메뉴**를 반환(`null`/`undefined` 를 내지 않음). 음수는 첫 메뉴 | 주입된 `random` 의 계약은 `[0,1)`. 방어적 폴백만 두어 부동소수 누적 오차·비정상 스텁에서도 항상 메뉴 객체를 돌려준다 | `random()` 범위 검증 후 TypeError/RangeError: spec 에 없음 |
| S15 | `random` 호출 횟수·빈 배열 | 추첨 1회당 **정확히 1번**, 인자 없이. **빈 배열이면 호출하지 않는다** | 결정적 스텁 소비 순서 예측성(시드 난수 주입 시 호출 수가 어긋나면 안 된다) | 빈 배열에서도 호출: 불필요한 소비 |
| S16 | 검증과 빈 배열 판정의 순서 | **검증 먼저**: `pickWeightedMenu([], { recentIds: 'x' })` 도 `TypeError`. 유효한 옵션일 때만 빈 배열 → `null` | 빈 입력에서만 오류가 숨는 지연 버그 방지(S6 과 같은 원리) | 빈 배열 먼저 `null` |
| S17 | `pickWeightedMenu` 의 `menus` 가 배열이 아님 | **`TypeError`** | spec 은 filterMenus 에만 명시했지만 수용 기준 "잘못된 입력 TypeError" 는 모듈 전체에 적용되는 것이 자연스러움. `null` 반환은 "조건에 맞는 메뉴 없음(빈 배열)" 과 "호출 오류" 를 섞는다 | 비배열도 `null`: 오류 은폐 |
| S18 | `pickWeightedMenu` 가 필터링도 하는가 | **아니오.** 가중치만 적용한다(recentIds 메뉴도 여전히 추첨 대상, 확률 1/4) | spec: "감점" 이지 제외가 아님. 제외는 `filterMenus` 의 `excludeIds` 몫 | recentIds 를 제외: spec 위배 |
| S19 | `recentIds` 의 중복·존재하지 않는 id | 중복은 무해(`Set`), 존재하지 않는 id 는 무시 | `Set` 사용의 자연스러운 결과, 히스토리가 오래된 id 를 담아도 안전 | 오류: 불필요 |
| S20 | `DEFAULT_MENUS` 변이 가능성 | **깊이 동결**. 변경 시도는 strict mode(ESM)에서 `TypeError` | 공유 모듈 상태 오염 방지. 소비자는 `[...DEFAULT_MENUS]`·`filterMenus` 로 새 배열을 얻는다 | 동결 안 함: TSK-02-01 이 실수로 push/정렬하면 전역 상태 오염 |
| S21 | 메뉴 `id` 형식 | ASCII kebab-case 슬러그, 영구 불변 | 히스토리 저장소가 id 로 저장 → 개명 시 과거 기록과 단절. 한글 id 는 URL/JSON 이스케이프에서 불편 | 숫자 id(`1`~`16`): 히스토리에서 의미를 읽기 어렵고 순서 변경에 취약 |

---

## 테스트 전략

- 파일: `tests/menu-engine.test.mjs` (하나). 스타일은 `tests/baseline.test.mjs` 를 따른다 — `import { test } from 'node:test'`, `import assert from 'node:assert/strict'`, **세미콜론 없음, 작은따옴표**, 테스트 이름은 한국어. 모듈은 `import * as engine from '../src/menu-engine.mjs'` 와 named import 를 함께 쓴다.
- **전부 결정적**: 난수는 `random: () => 값` 스텁 또는 `t.mock.method(Math, 'random', () => 값)` 만 쓴다. `Math.random` 실제 값에 기대는 단언, 시간·파일·네트워크 의존은 **금지**(flaky 금지). 균등 격자 시험도 `i / 800` 정수 격자라 확률이 아니다.
- **자체 픽스처**를 쓴다(필터 테스트가 `DEFAULT_MENUS` 의 가격·분류 값에 의존하지 않도록). 아래 `FIX` 와 `FROZEN` 헬퍼를 파일 위쪽에 둔다:

```js
const FIX = deepFreeze([
  { id: 'a', name: 'A', category: '한식', price: 8000,  tags: ['x'] },
  { id: 'b', name: 'B', category: '한식', price: 10000, tags: ['x'] },
  { id: 'c', name: 'C', category: '중식', price: 10000, tags: ['y'] },
  { id: 'd', name: 'D', category: '일식', price: 12000, tags: ['y'] },
  { id: 'e', name: 'E', category: '한식', price: 15000, tags: ['z'] },
])
const ids = (list) => list.map((m) => m.id)
```
  `deepFreeze` 는 테스트 파일 안의 작은 헬퍼(재귀 `Object.freeze`). 입력을 동결해 두면 구현이 입력을 변경하려는 순간 `TypeError` 로 터지므로 "입력 불변" 을 별도 단언 없이도 강하게 보호한다(불변성 전용 테스트는 그래도 따로 둔다).
- **추첨 픽스처**: `P = [A,B,C,D,E]` 형태 `{ id: 'A' ... }` 5개(동결). 가중치 합이 2(= 0.25×4 + 1)인 이 구성을 쓰는 것이 핵심이다 — 모든 경계가 이진 정확(0.25, 0.5, 0.75, 1, 2)이라 부동소수 오차 없이 `random` 값 `0.125, 0.25, 0.375, 0.5` 가 경계에 정확히 떨어진다.
- **Red 확인**: Build 는 구현 파일을 만들기 전에 `node --test tests/menu-engine.test.mjs` 를 실행해 실패(모듈 없음)를 확인한다. 더 세밀하게 하려면 세 export 를 `throw new Error('not implemented')` 로 둔 스텁을 만들어 **테스트별 빨강**을 본 뒤 구현으로 교체한다.
- 총 테스트 수: 새 테스트 약 37개 → `npm test` 총수 ≥ 1 + 37 = 38 (기준선 1 미감소). 서브테스트·`for` 로 생성한 테스트도 개별 카운트된다.

### 테스트 목록 (이름 · 입력 · 기대값)

**모듈 표면 / 데이터**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| E1 | `export: 이름 있는 export 는 DEFAULT_MENUS, filterMenus, pickWeightedMenu 세 개뿐이다` | `Object.keys(engine).sort()` deepEqual `['DEFAULT_MENUS','filterMenus','pickWeightedMenu']`, `engine.default === undefined`, 두 함수의 `typeof` 가 `'function'`, `Array.isArray(DEFAULT_MENUS)` |
| D1 | `DEFAULT_MENUS: 16건 이상` | `DEFAULT_MENUS.length >= 16` |
| D2 | `DEFAULT_MENUS: 모든 원소가 { id, name, category, price, tags } 형태이고 id 는 유일하다` | 각 원소의 키 집합이 정확히 `id,name,category,price,tags`; `id`·`name` 은 비어 있지 않은 문자열; `price` 는 `Number.isInteger && > 0`; `tags` 는 비어 있지 않은 배열이고 원소가 모두 비어 있지 않은 문자열; `new Set(ids).size === length` |
| D3 | `DEFAULT_MENUS: category 는 한식·중식·일식·양식·분식 중 하나이며 다섯 분류가 모두 존재한다` | 모든 원소의 category ∈ 5분류; 5분류 각각 ≥ 1건 |
| D4 | `DEFAULT_MENUS: 확정된 id 순서와 분류가 설계와 동일하다(id 안정성)` | `DEFAULT_MENUS.map(m => [m.id, m.category])` deepEqual 위 표의 16쌍(순서 포함) |
| D5 | `DEFAULT_MENUS: 배열·원소·tags 가 모두 동결되어 있다` | `Object.isFrozen(DEFAULT_MENUS)`, 각 원소·각 `tags` 도 `isFrozen`; `assert.throws(() => DEFAULT_MENUS.push(x), TypeError)`; `assert.throws(() => { DEFAULT_MENUS[0].price = 1 }, TypeError)` |

**filterMenus**

| ID | 테스트 이름 | 입력 → 기대값 (FIX 기준) |
|---|---|---|
| F1 | `filterMenus: 옵션이 없으면 전체를 담은 새 배열을 반환한다` | `undefined`/`null`/`{}`/`{category:undefined, maxPrice:undefined, excludeIds:undefined}`/`{category:null, maxPrice:null, excludeIds:null}` 각각 → ids `['a','b','c','d','e']`, `result !== FIX`(새 배열), 결과 배열은 동결되지 않음 |
| F2 | `filterMenus: 입력을 변경하지 않고 같은 원소 참조를 입력 순서대로 반환한다` | `filterMenus([...FIX].reverse(), {category:'한식'})` → ids `['e','b','a']`(입력 역순 유지), 각 `result[i] === 원본 원소`(`assert.equal` 참조 동일), FIX 는 동결이라 변경 시 throw |
| F3 | `filterMenus: category 는 정확히 일치하는 메뉴만 남긴다` | `{category:'한식'}` → `['a','b','e']`; `'중식'` → `['c']`; `'일식'` → `['d']` |
| F4 | `filterMenus: 없는 분류·부분 문자열·공백·빈 문자열은 빈 배열이다(오류 아님)` | `'태국식'`, `'한'`, `' 한식'`, `'한식 '`, `''` → 모두 `[]` (throw 하지 않음) |
| F5 | `filterMenus: maxPrice 경계값은 포함한다` | `{maxPrice:10000}` → `['a','b','c']`(b·c 가격 정확히 10000 포함); `{maxPrice:9999}` → `['a']`; `{maxPrice:8000}` → `['a']`; `{maxPrice:7999}` → `[]`; `{maxPrice:15000}` → 전체; `{maxPrice:1e9}` → 전체 |
| F6 | `filterMenus: maxPrice 0 은 유효한 한도라 제한 없음이 아니라 빈 배열이다` | `{maxPrice:0}` → `[]` (truthy 검사로 0 이 무시되면 전체가 나와 실패) |
| F7 | `filterMenus: maxPrice 가 생략되거나 null 이면 가격 제한이 없다` | `{}`, `{maxPrice:undefined}`, `{maxPrice:null}` → 전체 |
| F8 | `filterMenus: excludeIds 는 지정한 id 만 제외한다` | `{excludeIds:['a','e']}` → `['b','c','d']`; `{excludeIds:['b']}` → `['a','c','d','e']` |
| F9 | `filterMenus: excludeIds 가 비어 있거나 없는 id 뿐이면 아무것도 제외하지 않는다` | `{excludeIds:[]}`, `{excludeIds:['zzz']}`, `{excludeIds:['A']}`(대소문자 다름) → 전체. 숫자 `{excludeIds:[1]}` 도 전체(형 변환 없음) |
| F10 | `filterMenus: 세 조건은 AND 로 결합된다` | `{category:'한식', maxPrice:10000}` → `['a','b']`(OR 이면 c 등이 섞임); `{category:'한식', maxPrice:10000, excludeIds:['a']}` → `['b']`; `{category:'중식', excludeIds:['c']}` → `[]`; `{category:'한식', maxPrice:7999}` → `[]` |
| F11 | `filterMenus: DEFAULT_MENUS 에 대해 결과가 모두 조건을 만족하고 빠진 메뉴는 모두 조건을 어긴다` | 조건 `{category:'한식', maxPrice:10000, excludeIds:['kimchi-jjigae']}` 로 호출: 결과의 모든 원소가 `category==='한식' && price<=10000 && id!=='kimchi-jjigae'`; `DEFAULT_MENUS` 중 결과에 없는 원소는 그 셋 중 적어도 하나를 어긴다; 결과 길이 ≥ 1. 조건 없는 호출은 `length === DEFAULT_MENUS.length` 이고 `result !== DEFAULT_MENUS` |
| F12 | `filterMenus: 가격이 숫자가 아닌 원소는 maxPrice 필터에서 제외된다` | `[{id:'s',category:'한식',price:'5000',tags:[]}, FIX[0]]`, `{maxPrice:10000}` → `['a']` |
| F13 | `filterMenus: TypeError — menus 가 배열이 아니다` | `for` 로 케이스별 테스트 생성: `undefined`, `null`, `{}`, `'abc'`, `42`, `new Set(FIX)`, `{ filter() { return [] }, length: 0 }`(덕 타이핑 거부), `() => []` → 각각 `assert.throws(() => filterMenus(c), TypeError)` |
| F14 | `filterMenus: TypeError — maxPrice 가 음수·비유한·숫자가 아니다` | `-1`, `-0.01`, `-Infinity`, `Infinity`, `NaN`, `'5000'`, `''`, `true`, `{}`, `[]` → `assert.throws(() => filterMenus(FIX, {maxPrice: c}), TypeError)`. 추가로 오류 객체가 `RangeError` 가 아님(`err.name === 'TypeError'`) 도 단언 |
| F15 | `filterMenus: TypeError — 빈 배열이거나 다른 조건이 있어도 잘못된 maxPrice 는 던진다` | `filterMenus([], {maxPrice:-1})`, `filterMenus(FIX, {category:'태국식', maxPrice:NaN})` → TypeError |
| F16 | `filterMenus: TypeError — options 가 객체가 아니거나 excludeIds 가 배열이 아니다` | `filterMenus(FIX, 'x')`, `5`, `true`, `[]` → TypeError; `{excludeIds:'a'}`, `{excludeIds:new Set(['a'])}`, `{excludeIds:5}`, `{excludeIds:{}}` → TypeError. 반대로 `{excludeIds:null}`·`{excludeIds:undefined}` 는 던지지 않고 전체 반환 |

**pickWeightedMenu** (`P` = 동결된 `[A,B,C,D,E]`, `r = (v) => () => v`)

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| P1 | `pickWeightedMenu: 빈 배열이면 null 을 반환하고 random 을 호출하지 않는다` | `calls=0` 스텁, `pickWeightedMenu([], {random})` → `=== null`(undefined 아님), `calls === 0`; 옵션 없이 `pickWeightedMenu([])` → `null` |
| P2 | `pickWeightedMenu: 원소가 하나면 그 원소를 그대로 반환한다` | `[X]`, random 이 `0`, `0.5`, `0.999999` 각각 → `=== X`(참조 동일); `recentIds:['X']` 여도 → `X` |
| P3 | `pickWeightedMenu: recentIds 가 없으면 균등 가중이며 경계는 반개구간이다` | `[A,B,C,D]` 에서 `random` 값 → 기대: `0`→A, `0.2499`→A, `0.25`→B, `0.4999`→B, `0.5`→C, `0.75`→D, `0.999999`→D. (총가중 4 이므로 `target = 4r`, 경계 `r=0.25` 는 정확히 target=1 → 엄격 `<` 이면 B). `[A,B]` 에서 `0.5` → B 도 확인 |
| P4 | `pickWeightedMenu: recentIds 메뉴는 가중치 0.25 로 경계가 이동한다` | `P`, `recentIds:['A','B','C','D']`(E 만 가중 1, 총 2): `0`→A, `0.1249`→A, `0.125`→B, `0.2499`→B, `0.25`→C, `0.375`→D, `0.4999`→D, `0.5`→E, `0.999999`→E. (감점 메뉴 A 가 `random=0` 에서 선택 가능 — 가중치 0 이 아님을 함께 증명) |
| P5 | `pickWeightedMenu: recentIds 메뉴와 일반 메뉴의 선택 비율은 0.25 : 1 이다` | `P`, 같은 recentIds, `i = 0..799`, `random = () => i / 800` 로 800번 추첨해 선택 횟수 집계 → **A=100, B=100, C=100, D=100, E=400** 정확히(`deepEqual` 카운트 맵). 즉 recent 한 개의 확률 = 일반 한 개의 1/4 |
| P6 | `pickWeightedMenu: 일부만 recent 인 경우에도 비율이 유지된다` | `[A,B,C]`, `recentIds:['B']`(가중 1, .25, 1 → 총 2.25), `random = () => (i + 0.5) / 900` (i=0..899; 경계 위에 놓이지 않게 반 칸 어긋난 격자) 900번 추첨 → **A=400, B=100, C=400** (구간 길이 비 1 : 0.25 : 1 = 4 : 1 : 4). 합 900 |
| P7 | `pickWeightedMenu: 모든 메뉴가 recent 이면 균등과 같다` | `P`, `recentIds:['A','B','C','D','E']` 와 `recentIds:[]` 로 같은 격자(`random = () => (i + 0.5) / 800`, i=0..799) 추첨 → 두 선택 시퀀스가 **원소별로 완전히 동일**하고 각 메뉴 카운트는 160 |
| P8 | `pickWeightedMenu: recentIds 가 비어 있거나 없는 id 뿐이거나 생략·null 이면 감점이 없다` | `P`(5개, 총 5, `target = 5r`), `random` 값 `[0, 0.21, 0.5, 0.99]` 에 대해 옵션 `undefined`, `{}`, `{recentIds:[]}`, `{recentIds:null}`, `{recentIds:['없는id','zzz']}` 모두 같은 선택 `A,B,C,E`. 별도로 `{recentIds:['A','A']}` 는 `{recentIds:['A']}` 와 같은 선택 시퀀스(중복 무해) |
| P9 | `pickWeightedMenu: random 을 추첨 1회당 정확히 한 번, 인자 없이 호출한다` | 호출 인자를 기록하는 스텁(`(...args) => { calls.push(args); return 0.3 }`), 추첨 1회 → `calls.length === 1`, `calls[0].length === 0`; 같은 스텁으로 3회 추첨 → 3 |
| P10 | `pickWeightedMenu: random 이 생략되면 Math.random 을 쓴다` | `t.mock.method(Math, 'random', () => 0)` → `pickWeightedMenu(P)` 가 A; 모킹을 `0.999999` 로 바꾸면(`mock.method` 재호출 또는 별도 테스트) E. `{random: undefined}`, `{random: null}` 도 Math.random 사용(모킹 값 확인) |
| P11 | `pickWeightedMenu: random 이 1 이상(범위 밖)이어도 마지막 메뉴를 반환한다` | `random` 이 `1`, `1.5`, `NaN` → `P` 의 마지막 `E`(null/undefined 아님); `-0.5` → 첫 메뉴 `A`. 같은 검사를 `recentIds` 가 있는 경우에도 |
| P12 | `pickWeightedMenu: 입력을 변경하지 않고 recentIds 메뉴도 결과 후보에서 제거하지 않는다` | `P` 동결·`recentIds` 동결 → 호출이 throw 하지 않음; 반환값은 `P` 의 원소(`P.includes(result)`); 결과 후보에 recent 메뉴가 실제로 포함됨(P4 의 `A`/`B` 결과로 증명되므로 여기서는 `P` 길이·내용 불변과 반환 참조 동일성만) |
| P13 | `pickWeightedMenu: TypeError — menus 가 배열이 아니다` | `undefined`, `null`, `{}`, `'abc'`, `42`, `new Set(P)` → TypeError (`null` 반환·undefined 반환이 아님) |
| P14 | `pickWeightedMenu: TypeError — recentIds 가 배열이 아니거나 random 이 함수가 아니다` | `{recentIds:'A'}`, `{recentIds:new Set(['A'])}`, `{recentIds:5}`, `{recentIds:{}}` → TypeError; `{random:0.5}`, `{random:'x'}`, `{random:{}}`, `{random:true}` → TypeError; `pickWeightedMenu(P, 'x')`, `pickWeightedMenu(P, [])` → TypeError |
| P15 | `pickWeightedMenu: TypeError — 빈 배열이어도 잘못된 옵션은 null 보다 먼저 던진다` | `pickWeightedMenu([], {recentIds:'x'})`, `pickWeightedMenu([], {random:5})` → TypeError |
| P16 | `통합 합성: filterMenus 결과를 pickWeightedMenu 에 넘긴다` | `pickWeightedMenu(filterMenus(DEFAULT_MENUS, {category:'분식'}), {random: () => 0})` → `DEFAULT_MENUS` 의 첫 분식 메뉴(`tteokbokki`); `filterMenus(DEFAULT_MENUS, {maxPrice:0})` 결과를 넘기면 `null`; `excludeIds` 로 한 분류를 모두 제외해도 `null` |

---

## 수용 기준 매핑

| # | spec 수용 기준 | 검증 방법 (증명하는 테스트) |
|---|---|---|
| 1 | DEFAULT_MENUS 16건 이상 | **D1**(길이 ≥ 16), 형태·유일 id·분류 유효성은 **D2·D3**, id/분류 확정 **D4**, 동결 **D5**, 노출 계약 **E1** |
| 2 | 카테고리·예산·제외 ID 필터 정확 동작 | 카테고리 **F3·F4**, 예산(경계 포함·0·무제한·비숫자 가격) **F5·F6·F7·F12**, 제외 ID **F8·F9**, 결합 **F10**, 새 배열·불변·순서·참조 **F1·F2**, 실제 데이터 **F11**, 합성 **P16** |
| 3 | recentIds 감점 가중치 추첨 검증 | 경계값 **P3**(균등)·**P4**(0.25 경계)·**P6**(부분 recent), 비율 **P5**(100:400 정확 카운트)·**P6**, 전부 recent = 균등 **P7**, 감점 없는 입력 변형 **P8**, 난수 계약(1회·기본값·범위 밖) **P9·P10·P11**, 불변 **P12**, 빈 배열·단일 **P1·P2** |
| 4 | 잘못된 입력 TypeError | filterMenus **F13·F14·F15·F16**, pickWeightedMenu **P13·P14·P15** (모두 클래스를 `TypeError` 로 단언) |
| 5 | npm test 전체 통과 | `npm test` 실행: 기준선 `tests 1 / failures 0` 대비 **신규 실패 0, 총수 ≥ 1 + 신규 테스트 수(약 38)**. `baseline.test.mjs` 는 그대로 통과해야 함 |

---

## 불변 규칙

Build·Verify 는 아래 각 항목에 대해 **변이(일부러 틀린 구현)를 `src/menu-engine.mjs` 에 임시로 넣고 `npm test`(최소 `node --test tests/menu-engine.test.mjs`)가 빨강이 되는지** 확인한다. 빨강이 안 나는 변이는 커버리지 구멍 — 테스트를 보강하거나, 못 덮으면 그 사실을 보고한다. 변이를 넣은 뒤에는 **반드시 원복**하고 `git diff` 로 변이 흔적이 없는지 확인한다. "잡는 테스트" 는 위 테스트 목록의 ID 이다.

| # | 불변 규칙 (바꾸면 안 되는 것) | 변이 예시 | 잡아야 할 테스트 |
|---|---|---|---|
| R1 | 이름 있는 export 는 정확히 `DEFAULT_MENUS`·`filterMenus`·`pickWeightedMenu` 셋. default export 없음 | 함수 이름을 `filterMenu` 로 변경 / `export default` 추가 / 불필요한 상수 export 추가 | E1 |
| R2 | `DEFAULT_MENUS` 는 **16건 이상**(설계 확정 16건) | 메뉴 1건 삭제(15건) | D1 (D4 도 길이 불일치로 실패) |
| R3 | 각 메뉴는 키가 정확히 `{id,name,category,price,tags}`, `id` 유일·비어있지 않은 문자열, `price` 는 양의 정수, `tags` 는 비어있지 않은 문자열 배열 | id 하나를 중복 / `price` 를 `0`·`-1`·`'9000'`·`9000.5` 로 / `tags` 키 삭제·빈 배열 / 불필요한 키(`rating`) 추가 | D2 |
| R4 | `category` 는 한식·중식·일식·양식·분식 5분류만, 다섯 모두 1건 이상 | 한 메뉴 분류를 `'퓨전'` 으로 / 분식 2건을 모두 `'한식'` 으로 | D3 |
| R5 | 확정된 id 16개·순서·분류는 변경 금지(히스토리 id 안정성) | id `udon` → `u-don` / 두 메뉴 순서 교환 / 메뉴 분류 교체 | D4 |
| R6 | `DEFAULT_MENUS` 배열·원소·tags 는 깊이 동결 | `Object.freeze` 제거 / 바깥 배열만 freeze 하고 원소·tags 는 미동결 | D5 |
| R7 | `filterMenus` 는 **항상 새 배열**을 반환(옵션이 없어도 입력과 다른 참조), 입력 배열·원소를 변경하지 않는다 | 옵션 없을 때 `return menus` / `menus.splice`·`menus.sort` 로 제자리 변경 / 결과를 입력에 `push` | F1·F2·F11 (동결 입력 덕에 변경 시도는 즉시 throw) |
| R8 | 결과 원소는 입력 원소와 **같은 참조**(복제 금지), **입력 순서 유지**(정렬 금지) | `map(m => ({...m}))` 복제 / 가격순·id순 정렬 / `reverse` | F2 |
| R9 | `category` 는 `===` **정확 일치**. 미지정(`undefined`/`null`)이면 필터 없음. 알 수 없는 값·부분 문자열·공백·`''` 은 빈 배열(오류 아님) | `!==` 로 뒤집기 / `includes`·`startsWith` 부분 일치 / `trim()`·`toLowerCase` 정규화 / `''` 를 "전체"로 처리 / 알 수 없는 분류에서 throw | F3·F4 |
| R10 | `maxPrice` 는 **`price <= maxPrice`(경계 포함)** | `<` 로 변경 / `>=` 로 방향 뒤집기 / `price - 1 <= maxPrice` 식 off-by-one | F5 (10000 경계의 b·c, 8000 의 a) |
| R11 | `maxPrice === 0` 은 유효한 한도(빈 배열)이고, 생략·`null` 은 제한 없음 | `if (maxPrice)` 같은 truthy 검사(0 이 무시되어 전체 반환) / `null` 을 제한 없음이 아닌 TypeError 로 처리 | F6, F7 |
| R12 | `excludeIds` 는 `menu.id` strict equal 일치 시 **제외**(포함이 아님), 일치하지 않으면 유지. 형 변환·대소문자 정규화 없음 | `has` 결과를 반대로(제외 대신 그 id 만 남김) / `String(id)` 변환·`toLowerCase` / 첫 id 만 제외 | F8·F9 |
| R13 | 세 조건은 **AND** 결합 | `\|\|` 로 결합(OR) / 마지막 조건만 적용 / 조건 하나가 있으면 나머지를 건너뜀 | F10, F11 |
| R14 | 가격이 숫자가 아닌 원소는 `maxPrice` 가 있으면 제외(느슨 비교 금지) | `typeof price === 'number'` 검사 제거(`'5000' <= 10000` 이 참이 됨) | F12 |
| R15 | `filterMenus` 의 `menus` 검증은 **`Array.isArray`**(덕 타이핑 금지) → 아니면 `TypeError` | `Array.isArray` 를 `typeof menus.filter === 'function'` 으로 / 검증 제거(네이티브 오류가 우연히 TypeError 일 뿐인 경로 포함) / `RangeError`·`Error` 로 교체 | F13 (`{filter(){}}` 와 `new Set` 케이스) |
| R16 | `maxPrice` 가 **음수·NaN·±Infinity·비숫자(문자열·불리언 등)** 이면 **`TypeError`**(다른 오류 클래스 금지), 검증은 menus 가 비어 있거나 다른 조건이 있어도 필터링 전에 수행 | `< 0` 을 `<= 0` 로 바꿔 0 을 거부(F6 도 실패) / `< 0` 검사 제거(`-1` 이 빈 배열로 통과) / `Number.isFinite` 대신 `isNaN` 만(Infinity 통과) / 문자열을 `Number()` 변환 / `RangeError` 사용 / `menus.length === 0` 일 때 검증 생략 | F14, F15, F6 |
| R17 | `options` 는 `undefined`/`null` → `{}`, 그 외 비객체·배열은 `TypeError`; `excludeIds`·`recentIds` 는 `undefined`/`null` → `[]`, 그 외 비배열은 `TypeError` | 비객체 options 를 조용히 무시 / `excludeIds` 에 문자열을 넘기면 `includes` 가 동작해 버림(문자열의 부분 문자열 매칭) / `null` 을 TypeError 로 처리 | F16, P14, F1 |
| R18 | `pickWeightedMenu` 는 **빈 배열이면 `null`**(undefined·throw 아님), 이때 `random` 호출 없음 | `return undefined` / 빈 배열에서 throw / 빈 배열에서도 `random()` 호출 | P1 |
| R19 | 가중치: `recentIds` 에 있는 메뉴 **0.25**, 나머지 **1**. recent 메뉴도 **추첨 대상에 남는다**(가중치 0 이 아님) | 0.25 → `0.5`·`0.1`·`0` / 감점 없음(둘 다 1) / 가중치 뒤바꿈(recent=1, 나머지=0.25) / recent 메뉴를 후보에서 제거(`filter`) | P4, P5, P6, P7 |
| R20 | 선택식: `target = random() * 총가중치`, 입력 순서로 누적하며 **`target < 누적합` 이 처음 참인 메뉴**(엄격 `<`) | `<=` 로 변경(경계 `0.25`·`0.5` 에서 다음 메뉴가 아닌 이전 메뉴 선택) / `random() * menus.length` 로 가중치 무시(`Math.floor`) / 총가중치 계산에서 감점 누락 / 역순 누적 / 누적에 이전 항목 가중치 빠뜨림 | P3, P4, P5 |
| R21 | `random()` 은 추첨 1회에 **정확히 한 번**, 인자 없이 호출. 호출 결과는 주입된 `random` 에서만 얻는다 | `random()` 을 두 번 호출해 곱/평균 / `random(menus)` 인자 전달 / 주입 `random` 을 무시하고 `Math.random` 하드코딩 | P9, P3(주입값이 결과를 결정) |
| R22 | `random` 생략·`null` 이면 호출 시점의 `Math.random` 을 쓴다 | 기본값을 고정 상수 함수(`() => 0.5`)로 / 모듈 로드 시 `Math.random` 참조를 캡처(모킹이 안 먹음) | P10 |
| R23 | 루프를 끝까지 돌아도(범위 밖 `random`) **마지막 메뉴 객체**를 반환, `random` 이 음수면 첫 메뉴 | 꼬리 폴백 제거(`undefined` 반환) / `null` 반환 / throw | P11 |
| R24 | 반환값은 **입력 `menus` 의 원소 그대로**(복제·id·인덱스 아님), 입력·`recentIds` 불변 | `{...menu}` 복제 반환 / `menu.id` 반환 / 인덱스 반환 / `menus.sort` 로 제자리 정렬 / `recentIds.push` | P2, P12, P16 |
| R25 | `pickWeightedMenu` 는 **필터링하지 않는다**(recentIds·가격 등으로 후보를 제거하지 않음) | `menus` 에서 recent 를 걸러낸 뒤 추첨 | P4, P5 (recent 가 선택됨), P12 |
| R26 | `pickWeightedMenu` 의 `menus` 비배열·`recentIds` 비배열·`random` 비함수는 `TypeError`, 검증은 빈 배열 `null` 판정보다 **먼저** | `menus` 비배열에 `null` 반환 / `random` 비함수를 무시하고 `Math.random` 사용 / 빈 배열 early-return 을 검증 앞에 둠 | P13, P14, P15 |
| R27 | 모듈은 **외부·내장 import 가 없고**(순수 ES module) 로드 시 부작용이 없다 | `import fs from 'node:fs'`, 로드 시 `console.log`·전역 변경 추가 | (변이 테스트 대상 아님) Verify 가 `grep -n "^import\|require(" src/menu-engine.mjs` 가 비어 있는지와 `package.json` 불변(`git diff --stat`)을 직접 확인 |

참고: R9~R13·R16 처럼 한 줄에 변이가 여러 개인 항목은 **변이마다 따로** 넣어 각각 빨강을 확인한다(한 번에 여러 개를 넣으면 어느 테스트가 어느 변이를 잡았는지 모호해진다).

---

## 코드베이스 지식 · 함정

- **저장소 상태**: `src/` 에는 `.gitkeep` 뿐, `tests/` 에는 `baseline.test.mjs`(`1 + 1 === 2`) 뿐. 이 모듈이 저장소의 첫 모듈이라 따를 기존 유틸·패턴이 없다. `package.json` 은 `"type": "module"`, `engines.node >= 22`, `scripts.test = "node --test tests/*.test.mjs"`, `scripts.start = "node src/server.mjs"`(TSK-02-01 몫).
- **코딩 스타일**(baseline 에서 관찰): 세미콜론 없음, 작은따옴표, 2칸 들여쓰기, 한국어 주석·테스트 이름. 파일 확장자는 `.mjs`.
- **테스트 글롭**: 테스트는 반드시 `tests/` **바로 아래** `*.test.mjs` 여야 `npm test` 가 집어든다(하위 폴더·다른 확장자는 실행되지 않음). 글롭을 넓히지 말 것(`.claude/skills/` 안의 스킬 테스트는 실행 대상이 아니다 — `CLAUDE.md`).
- **병렬 작업 충돌 방지**: 같은 시기에 `TSK-01-02/03/04` 가 각자 다른 파일을 만든다. 이 작업은 자기 두 파일과 `docs/tasks/TSK-01-01/` 만 건드린다. `package.json`·`.claude/`·`baseline.test.mjs`·`.env` 는 수정하지 않는다(`.env` 는 읽지도 출력하지도 않는다).
- **Build 중 임시 변이**를 `src/menu-engine.mjs` 에 넣었다면 커밋 전 원복 필수. 커밋은 파일명을 명시하고(`git add -A` 금지), 모든 커밋에 `--trailer "DFlow-Order: 5ed21fda-e89c-4399-b1aa-e9b1fa89c5f3"` 를 붙인다(state.json `order`). 이 Design Phase 에서는 커밋하지 않았다(오케스트레이터 몫).
- **부동소수 함정**: 가중치 0.25·1 의 합은 이진 정확해서 `target < acc` 경계 테스트가 안전하다. 그러나 테스트 안에서 `0.1 + 0.2` 류의 비정확한 `random` 값을 경계로 쓰면 안 된다 — 경계는 `0.125·0.25·0.375·0.5·0.75` 같은 이진 정확값만 쓴다. P6(총가중 2.25)는 경계가 정수로 안 떨어지므로 `(i + 0.5)/900` 격자를 써서 경계 위에 놓이지 않게 한다.
- **`node:test` 모킹**: `t.mock.method(Math, 'random', () => 0.5)` 는 테스트 종료 시 자동 복원된다. `pickWeightedMenu` 의 `random = Math.random` 기본값이 **호출 시점**에 평가되므로 모킹이 먹는다(모듈 로드 시점에 캡처하면 안 먹는다 — R22).
- **`assert.throws(fn, TypeError)`** 는 `instanceof` 로 판정하므로 서브클래스는 통과한다. `RangeError` 는 `TypeError` 의 서브클래스가 아니므로 실패한다 — 의도대로다. 오류 **메시지 문구는 단언하지 않는다**(국문 문구 변경에 취약). 다만 메시지에는 어떤 인자가 잘못됐는지(`menus`/`maxPrice`/`excludeIds`/`recentIds`/`random`/`options`)를 담는다.
- **동결 입력의 부수 효과**: 동결된 배열에 `sort`·`splice`·`push` 를 하면 ESM(strict)에서 `TypeError` 가 난다. F13 류 "TypeError 를 기대하는 테스트"는 **잘못된 입력 케이스만** 동결 픽스처와 섞어 쓰지 않도록 주의(변이가 다른 이유로 TypeError 를 내 오탐 통과하는 일이 없도록, TypeError 테스트는 유효한 입력부와 무효 입력부가 분리돼 있어야 한다 — 예: F14 는 FIX 를 유효 menus 로 쓰고 maxPrice 만 무효로 만든다).
- **윈도우**: 개발 셸이 Windows(Git Bash/PowerShell)다. 경로는 `/` 를 쓰고, 줄바꿈은 `.gitattributes` 가 관리한다. 새 파일은 LF 로 저장하는 것이 안전하다.

---

## TSK-02-01 인수 메모 (통합 작업자용)

- 이 모듈은 **수정 없이 import** 된다: `import { DEFAULT_MENUS, filterMenus, pickWeightedMenu } from './menu-engine.mjs'` (브라우저 `<script type="module">` 에서도 그대로 로드 가능 — Node 내장 import 가 없다).
- 합성 권장: `pickWeightedMenu(filterMenus(DEFAULT_MENUS, { category, maxPrice, excludeIds }), { recentIds, random })`. 결과가 `null` 이면 "조건에 맞는 메뉴 없음" UI 처리.
- **UI → 계약 번역은 통합 쪽 책임**이다.
  - "전체" 분류는 `category: undefined` (빈 문자열 `''` 는 *아무것도 매칭하지 않아* 빈 배열이 된다).
  - 예산 입력 칸이 비어 있으면 `maxPrice: undefined`. **`Number('')` 은 `0`** 이라 그대로 넘기면 항상 빈 결과가 된다. 숫자 문자열은 직접 `Number()` 후 유한·0 이상을 확인해서 넘긴다(문자열을 넘기면 `TypeError`).
  - `recentIds`/`excludeIds` 는 **배열**로 넘긴다(`Set` 은 `TypeError`).
- 히스토리 저장소(TSK-01-04)가 저장하는 메뉴 id 는 이 모듈의 `id`(`kimchi-jjigae` 등)와 같은 문자열이어야 `recentIds` 감점이 작동한다.
- `DEFAULT_MENUS` 는 동결돼 있다 — 변경하려면 `structuredClone` 또는 `[...]`/`filterMenus` 로 복사본을 만든다.
- 실제 앱에서는 `random` 을 생략하면 `Math.random` 이 쓰인다. 룰렛 휠(TSK-01-02)이 당첨 각도를 따로 계산하더라도, 당첨 메뉴 자체는 이 함수가 정하는 것으로 통일하는 것을 권장한다.
