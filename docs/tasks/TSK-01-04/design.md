# TSK-01-04 설계 — 점심 히스토리 저장소 및 통계 집계

- 작업: `TSK-01-04` (WP-01 병렬 4모듈 중 4번) · 브랜치 `agent/312ba2ee-history-store`
- 게이트 기준선: `npm test` → **tests 81 / fail 0** (Node v24.19.0, 설계 시점에 재확인). 게이트 = 기준선 대비 신규 실패 0 + 테스트 총수 미감소(81 이상).
- 에이전트 프롬프트(`agent_prompt`): 없음. 제약은 spec 과 `CLAUDE.md` 뿐이다.
- 복잡도 판정(한 줄): depends 0 → 0점 · 아키텍처·보안 등 키워드 없음 → 0점 · category dev → 합계 0 → sonnet (state.json 의 model 과 일치).
- 이 문서는 **다음 Phase(Build·Verify)와 TSK-02-01 작업자에게 컨텍스트의 전부**다. 공개 계약·결정 사항·불변 규칙이 여기에 확정돼 있다.

---

## 접근 방식

`src/history-store.mjs` 는 **의존성 0 의 ES module** 이고 `createHistoryStore` 하나만 export 한다. `import` 문이 없고 로드 시 부작용이 없다. 핵심 선택은 세 가지다.

1. **저장 경로를 하나로 통일한다.** `storage` 가 `null` 이면 내부 `Map` 으로 만든 `{ getItem, setItem }` 를 쓰고, 아니면 호출자가 준 객체를 쓴다. 이후 모든 코드는 이 두 메서드만 부른다. 메모리 모드와 localStorage 모드가 같은 코드(JSON 문자열 직렬화 포함)를 지나므로 "메모리에서는 되는데 저장소에서는 안 되는" 차이가 생기지 않고, 매 호출이 새로 파싱한 새 객체를 돌려주므로 **복사본 깊이 문제가 구조적으로 사라진다**.
2. **캐시하지 않고 매 호출마다 storage 를 다시 읽는다.** 읽기-수정-쓰기(`addEntry`)를 매번 최신 저장값 위에서 하므로, 같은 storage 를 보는 저장소 인스턴스 둘이나 브라우저 탭 둘이 서로의 기록을 덮어쓰지 않는다(캐시를 두면 탭 A 가 낡은 배열을 통째로 다시 써서 탭 B 의 기록을 지우는 lost update 가 난다). 비용은 수십~수천 건 JSON 파싱이라 무시할 수 있다.
3. **읽기는 절대 죽지 않고, 쓰기 실패는 숨기지 않는다.** 저장값이 깨졌거나(파싱 실패·배열 아님·불량 항목) `getItem` 이 던져도 읽기 계열(`listEntries`·`recentMenuIds`·`topMenus`)은 복구한 배열(최악의 경우 `[]`)로 계속 동작한다 — 히스토리 때문에 룰렛 화면이 죽으면 안 된다. 반대로 `setItem` 이 던지면(용량 초과 등) `addEntry`·`clear` 는 그 오류를 **그대로 던진다**: 조용히 삼키면 사용자가 기록이 남았다고 믿는다. `addEntry` 는 읽기-수정-쓰기이므로 **`getItem` 이 던질 때도 그대로 던진다**: 기존 기록을 못 읽은 채 `[]` 로 보고 쓰면 멀쩡한 이력 전체를 1건으로 덮어쓴다(S9).

정렬·집계는 모두 **하나의 전순서**(date 내림차순, 같은 시각이면 나중에 추가된 것이 앞)에서 파생한다. `listEntries` 가 이 순서로 정렬하고, `recentMenuIds`·`topMenus` 는 정렬된 목록을 한 번 훑는 것으로 구현한다. 그래서 동점·중복 처리가 입력 순서나 엔진 정렬 구현에 의존하지 않고 결정적이다.

---

## 변경 파일 목록

| 구분 | 경로 | 비고 |
|---|---|---|
| 생성 | `src/history-store.mjs` | 구현 (Build). 기존 `src/menu-engine.mjs`·`.gitkeep` 은 건드리지 않는다 |
| 생성 | `tests/history-store.test.mjs` | 테스트 (Build 에서 **먼저** 작성). `npm test` 글롭 `tests/*.test.mjs` 에 걸리도록 `tests/` 바로 아래 |
| 생성 | `docs/tasks/TSK-01-04/design.md` | 이 문서 (Design) |
| 생성(후속 Phase) | `docs/tasks/TSK-01-04/` 아래 verify·완료 기록 | 이 디렉터리 안에서만 |
| 수정 금지 | `docs/tasks/TSK-01-04/spec.md`, `state.json` 내용 | 오케스트레이터 소유 |
| 수정 금지 | `package.json`, `.claude/`, 다른 작업(`TSK-01-01/02/03`, `TSK-02-01`)의 파일, `.env`, `tests/baseline.test.mjs` | 변경 범위 규칙(`CLAUDE.md`) |

기존 파일을 수정하는 항목은 없다(전부 신규 생성). 외부 npm 패키지를 추가하지 않는다.

---

## 공개 계약

ES module **named export 하나**: `createHistoryStore`. default export 없음, 추가 export 없음(상수·헬퍼는 모듈 내부).

### 시그니처

```js
createHistoryStore(storage = null, storageKey = 'lunch-history-v1') → store
```

| 인자 | 기본값 | 의미·검증 |
|---|---|---|
| `storage` | `null` | `null`/`undefined` → 이 인스턴스 전용 내부 메모리 저장소(인스턴스끼리 공유하지 않음). 그 외에는 **`getItem`·`setItem` 이 둘 다 함수인 객체**여야 한다. 아니면 `TypeError`. `removeItem`·`clear`·`length` 등 다른 메서드는 **절대 호출하지 않는다**(storage 계약은 getItem/setItem 둘뿐). |
| `storageKey` | `'lunch-history-v1'` | 비어 있지 않은 문자열이어야 한다(`undefined` 만 기본값). `null`·`''`·비문자열 → `TypeError`. 같은 storage 라도 키가 다르면 완전히 분리된다. |

### `store` 의 메서드 (정확히 다섯 개)

| 메서드 | 시그니처 | 반환 | 던지는 오류 |
|---|---|---|---|
| `addEntry` | `addEntry({ menuId, menuName, category, totalAmount = 0, headcount = 1, date })` | 저장된 항목의 **사본** `Entry` | `TypeError`(입력 검증), storage `getItem`·`setItem` 이 던진 오류(그대로) |
| `listEntries` | `listEntries()` | `Entry[]` **최신순 새 배열** | 없음 |
| `recentMenuIds` | `recentMenuIds(limit = 3)` | `string[]` 최근 **서로 다른** 메뉴 ID, 최신 먼저, 최대 `limit` 개 | `TypeError`(limit) |
| `topMenus` | `topMenus(limit = 3)` | `{ menuId, menuName, count }[]` 횟수 내림차순, 최대 `limit` 개 | `TypeError`(limit) |
| `clear` | `clear()` | `undefined` | storage `setItem` 이 던진 오류(그대로) |

`Entry = { menuId: string, menuName: string, category: string, totalAmount: number, headcount: number, date: string }` — **키는 정확히 이 6개**, `date` 는 항상 **ISO 8601 UTC 문자열**(`Date#toISOString()` 형태, 예 `'2026-12-16T03:00:00.000Z'`).

### `addEntry` 입력 규칙

| 필드 | 규칙 |
|---|---|
| (인자) | 일반 객체여야 한다. `undefined`·`null`·배열·원시값 → `TypeError`. 인자 객체는 변경하지 않는다. |
| `menuId`, `menuName`, `category` | **비어 있지 않은 문자열**(필수). 아니면 `TypeError`. 앞뒤 공백 정리·대소문자 변환 없음. `category` 를 5분류 중 하나로 제한하지 않는다(저장소는 메뉴 엔진에 결합하지 않는다). |
| `totalAmount` | 생략·`undefined`·`null` → `0`. 그 외 **`typeof 'number'`, 유한, `>= 0`**. 아니면 `TypeError`. 정수 제한 없음. |
| `headcount` | 생략·`undefined`·`null` → `1`. 그 외 **`Number.isInteger` 이고 `>= 1`**. 아니면 `TypeError`. |
| `date` | 생략·`undefined`·`null` → 호출 시점의 현재 시각(`new Date(Date.now())`). `Date` 인스턴스 또는 문자열만 허용, 나머지(숫자·불리언·객체)는 `TypeError`. 해석 결과가 Invalid Date(`'어제'`, `''`, `'2026-13-45'`, `new Date('x')`)면 `TypeError`. 통과하면 `toISOString()` 으로 정규화해 저장. 문자열은 ISO 8601 만 쓰도록 권장한다(비ISO 문자열 해석은 엔진 의존). |

검증은 **storage 를 건드리기 전에** 모두 끝낸다. 실패한 `addEntry` 는 `getItem`/`setItem` 을 한 번도 부르지 않는다.

### 저장 JSON 형태

`storage.getItem(storageKey)` 의 값은 **JSON 배열 문자열**이다. 원소는 `Entry` 6키 객체이고 **추가한 순서대로(오래된 것이 앞)** 쌓는다. 표시용 최신순 정렬은 읽을 때 한다. 빈 상태는 `[]`(`clear()` 후에도 키는 남고 값이 `'[]'` 가 된다 — `removeItem` 을 쓰지 않으므로). 키가 아예 없거나 `getItem` 이 `null` 을 돌려주면 빈 배열로 본다.

```json
[{"menuId":"kimchi-jjigae","menuName":"김치찌개","category":"한식","totalAmount":36000,"headcount":4,"date":"2026-12-16T03:00:00.000Z"}]
```

### 읽기 복구 규칙 (`readAll`, 모든 읽기·`addEntry` 의 첫 단계)

1. `getItem` 이 던지면 → 읽기 계열(`listEntries`·`recentMenuIds`·`topMenus`)은 `[]`. **`addEntry` 는 그 오류를 그대로 던지고 `setItem` 을 부르지 않는다**(아래 2~5 는 둘 다 같다).
2. 반환값이 문자열이 아니면(`null`·`undefined`·숫자·객체) → `[]`.
3. `JSON.parse` 가 던지면 → `[]`.
4. 파싱 결과가 배열이 아니면(`null`·`{}`·`"x"`·`5`·`true`·단일 항목 객체) → `[]`.
5. 배열이면 원소를 하나씩 검증한다. 객체가 아니거나(`null`·숫자·문자열·배열), 6필드 검증(위 `addEntry` 규칙에서 **기본값 없이**: 필드 결손·`headcount: 0`·`totalAmount: -1`·잘못된 date 등)에 걸리면 **그 항목만 버리고** 나머지는 보존한다. 유효 항목은 6키만 남기고 알 수 없는 키는 버린다.
6. **읽기는 storage 에 쓰지 않는다**(복구해도 `setItem` 호출 없음). 깨진 값은 다음 `addEntry`/`clear` 가 정상 배열로 덮어쓴다(불량 항목은 그때 사라진다).

### 정렬·집계 정의

- **전순서**: `date` 의 시각(밀리초) **내림차순**, 같은 시각이면 **나중에 추가된 것(저장 배열에서 뒤쪽)이 앞**. `listEntries()` 는 이 순서.
- `recentMenuIds(limit)`: 전순서를 앞에서부터 훑으며 아직 안 나온 `menuId` 를 모으고 **서로 다른 ID 가 `limit` 개가 되면 멈춘다**(limit 은 항목 수가 아니라 서로 다른 ID 수).
- `topMenus(limit)`: `menuId` 별로 **기록 건수**를 센다(`headcount`·`totalAmount` 가중 없음). 정렬은 `count` 내림차순, **동점이면 해당 메뉴의 가장 최근 기록이 더 최신인 쪽이 앞**(전순서에서 먼저 등장한 쪽). 각 메뉴의 `menuName` 은 **가장 최근 기록의 이름**. 구현은 전순서를 훑어 `Map`(첫 등장 = 최신 순으로 삽입)을 만들고 `count` 로 **안정 정렬**(ES2019+ 보장)하면 동점 규칙이 자동으로 따라온다.
- `limit` 검증: `undefined`/`null` → 3. 그 외 **`Number.isInteger` 이고 `>= 0`**, 아니면 `TypeError`(음수·소수·`NaN`·`Infinity`·문자열·불리언·객체). `0` → `[]`. 서로 다른 메뉴 수보다 크면 전부. 검증은 storage 읽기 전에 한다(빈 저장소에서도 잘못된 limit 은 던진다).

### 구현 스케치 (형태를 강제하지 않되 계산식·순서는 불변 규칙을 따른다)

```js
const DEFAULT_KEY = 'lunch-history-v1'
const DEFAULT_LIMIT = 3

function toIsoDate(value) {
  let d
  if (value instanceof Date) d = value
  else if (typeof value === 'string') d = new Date(value)
  else throw new TypeError('date 는 Date 또는 날짜 문자열이어야 합니다')
  if (Number.isNaN(d.getTime())) throw new TypeError('date 가 올바른 날짜가 아닙니다')
  return d.toISOString()
}

function buildEntry(raw) {            // 기본값 없음 — addEntry 는 기본값을 채운 뒤 호출, 읽기는 그대로 호출
  // menuId/menuName/category 비어있지 않은 문자열, totalAmount 유한 >= 0, headcount 정수 >= 1 검증
  return { menuId, menuName, category, totalAmount, headcount, date: toIsoDate(raw.date) }
}

function newestFirst(entries) {       // entries 는 저장 순서(오래된 것 앞)
  return entries
    .map((entry, index) => ({ entry, index, time: Date.parse(entry.date) }))
    .sort((a, b) => b.time - a.time || b.index - a.index)
    .map((x) => x.entry)
}
```

메모리 저장소: `new Map()` 을 닫고 `getItem: (k) => (m.has(k) ? m.get(k) : null)`, `setItem: (k, v) => { m.set(k, v) }`.

---

## spec 이 정하지 않은 지점의 결정

원칙: 간단하고 안전한 쪽. spec 에 없는 메서드·옵션은 추가하지 않는다. 형제 모듈(`menu-engine`)의 관례(잘못된 입력은 `TypeError` 하나로, `undefined`/`null` 은 "미지정", 한글 메시지)를 따른다.

| # | 질문 | 선택 | 근거 |
|---|---|---|---|
| S1 | "최신순" 의 기준 | **`date` 시각 내림차순**, 같은 시각이면 **나중에 추가된 것이 앞**. 과거 날짜를 뒤늦게 기록해도 그 날짜 자리에 들어간다 | 히스토리의 의미는 "언제 먹었나"이고 `recentMenuIds` 는 "최근에 먹은 것 감점"이 목적이라 먹은 날짜가 기준이어야 한다. 추가 순서만 쓰면 어제 점심을 오늘 입력했을 때 어제 것이 "가장 최근"이 되어 감점이 엇나간다. 동률(같은 날 여러 건·`date` 생략 연속 추가)은 추가 순서로 끊어야 결정적이다 |
| S2 | `date` 허용 형태·저장 형태 | `Date` 인스턴스 또는 문자열(ISO 권장). 저장·반환은 **`toISOString()` 문자열**(UTC). 숫자(epoch)·불리언·객체는 `TypeError` | JSON 에 안전하고 사전순=시간순이며 `deepEqual` 이 쉽다(반환에 `Date` 객체를 두면 호출자가 `Date` 를 변경해 상태를 오염시킬 수 있다). 숫자는 `new Date(5)` 가 1970 으로 "유효"해져 실수가 조용히 통과하므로 거부 |
| S3 | 잘못된 날짜 | `TypeError`(Invalid Date·빈 문자열·`2026-13-45`) | 형제 관례(검증 실패는 TypeError 하나). 조용히 "지금"으로 대체하면 사용자가 입력한 날짜가 사라진다 |
| S4 | `date` 생략 시 현재 시각과 테스트 | `new Date(Date.now())` 로 **호출 시점**에 평가. 테스트는 `t.mock.method(Date, 'now', () => 고정값)` 으로 고정 | `new Date()` 는 `Date.now` 모킹을 따르지 않으므로 반드시 `Date.now()` 경유. 설계 시점에 이 모킹이 `node:test` 에서 동작함을 확인했다. 모듈 로드 시점에 캡처하면 안 된다(불변 규칙) |
| S5 | 날짜만 있는 문자열(`'2026-12-16'`) | ISO 사양대로 **UTC 자정**으로 해석(`'2026-12-16T00:00:00.000Z'`). 그대로 둔다 | 엔진 표준 동작을 따르는 것이 가장 덜 놀랍다. 지역 시간대 보정은 spec 밖. 통합 쪽이 날짜 입력을 넘길 때 주의할 점은 인수 메모에 적었다 |
| S6 | storage 계약 | **`getItem`/`setItem` 둘만 사용**. `clear()` 는 `setItem(key, '[]')` | spec 이 둘만 약속한다. `removeItem` 에 기대면 spec 을 지킨 모의 storage 에서 `clear()` 가 죽는다. 테스트의 모의 storage 는 일부러 두 메서드만 갖는다 |
| S7 | 깨진 저장값의 범위 | 파싱 실패 + **비배열**(`null`·`{}`·`"x"`·`5`·`true`) + **비문자열 getItem 반환** + **배열 속 불량 항목**(개별 제거, 나머지 보존) 전부 복구. 복구 뒤 `addEntry` 가 정상 동작하고 깨진 값을 덮어쓴다 | spec 은 "깨져 있어도 안전하게 복구" 만 말한다. 파싱만 막고 `{}` 를 `.map` 에 넘기면 "복구했다" 는 말과 달리 죽는다. 불량 항목 하나로 전체 이력을 날리는 것보다 개별 제거가 낫다 |
| S8 | 읽기가 복구한 값을 저장소에 되쓰는가 | **아니오**(읽기는 쓰지 않는다) | 읽기에 쓰기 부작용을 두면 탭 두 개가 서로 되쓰며 경합하고, 예측하기 어려워진다. 덮어쓰기는 어차피 다음 `addEntry` 때 일어난다 |
| S9 | `getItem` 이 던질 때 | 읽기 계열은 `[]` 로 복구. **`addEntry` 는 원래 오류를 그대로 던지고 아무것도 쓰지 않는다**. `clear` 는 읽지 않으므로 무관 | 읽기 계열이 죽으면 룰렛 화면이 죽는다. 반면 `addEntry` 가 `[]` 위에서 진행하면, `getItem` 만 일시적으로 실패하고 `setItem` 은 성공하는 경우 기존 이력 전체가 새 1건으로 **조용히 덮인다**. "값이 깨졌다"(읽었는데 못 쓰는 값)와 "읽지 못했다"(멀쩡할 수 있는 값)는 다르다. spec 의 복구 요구는 앞의 것이다 |
| S10 | `setItem` 이 던질 때(용량 초과 등) | `addEntry`·`clear` 가 **원래 오류 객체를 그대로 던진다**(감싸지 않음, 삼키지 않음). 저장소는 이전 상태 그대로 | 조용히 삼키면 사용자가 기록이 남았다고 믿는다. 통합 쪽이 `catch` 해서 "저장하지 못했습니다" 를 보여줄 수 있어야 한다. 캐시가 없으므로 실패 후 메모리 상태가 어긋날 일도 없다 |
| S11 | 캐시 vs 매번 읽기 | **매 호출 재읽기, 캐시 없음** | 접근 방식 2번. 같은 storage 를 보는 인스턴스 둘·탭 둘이 서로의 쓰기를 즉시 보고 lost update 가 없다. `null` 저장소 두 인스턴스는 각자 별개의 메모리를 가진다 |
| S12 | 복사본의 깊이 | `listEntries`·`addEntry` 반환·`topMenus` 모두 **호출마다 새로 만든 객체**. 호출자가 배열·항목을 고쳐도 저장소와 다음 호출 결과에 영향 없음 | S11 의 자연스러운 결과(파싱한 새 객체를 돌려줌). `Object.freeze` 는 하지 않는다(호출자가 정렬·가공할 수 있어야 한다) |
| S13 | `addEntry` 반환값 | **저장된 항목의 사본**(6키, 정규화된 `date`) | 호출자가 확정된 `date`(생략 시 현재 시각)를 UI 에 바로 쓸 수 있다. 형제 관례도 "만든 것을 돌려준다". 사본이라 고쳐도 저장소 불변 |
| S14 | `addEntry` 검증 범위 | `menuId`·`menuName`·`category` 비어 있지 않은 문자열, `totalAmount` 유한 `>= 0`, `headcount` 정수 `>= 1`, `date` 위 규칙. `null` 은 선택 필드(`totalAmount`·`headcount`·`date`)에서만 "생략" | 실제 사고만 막는다: 빈 `menuId` 는 `recentMenuIds` 에 쓰레기를, `headcount: 0` 은 더치페이 나눗셈에서 `Infinity` 를 낳는다. `menuId` 가 `menu-engine` 의 id 에 실제 존재하는지·`category` 가 5분류인지는 검증하지 않는다(저장소를 엔진에 결합하지 않음, 알 수 없는 id 는 `recentIds` 에서 무해하다 — 엔진 설계 S19) |
| S15 | `topMenus` 동점 순서 | 동점이면 **가장 최근 기록이 더 최신인 메뉴가 앞** | 입력 순서·id 문자열에 의존하지 않는 결정적 전순서(S1)에서 파생. 같은 횟수면 "최근 즐겨 먹는 것" 이 위에 오는 것이 사용자에게 자연스럽다. 두 메뉴가 같은 기록을 공유할 수 없으므로 완전한 전순서가 된다 |
| S16 | 같은 `menuId`, 다른 `menuName` | `count` 는 `menuId` 로 합산, 이름은 **가장 최근 기록의 이름** | 식별자는 id 이고 이름은 표시용. 메뉴가 개명되면 현재 이름이 보여야 한다 |
| S17 | `limit` 경계 | `0` → `[]`, 항목·메뉴 수 초과 → 가진 만큼 전부, `undefined`/`null` → 3, 음수·소수·`NaN`·`Infinity`·비숫자 → `TypeError`(검증은 읽기 전) | 음수를 `slice(0, -1)` 로 흘리면 "마지막 하나 빼고 전부" 라는 엉뚱한 결과가 조용히 나온다. 형제 모듈이 비정상 입력을 던지는 관례와 맞춘다. `Infinity`("전부")는 필요하지 않다 — 큰 정수를 쓰면 된다 |
| S18 | `recentMenuIds` 의 `limit` 단위 | 항목 수가 아니라 **서로 다른 ID 수** | 소비처 `pickWeightedMenu` 의 `recentIds` 는 "최근 N 개 메뉴" 이다. 같은 메뉴를 연달아 먹었다고 감점 대상 메뉴 수가 줄면 안 된다 |
| S19 | `storageKey` 분리 | 같은 storage·다른 키는 서로 보이지 않고 `clear()` 도 자기 키만 건드린다. 키는 비어 있지 않은 문자열 | 키를 인자로 받는 이유 자체. `clear` 가 `removeItem`/전체 clear 를 쓰지 않으므로 자연스럽게 격리된다 |
| S20 | 크기 상한·중복 기록 | 두지 않는다. 같은 날 같은 메뉴를 두 번 기록하면 두 건 | spec 에 없다. 5MB localStorage 에 수만 건이 들어가므로 점심 앱에서 문제가 되지 않는다 |
| S22 | storage 메서드 호출 방식 | 항상 **`storage.getItem(key)`·`storage.setItem(key, value)` 꼴**로 부른다. 구조분해하거나 변수에 담아 떼어 부르지 않는다 | 실제 `localStorage` 의 메서드는 `this` 가 `Storage` 가 아니면 `TypeError: Illegal invocation` 으로 죽는다. 클로저로 만든 모의 storage 에서는 드러나지 않으므로 `this` 에 기대는 클래스 모의 객체로 따로 시험한다(M8) |
| S21 | `storage` 객체 자체 검증 | 생성 시점에 `getItem`·`setItem` 이 함수인지만 확인(`TypeError`) | 잘못된 객체(`{}`)를 나중에 첫 호출에서 모호한 오류로 만나게 하느니 생성 시점에 드러낸다. `localStorage` 가 없는 환경은 호출자가 `null` 을 넘긴다 |

---

## 테스트 전략

- 파일: `tests/history-store.test.mjs` (하나). 스타일은 `tests/menu-engine.test.mjs` 를 따른다 — `import { test } from 'node:test'`, `import assert from 'node:assert/strict'`, **세미콜론 없음, 작은따옴표, 2칸 들여쓰기**, 테스트 이름은 `ID 영역: 한국어 문장` 형식(`E1 export: …`). 모듈은 `import * as mod from '../src/history-store.mjs'` 와 `import { createHistoryStore } from '../src/history-store.mjs'` 를 함께 쓴다. 통합 테스트(X1) 한 곳에서만 `../src/menu-engine.mjs` 의 `pickWeightedMenu` 를 읽기 전용으로 import 한다.
- **전부 결정적**: 실제 시계·난수·파일·네트워크에 기대지 않는다. 현재 시각이 필요한 테스트(A4·L4)는 `t.mock.method(Date, 'now', () => 고정)`, 그 외 모든 기록은 **ISO 문자열 `date` 를 명시**한다.
- **모의 storage 헬퍼** `mockStorage(initial = {})`: 내부 `Map` 을 닫고 **메서드는 정확히 `getItem(key)`(없으면 `null`)·`setItem(key, value)` 둘뿐**(`removeItem`·`clear`·`length` 를 일부러 두지 않는다 — 구현이 그것을 부르면 `TypeError` 로 죽어 빨강). 호출 기록용 `calls`(`{ get: [], set: [] }`)와 직접 확인용 `raw(key)` 는 **메서드가 아닌 별도 속성/클로저 함수**로 제공한다. 오류 주입용 `failGet`/`failSet` 플래그를 갖는다.
- 기록 헬퍼 `rec(menuId, date, over = {})` → `{ menuId, menuName: menuId.toUpperCase(), category: '한식', totalAmount: 1000, headcount: 2, date, ...over }`. 날짜는 `'2026-12-1xTHH:00:00.000Z'` 같은 고정 ISO.
- **Red 확인**: Build 는 구현 파일을 만들기 전에 `node --test tests/history-store.test.mjs` 로 실패(모듈 없음)를 확인한다. 더 세밀하게 하려면 `createHistoryStore` 가 빈 메서드 다섯 개를 반환하는 스텁으로 **테스트별 빨강**을 본 뒤 구현으로 교체한다.
- 총 테스트 수: 새 테스트 58개(E3 + M8 + K1·C1·C2 + A11 + L6 + R7 + X1 + T8 + B8 + S3) → `npm test` 총수 ≥ 81 + 58 = 139(기준선 81 미감소). `for` 로 생성한 테스트도 개별 카운트된다.

### 테스트 목록 (이름 · 입력 · 기대값)

**모듈 표면 · 생성 검증**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| E1 | `E1 export: 이름 있는 export 는 createHistoryStore 하나뿐이고 반환 객체는 메서드 다섯 개다` | `Object.keys(mod)` deepEqual `['createHistoryStore']`, `mod.default === undefined`; `createHistoryStore()` 의 `Object.keys(...).sort()` deepEqual `['addEntry','clear','listEntries','recentMenuIds','topMenus']` 이고 모두 `typeof 'function'` |
| E2 | `E2 생성: storage 가 getItem/setItem 함수를 갖지 않으면 TypeError` | `{}`, `{ getItem() {} }`, `{ setItem() {} }`, `{ getItem: 1, setItem: 2 }`, `'x'`, `5`, `true`, `[]` → 각각 `assert.throws(() => createHistoryStore(c), TypeError)`. `createHistoryStore()`·`(null)`·`(undefined)`·mockStorage() 는 던지지 않음 |
| E3 | `E3 생성: storageKey 는 비어 있지 않은 문자열이어야 한다` | `createHistoryStore(mockStorage(), c)` — `''`, `null`, `5`, `{}`, `true` → TypeError; `undefined` 는 던지지 않음(기본 키) |

**영속(메모리·모의 storage) · 키 분리**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| M1 | `M1 메모리: storage 가 null 이어도 기록이 저장되고 조회된다` | `createHistoryStore(null)` 에 `rec('a', d1)`, `rec('b', d2)` 추가 → `listEntries().length === 2`, `recentMenuIds()` 에 둘 다 있음. `createHistoryStore()`(인자 없음)도 동일 |
| M2 | `M2 메모리: 저장소 인스턴스끼리 기록을 공유하지 않는다` | `s1 = createHistoryStore(null)`, `s2 = createHistoryStore()`; `s1.addEntry(...)` → `s2.listEntries()` deepEqual `[]`, 반대도 동일 |
| M3 | `M3 모의 storage: 기록이 JSON 배열로 추가 순서대로 저장된다` | mockStorage, key `'k'`; `rec('a','2026-12-15T…')` 후 `rec('b','2026-12-10T…')`(더 과거 날짜) 추가 → `JSON.parse(storage.raw('k'))` 가 길이 2 배열, `[0].menuId === 'a'`, `[1].menuId === 'b'`(**저장은 추가 순서**, 정렬 아님), 각 원소의 키 집합 정확히 `menuId,menuName,category,totalAmount,headcount,date`, `date` 는 ISO 문자열 |
| M4 | `M4 모의 storage: 같은 storage 로 만든 새 저장소가 기록을 이어받는다` | `s1` 에 2건 추가 → 같은 storage·키로 `s2 = createHistoryStore(storage, key)` → `s2.listEntries()` deepEqual `s1.listEntries()`(길이 2) |
| M5 | `M5 모의 storage: 같은 storage 를 보는 두 저장소가 서로의 쓰기를 즉시 보고 서로의 기록을 지우지 않는다` | `s1`,`s2` 같은 storage·키. `s1.addEntry(a)` → `s2.listEntries()` 에 a. `s2.addEntry(b)` → `s1.listEntries()` 에 a·b 둘 다(길이 2), `s2.addEntry(c)` 뒤 `s1.addEntry(d)` → 최종 4건(**lost update 없음**) |
| M6 | `M6 모의 storage: 저장소 밖에서 storage 를 바꿔도 다음 호출이 최신 값을 읽는다` | `s = createHistoryStore(storage, 'k')` 생성 뒤 `storage.setItem('k', JSON.stringify([유효 항목 1건]))` → `s.listEntries().length === 1`, 다시 `storage.setItem('k', '[]')` → `[]`(캐시 없음) |
| M7 | `M7 저장 키: 기본 키는 lunch-history-v1 이고 지정한 키는 그대로 쓴다` | 기본: `addEntry` 후 `storage.calls.set[0][0] === 'lunch-history-v1'`, `storage.calls.get` 의 모든 키도 `'lunch-history-v1'`, `JSON.parse(storage.raw('lunch-history-v1')).length === 1`. 지정 `'my-key'`: set·get 키가 `'my-key'` 이고 `storage.raw('lunch-history-v1') === null` |
| M8 | `M8 모의 storage: 메서드가 this 에 기대는 클래스형 storage 에서도 동작한다` | `class ThisStorage { #m = new Map(); getItem(k) { return this.#m.has(k) ? this.#m.get(k) : null } setItem(k, v) { this.#m.set(k, String(v)) } }` 인스턴스로 2건 추가 → `listEntries().length === 2`, 새 저장소도 2건, `clear()` 후 `[]`. 메서드를 떼어 부르는 구현은 여기서 `TypeError` 로 죽는다(실제 `localStorage` 의 `Illegal invocation` 과 같은 실패) |
| K1 | `K1 storageKey 분리: 같은 storage 라도 키가 다르면 섞이지 않고 clear 도 자기 키만 지운다` | 같은 storage, `s1`(`'k1'`)·`s2`(`'k2'`) 각각 다른 기록 → 서로 안 보임; `s1.clear()` → `s1.listEntries()` `[]`, `s2.listEntries()` 는 그대로, `storage.raw('k2')` 불변 |
| C1 | `C1 clear: 모든 기록을 지우고 removeItem 없이도 동작한다` | removeItem 없는 mockStorage; 3건 추가 → `clear()` 가 던지지 않고 `undefined` 반환, `listEntries()` deepEqual `[]`, `recentMenuIds()` `[]`, `topMenus()` `[]`, `JSON.parse(storage.raw(key))` deepEqual `[]`, `storage.calls.set` 의 마지막 값이 `'[]'` |
| C2 | `C2 clear: 비우기 전에도 후에도 새 기록을 추가할 수 있고 새 인스턴스에서도 비어 있다` | 빈 저장소에서 `clear()` 가 던지지 않음; 3건 추가·`clear()` 뒤 1건 추가 → `listEntries().length === 1`; `clear()` 후 같은 storage 로 새 저장소 → `[]`. `createHistoryStore(null).clear()` 도 동작 |

**addEntry**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| A1 | `A1 addEntry: 저장된 항목의 사본을 반환한다` | `addEntry({ menuId:'kimchi-jjigae', menuName:'김치찌개', category:'한식', totalAmount:36000, headcount:4, date:'2026-12-16T03:00:00.000Z' })` → 반환 deepEqual 같은 6키 값; 반환 객체의 `menuName` 을 바꾸고 `date` 를 지워도 `listEntries()[0]` 불변 |
| A2 | `A2 addEntry: totalAmount 는 0, headcount 는 1 이 기본값이고 null 도 기본값으로 본다` | `{ menuId, menuName, category, date }` → `totalAmount === 0`, `headcount === 1`; `{..., totalAmount: null, headcount: null}` 도 `0`·`1`; `{ totalAmount: 0.5, headcount: 4 }`·`{ totalAmount: 0 }` 는 그 값 그대로 |
| A3 | `A3 addEntry: date 는 Date 와 문자열을 받아 ISO UTC 문자열로 정규화한다` | `new Date('2026-12-16T03:00:00.000Z')` → `'2026-12-16T03:00:00.000Z'`; `'2026-12-16T12:00:00+09:00'` → `'2026-12-16T03:00:00.000Z'`; `'2026-12-16'` → `'2026-12-16T00:00:00.000Z'`; `'2026-12-16T03:00:00Z'` → `'2026-12-16T03:00:00.000Z'`. 저장 raw 의 `date` 도 같은 값 |
| A4 | `A4 addEntry: date 를 생략하거나 null 이면 호출 시점의 현재 시각을 쓴다` | `t.mock.method(Date, 'now', () => Date.UTC(2026, 11, 16, 3, 0, 0))` → 생략·`undefined`·`null` 모두 `date === '2026-12-16T03:00:00.000Z'`; 모킹 값을 `Date.UTC(2026, 11, 17, 5, 0, 0)` 로 바꿔 다시 추가하면 `'2026-12-17T05:00:00.000Z'`(모듈 로드 시점 캡처가 아님) |
| A5 | `A5 addEntry: 입력 객체를 변경하지 않고 Date 인스턴스를 나중에 바꿔도 기록은 변하지 않는다` | `Object.freeze` 한 입력 객체로 호출해도 던지지 않음; `d = new Date('2026-12-16T03:00:00.000Z')` 로 추가 후 `d.setUTCFullYear(2000)` → `listEntries()[0].date` 는 `'2026-12-16T03:00:00.000Z'` |
| A6 | `A6 addEntry TypeError: menuId·menuName·category 는 비어 있지 않은 문자열이어야 한다` | 유효 입력에서 필드 하나씩 `undefined`, `null`, `''`, `5`, `{}`, `['a']` 로 바꿈(필드 3 × 값 6) → TypeError |
| A7 | `A7 addEntry TypeError: totalAmount 는 유한한 0 이상의 숫자여야 한다` | `-1`, `-0.01`, `NaN`, `Infinity`, `-Infinity`, `'1000'`, `true`, `{}`, `[]` → TypeError |
| A8 | `A8 addEntry TypeError: headcount 는 1 이상의 정수여야 한다` | `0`, `-1`, `1.5`, `NaN`, `Infinity`, `'2'`, `true`, `{}` → TypeError. `1`·`7` 은 통과 |
| A9 | `A9 addEntry TypeError: date 는 올바른 Date 또는 날짜 문자열이어야 한다` | `'어제'`, `''`, `'2026-13-45'`, `new Date('x')`, `0`, `1766000000000`, `true`, `{}` → TypeError |
| A10 | `A10 addEntry TypeError: 인자가 객체가 아니다` | `addEntry()`, `addEntry(null)`, `addEntry('x')`, `addEntry(5)`, `addEntry([])` → TypeError(네이티브 구조분해 오류가 아니라 의도한 검증 — 클래스만 단언) |
| A11 | `A11 addEntry: 검증에 실패하면 storage 를 읽지도 쓰지도 않는다` | A6~A10 의 대표 무효 입력 5종을 mockStorage 위에서 호출 → TypeError 이고 `storage.calls.set.length === 0`, `storage.calls.get.length === 0`; 뒤이어 `listEntries()` deepEqual `[]` |

**listEntries — 최신순 · 사본**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| L1 | `L1 listEntries: 빈 저장소는 빈 배열이고 호출마다 새 배열이다` | `createHistoryStore(null).listEntries()` deepEqual `[]`; 두 번 호출한 결과 `!==` |
| L2 | `L2 listEntries: date 내림차순이며 과거 날짜를 나중에 추가해도 그 날짜 자리에 들어간다` | 추가 순서 a(12-14), b(12-16), c(12-10), d(12-15) → ids 순서 `['b','d','a','c']` |
| L3 | `L3 listEntries: 같은 시각이면 나중에 추가된 항목이 앞이고 표기가 달라도 같은 시각으로 본다` | a `'2026-12-16T03:00:00.000Z'`, b `'2026-12-16T12:00:00+09:00'`(같은 시각), c 같은 시각 → `['c','b','a']`; 그 사이에 더 과거(d)·더 미래(e) 시각을 섞어 `['e','c','b','a','d']` |
| L4 | `L4 listEntries: date 를 생략한 연속 기록은 추가 순서의 역순(나중이 앞)이다` | `Date.now` 모킹 고정, date 없이 a, b, c 추가 → 모두 같은 `date`, ids `['c','b','a']` |
| L5 | `L5 listEntries: 반환 배열과 항목을 고쳐도 저장소가 바뀌지 않는다` | 2건 추가 후 `r = listEntries()`; `r.push(x)`, `r.reverse()`, `r[0].menuName = '변조'`, `r[0].headcount = 99`, `delete r[1].date` 수행 → 다시 `listEntries()` 가 처음 스냅샷과 deepEqual, 두 번째 호출 결과는 `r` 와 `!==` 이며 항목도 `!==`; storage raw 도 불변 |
| L6 | `L6 listEntries: 항목은 정확히 6개 키만 가진다` | 추가 후 `Object.keys(entry).sort()` deepEqual `['category','date','headcount','menuId','menuName','totalAmount']` |

**recentMenuIds**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| R1 | `R1 recentMenuIds: 기본 limit 3 으로 최신 메뉴 ID 를 최신 먼저 돌려준다` | 서로 다른 메뉴 a~e 를 날짜 12-01..12-05 로 추가 → `['e','d','c']` |
| R2 | `R2 recentMenuIds: 중복을 제거하고 limit 은 서로 다른 ID 의 개수다` | 최신순이 `a(12-05), b(12-04), a(12-03), c(12-02), d(12-01)` 이 되게 추가 → `recentMenuIds()` `['a','b','c']`, `recentMenuIds(2)` `['a','b']`; 최신순이 `a,a,a,b` 이면 `recentMenuIds(2)` `['a','b']` |
| R3 | `R3 recentMenuIds: 같은 메뉴가 여러 번이면 가장 최근 등장 위치로 센다` | 최신순 `b, a, b, a`(b 가 가장 최근) → `['b','a']`; 가장 오래된 등장 기준이면 `['a','b']` 가 되므로 이를 구분 |
| R4 | `R4 recentMenuIds: limit 경계 — 0, 1, 딱 맞는 수, 초과, 빈 저장소` | 서로 다른 메뉴 4개(최신순 d,c,b,a): `0` → `[]`, `1` → `['d']`, `4` → 4개 전부, `100` → 4개 전부(패딩·undefined 없음); 빈 저장소는 `0`·`3`·`100` 모두 `[]` |
| R5 | `R5 recentMenuIds: 최신 기준은 date 이지 추가 순서가 아니다` | 먼저 b(12-16) 추가 뒤 a(12-10, 과거) 추가 → `recentMenuIds(1)` `['b']`, `recentMenuIds()` `['b','a']` |
| R6 | `R6 recentMenuIds TypeError: limit 은 0 이상의 정수여야 한다(빈 저장소에서도)` | 빈 저장소에서 `-1`, `1.5`, `NaN`, `Infinity`, `'2'`, `true`, `{}` → TypeError; `undefined`·`null` 은 기본값 3(던지지 않음). 3건 추가 후에도 동일 |
| R7 | `R7 recentMenuIds: 반환 배열을 고쳐도 저장소가 바뀌지 않는다` | `r = recentMenuIds()`; `r.push('zzz')`, `r.length = 0` → 다시 호출하면 원래 값 |
| X1 | `X1 통합: recentMenuIds() 결과를 pickWeightedMenu 의 recentIds 로 그대로 쓸 수 있다` | 메뉴 `[{id:'x'},{id:'y'}]`; 기록 없음 → `pickWeightedMenu(menus, { recentIds: store.recentMenuIds(), random: () => 0.25 })` 가 `x`(균등, target 0.5 < 1); `store.addEntry(rec('x', …))` 뒤 같은 호출이 `y`(가중 0.25:1, 총 1.25, target 0.3125 가 `x` 구간 `[0,0.25)` 밖). 0.25 는 이진 정확값이라 경계 오차가 없다 |

**topMenus**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| T1 | `T1 topMenus: 횟수 내림차순이고 항목은 { menuId, menuName, count } 세 키다` | a 3회, b 2회, c 1회(섞어서 추가) → deepEqual `[{menuId:'a',menuName:'A',count:3},{menuId:'b',menuName:'B',count:2},{menuId:'c',menuName:'C',count:1}]` |
| T2 | `T2 topMenus: 기본 limit 는 3 이고 limit 를 따른다` | 서로 다른 5개 메뉴(횟수 5,4,3,2,1) → `topMenus()` 길이 3 이며 상위 3개; `topMenus(1)` 길이 1, `topMenus(5)`·`topMenus(99)` 길이 5 |
| T3 | `T3 topMenus: 동점이면 가장 최근에 먹은 메뉴가 먼저이고 추가 순서·ID 순서에 의존하지 않는다` | a 2회(최근 기록 12-10), b 2회(최근 12-12) → `['b','a']`; 같은 기록을 **다른 추가 순서**로 넣은 저장소도 같은 결과; 이름·ID 가 `'z'` 인 메뉴가 더 최근이면 `'a'` 보다 앞(ID 사전순 아님); 3자 동점도 최근 기록 순 |
| T4 | `T4 topMenus: 동점 판정의 최근 기준은 date 이지 추가 순서가 아니다` | a(12-12), b(12-10) 를 추가한 뒤 **나중에** b 를 과거 날짜(12-01)로 한 번 더 추가해 둘 다 2회 → 가장 최근 기록은 a(12-12) → `['a','b']` (추가 순서만 보면 b 가 앞서게 되는 입력) |
| T5 | `T5 topMenus: 같은 menuId 는 합산하고 이름은 가장 최근 기록의 이름이다` | menuId `'a'` 를 menuName `'옛이름'`(12-01), `'새이름'`(12-05), `'중간'`(12-03) 으로 3회 → `[{menuId:'a', menuName:'새이름', count:3}]`; 추가 순서를 바꿔도 이름은 date 최신 기록 |
| T6 | `T6 topMenus: count 는 기록 건수이며 headcount·totalAmount 로 가중하지 않는다` | a 1회(`headcount:10, totalAmount:999999`), b 3회(`headcount:1`) → `['b','a']`, `count` 3·1 |
| T7 | `T7 topMenus: limit 경계와 TypeError` | 0 → `[]`; 빈 저장소 → `[]`; 초과 → 전부; `-1`, `1.5`, `NaN`, `Infinity`, `'2'`, `true`, `{}` → TypeError(빈 저장소에서도); `undefined`·`null` → 기본 3 |
| T8 | `T8 topMenus: 반환값을 고쳐도 저장소가 바뀌지 않는다` | `r = topMenus()`; `r[0].count = 99`, `r.pop()`, `r[0].menuName = 'x'` → 다시 호출하면 원래 값 |

**깨진 저장값 복구 · 저장 실패**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| B1 | `B1 깨진 JSON: 파싱할 수 없는 값은 던지지 않고 빈 결과로 복구한다` | 저장값 `'{not json'`, `''`, `'undefined'`, `'[1,2'`, `'NaN'` 각각 → `listEntries()` `[]`, `recentMenuIds()` `[]`, `topMenus()` `[]`, 던지지 않음 |
| B2 | `B2 깨진 값: 파싱은 되지만 배열이 아니면 빈 결과로 복구한다` | `'null'`, `'{}'`, `'"x"'`, `'5'`, `'true'`, `'{"menuId":"a","menuName":"A","category":"한식","totalAmount":0,"headcount":1,"date":"2026-12-16T03:00:00.000Z"}'`(항목 하나짜리 객체) → 모두 `[]` |
| B3 | `B3 깨진 값: getItem 이 문자열이 아닌 값을 돌려주면 빈 결과다` | getItem 반환 `undefined`, `null`, `5`, `{}`, `true` 를 흉내 내는 storage → `listEntries()` `[]` |
| B4 | `B4 깨진 값: 배열 속 불량 항목만 버리고 유효 항목은 보존한다` | 저장 배열: 유효 2건 + `null`, `5`, `'x'`, `[]`, `{}`, 필드 결손(`menuId` 없음), `menuId: ''`, `headcount: 0`, `headcount: 1.5`, `totalAmount: -1`, `date: '어제'`, `date: 5`, 유효하나 알 수 없는 키(`rating: 5`)를 가진 항목 1건 → `listEntries()` 는 **유효 3건**(순서 최신순), 알 수 없는 키는 결과에 없음 |
| B5 | `B5 복구: 깨진 값 위에서도 addEntry 가 정상 동작하고 깨진 값을 덮어쓴다` | B1·B2·B3 의 저장값 각각에서 `addEntry(rec('a', d))` → 던지지 않음, `listEntries().length === 1`, `JSON.parse(storage.raw(key))` 가 길이 1 배열, 같은 storage 로 만든 새 저장소도 1건을 봄 |
| B6 | `B6 복구: 불량 항목이 섞인 배열에 addEntry 하면 유효 항목은 유지되고 불량은 정리된다` | B4 의 저장값에서 `addEntry` → `listEntries()` 4건, `JSON.parse(raw)` 길이 4 (불량 항목 없음) |
| B7 | `B7 읽기는 쓰지 않는다: 깨진 값을 읽어도 setItem 을 부르지 않고 저장값이 그대로다` | 깨진 저장값에서 `listEntries`·`recentMenuIds`·`topMenus` 호출 → `storage.calls.set.length === 0`, `storage.raw(key)` 가 처음 문자열 그대로 |
| B8 | `B8 getItem 이 던져도 읽기는 빈 결과를 돌려준다` | `failGet` 활성 storage → `listEntries()` `[]`, `recentMenuIds()` `[]`, `topMenus()` `[]`, 던지지 않음 |
| S1 | `S1 setItem 이 던지면 addEntry 는 그 오류를 그대로 던지고 기존 기록은 유지된다` | 1건 추가 후 `failSet = boom`(고유 `Error` 인스턴스) → `assert.throws(() => addEntry(...), (err) => err === boom)`; `listEntries()` 는 이전 1건 그대로; `failSet` 해제 후 `addEntry` 가 다시 성공해 2건 |
| S2 | `S2 setItem 이 던지면 clear 도 그 오류를 그대로 던진다` | 2건 추가 후 `failSet = boom` → `assert.throws(() => clear(), (err) => err === boom)`; 해제 후 `listEntries()` 는 2건 그대로 |
| S3 | `S3 getItem 이 던지면 addEntry 는 그 오류를 그대로 던지고 기존 기록을 덮어쓰지 않는다` | 2건 추가 후 `failGet = boom`(고유 `Error`, `setItem` 은 정상) → `assert.throws(() => addEntry(...), (err) => err === boom)`, `calls.set` 길이가 그대로, `raw(key)` 불변; `failGet` 해제 후 `listEntries()` 는 2건 그대로이고 `addEntry` 가 다시 성공해 3건 |

---

## 수용 기준 매핑

| # | spec 수용 기준 | 검증 방법 (증명하는 테스트) |
|---|---|---|
| 1 | 메모리·모의 storage 양쪽 영속 동작 | 메모리 **M1·M2**, 모의 storage 저장 형태 **M3**·이어받기 **M4**·두 인스턴스 **M5**·외부 변경 **M6**·`this` 의존 storage **M8**·키 **M7·K1**·`clear` **C1·C2**·검증 **E1~E3·A1~A11**·사본 **L5·R7·T8**·저장 실패 **S1·S2·S3** |
| 2 | 최신순 조회·중복 제거 recentMenuIds | 최신순 **L1~L6**, 중복 제거·limit **R1~R5**, 경계·오류 **R4·R6·R7**, 소비처 연동 **X1** |
| 3 | topMenus 횟수 정렬 | **T1**(내림차순·키), **T2**(limit), **T3·T4**(동점 결정성), **T5**(이름), **T6**(건수 기준), **T7·T8**(경계·사본) |
| 4 | 깨진 JSON 안전 복구 | **B1**(파싱 실패), **B2**(비배열), **B3**(비문자열), **B4**(불량 항목), **B5·B6**(복구 후 쓰기), **B7**(읽기 무부작용), **B8**(getItem 예외) |
| 5 | npm test 전체 통과 | `npm test` 실행: 기준선 `tests 81 / fail 0` 대비 **신규 실패 0, 총수 ≥ 81 + 신규 테스트 수(58 → 139)**. `baseline.test.mjs`·`menu-engine.test.mjs` 는 그대로 통과해야 함 |

---

## 불변 규칙

Build·Verify 는 아래 각 항목(I1~I30)에 대해 **변이(일부러 틀린 구현)를 `src/history-store.mjs` 에 임시로 넣고 `npm test`(최소 `node --test tests/history-store.test.mjs`)가 빨강이 되는지** 확인한다. 빨강이 안 나는 변이는 커버리지 구멍 — 테스트를 보강하거나, 못 덮으면 그 사실을 보고한다. 변이는 **한 번에 하나씩**(여러 개를 동시에 넣으면 어느 테스트가 무엇을 잡았는지 모호해진다) 넣고, 끝나면 **반드시 원복**한 뒤 `git diff` 로 변이 흔적이 없는지 확인한다. "잡는 테스트" 는 위 테스트 목록의 ID 이다.

| # | 불변 규칙 (바꾸면 안 되는 것) | 변이 예시 | 잡아야 할 테스트 |
|---|---|---|---|
| I1 | 이름 있는 export 는 `createHistoryStore` 하나(default 없음). 반환 객체의 메서드는 정확히 `addEntry`·`listEntries`·`recentMenuIds`·`topMenus`·`clear` 다섯 개 | 이름 변경 / `export default` 추가 / 상수·헬퍼 export 추가 / 반환 객체에 `removeEntry` 같은 메서드 추가 | E1 |
| I2 | storage 계약은 **`getItem`·`setItem` 둘뿐**: `removeItem`·`clear`·`length`·`key` 등을 호출하지 않는다. `clear()` 는 `setItem(storageKey, '[]')` | `clear` 를 `storage.removeItem(key)` 로 구현 / 생성 시 `removeItem` 존재를 요구 / `storage.clear()` 호출 | C1·C2·K1 (모의 storage 에 두 메서드뿐이라 즉시 TypeError) |
| I3 | `storage` 가 `null`/`undefined` 면 **인스턴스 전용** 메모리 저장소. 모듈 전역 상태로 공유하지 않고, 메모리 모드도 같은 직렬화 경로를 탄다 | 모듈 최상단 `Map` 하나를 모든 인스턴스가 공유 / 메모리 모드에서만 객체 배열을 그대로 보관(JSON 미경유) | M2 (공유), L5 (참조 보관 시 호출자 변경이 새어나감) |
| I4 | **매 호출 storage 재읽기, 캐시 금지**(읽기-수정-쓰기도 최신 저장값 위에서) | 생성 시 한 번 읽어 배열을 클로저에 보관 / `addEntry` 가 캐시 배열 + 새 항목을 통째로 저장 | M5 (lost update), M6 (외부 변경 미반영) |
| I5 | 저장 형태: 키 = `storageKey`(기본 **`'lunch-history-v1'`**), 값 = **JSON 배열 문자열**, 원소 = 6키 `Entry`, **추가 순서(오래된 것 앞)**, 항목은 정규화된 ISO `date` | 기본 키 철자 변경 / `unshift` 로 최신 우선 저장 / 정렬해서 저장 / 6키 외 필드(`id`·`createdAt`) 추가·`headcount` 누락 / `date` 를 입력 원문 그대로 저장 | M3, M7, A3, L6 |
| I6 | `storageKey` 는 인자 그대로 모든 `getItem`/`setItem` 에 쓰고 키별로 완전히 분리된다(`clear` 도 자기 키만) | 키를 하드코딩 / 키에 접두어·접미사 부착 / 키 무시하고 항상 기본 키 사용 | M7, K1 |
| I7 | 생성 검증: `storage` 는 `null`/`undefined` 이거나 `getItem`·`setItem` 이 함수. `storageKey` 는 비어 있지 않은 문자열(`undefined` 만 기본값). 위반은 `TypeError` | 검증 제거(`{}` 통과) / `setItem` 만 검사 / `null` storageKey 를 기본 키로 흡수 / `RangeError`·`Error` 사용 | E2, E3 |
| I8 | `addEntry` 필수 문자열: `menuId`·`menuName`·`category` 는 **비어 있지 않은 문자열**, 아니면 `TypeError` | `menuName` 검증 생략 / `''` 허용 / `typeof` 대신 truthy 검사(`5` 통과) / `category` 검증 생략 | A6 |
| I9 | `totalAmount`: 생략·`null` → `0`, 그 외 **유한 숫자이며 `>= 0`**(0 허용), 아니면 `TypeError` | 기본값 `0` → `1` / `< 0` 을 `<= 0` 로(0 거부 → A2 도 실패) / 음수 허용 / `NaN`·`Infinity` 허용 / 숫자 문자열 `Number()` 변환 | A2, A7 |
| I10 | `headcount`: 생략·`null` → `1`, 그 외 **정수이며 `>= 1`**, 아니면 `TypeError` | 기본값 `1` → `0` / `0` 허용 / 소수 허용 / `>= 0` 로 완화 | A2, A8 |
| I11 | `date`: `Date` 또는 문자열만, Invalid Date·그 외 타입은 `TypeError`. 통과하면 **`toISOString()`(UTC)** 으로 정규화 | 숫자 epoch 허용 / Invalid Date 를 현재 시각으로 대체 / 저장 시 원문 문자열 유지 / `toString()`·로컬 형식 저장 | A3, A9 |
| I12 | `date` 생략·`null` → **호출 시점** `Date.now()` | 고정 상수 / 모듈 로드 시점에 시각 캡처 / `new Date()`(모킹 우회) 사용 | A4, L4 |
| I13 | `addEntry` 는 **저장된 항목의 사본**(6키)을 반환하고 인자 객체·`Date` 를 변경하지 않으며, 검증 실패는 storage 를 읽지도 쓰지도 않는다 | `undefined` 반환 / 인자 객체를 그대로 반환·저장 / 인자에 `date` 를 써넣음 / 검증 전에 `getItem` 호출·검증 뒤늦게 | A1, A5, A10, A11 |
| I14 | **최신순 전순서**: `date` 시각 내림차순, 같은 시각이면 **나중에 추가된 것이 앞**. 시각 비교는 같은 순간이면 표기와 무관 | 추가 순서의 역순만 사용(date 무시) / `date` 오름차순 / 동률에서 먼저 추가된 것이 앞(불안정 정렬 포함) / 정렬하지 않고 저장 순서 반환 | L2, L3, L4, R5 |
| I15 | `listEntries` 는 호출마다 **새 배열·새 항목**(깊은 사본). 호출자의 변경이 저장소·다음 호출에 새지 않는다 | 내부 배열·항목 참조 반환 / 얕은 복사(항목 공유) | L5, L1 |
| I16 | `recentMenuIds`: **중복 제거**, **최신 먼저**, `limit` 은 **서로 다른 ID 개수**, 기본값 **3**, 같은 메뉴는 **가장 최근 등장** 위치 | `slice` 후 dedupe(limit 이 항목 수가 됨) / dedupe 안 함 / 오래된 등장 기준 dedupe / 기본값 3 → 5 / 오래된 순 반환 | R1, R2, R3, R5 |
| I17 | `limit` 규칙(`recentMenuIds`·`topMenus` 공통): `undefined`/`null` → 3, **0 이상의 정수**만 허용(아니면 `TypeError`), `0` → `[]`, 초과 시 전부, **검증은 storage 읽기 전** | `limit \|\| 3`(0 이 3 으로) / 음수를 `slice(0, -1)` 로 흘림 / `Infinity`·`1.5`·`'2'` 허용 / 빈 저장소일 때만 검증 생략 | R4, R6, T2, T7 |
| I18 | `topMenus`: **`menuId` 별 기록 건수**(`headcount`·`totalAmount` 가중 없음), **내림차순**, 항목은 정확히 `{ menuId, menuName, count }` | 오름차순 / `headcount` 합산 / `menuName` 으로 묶기 / 키 추가·누락 | T1, T2, T6 |
| I19 | `topMenus` 동점: **가장 최근 기록이 더 최신인 메뉴가 앞**(전순서 기준, ID·이름·추가 순서 무관) | 동점을 `menuId` 오름차순 / 첫 등장(가장 오래된 기록) 기준 / 저장 배열 순서 기준 / 최근 순서를 date 가 아닌 추가 순서로 계산 | T3, T4 |
| I20 | `topMenus` 의 `menuName` 은 **가장 최근 기록의 이름**, `count` 는 `menuId` 합산 | 가장 오래된 기록의 이름 / 추가 순서상 마지막 이름 / 이름이 다르면 다른 메뉴로 분리 집계 | T5 |
| I21 | `topMenus` 반환은 호출마다 새 객체 | 내부 집계 객체 재사용·반환 | T8 |
| I22 | **읽기 복구**: 파싱 실패·배열 아님·비문자열 `getItem` 반환·(읽기 계열의) `getItem` 예외 → 빈 배열로 복구하고 **던지지 않는다**. `addEntry` 의 `getItem` 예외는 I29 | `try/catch` 제거 / `Array.isArray` 검증 제거(`{}` 에서 `.map` 오류) / `typeof raw === 'string'` 검증 제거(`JSON.parse(null)` 은 `null` → 비배열 처리 의존 포함 확인) / `getItem` 예외 전파 | B1, B2, B3, B8 |
| I23 | 배열 속 **불량 항목은 개별 제거**, 유효 항목은 보존, 유효 항목은 6키만 남김 | 불량이 하나라도 있으면 전체 `[]` / 항목 검증 없음(`null` 항목에서 크래시·불량 노출) / 알 수 없는 키 보존 / `headcount: 0`·`totalAmount: -1`·잘못된 date 를 통과 | B4, B6 |
| I24 | 읽기 계열은 **storage 에 쓰지 않는다**(복구해도 `setItem` 호출 없음) | 복구 시 `setItem(key, '[]')` / 정렬 결과를 되쓰기 | B7 |
| I25 | 복구 뒤 `addEntry` 는 정상 동작하고 깨진 값을 **정상 배열로 덮어쓴다** | 읽기 실패 시 `addEntry` 도 throw / 깨진 raw 에 이어붙이기 / 복구 배열 대신 원문 보존 | B5, B6 |
| I26 | **저장 실패는 숨기지 않는다**: `setItem` 예외는 `addEntry`·`clear` 가 원래 오류 객체 그대로 던지고, 실패한 `addEntry` 는 기록을 남기지 않는다(캐시 등 숨은 상태 없음) | `setItem` 을 `try/catch` 로 삼킴 / 다른 오류로 감싸서 던짐 / 실패해도 반환값을 돌려줌 / 실패 전에 메모리 배열에 먼저 반영 | S1, S2 |
| I27 | `clear()` 는 **그 키의 값만** 빈 JSON 배열로 만들고, 이후 `addEntry` 가 정상 동작한다 | 같은 storage 의 다른 키까지 비움 / 값을 `''`·`'null'` 로 저장(이후 복구 경로 의존) / `clear` 후 쓰기 불가 | C1, C2, K1 |
| I28 | 모듈은 **import 문이 없고** 로드 시 부작용이 없다 | `import fs from 'node:fs'`, 로드 시 `console.log`·전역 변경 추가 | (변이 테스트 대상 아님) Verify 가 `grep -nE "^import\|require\(" src/history-store.mjs` 가 비어 있는지와 `git diff --stat` 로 `package.json` 불변을 직접 확인 |
| I29 | **못 읽었으면 쓰지 않는다**: `addEntry` 중 `getItem` 이 던지면 원래 오류 객체를 그대로 던지고 `setItem` 을 부르지 않는다 | `addEntry` 도 읽기 계열과 같은 복구(`[]`) 위에서 진행해 기존 이력을 덮어씀 / 다른 오류로 감쌈 | S3 |
| I30 | storage 메서드는 **수신 객체를 유지해** `storage.getItem(...)`·`storage.setItem(...)` 으로 부른다 | `const { getItem, setItem } = storage` 로 떼어 부름 / `const read = storage.getItem; read(key)` | M8 |

---

## 코드베이스 지식 · 함정

- **저장소 상태**: `src/` 에는 `menu-engine.mjs`(형제, 병합 완료), `tests/` 에는 `baseline.test.mjs`·`menu-engine.test.mjs`. `package.json` 은 `"type": "module"`, `scripts.test = "node --test tests/*.test.mjs"`. 이 모듈은 어떤 형제도 import 하지 않는다.
- **코딩 스타일**(`menu-engine.mjs` 에서 관찰): 세미콜론 없음, 작은따옴표, 2칸 들여쓰기, 한국어 주석·한국어 오류 메시지(`'menus 는 배열이어야 합니다'` 꼴 — 어떤 인자가 잘못됐는지 이름을 메시지에 넣는다). 모든 입력 오류는 **`TypeError` 하나**(`RangeError` 등 섞지 않음). 내부 헬퍼는 export 하지 않는다. 테스트 이름은 `'E1 export: …'` 처럼 ID 로 시작한다.
- **소비처**: `menu-engine` 의 `pickWeightedMenu(menus, { recentIds })` 는 `recentIds` 가 **배열**이어야 하고(`Set` 은 `TypeError`), 원소는 메뉴 `id`(예 `'kimchi-jjigae'`)와 strict equal 로 비교한다. `recentMenuIds()` 는 이 배열을 그대로 만들어 주도록 `string[]` 이며 호출마다 새 배열이다. 따라서 `addEntry` 의 `menuId` 에는 `DEFAULT_MENUS` 의 `id` 를 넣어야 감점이 작동한다(저장소는 검증하지 않는다 — S14).
- **`Date.now` 모킹**: `t.mock.method(Date, 'now', () => Date.UTC(2026, 11, 16, 3, 0, 0))` 는 테스트 종료 시 자동 복원되고 `node:test` 자체를 방해하지 않는다(설계 시점에 실제로 실행해 확인). 구현이 `new Date()` 를 쓰면 이 모킹을 우회하므로 반드시 `new Date(Date.now())`.
- **Invalid Date 판정**: `new Date('어제')`, `new Date('')`, `new Date('2026-13-45')` 는 모두 `getTime()` 이 `NaN` 이다(Node 24 확인). `'2026-12-16'`(날짜만)은 UTC 자정, `'2026-12-16T12:00:00+09:00'` 은 `…T03:00:00.000Z` 로 해석된다. **테스트에는 ISO 형식 입력만** 쓴다(`'12/16/2026'` 같은 비표준 문자열의 해석은 엔진 의존이라 단언하지 않는다). `'2026-02-31'` 처럼 엔진이 보정할 수 있는 날짜도 단언하지 않는다.
- **`JSON.parse` 함정**: `JSON.parse('')`·`'undefined'`·`'{not json'`·`'[1,2'`·`'NaN'` 는 던지고, `'null'`·`'{}'`·`'"x"'`·`'5'`·`'true'` 는 **던지지 않고** 배열이 아닌 값을 낸다 — 두 번째 부류가 "파싱 try/catch 만 있는 구현"의 허점이다(B2). 또 `JSON.parse(null)` 은 `null` 이므로 `getItem` 이 `null` 을 줄 때 `typeof raw === 'string'` 검사 없이도 우연히 동작하지만, `undefined`·`{}` 등은 다르게 동작하므로 명시적으로 검사한다(B3).
- **`localStorage` 메서드는 `this` 가 필요하다**: `const { getItem } = localStorage; getItem(k)` 는 브라우저에서 `Illegal invocation` 이다. 클로저 모의 storage 는 이 실수를 통과시키므로 M8 의 클래스형 모의 객체를 빼지 않는다.
- **안정 정렬 의존**: `topMenus` 의 동점 규칙은 `Map` 삽입 순서(= 전순서의 첫 등장 순)를 두고 `Array.prototype.sort` 의 안정성(ES2019, Node 22/24 보장)에 기댄다. 대안으로 `(b.count - a.count) || (a.firstIndex - b.firstIndex)` 처럼 비교 함수에 명시적 순위를 넣어도 된다(더 방어적). 어느 쪽이든 T3·T4 가 지킨다.
- **모의 storage 가 `removeItem` 을 갖지 않는 것이 테스트의 일부다.** 헬퍼를 "편하게" 만들려고 `removeItem`·`clear` 를 추가하면 I2 변이가 살아남는다 — 추가하지 말 것.
- **병렬 작업 충돌 방지**: 이 작업은 자기 두 파일과 `docs/tasks/TSK-01-04/` 만 건드린다. `package.json`·`.claude/`·다른 작업의 파일·`tests/baseline.test.mjs`·`.env` 는 수정하지 않는다(`.env` 는 읽지도 출력하지도 않는다).
- **Build 중 임시 변이**를 `src/history-store.mjs` 에 넣었다면 커밋 전 원복 필수. 커밋은 파일명을 명시하고(`git add -A` 금지), 모든 커밋에 `--trailer "DFlow-Order: 312ba2ee-7a73-4315-95a5-2eedfd7c0ebb"` 를 붙인다(state.json `order`). 이 Design Phase 의 커밋도 동일하다.
- **윈도우**: 개발 셸이 Windows(Git Bash/PowerShell)다. 경로는 `/`, 새 파일은 LF 로 저장한다. 한글 요약을 D-Flow 로 보낼 때의 인코딩 문제는 이 설계의 범위 밖이다(작업 메모리 참조).

---

## TSK-02-01 인수 메모 (통합 작업자용)

- 이 모듈은 **수정 없이 import** 된다: `import { createHistoryStore } from './history-store.mjs'`. Node 내장 import 가 없어 브라우저 `<script type="module">` 에서도 그대로 로드된다.
- **저장소 만들기**: 브라우저에서는 `createHistoryStore(localStorage)` — 단 `localStorage` 접근 자체가 던지는 환경(프라이버시 모드 등)과 `localStorage` 가 없는 Node 서버/테스트 환경이 있으므로 `let storage = null; try { storage = globalThis.localStorage ?? null } catch { storage = null }` 처럼 감싸 `null`(메모리 모드)로 폴백한다. 서버·`tests/app.test.mjs` 에서는 `createHistoryStore()` 또는 `{ getItem, setItem }` 모의 객체를 쓴다. 앱 전체에서 **저장소 인스턴스는 하나**만 만들어 공유하는 것을 권장한다(여러 개여도 같은 storage 를 보면 안전하다 — 캐시가 없다).
- **룰렛 흐름**: 추첨 전 `const recentIds = history.recentMenuIds(3)` → `pickWeightedMenu(filterMenus(DEFAULT_MENUS, 조건), { recentIds, random })`. `recentIds` 는 이미 배열이므로 변환 없이 넘긴다.
- **기록 시점**: 사용자가 당첨 메뉴로 확정할 때 `history.addEntry({ menuId: menu.id, menuName: menu.name, category: menu.category, totalAmount, headcount })`. `menu.id` 를 그대로 `menuId` 에 넣어야 감점이 작동한다. 더치페이(TSK-01-03) 결과가 있으면 `totalAmount`(0 이상 유한 숫자)·`headcount`(1 이상 정수)로 넘기고, 없으면 생략(0·1). **`headcount` 입력 칸이 비어 있으면 `Number('')` 이 `0` 이라 `TypeError` 가 난다** — 빈 칸은 `undefined` 로 번역한다.
- **저장 실패 처리**: `addEntry`·`clear` 는 저장소가 던진 오류를 그대로 던진다(예: 브라우저 용량 초과 `QuotaExceededError`, `addEntry` 는 기존 기록을 못 읽은 경우도 포함). 화면에서는 `try { history.addEntry(...) } catch (err) { /* "기록을 저장하지 못했습니다" 표시 */ }` 로 사용자에게 알린다. 읽기(`listEntries`·`recentMenuIds`·`topMenus`)는 던지지 않으므로 `catch` 가 필요 없다. 입력 오류(`TypeError`)와 저장 실패는 같은 `catch` 로 와서 `err instanceof TypeError` 로 구분할 수 있다.
- **날짜 입력**: `date` 는 생략하면 지금이다("오늘 점심 기록"). 과거 날짜를 받는다면 `<input type="date">` 의 `'YYYY-MM-DD'` 는 **UTC 자정**으로 해석되어 저장된다(`'2026-12-16T00:00:00.000Z'`). 한국(UTC+9)에서는 같은 날 오전 9시로 보이지만 UTC 이전 시간대에서는 전날로 보일 수 있다. 날짜가 어긋나지 않게 하려면 `new Date(y, m - 1, d, 12)`(지역 정오)를 넘기는 것을 권장한다. 반환·`listEntries()` 의 `date` 는 ISO UTC 문자열이므로 표시할 때 `new Date(entry.date)` 로 지역 시간대로 바꿔 보여준다.
- **통계 화면**: `topMenus(5)` 는 `{ menuId, menuName, count }[]`(횟수 내림차순, 동점은 최근에 먹은 메뉴 먼저), `listEntries()` 는 최신순 전체 기록이다. 빈 배열이면 "아직 기록이 없습니다" 처리. 금액·인원은 `listEntries()` 에서 직접 합산한다(저장소가 합계 메서드를 제공하지 않는다).
- **초기화 버튼**: `history.clear()` 한 번이면 이 `storageKey` 의 기록만 지워진다(다른 키·다른 localStorage 항목은 건드리지 않는다).
- **반환값은 자유롭게 가공해도 된다**: 모든 반환 배열·객체는 호출마다 새로 만들어진 사본이다. 정렬·`map`·필드 추가를 해도 저장소에 영향이 없다.

---

## Build 추기 (구현 이탈 없음 · 테스트 보정 3건)

공개 계약·결정 S1~S22·불변 규칙 I1~I30 은 **그대로 구현**했다(구현상 이탈 없음). 변이 검증 중 테스트 쪽에서 아래 세 가지를 보정했다. 모두 테스트 목록의 ID·개수(58)는 바뀌지 않는다.

1. **M3 입력 날짜**: 목록은 `a(12-15)` 다음 `b(12-10)` 추가였는데, 이 순서는 날짜 내림차순과 추가 순서가 같아 "정렬해서 저장" 변이(I5)를 못 잡는다. `a(12-10)` 다음 `b(12-15)`(나중에 추가한 쪽이 더 최신)로 바꿔 저장 배열이 추가 순서임을 정렬과 구분되게 했다.
2. **모듈 import 방식**: `import { createHistoryStore }` 대신 `import * as mod` 로 받아 `const { createHistoryStore } = mod` 로 꺼낸다. 이름을 바꾸는 변이(I1)가 파일 전체의 링크 오류가 아니라 E1 의 테스트 단위 실패로 잡히게 하기 위해서다.
3. **보강 단언**(생존 변이를 덮기 위해 기존 테스트 안에 추가): A5(입력 `Date` 인스턴스 불변), A6(공백·대소문자 보존, `category` 비제한), A10(유효 필드를 가진 배열·함수 거부), L2(같은 날 다른 시각·1ms 차), L5(메모리 모드 사본, JSON 복제 스냅샷), S1·S2(`setItem` 시도 정확히 1회), B7(읽기 결과가 배열임을 함께 확인 — 스텁에서 공허하게 통과하던 것).
