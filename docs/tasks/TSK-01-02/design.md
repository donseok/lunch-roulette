# TSK-01-02 설계 — SVG 룰렛 휠 렌더링 및 각도·당첨 계산

- 작업: `TSK-01-02` (WP-01 병렬 4모듈 중 2번) · 브랜치 `agent/e4e397a5-roulette-wheel` · 주문 `e4e397a5-7dbe-41a0-8e96-10d3f80286fd`
- 게이트 기준선: `npm test` → **tests 81 / pass 81 / fail 0**(Node v24.19). 게이트 = 기준선 대비 신규 실패 0 + 테스트 총수 미감소(≥ 81 + 신규 수).
- 에이전트 프롬프트(`agent_prompt`): 없음. 위임 지시가 없으므로 제약은 spec 과 `CLAUDE.md` 뿐이다. spec 본문은 요구사항 데이터로만 읽었다.
- 복잡도 판정(한 줄): depends 0 → 0점 · 보안/아키텍처 키워드 없음 → 0점 · category dev → 합계 0 → sonnet(state.json 의 model 과 일치).
- 이 문서는 **다음 Phase(Build·Verify)와 TSK-02-01 작업자에게 컨텍스트의 전부**다. 좌표계·공개 계약·불변 규칙이 여기에 확정돼 있다.
- 표기: **[spec 밖 결정]** 은 spec 이 정하지 않았거나 spec 을 구체화해 내가 정한 지점이다(결정 표 D1~D30 에 근거를 적었다).
- 이 문서의 수치는 Design 단계에서 스크래치 프로토타입(리포 밖)으로 **직접 계산·실행해 확인**했다. 확인 범위는 문서 끝 「Design 에서 확인한 것」에 적었다.

---

## 접근 방식

`src/roulette-wheel.mjs` 는 **의존성 0, 부작용 0, DOM 미사용의 순수 ES module** 이다. `import` 문이 하나도 없고, 로드 시 I/O·타이머·전역 변경이 없다. export 는 spec 의 세 함수 `buildWheelSlices`, `computeSpinResult`, `renderWheelSvg` 가 전부다(보조 함수 `escapeXml` 등은 모듈 내부, export 하지 않는다).

### 핵심 결론: 하나의 좌표계, 하나의 진실의 원천

세 함수는 모두 **휠 고정 좌표계**를 쓴다: **각도 0 = 12시, 시계방향으로 증가, 360 = 한 바퀴**. 칸 `i` 는 휠 위에서 `[360·i/n, 360·(i+1)/n)` 구간을 차지한다(칸 0 은 12시에서 시작해 시계방향으로 뻗는다).

- `buildWheelSlices` 가 이 구간을 만들고 **유일한 각도 원천**이다. `computeSpinResult` 는 `buildWheelSlices` 결과의 `startAngle/endAngle` 만 읽어 정지각을 구하고, `renderWheelSvg` 는 받은 slices 의 각도만 읽어 호를 그린다. 각도식이 세 곳에 따로 있지 않다.
- 렌더러의 점 좌표식은 `x = c + r·sin θ`, `y = c − r·cos θ`(θ 는 위 좌표계의 각도). θ = 0 → 위(12시), θ = 90 → 오른쪽(3시), 호는 `sweep-flag = 1`(SVG 에서 각도 증가 = 화면상 시계방향). 이 식 하나가 "휠 좌표 θ 의 점이 화면 어디에 그려지나"를 정한다.

### 회전 방향과 포인터 식 (손 유도)

통합(TSK-02-01)은 휠(SVG)을 CSS `transform: rotate(<total>deg)` 로 **시계방향** `total` 만큼 돌리고, 화면 12시에 **고정된** 포인터가 가리키는 칸을 당첨으로 본다.

1. 휠에 붙어 있는 점(휠 좌표 θ)은 `total` 만큼 시계방향으로 돌면 화면 각도 `θ + total` (mod 360)에 있다.
2. 포인터는 화면 각도 0 이다. 포인터 밑에 있는 휠 점 θ 는 `θ + total ≡ 0 (mod 360)` 을 만족하는 값이다:
   **`pointerWheelAngle(total) = (360 − total % 360) % 360`**.
3. 당첨 조건: `pointerWheelAngle(total)` 이 `targetIndex` 칸의 `[startAngle, endAngle)` 안에 있다.
4. 정지각을 **칸 중앙** `center = (startAngle + endAngle)/2` 로 잡으면, 위 식을 풀어
   **`totalDegrees = turns·360 + (360 − center)`** (turns = 정수 바퀴 수). 그러면 `total % 360 = 360 − center` 이고 `pointerWheelAngle = center` 가 된다.

**다른 해석이 화면에서 틀리는 이유 (수치)**: spec 의 "최종 각도를 360으로 나눈 포인터 위치"를 `total % 360` 으로 읽으면 `totalDegrees = turns·360 + center` 가 된다. 이것은 휠을 **반시계**로 돌렸을 때만 맞는 식이다. 예: n = 4(칸 4개, 90° 씩), `targetIndex = 1`(구간 90~180, 중앙 135), turns = 5.

| 해석 | total | total % 360 | 포인터 밑 휠 각도 | 포인터 밑 칸 | 결과 |
|---|---|---|---|---|---|
| **옳음**: `5·360 + (360−135)` | **2025** | 225 | `(360−225)%360 = 135` | 칸 1 | 일치 |
| 틀림: `5·360 + 135` | 1935 | 135 | `(360−135)%360 = 225` | **칸 2** | 칸 1 이 아니라 칸 2 가 당첨으로 보임 |

물리적 직관 확인: 칸 1 은 휠의 3시~6시(오른쪽 아래) 사분면이다. 시계방향으로 225° 돌리면 그 중앙(135°)이 135 + 225 = 360 → 12시에 온다(맞음). 135° 만 돌리면 135 + 135 = 270 → 9시에 가 포인터는 칸 2(180~270)를 가리킨다(틀림).

**두 해석이 우연히 같은 칸을 가리키는 경우**: 해석 A 가 가리키는 칸 = `n − 1 − k`(정지각을 `total % 360` 으로 읽을 때). `k = n − 1 − k` ⇔ `k = (n − 1)/2`, 즉 **홀수 n 의 정중앙 칸**뿐이다(n = 3 의 k = 1, n = 5 의 k = 2 …). 짝수 n 에서는 **어떤 k 에서도 다르다**. 따라서 테스트는 모든 k 를 돌고, 짝수 n 과 중앙이 아닌 k 에서 "틀린 해석이 가리키는 칸 ≠ k" 임을 **단언**해 방향 오류를 놓치지 않게 한다(C3). 이 유도와 브라우저 동작을 Design 에서 직접 확인했다(아래 「Design 에서 확인한 것」).

### 정지 위치와 난수

- **`random()` 은 정확히 1번**, 인자 없이 호출된다. `u = random()` 이 `[0,1)` 의 수일 때 `targetIndex = Math.floor(u · n)`(칸은 모두 같은 각도이므로 칸 선택은 균등), 정지각은 **그 칸의 중앙**(두 번째 난수 없음).
- 중앙을 고른 이유: (1) 난수 1개라 주입 스텁이 단순하다. (2) 중앙은 칸 경계에서 `180/n` 도(n = 300 에서도 0.6°) 떨어져 있어 `total` 의 부동소수 오차(전체 범위에서 1e-9 미만)로 경계를 넘을 수 없다 — **경계에 걸리지 않는다는 보장이 구조적**이다. (3) 칸 안 임의 지점을 쓰려면 두 번째 `random` 과 경계 여유 처리가 필요해지는데 spec 이 요구하지 않는다.
- 부동소수: `Math.floor(u·n)` 은 `u < 1` 이면 `n − 1` 이하다(`u = 1 − 2^-53`, n = 2..100000 에서 전수 확인). 그래도 방어적으로 `Math.min(n − 1, …)` 를 둔다(도달 불가라 동치 변이 — 불변 규칙 R6 참고).
- `random()` 이 `[0,1)` 의 수가 아니면(NaN·±Infinity·음수·1 이상·비숫자) **`RangeError`** [spec 밖 결정 D14]. menu-engine 의 `pickWeightedMenu`(범위 밖이면 마지막 메뉴를 돌려줌)와 다르다 — 거기서는 "항상 메뉴 객체를 돌려준다"가 목적이지만, 여기서 조용히 폴백하면 **화면이 가리키는 칸과 호출자가 의도한 칸이 어긋나는** 침묵 오류가 되기 때문이다. `Math.random` 은 절대 이 값을 내지 않으므로 실사용 경로엔 영향이 없다.

### 렌더링

`renderWheelSvg(slices, size = 320)` 는 `viewBox="0 0 size size"` 의 SVG 문자열을 만든다. 휠 중심 `c = size/2`, 반지름 `R = 0.45·size`(바깥 여백 5%는 선 굵기·이후 확장을 위한 것). 칸마다

```
<g class="wheel-slice" data-index="i"><path d="M c c L x1 y1 A R R 0 large 1 x2 y2 Z" fill=… stroke="#ffffff" stroke-width=…/><text … transform="rotate(mid−90 c c)" text-anchor="end" …>라벨</text></g>
```

- 호 플래그: `large = (endAngle − startAngle) > 180 ? 1 : 0`, `sweep = 1`(시계방향). 칸이 정확히 180°(n = 2)이면 `large = 0`.
- 라벨은 중심에서 칸 중앙 방향(`mid`)으로 뻗는 **방사형**: 앵커 `(c + 0.92R, c)`(3시 방향, `text-anchor=end`)를 `rotate(mid − 90, c, c)` 로 돌려 `mid` 방향에 놓는다. 방사형을 고른 이유는 칸이 많아져도(좁아져도) 글자 방향 길이는 반지름이 정하기 때문이다(접선형은 칸이 좁으면 글자가 옆 칸을 침범).
- **SVG 안에 포인터를 그리지 않는다.** 휠 전체를 돌리면 SVG 안의 포인터도 같이 돌아 "12시 고정"이 깨진다. 포인터는 통합 쪽이 SVG 밖에 고정 요소로 둔다(인수 메모 참고). 요소 종류는 `svg`·`g`·`path`·`text` 넷뿐이다.
- 수치는 소수 셋째 자리로 반올림해 문자열화한다(`-0` 은 `0`). 문자열로 들어가는 값은 전부 `escapeXml` 을 거친다(라벨 텍스트, `fill` 의 color). 숫자(size·좌표·각도)는 유한성이 검증된 값만 포맷하므로 속성 밖으로 탈출할 수 없다.

### 왜 이 방식인가

- 각도 원천을 하나로 두면 "빌드 각도 ↔ 정지각 ↔ 그려진 호"가 어긋날 자리가 없고, 세 함수를 잇는 관통 테스트(V6)가 SVG 경로를 **파싱한 실제 기하**로 당첨 칸이 12시에 오는지 확인한다.
- 칸 중앙 정지 + 난수 1개는 구현이 가장 짧고 경계 문제가 구조적으로 없다.
- DOM 없는 문자열 SVG 는 Node 에서 `node:test` 만으로 기하까지 검증할 수 있고(외부 패키지 금지), 브라우저에서는 `innerHTML` 로 그대로 꽂힌다.

---

## 변경 파일 목록

| 구분 | 경로 | 비고 |
|---|---|---|
| 생성 | `src/roulette-wheel.mjs` | 구현(Build). `import` 없음, named export 3개 |
| 생성 | `tests/roulette-wheel.test.mjs` | 테스트(Build 에서 **먼저** 작성). `tests/` 바로 아래라 `npm test` 글롭에 잡힌다 |
| 생성 | `docs/tasks/TSK-01-02/design.md` | 이 문서(Design) |
| 생성(후속 Phase) | `docs/tasks/TSK-01-02/` 아래 build·verify 기록, `screens/*.png`(오케스트레이터) | 이 디렉터리 안에서만 |
| 수정 금지 | `docs/tasks/TSK-01-02/spec.md`, `state.json` | 오케스트레이터 소유 |
| 수정 금지 | `package.json`, `.claude/`, `src/menu-engine.mjs`·`tests/menu-engine.test.mjs`·다른 작업(TSK-01-01/03/04, TSK-02-01)의 파일, `.env`, `tests/baseline.test.mjs` | `CLAUDE.md` 변경 범위 규칙 |

기존 파일을 수정하는 항목은 없다(전부 신규). 외부 npm 패키지를 추가하지 않는다. 테스트는 다른 모듈(`menu-engine`)을 import 하지 않는다 — 메뉴 형태 객체는 자체 픽스처로 만든다(병렬 모듈 간 결합 금지, 실제 합성 시험은 TSK-02-01 몫).

---

## 공개 계약

모두 ES module **named export**. default export 없음. 추가 export 없음.

| export | 시그니처 | 반환 |
|---|---|---|
| `buildWheelSlices` | `buildWheelSlices(items)` | `Slice[]` (길이 = items 길이, 항상 새 배열·새 객체) |
| `computeSpinResult` | `computeSpinResult(items, options = {})` | `{ totalDegrees, targetIndex, winner, slices }` (키 정확히 넷) |
| `renderWheelSvg` | `renderWheelSvg(slices, size = 320)` | SVG 문자열 |

`Slice = { index: number, label: string, startAngle: number, endAngle: number, color: string }` — 키 정확히 다섯.

### buildWheelSlices(items)

| 입력 | 처리 |
|---|---|
| `items` 가 배열이 아님(`undefined`·`null`·객체·문자열·숫자·`Set`·유사배열·함수) | `TypeError` |
| `items.length < 2` (빈 배열 포함) | `RangeError` (spec). 검사 순서: 배열 여부 → 길이 → 원소 |
| 원소가 문자열 | label = 그 문자열 **그대로**(trim·변형 없음) |
| 원소가 `{ id, name }` 객체(배열 아님, `null` 아님) | label = `name`. `id` 는 읽지도 검증하지도 않는다(없어도 됨). 다른 키는 무시 |
| 원소가 `null`/`undefined`/숫자/불리언/배열/함수, 또는 객체인데 `name` 이 없거나 문자열이 아니다, 또는 label 이 빈 문자열·공백뿐 | `TypeError` [D6] |
| 희소 배열(구멍 `[ 'A', , 'C' ]`, `new Array(3)`) | `TypeError` — 구멍은 `undefined` 원소로 취급(인덱스 루프로 검사; `map`/`forEach` 는 구멍을 건너뛰므로 **쓰지 않는다**) |

반환 Slice (n = items.length, i = 0..n−1): `index = i`, `label`, `startAngle = 360·i/n`, `endAngle = 360·(i+1)/n`, `color = 팔레트[i % 8]`(규칙은 아래). 각도식은 반드시 **`360 * i / n`** 형태(곱셈 후 나눗셈) — `i * (360 / n)` 는 `n = 39` 에서 `39·(360/39) !== 360` 이 되어 마지막 endAngle 이 360 이 아니게 된다(실측: n ≤ 300 중 39·78·156·161·169·175).

- 인접 이음: `slices[i-1].endAngle` 과 `slices[i].startAngle` 은 **같은 식 `360·i/n` 의 같은 값**이라 `===` 가 보장된다. `slices[0].startAngle === 0`, `slices[n-1].endAngle === 360 * n / n === 360` (n·360 은 정수로 정확, 나눗셈 결과 360 도 정확).
- 폭 합: `Σ(endAngle − startAngle)` 는 360 에서 부동소수 오차 이내(실측 n = 2..300 에서 오차 0). 테스트는 `< 1e-9` 로 단언한다.
- 360/n 이 정수로 안 나눠떨어지는 n(7, 11, 13 …)에서도 위가 성립한다(실측 n = 7: 첫 칸 endAngle = 51.42857142857143, 마지막 startAngle = 308.57142857142856).
- 팔레트: 모듈 내부 상수 8개 연한 hex(`#RRGGBB`, 대문자). 인접 칸이 같은 색이면 안 된다(마지막 ↔ 첫 칸 포함): `i % 8` 를 쓰되 **마지막 칸의 인덱스가 0 이 되는 경우(n = 9, 17, 25 …)에는 1 로 바꾼다**(앞 칸 인덱스는 7 이므로 1 ≠ 7, 첫 칸은 0 이므로 1 ≠ 0). 색은 입력 라벨·난수와 무관하게 `(i, n)` 으로만 정해지는 **결정적** 값이다(실측: n = 2..300 에서 인접·래핑 충돌 0).
- 입력(배열·원소)은 변경하지 않는다. 라벨은 자르지도 이스케이프하지도 않는다(그 일은 `renderWheelSvg` 몫).

### computeSpinResult(items, options = {})

| 인자 | 기본값 | 검증 |
|---|---|---|
| `items` | (필수) | `buildWheelSlices` 와 같은 규칙·같은 오류(내부에서 `buildWheelSlices(items)` 를 호출해 `slices` 를 얻는다) |
| `options` | `{}` | `undefined`/`null` → `{}`. 그 외 객체가 아니거나 배열이면 `TypeError`. 모르는 키는 무시 |
| `options.turns` | `5` | `undefined`/`null` → 5 [D8]. `typeof !== 'number'` → `TypeError`. 숫자인데 **정수가 아니거나(2.5·NaN·±Infinity) 0 미만이거나 1000 초과** → `RangeError` [D9]. 0 은 유효 |
| `options.random` | `Math.random` | `undefined`/`null` → **호출 시점의** `Math.random`(모킹 가능). 함수가 아니면 `TypeError`. 모든 검증이 끝난 **뒤에** 정확히 1회, 인자 없이 호출. 반환이 `typeof number` 이고 `0 ≤ u < 1` 이 아니면 `RangeError` [D14] |

검증 순서: ① items(배열→길이→원소) ② options 형태 ③ turns(타입→값) ④ random(함수 여부) ⑤ `random()` 호출 ⑥ 값 검사. **어느 단계에서 던져도 그 앞 단계만 실행됐고 `random` 은 ⑤ 전에는 호출되지 않는다.** 여러 개가 잘못되면 위 순서의 첫 번째 오류가 난다.

반환값:

- `slices`: `buildWheelSlices(items)` 의 결과(호출마다 새 배열).
- `targetIndex`: `Math.min(n − 1, Math.floor(u · n))`.
- `winner`: **`items[targetIndex]` 원본 항목 그대로**(문자열이면 그 문자열, 객체면 **같은 참조** — 복제·`label`·인덱스 아님).
- `totalDegrees`: `turns · 360 + (360 − center)`, `center = (slices[targetIndex].startAngle + slices[targetIndex].endAngle) / 2`. 항상 `turns·360 < totalDegrees < (turns+1)·360` (유한, 양수, 반올림하지 않음). 의미: **휠을 0 에서 시계방향으로 이 각도만큼 돌리면 12시 고정 포인터 밑에 `targetIndex` 칸의 정중앙이 온다.**

### renderWheelSvg(slices, size = 320)

| 인자 | 기본값 | 검증 |
|---|---|---|
| `slices` | (필수) | 배열이 아니면 `TypeError`. 길이 < 2 이면 `RangeError`(한 칸·빈 배열 포함 — 한 칸 휠은 360° 호가 퇴화해 아무것도 그려지지 않는다) [D17] |
| 각 slice | | 배열이 아닌 객체여야 함(아니면 `TypeError`). `startAngle`·`endAngle` 은 유한한 `number`(아니면 `TypeError`)이며 **`0 ≤ startAngle < endAngle ≤ 360` 이고 `endAngle − startAngle < 360`**(아니면 `RangeError`). `label`·`color` 는 `string`(아니면 `TypeError`; 빈 문자열은 허용). `index` 는 읽지 않는다(`data-index` 는 배열 위치) [D17] |
| `size` | `320` | `undefined` → 320. `typeof !== 'number'`(`null` 포함) → `TypeError`. 유한하지 않거나 `< 10` 이거나 `> 4096` → `RangeError` [D18]. 소수 허용 |

slices 가 서로 빈틈없이 이어져 360° 를 채우는지는 **검증하지 않는다**(부분 휠·사용자 정의 slice 허용). 입력은 변경하지 않는다.

라벨 처리 순서: **① 제어문자 제거 → ② 코드포인트 단위로 8자 초과 시 앞 7자 + `…` → ③ XML 이스케이프** [D21~D22]. 즉 **자르기가 이스케이프보다 먼저**라 `&amp;` 같은 엔티티가 중간에서 잘리지 않고, 코드포인트 단위라 이모지 대리쌍이 깨지지 않는다.

### XML 이스케이프 (모듈 내부 `escapeXml`)

- 단일 패스: `/[&<>"']/g` 를 매핑 `& → &amp;`, `< → &lt;`, `> → &gt;`, `" → &quot;`, `' → &#39;` 로 한 번에 치환한다(이미 치환된 결과를 다시 보지 않으므로 이중 이스케이프가 구조적으로 없다 — "`&` 를 먼저" 와 동치). 라벨은 마크업이 아니라 **텍스트 데이터**이므로 입력이 이미 `&amp;` 여도 `&amp;amp;` 로 나가는 것이 맞다.
- XML 1.0 이 허용하지 않는 문자는 **제거**한다: `U+0000–0008`, `U+000B`, `U+000C`, `U+000E–001F`, `U+FFFE`, `U+FFFF`, 짝 없는 서로게이트(`\p{Cs}` with `u` 플래그). 탭·LF·CR 과 정상 이모지(서로게이트 쌍)는 유지한다. 이유: 제어문자 하나가 들어 있는 SVG 를 XML 파서(`image/svg+xml`, `DOMParser`)가 통째로 거부하기 때문이다. 던지지 않고 제거하는 이유는 사용자 입력 라벨 한 건 때문에 휠 전체가 안 그려지는 것을 피하기 위함이다 [D20].
- 적용 범위: `<text>` 내용과 `fill="…"`(color). 그 밖에 문자열로 들어가는 값은 없다(고정 속성 문자열은 리터럴).

### 구현 스케치 (참고용 — 형태를 강제하지 않되 계산식은 불변 규칙을 따른다)

```js
const PALETTE = ['#FFB4A2','#FFD6A5','#FDFFB6','#CAFFBF','#9BF6FF','#A0C4FF','#BDB2FF','#FFC6FF']
const MAX_LABEL = 8

export function buildWheelSlices(items) {
  if (!Array.isArray(items)) throw new TypeError('items 는 배열이어야 합니다')
  if (items.length < 2) throw new RangeError('items 는 2개 이상이어야 합니다')
  const n = items.length
  const slices = []
  for (let i = 0; i < n; i += 1) {            // map/forEach 금지(희소 배열 구멍을 건너뜀)
    slices.push({ index: i, label: labelOf(items[i], i),
      startAngle: (360 * i) / n, endAngle: (360 * (i + 1)) / n, color: colorAt(i, n) })
  }
  return slices
}

export function computeSpinResult(items, options) {
  const slices = buildWheelSlices(items)
  /* options 정규화, turns·random 검증 */
  const u = random()                              // 정확히 1회, 인자 없음
  if (typeof u !== 'number' || !(u >= 0 && u < 1)) throw new RangeError('random() 은 [0, 1) 이어야 합니다')
  const targetIndex = Math.min(slices.length - 1, Math.floor(u * slices.length))
  const s = slices[targetIndex]
  const center = (s.startAngle + s.endAngle) / 2
  return { totalDegrees: turns * 360 + (360 - center), targetIndex, winner: items[targetIndex], slices }
}

const point = (c, r, deg) => [c + r * Math.sin((deg * Math.PI) / 180), c - r * Math.cos((deg * Math.PI) / 180)]
// path: M c c L (start 점) A R R 0 large 1 (end 점) Z   — large = end - start > 180 ? 1 : 0
```

---

## spec 이 정하지 않은 지점의 결정

원칙: spec 이 명시한 동작은 글자 그대로, 명시하지 않은 곳은 통합 작업자가 가장 덜 놀랄 동작. **굵게 [spec 밖]** 표시는 spec 이 정하지 않은 새 결정이다.

| # | 지점 | 택한 해석 | 근거 | 다른 선택지 |
|---|---|---|---|---|
| D1 | "최종 각도를 360으로 나눈 포인터 위치" | 휠을 시계방향으로 `total` 돌린 뒤 12시 고정 포인터 밑 **휠 좌표** `(360 − total % 360) % 360` | 화면에서 맞는 쪽(위 유도·수치 예·Edge 확인). spec 문구의 구체화 | `total % 360`: 반시계 회전에서만 맞음 |
| D2 | 각도 0 의 위치·방향 | 12시, 시계방향 증가 | CSS/SVG `rotate(+)` 가 시계방향이고 spec 이 "12시 포인터 기준"이라 명시 | 3시 기준(수학 관례): 포인터 식이 복잡해지고 "12시" 와 어긋남 |
| D3 | 정지 위치 | **칸 중앙**, 난수 1회 | 경계 부동소수 문제가 구조적으로 없고 스텁이 단순 | 칸 안 임의 지점(난수 2회, 경계 여유 필요) — **[spec 밖]** |
| D4 | 칸 선택의 확률 | `floor(u·n)` 균등(칸 각도가 모두 같음) | spec 에 가중치 없음. 가중 추첨은 menu-engine 몫이고, 통합이 `random` 을 주입해 원하는 칸에 세운다(인수 메모) | 가중 칸 폭: 범위 확장 |
| D5 | 반환 키 | 정확히 `totalDegrees, targetIndex, winner, slices` | spec 열거 그대로. `pointerAngle`/`stopAngle` 같은 파생값을 늘리지 않음(테스트 헬퍼가 식으로 계산) | 파생 필드 추가 — **[spec 밖]** 이라 안 함 |
| D6 | 항목 검증 | `null`·숫자·`name` 없음/비문자열/빈/공백뿐 → `TypeError`(index 를 메시지에 포함). spec 은 "2개 미만 RangeError"만 정함 | 침묵 대체(`String(item)` → `"[object Object]"`)가 휠에 쓰레기 라벨을 그림. 빈 라벨은 당첨 표시 때 빈칸이라 데이터 오류 **[spec 밖]** | 빈 문자열 허용·`String()` 변환: 오류 은폐 |
| D7 | 배열 아님 | `TypeError`(RangeError 아님) | spec 은 길이 부족만 RangeError. 형식 오류는 TypeError(menu-engine 과 같은 관례) **[spec 밖]** | RangeError 로 통일: 형식/값 구분이 흐려짐 |
| D8 | `turns` 생략 | `undefined`/`null` → 5 | spec `turns = 5`. null 처리는 menu-engine 관례와 동일 | `null` 을 `TypeError`: UI 빈값 전달에 취약 |
| D9 | `turns` 검증 | 정수 + `0 ≤ turns ≤ 1000`. 타입 틀림 `TypeError`, 값 틀림 `RangeError`. **소수 불가**(정지각이 깨진다) | 2.5 바퀴면 `total = 900 + 225 = 1125`, `1125 % 360 = 45`, 포인터 = 315 → 칸 3 인데 목표는 칸 1. 상한 1000 은 `total ≤ 360,360` 으로 두어 부동소수 오차(≈1e-10)가 칸 반폭(`180/n`)보다 훨씬 작게 유지 **[spec 밖]** | 소수 허용: 정지각이 어긋남. 상한 없음: 1e15 바퀴에서 정밀도 소실 |
| D10 | `turns = 0` | 허용: `0 < total < 360` | 음수만 아니면 유효. 회전 애니메이션 없이 정확한 정지각만 필요한 통합 시험에도 유용 | 0 거부: spec 이 허용한 값을 막음 |
| D11 | `options` 형태 | `undefined`/`null` → `{}`, 비객체·배열 → `TypeError`, 모르는 키 무시 | menu-engine S9 와 일관 | 조용히 무시: 오타 은폐 |
| D12 | 검증 순서 | items → options 형태 → turns → random 함수 → `random()` 호출 → 값 검사. 호출 전엔 절대 `random` 미호출 | 시드 난수 스텁의 소비 순서 예측성 | 검증 전 호출: 오류 시에도 난수 소비 |
| D13 | `random` 기본값 평가 시점 | 호출 시점의 `Math.random` | 모킹 가능(menu-engine R22 와 동일) | 모듈 로드 시 캡처: 모킹 불가 |
| D14 | `random()` 반환이 `[0,1)` 밖/NaN/비숫자 | `RangeError`. 0 → 칸 0, `1 − 2^-53` → 칸 n−1, 1 → `RangeError` | 침묵 폴백은 목표 칸 불일치를 숨김. menu-engine S14(마지막 메뉴 폴백)와 **의도적으로 다름** **[spec 밖]** | 폴백/클램프: 잘못된 칸이 당첨으로 표시됨 |
| D15 | `winner` | 원본 항목(문자열이면 문자열, 객체면 같은 참조) | spec "winner". 통합이 `winner === 메뉴객체` 로 이름·id 를 그대로 쓴다 | `slice.label` 반환: 객체의 id 를 잃음 |
| D16 | 각도·색의 정밀도 | 반올림하지 않음(`360·i/n` 원값). 색은 `(i, n)` 결정적 | 반올림은 합·이음 불변식을 깬다 | 소수 둘째 자리 고정: 합이 360 이 아님 |
| D17 | `renderWheelSvg` 직접 호출 입력 | 위 「공개 계약」 표대로(배열 아님 `TypeError`, 길이 < 2 `RangeError`, 원소 형식·각도 범위 검사). 연속·360 채움은 검증하지 않음 | 공개 함수는 `buildWheelSlices` 를 거치지 않은 입력이 들어올 수 있다. NaN/undefined 가 SVG 문자열에 섞이면 조용히 깨진 그림이 나옴 **[spec 밖]** | 무검증: `NaN` 이 경로에 들어감 |
| D18 | `size` | 기본 320. 숫자, 유한, `10 ≤ size ≤ 4096`, 소수 허용. `null` 은 `TypeError` | spec 은 기본값만 명시. 범위는 수치적으로 의미 있는 출력(`R` 과 3자리 반올림이 퇴화하지 않음)을 위한 가드 **[spec 밖]** | 검증 없음: 0·NaN·1e300 이 `Infinity` 좌표 |
| D19 | 포인터를 SVG 안에 그리나 | **안 그린다**. SVG 는 회전하는 휠만 | 휠을 통째로 돌리면 포인터가 같이 돌아 고정이 깨진다. 포인터는 통합 쪽 고정 요소 | SVG 안에 `<g>` 둘(회전부·고정 포인터): 통합이 CSS `transform-origin`/`transform-box` 를 맞춰야 해 오용 위험 |
| D20 | XML 비허용 제어문자 | **제거**(던지지 않음). 탭·LF·CR·정상 이모지는 유지 | 사용자 입력 라벨 하나가 휠 전체를 파서 오류로 만들지 않게 **[spec 밖]** | `RangeError`: 데이터 한 건이 UI 전체를 막음 |
| D21 | 이스케이프 방식 | 단일 패스 5문자 치환, 작은따옴표는 `&#39;`(`&apos;` 아님) | spec "& < > \" '" 5개. `&#39;` 는 HTML/XML 어디서나 해석됨 | `&apos;`: XML 에선 되지만 HTML4 계열 문맥에서 위험 |
| D22 | 라벨 표시 길이 | **렌더링에서만** 8 코드포인트 초과 시 앞 7자 + `…`. `buildWheelSlices` 의 `label` 은 원문 전체 | 반지름 ≈ 144px 에서 14.4px 글자는 약 7~8자가 한계라 긴 이름이 휠 밖으로 나간다. 자르기는 이스케이프 **전**, 코드포인트 단위 **[spec 밖]** | 무절단: 긴 라벨이 칸을 넘음. 자소(grapheme) 단위: `Intl.Segmenter` 의존 — ZWJ 이모지 시퀀스·국기가 중간에서 잘릴 수 있는 것은 알려진 한계로 둔다 |
| D23 | 색 검증 | `fill` 값은 `string` 이기만 하면 이스케이프해 통과. 형식(`#RRGGBB`)은 검사하지 않음 | `fill` 속성은 스크립트를 실행하지 않는다. 이스케이프로 속성 탈출만 막으면 충분 | 정규식 검증: 과함 |
| D24 | 팔레트 | 연한 8색, 마지막 칸 인덱스가 0 이면 1 로 | 인접(래핑 포함) 색 충돌 방지를 최소 분기로 | 색상환 균등 분할(HSL): 입력 의존 문자열 계산이 늘어남 |
| D25 | 한 칸 입력 | `buildWheelSlices(['A'])` → `RangeError` | spec. 같은 이유로 렌더도 `RangeError` | |
| D26 | n = 2 | 각 칸 정확히 180°, `large-arc = 0`, `sweep = 1`, 끝점은 정확히 지름의 양끝 | 정확히 180° 에서는 어느 flag 든 같은 반원이 그려지나 결정적으로 고정(`> 180` 일 때만 1) | `>= 180` 에 1: 시각 동치지만 규칙이 모호 |
| D27 | 큰 n | 상한을 두지 않는다. n = 100 에서도 각도·이음·색·기하 불변식 유지 | spec 에 상한 없음. 글자 겹침은 시각 문제이며 게이트 아님 | 상한(예 36): 범위 확장 |
| D28 | `index` 필드 | 항상 배열 위치(0 기반) | spec `{ index, … }` | |
| D29 | 결과 동결 | 반환 객체·배열은 동결하지 않음 | menu-engine 도 결과는 동결하지 않음. 통합이 slices 를 가공할 수 있다 | deep freeze: 불필요 |
| D30 | 라벨 자체 변형 | `buildWheelSlices` 는 trim·이스케이프·절단 없이 원문 | 승자 표시·히스토리에 원문이 필요 | 정규화: 이름이 바뀜 |

---

## 테스트 전략

- 파일: `tests/roulette-wheel.test.mjs` (하나). 스타일은 `tests/menu-engine.test.mjs` 를 따른다 — `import { test } from 'node:test'`, `import assert from 'node:assert/strict'`, **세미콜론 없음, 작은따옴표**, 테스트 이름은 `ID 한국어 설명`. 모듈은 `import * as wheel from '../src/roulette-wheel.mjs'` 와 named import 를 함께 쓴다.
- **전부 결정적**: 난수는 `random: () => 값` 스텁 또는 `t.mock.method(Math, 'random', () => 값)` 만 쓴다. 실제 `Math.random`·시간·파일·네트워크·DOM·브라우저에 기대는 단언 금지. **외부 패키지(playwright 포함) 금지**(`CLAUDE.md`).
- 입력 객체는 `deepFreeze` 한 뒤 쓴다(구현이 입력을 변경하면 즉시 `TypeError`). 단, TypeError/RangeError 를 기대하는 테스트에서는 **유효한 부분은 정상 값, 잘못된 부분 하나만 변이**시켜 다른 이유의 오류로 오탐 통과하지 않게 한다(menu-engine 함정 절과 같은 원칙).
- **파싱 헬퍼**(테스트 파일 상단, 소형):
  - `pointerOf(total)` = `(360 - (total % 360)) % 360`(옳은 식), `wrongPointerOf(total)` = `total % 360`(틀린 해석, 판별력 확인용).
  - `sliceIndexAt(slices, angle)`: `startAngle ≤ angle < endAngle` 인 칸의 index(angle 은 `[0,360)`).
  - `parseWheel(svg)`: `<g class="wheel-slice" data-index="i">…</g>` 를 순서대로 뽑아 각 칸의 `{ d, fill, textRaw, transform, … }` 와 path `d` 를 정규식 `^M (\S+) (\S+) L (\S+) (\S+) A (\S+) (\S+) 0 ([01]) ([01]) (\S+) (\S+) Z$` 로 분해(`center, p1, p2, rx, ry, large, sweep`)하고, `angleOf(p) = atan2(p.x − cx, −(p.y − cy)) · 180/π` 를 `[0, 360)` 로 정규화해 **기하로부터 칸의 시작·끝 각도**를 복원한다.
  - `assertWellFormed(svg)`: 작은 토크나이저 — 태그가 `svg`/`g`/`path`/`text` 뿐이고 균형이 맞으며, 모든 속성이 `name="…"` 형태로 값 안에 `<`·`"`·`&`(엔티티 5종 제외)가 없고, 텍스트 노드에 `<`·엔티티 아닌 `&` 가 없음을 확인한다. 속성 이름 집합도 돌려줘 `on*`·`href` 등 비허용 속성이 없음을 단언한다.
  - `decodeXml(s)`: 5개 엔티티를 **단일 패스**로 되돌림(라운드트립 검증용).
- **Red 확인**: Build 는 구현 파일을 만들기 전에 `node --test tests/roulette-wheel.test.mjs` 를 실행해 실패(모듈 없음)를 확인한다. 더 세밀하게는 세 export 를 `throw new Error('not implemented')` 로 둔 스텁으로 **테스트별 빨강**을 본 뒤 구현으로 교체한다.
- 총 새 테스트 약 **34개**(아래 목록) → `npm test` 총수 ≥ 81 + 34 = 115. 서브테스트·`for` 로 만든 테스트도 `test()` 단위로 센다(한 `test()` 안의 반복은 1개).

### 화면 작업 규정(브라우저 E2E)의 적용

domain 은 `frontend` 이지만 이 작업은 **DOM 을 쓰지 않는 순수 함수 모듈**이며 화면·`entry-point` 가 없고, 외부 패키지(playwright)는 금지다. 스모크 넷은 해당 없음으로 처리한다.

| 스모크 | 판정 | 사유 |
|---|---|---|
| 1. 메뉴에서 그 화면으로 이동 | 해당 없음 | 화면·라우트가 없음(문자열을 돌려주는 순수 함수). 이동·연결은 TSK-02-01 몫 |
| 2. 목록이 서버 데이터로 채워지고 빈 상태 표시 | 해당 없음 | 서버·목록이 없음. 입력은 호출자가 넘긴 배열이며, "빈/한 칸" 입력은 `RangeError` 로 함수 단위(B2·V3)에서 검증 |
| 3. 등록/수정 한 번이 화면 조작만으로 끝남 | 해당 없음 | 입력 UI 없음 |
| 4. 서버 오류가 화면에 보임 | 해당 없음 | 서버·오류 표시 UI 없음. 잘못된 입력의 오류 클래스는 B2~B4·C6~C9·V2~V3 에서 검증 |

대신 **승인자가 모양을 볼 수 있게**, Verify 뒤에 **오케스트레이터가** 이 PC 에 설치된 브라우저로 SVG 를 렌더해 `docs/tasks/TSK-01-02/screens/*.png` 를 남길 예정이다. 이것은 **게이트가 아니며**, `npm test` 에 넣지 않고, 이 작업의 소스·테스트 파일에도 들어가지 않는다. (포인터는 SVG 에 없으므로 스크린샷용 HTML 은 12시에 별도 삼각형을 얹어야 한다 — 인수 메모의 CSS 참고.)

### 테스트 목록 (이름 · 입력 → 기대값)

표기: `S4 = ['A','B','C','D']`(칸 4개, 90°씩), `rnd(v) = () => v`, `pick(k, n) = () => (k + 0.5) / n`(k 번 칸 중앙으로 보내는 난수).

**모듈 표면**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| E1 | `export: 이름 있는 export 는 buildWheelSlices, computeSpinResult, renderWheelSvg 세 개뿐이다` | `Object.keys(wheel).sort()` deepEqual `['buildWheelSlices','computeSpinResult','renderWheelSvg']`, `wheel.default === undefined`, 셋 모두 `typeof 'function'` |
| E2 | `DOM 이 없는 Node 에서 세 함수가 모두 동작한다` | `typeof document === 'undefined'`·`typeof window === 'undefined'` 확인 후 `S4` 로 build → compute → render 연속 호출이 예외 없이 문자열 반환(브라우저·Node 공용 요건) |

**buildWheelSlices**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| B1 | `buildWheelSlices: 칸 모양과 기본 각도` | `['A','B','C']` → 길이 3, 각 칸 키 집합 정확히 `index,label,startAngle,endAngle,color`, `index` 0·1·2, label `'A','B','C'`, 각도 `[0,120] [120,240] [240,360]` 정확히 `===`, color 는 `/^#[0-9A-F]{6}$/`. `S4` → `[0,90] [90,180] [180,270] [270,360]`. `['A','B']` → `[0,180] [180,360]` |
| B2 | `buildWheelSlices: 2개 미만이면 RangeError` | `[]`, `['A']`, `[{id:'a',name:'A'}]` → `assert.throws(..., RangeError)`. 오류가 `TypeError` 가 아님(`err instanceof TypeError === false`). 2개(`['A','B']`)는 던지지 않음 |
| B3 | `buildWheelSlices: 배열이 아니면 TypeError` | `undefined`, `null`, `{}`, `'AB'`, `42`, `new Set(['a','b'])`, `{ length: 2, 0: 'a', 1: 'b' }`(유사배열), `() => []` → 각각 `TypeError`(`RangeError` 아님) |
| B4 | `buildWheelSlices: 잘못된 원소는 TypeError (희소 배열 구멍 포함)` | 길이 ≥ 2 의 유효 배열에 원소 하나만 변이: `[null,'B']`, `['A',undefined]`, `['A',42]`, `['A',true]`, `['A',['B']]`, `['A',{id:'x'}]`, `['A',{id:'x',name:''}]`, `['A',{name:42}]`, `['A',{name:null}]`, `['A','']`, `['A','   ']`, 구멍 `['A', , 'C']`(`const h=['A','B','C']; delete h[1]`), `new Array(3)` → 전부 `TypeError` |
| B5 | `buildWheelSlices: 문자열과 { id, name } 객체를 섞어 쓸 수 있다` | `['김밥', {id:'ramen', name:'라면'}, '우동', {name:'id없음'}, {id:7, name:'X', category:'한식'}]` → label `['김밥','라면','우동','id없음','X']`, index 0..4, 각도 72° 단위(`[0,72]…[288,360]` 은 `360*i/5` 와 `===`). 객체 항목의 `id`·기타 키는 결과 slice 에 새지 않음(키 집합 B1 과 같음) |
| B6 | `buildWheelSlices: 모든 n 에서 각도 합 360, 이음 정확, 마지막 endAngle 360` | **n = 2..200 전수**(n = 39 포함 — `i*(360/n)` 변이를 잡는다): `slices[0].startAngle === 0`, `slices[n-1].endAngle === 360`(`===`), 모든 `i≥1` 에서 `slices[i-1].endAngle === slices[i].startAngle`(`===`), 모든 폭 `> 0` 이고 `abs(폭 − 360/n) < 1e-9`, 시작각 순증가, `abs(Σ폭 − 360) < 1e-9`. 추가 고정값: n = 7 → `slices[0].endAngle` 가 `360/7` 와 1e-9 이내, n = 3 → `120, 240` 정확, n = 4 → `0,90,180,270,360` 정확 |
| B7 | `buildWheelSlices: 인접 칸(마지막↔첫 칸 포함) 색이 다르고 결정적이다` | n = 2..100 전수: `slices[i].color !== slices[(i+1) % n].color`(래핑 포함, 특히 n = 9·17·25 — 팔레트 길이+1 꼴), 모든 color 가 hex 형식, 같은 입력 두 번 → deepEqual, 라벨이 달라도 같은 n 이면 색 배열 동일 |
| B8 | `buildWheelSlices: 입력을 변경하지 않고 호출마다 새 배열·새 객체를 돌려준다` | `deepFreeze(['A',{id:'b',name:'B'},'C'])` 로 예외 없이 호출. 호출 두 번: `r1 !== r2`, `r1[0] !== r2[0]`, deepEqual. `r1[0].label = 'Z'`·`r1.push` 후에도 다음 호출 결과는 원래 값 |
| B9 | `buildWheelSlices: 라벨은 원문 그대로다(trim·이스케이프·절단 없음), 중복 라벨 허용` | `[' A ', 'A&B', '<b>', '😀', '가'.repeat(30)]` → label 이 입력과 `===` 동일(길이 30 라벨 포함 — 절단은 렌더 몫). `['A','A']` → 2칸 |

**computeSpinResult**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| C1 | `computeSpinResult: 결과는 정확히 네 키이며 slices 는 buildWheelSlices 와 같다` | `S4`, `{turns:5, random: pick(1,4)}` → 키 집합 정확히 `slices,targetIndex,totalDegrees,winner`; `slices` deepEqual `buildWheelSlices(S4)`; `Number.isInteger(targetIndex)`, `Number.isFinite(totalDegrees)` |
| C2 | `computeSpinResult: 손 유도 예 — n=4, 칸 1, 5바퀴 → 2025` | `S4`, `{turns:5, random: rnd(0.375)}` → `targetIndex === 1`, `winner === 'B'`, **`totalDegrees === 2025`**; `pointerOf(2025) === 135` 이고 `slices[1]`(90~180) 안; `wrongPointerOf(2025) === 225` 가 가리키는 칸은 `2`(≠ 1) — 틀린 해석이 이 입력에서 다른 칸을 가리킴을 단언. 같은 방식으로 칸 0: `rnd(0.125)` → `totalDegrees === 2115`(= 1800 + 360 − 45), 칸 3: `rnd(0.875)` → `1845`(= 1800 + 360 − 315), 칸 2: `rnd(0.625)` → `1935` |
| C3 | `computeSpinResult: 모든 n·k·turns 에서 포인터가 당첨 칸 중앙을 가리킨다(방향 오류 판별)` | n ∈ {2..13, 20, 36, 100}, k = 0..n−1, turns ∈ {0, 1, 5, 1000}, `random: pick(k, n)`, 항목 `'m0'..'m(n-1)'`: ① `targetIndex === k`, `winner === items[k]`; ② `p = pointerOf(totalDegrees)` 가 `startAngle ≤ p < endAngle`; ③ `abs(p − center) < 1e-6`, `min(p − start, end − p) > 180/n − 1e-6`(경계 여유); ④ **판별력**: `sliceIndexAt(slices, wrongPointerOf(total)) === n − 1 − k` 이므로 짝수 n 이거나 `k !== (n−1)/2` 이면 `!== k` 임을 단언(틀린 해석이 이 케이스들에서 실제로 틀리게 나옴을 증명) |
| C4 | `computeSpinResult: totalDegrees 는 turns*360 초과 (turns+1)*360 미만이다` | 위 C3 와 같은 격자에서 `turns*360 < total < (turns+1)*360`. 고정값: turns = 0, `S4`, 칸 1 → `225`; turns = 1, 칸 1 → `585`; turns = 5, n = 2, 칸 0(중앙 90) → `2070`; 칸 1(중앙 270) → `1890` |
| C5 | `computeSpinResult: turns·random 기본값` | `S4` 에서 `options` 가 `undefined`/`null`/`{}` 또는 `{turns:undefined}`/`{turns:null}`(random 은 `rnd(0.375)` 로 별도 지정; options 자체 생략 케이스는 `t.mock.method(Math,'random',()=>0.375)`) → 전부 `totalDegrees === 2025`(= turns 5). `{random: undefined}`/`{random: null}` 도 `Math.random` 을 사용(모킹 값 0.375 → 칸 1 확인), 모킹을 `0.999999` 로 바꾸면 칸 3 |
| C6 | `computeSpinResult: turns 검증 — 정수·0 이상·1000 이하` | 유효: `0, 1, 5, 1000` 는 던지지 않음. **`RangeError`**: `-1`, `-0.5`, `1.5`, `2.5`, `0.5`, `NaN`, `Infinity`, `-Infinity`, `1001`. **`TypeError`**: `'5'`, `true`, `{}`, `[]`, `5n`. 오류가 나는 모든 경우 `random` 호출 횟수 0 (스텁 카운트). 소수의 해가 되는 이유 단언: `turns: 2.5` 가 허용된다면 `S4` 칸 1 에서 `total = 1125` → `sliceIndexAt(pointerOf(1125)) === 3 ≠ 1` (검증이 필요한 근거를 테스트 안 주석+단언으로 남김) |
| C7 | `computeSpinResult: random 값 → 칸·정지각 (경계·범위 밖)` | `S4`: `0` → 칸 0; `0.2499999` → 칸 0; **`0.25` → 칸 1**(정확히 경계, `floor(1)`); `0.4999` → 칸 1; `0.5` → 칸 2; `0.75` → 칸 3; `0.9999999999999999`(= 1 − 2^-53) → 칸 3. 같은 칸 안의 서로 다른 u(`0.25`, `0.3`, `0.3749`, `0.4999`)는 **`totalDegrees` 가 모두 동일**(항상 중앙 정지 = 난수 1개). n = 2, 3, 7, 100, 1000 에서도 `1 − 2^-53` → 칸 n−1. **`RangeError`**: `1`, `1.5`, `-0.1`, `-Number.MIN_VALUE`, `NaN`, `Infinity`, `-Infinity`, `'0.5'`, `null`, `undefined`(`() => {}`), `true`, `5n` |
| C8 | `computeSpinResult: random 을 정확히 한 번, 인자 없이 호출하고 함수가 아니면 TypeError` | 호출 인자를 기록하는 스텁 `(...a) => { calls.push(a); return 0.3 }`: 한 번 호출 → `calls.length === 1`, `calls[0].length === 0`; 세 번 호출 → 3. `random` 이 `0.5`, `'x'`, `{}`, `true` → `TypeError`. n = 100 에서도 1회 |
| C9 | `computeSpinResult: items·options 오류와 검증 순서` | `['A']`·`[]` → `RangeError`, `undefined`·`{}`·`'AB'` → `TypeError`, `['A',null]` → `TypeError` — 모두 `random` 미호출. `options` 가 `'x'`, `5`, `true`, `[]` → `TypeError`. 순서: `computeSpinResult([], 'x')` → `RangeError`(items 가 먼저), `computeSpinResult(S4, {turns:-1, random: 5})` → `RangeError`(turns 가 random 보다 먼저) |
| C10 | `computeSpinResult: winner 는 원본 항목이다(참조 동일)` | `const m = [{id:'a',name:'A',category:'한식',price:9000,tags:['x']}, {id:'b',name:'B',…}, 'C']`(deepFreeze) → `pick(0,3)` → `assert.equal(result.winner, m[0])`(엄격 동일 참조, `deepEqual` 만으로는 불충분 — `!==` 복제 변이를 잡기 위해 `assert.ok(result.winner === m[0])`), `pick(1,3)` → `m[1]`, `pick(2,3)` → `'C'`. 객체 항목의 `name` 이 label 로 쓰임 |
| C11 | `computeSpinResult: 입력을 변경하지 않고 같은 입력·같은 난수면 결과가 같다` | `deepFreeze(items)`, `deepFreeze({turns:3, random})` 로 예외 없음. 같은 호출 두 번 → deepEqual 이고 `slices` 는 서로 다른 참조(`r1.slices !== r2.slices`). `r1.slices.push(...)` 후에도 다음 호출은 길이 불변 |

**renderWheelSvg**

| ID | 테스트 이름 | 입력 → 기대값 |
|---|---|---|
| V1 | `renderWheelSvg: SVG 문자열 구조` | `renderWheelSvg(buildWheelSlices(S4))` → `typeof 'string'`, trim 후 `<svg ` 로 시작하고 `</svg>` 로 끝남, `xmlns="http://www.w3.org/2000/svg"`, `viewBox="0 0 320 320"`, `width="320"`, `height="320"`. `assertWellFormed` 통과. 요소 종류 집합 정확히 `{svg, g, path, text}`. `<g class="wheel-slice" data-index="i">` 4개(0..3 순서), `<path` 4개, `<text` 4개. 각 `fill` 이 slices 의 color 와 순서대로 일치, 텍스트 내용이 `A,B,C,D` 순. `<script`, `<foreignObject`, `<image`, `href`, `on\w+=` 속성 없음. 포인터용 요소(`polygon`/`circle`)도 없음(R23) |
| V2 | `renderWheelSvg: size 기본값과 검증` | 기본(생략·`undefined`) 출력 === `size = 320` 출력. `size = 200` → `viewBox="0 0 200 200"`, `width="200"`, 경로 중심 `M 100 100`. `size = 640` → `M 320 320`. 유효 경계 `10`, `4096`, `100.5`(→ `viewBox="0 0 100.5 100.5"`) 는 던지지 않음. **`RangeError`**: `0`, `-1`, `9.99`, `4097`, `NaN`, `Infinity`, `-Infinity`. **`TypeError`**: `'320'`, `null`, `true`, `{}` |
| V3 | `renderWheelSvg: slices 직접 입력 검증` | 유효 기준 `ok = [{index:0,label:'A',startAngle:0,endAngle:180,color:'#fff'}, {index:1,label:'B',startAngle:180,endAngle:360,color:'#000'}]`(`index` 를 지워도 통과). `TypeError`: slices 가 `undefined`/`null`/`{}`/`'ab'`/`new Set`, 원소가 `null`/`'x'`/`5`/배열, `startAngle`·`endAngle` 이 `'0'`/`NaN`/`Infinity`/`undefined`, `label`·`color` 가 `undefined`/`5`/`null`. `RangeError`: `[]`, 한 칸 `[ok[0]]`, 한 칸 `[{…startAngle:0,endAngle:360}]`, `startAngle < 0`, `endAngle > 360`, `endAngle <= startAngle`(같음 포함), 한 칸이 `0..360`(폭 360) 이 섞인 두 칸 배열. 각각 **다른 부분은 유효하게** 둔다 |
| V4 | `renderWheelSvg: 경로 기하(시작점·끝점·중심각)가 startAngle/endAngle 과 맞는다` | n ∈ {3, 4, 7, 11, 13, 36}, size ∈ {320, 200}: `parseWheel` 로 각 path 를 분해해 ① `M` 점 = `(size/2, size/2)` ±0.002; ② 두 호 끝점이 중심에서 같은 거리 `d1 ≈ d2` 이고 `rx === ry` 이며 `d1 ≈ rx`(±0.002), 반지름이 `0.3·size ≤ rx ≤ size/2`(뷰박스 안); ③ **`angleOf(p1)` ≈ `startAngle`, `angleOf(p2)` ≈ `endAngle`(mod 360, ±0.01°)**; ④ `sweep === 1`; ⑤ `large === ((endAngle − startAngle) > 180 ? 1 : 0)`; ⑥ 라벨 `rotate(a cx cy)` 의 `(a + 90) mod 360` ≈ `(startAngle + endAngle)/2`(±0.01°)이며 `cx = cy = size/2`, 라벨 앵커 x 가 중심 오른쪽(`x > cx`)이고 `x − cx ≤ rx`. 변이 판별용: 같은 n 에서 `sin`/`cos` 를 뒤바꾼 기하(3시 기준)나 `sweep = 0` 이면 ③/④ 가 실패 |
| V5 | `renderWheelSvg: n=2 반원과 호 플래그` | `buildWheelSlices(['A','B'])`, size 320: 첫 path 의 `p1 ≈ (160, c−rx)`(위), `p2 ≈ (160, c+rx)`(아래), 둘의 y 차이 `= 2·rx ±0.002`(지름), `large === 0`, `sweep === 1`; 둘째 path 는 `p1 ≈ 아래`, `p2 ≈ 위`, `large === 0`, `sweep === 1`. 비대칭 폭 사용자 정의 `[{0..181},{181..360}]` → 첫 칸 `large === 1`, 둘째 칸(폭 179) `large === 0`; `[{0..180},{180..360}]`(정확히 180) → 둘 다 `large === 0`; `[{0..270},{270..360}]` → `1, 0` |
| V6 | `세 함수 관통: SVG 기하를 12시로 돌렸을 때 당첨 칸이 포인터 아래에 온다` | n ∈ {2, 3, 4, 7, 12}, **모든 k**, turns = 5, `r = computeSpinResult(items, {turns:5, random: pick(k, n)})`, `svg = renderWheelSvg(r.slices)`: `parseWheel` 로 복원한 칸 i 의 시작·끝 각도에 **시계방향으로 `r.totalDegrees` 를 더해** 화면 각도 `s' = (start + total) mod 360` 를 만들고, 12시(화면 각도 0)를 포함하는 칸(`((0 − s') mod 360 + 360) mod 360 < 폭`)이 **정확히 하나이고 index === `r.targetIndex`(= k)**; 그 칸의 화면상 중앙 `((mid + total) mod 360)` 이 0(또는 360)에서 0.01° 이내. 판별력: 같은 SVG 를 **반시계**(`start − total`)로 돌렸을 때 12시를 포함하는 칸의 index 는 짝수 n 에서 모든 k 에 대해 `!== k` 임을 단언 |
| V7 | `renderWheelSvg: 라벨의 XML 특수문자 5개 이스케이프` | 라벨 `'&'`→텍스트 `&amp;`, `'<'`→`&lt;`, `'>'`→`&gt;`, `'"'`→`&quot;`, `"'"`→`&#39;` (각각 한 글자 라벨 + 더미 라벨 `'x'`). 복합: `'A&B'` → `A&amp;B`; `'<b>x</b>'`(8자) → `&lt;b&gt;x&lt;/b&gt;`; `'a & b < c > d " e \' f'` 의 8자 이내 변형들. **이중 이스케이프 없음**: 라벨 `'&amp;'` → 텍스트 `&amp;amp;`, 라벨 `'&lt;'` → `&amp;lt;`. 출력 전체에 원문 라벨의 `<b>`·`</text>` 가 날것으로 없고 `/&(?!(?:amp\|lt\|gt\|quot\|#39);)/` 매치 없음. 라운드트립: 각 텍스트 노드 `decodeXml(raw) === label`. 주입 시도 `'</text><script>alert(1)</script>'`(자르기 후 형태 포함) → `<script` 문자열 없음, `<text` 개수 = 칸 수, `assertWellFormed` 통과 |
| V8 | `renderWheelSvg: color 가 속성 밖으로 탈출하지 못한다` | color `'red" onload="alert(1)'`, `'"><script>x</script>'`, `"a'b"`, `'<>&'` → `assertWellFormed` 통과; 속성 이름 집합에 `onload` 없음; 해당 path 의 `fill` 속성을 `decodeXml` 한 값이 원래 color 문자열과 `===`(라운드트립); 출력에 `<script` 없음. `size`·각도는 숫자만 포맷되므로(유한성 검증) 속성에 비숫자가 섞이지 않음을 path `d` 가 정규식 전체 일치(V4 의 `^M … Z$`)로 보증 |
| V9 | `renderWheelSvg: XML 1.0 비허용 제어문자는 제거하고 정상 문자는 유지한다` | 라벨 `'a\u0000b\u0001c\u000Bd\u001Fe\uFFFEf\uFFFF'` → 텍스트 `abcdef`(제거). 짝 없는 서로게이트 `'x\ud83dy'` → `xy`. 출력 전체에 `/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/` 및 `/\p{Cs}/u` 매치 없음. 유지: 탭 `'a\tb'`(`\t` 남음), `'😀ok'`(그대로), 한글. 제거 후 텍스트가 비어도(`'\u0000'`) 구조(`<text …></text>`)와 `assertWellFormed` 는 통과 |
| V10 | `renderWheelSvg: 긴 라벨은 이스케이프 전에, 코드포인트 단위로 줄인다` | 8자 초과 시 앞 7자 + `…`, **정확히 8자는 그대로**: `'ABCDEFGH'` → `ABCDEFGH`, `'ABCDEFGHI'` → `ABCDEFG…`, `'가나다라마바사아자'` → `가나다라마바사…`. 이모지: `'😀'.repeat(9)` → 텍스트가 `'😀'.repeat(7) + '…'`(서로게이트 쌍이 안 깨져 `/\p{Cs}/u` 매치 없음), `'😀'.repeat(8)` 는 그대로. **이스케이프 전 절단**: `'&'.repeat(9)` → `/^(&amp;){7}…$/`(엔티티가 중간에서 안 잘림), `'a<'.repeat(5)`(10자) → `a&lt;a&lt;a&lt;a…`, `assertWellFormed`. `buildWheelSlices` 의 label 은 원문 그대로(B9 와 교차 확인) |
| V11 | `renderWheelSvg: 결정적이고 입력을 변경하지 않으며 수치가 유한하다` | `deepFreeze(slices)` 로 호출 가능, 같은 입력 두 번 → 문자열 `===`. 출력에 `NaN`, `Infinity`, `undefined`, `null`, `[object` 없음(size ∈ {10, 320, 4096}, n ∈ {2, 7, 36}). 모든 path `d` 의 숫자 토큰이 `Number.isFinite`이고 소수 셋째 자리 이내(`/^-?\d+(\.\d{1,3})?$/`), `-0` 문자열 `"-0"` 없음 |
| V12 | `renderWheelSvg: 큰 n 도 뷰박스 안에 그려지고 칸 수가 맞는다` | n = 100, size 320: `<path` 100개, `<text` 100개, 모든 path 의 모든 좌표가 `0 ≤ x,y ≤ size`, V4 의 ③⑤(각도·플래그)를 n = 100 에서 반복, `assertWellFormed`. n = 36 의 첫·마지막 칸이 12시 경계에서 이어짐(마지막 칸 `angleOf(p2) ≈ 0 ≡ 360`, 첫 칸 `angleOf(p1) ≈ 0`) |

---

## 수용 기준 매핑

| # | spec 수용 기준 | 검증 방법 (증명하는 테스트) |
|---|---|---|
| 1 | 2개 미만 입력 RangeError | **B2**(빈·1개 → `RangeError`, `TypeError` 아님), **C9**(`computeSpinResult` 에서도 동일하고 `random` 미호출), **V3**(`renderWheelSvg` 직접 입력의 한 칸·빈 배열). 형식 오류의 구분: **B3·B4** |
| 2 | 슬라이스 각도 합 360도 | **B6**(n = 2..200 전수 합·이음·마지막 360·n = 7/39 포함), **B1**(정수 각도 정확값), **V4·V5·V12**(렌더된 호의 기하 각도가 같은 값과 일치) |
| 3 | 회전 최종각과 당첨 섹터 일치 | **C2**(손 유도 예 2025), **C3**(모든 n·k·turns 에서 포인터가 당첨 칸 중앙, 틀린 해석의 판별), **C4**(범위·고정값), **C7**(경계·범위 밖 난수·중앙 정지), **C5·C6·C8**(옵션 계약), **C10**(winner 참조), **V6**(SVG 기하를 파싱해 회전시킨 뒤 12시 아래 칸 = targetIndex) |
| 4 | SVG 문자열 및 특수문자 이스케이프 검증 | 구조 **V1**, 크기 **V2**, 기하 **V4·V5·V12**, 라벨 이스케이프(5문자·이중 이스케이프 없음·라운드트립) **V7**, 속성 탈출 **V8**, 제어문자 **V9**, 절단 순서 **V10**, 결정성·수치 **V11** |
| 5 | npm test 전체 통과 | `npm test` 실행: 기준선 `tests 81 / pass 81 / fail 0` 대비 **신규 실패 0, 총수 ≥ 81 + 34 = 115**. `baseline.test.mjs`·`menu-engine.test.mjs` 는 그대로 통과 |

---

## 불변 규칙

Build·Verify 는 아래 각 항목에 대해 **변이(일부러 틀린 구현)를 `src/roulette-wheel.mjs` 에 임시로 넣고 `npm test`(최소 `node --test tests/roulette-wheel.test.mjs`)가 빨강이 되는지** 확인한다. 한 줄에 변이가 여러 개이면 **변이마다 따로** 넣어 어느 테스트가 잡았는지 확인한다. 빨강이 안 나는 변이는 커버리지 구멍 — 테스트를 보강하거나, 못 덮으면(동치 변이 포함) 그 사실을 **보고한다**. 변이를 넣은 뒤에는 반드시 원복하고 `git diff` 로 흔적이 없는지 확인한다. "잡는 테스트" 는 위 목록의 ID 이다.

| # | 불변 규칙 (바꾸면 안 되는 것) | 변이 예시 | 잡아야 할 테스트 |
|---|---|---|---|
| R1 | 이름 있는 export 는 정확히 `buildWheelSlices`·`computeSpinResult`·`renderWheelSvg` 셋. default 없음. 보조 함수(`escapeXml` 등)는 export 하지 않는다 | 함수 이름 변경 / `export default` 추가 / `escapeXml`·상수 export 추가 | E1 |
| R2 | **좌표계**: 각도 0 = 12시, 시계방향 증가. 칸 i 는 `[360·i/n, 360·(i+1)/n)`, 칸 0 이 12시에서 시작 | 칸 순서를 역순(`360·(n−1−i)/n`) / 시작을 3시로 옮겨 `+90` / 각도를 시계 반대로(`360 − …`) | B1·B6, C2·C3, V4·V6 |
| R3 | **정지각 식**: `totalDegrees = turns·360 + (360 − center)`, 포인터 휠 각도 `(360 − total % 360) % 360 = center`. 시계방향 회전 전제 | `turns·360 + center`(`total % 360` 해석) / `turns·360 − center`(음수·반시계) / `360 − center` 를 `-center` 로 / `360 − center` 를 `180 − center` 로 / `center` 대신 `startAngle` | C2(2025·1935 구분)·C3(모든 k, 짝수 n)·C4(범위)·V6(SVG 기하 회전) |
| R4 | 정지는 **칸 중앙**, 같은 칸 안 난수 값에 무관, `random` 1회 | 칸 시작각(경계)에 세움 / `startAngle + u·폭` 안 임의 지점 / 두 번째 `random()` 호출 | C3(중앙 거리 1e-6·여유 `180/n`)·C7(같은 칸 u 들의 total 동일)·C8(호출 1회) |
| R5 | `targetIndex = floor(u·n)` (반개구간 `[k/n, (k+1)/n)`) | `Math.round`/`Math.ceil` / `floor(u·(n−1))` / `u·n` 대신 `u·360` 후 각도로 환산하며 off-by-one | C7(`0.25` 경계·`0` 끝·`1−2^-53`)·C3 |
| R6 | `Math.min(n−1, …)` 방어 가드 | 가드 제거 — **동치 변이**(`u < 1` 이면 `floor(u·n) ≤ n−1`, `1−2^-53` 으로 n ≤ 100000 전수 확인) → 살아남아도 정상. Verify 는 "동치 변이 생존 1건"으로 보고한다 | (생존 허용) |
| R7 | `random()` 은 `[0,1)` 의 **number** 만 허용, 위반은 `RangeError`(1 포함, NaN·±Infinity·음수·문자열·`null`·`undefined`) | `u <= 1` / `NaN` 검사 제거 / `typeof` 검사 제거(문자열 통과) / 클램프로 대체(조용히 마지막 칸) / `TypeError` 로 교체 | C7 |
| R8 | `random` 은 모든 검증 뒤에 **정확히 1회, 인자 없이**, 기본값은 **호출 시점의** `Math.random` | 검증 전에 호출 / 2번 호출 / `random(items)` 인자 전달 / 모듈 로드 시 `Math.random` 캡처 / 기본값을 고정 상수 | C5·C6(오류 시 0회)·C8·C9 |
| R9 | `turns`: 기본 5(`undefined`/`null`), 정수, `0 ≤ turns ≤ 1000`; 타입 틀림 `TypeError`, 값 틀림 `RangeError`; 0 은 유효 | `turns \|\| 5`(0 이 5 로) / 소수 허용 / 음수 허용 / 상한 제거 / NaN 통과 / 기본값 4 / 오류 클래스 교체 | C5·C6·C4(turns = 0) |
| R10 | 반환 키는 정확히 넷이고 `slices` 는 `buildWheelSlices(items)` 결과 | 키 추가(`pointerAngle`) / `slices` 누락 / `slices` 를 가공 | C1 |
| R11 | `winner` 는 `items[targetIndex]` **원본**(참조 동일·문자열 그대로) | `{...item}` 복제 / `slice.label` / `String(item)` / 인덱스 | C10·C2 |
| R12 | 검증 순서: items → options 형태 → turns → random 함수 → 호출 → 값. 호출 전 `random` 미호출 | 순서 뒤바꿈(random 먼저 호출 후 turns 검사) | C6·C9 |
| R13 | 입력(items·options·slices) **변경 금지**, 결과는 호출마다 새 배열·새 객체 | `items.sort`/`push` / 결과 캐시를 모듈 상태로 재사용 / `slices` 를 공유 객체로 반환 | B8·C11·V11(동결 입력 덕에 변경 시도는 즉시 throw) |
| R14 | `items` 는 `Array.isArray` → 아니면 `TypeError`; 길이 `< 2` → `RangeError`; 검사 순서 배열 → 길이 → 원소 | `Array.isArray` 를 유사배열 허용(`length` 검사)으로 / `< 2` 를 `< 1`·`<= 2` 로 / `RangeError` 를 `TypeError` 로 / 길이 검사를 배열 검사 앞에 | B2·B3·C9 |
| R15 | 원소 검사는 **인덱스 루프**(희소 배열 구멍도 오류). 문자열은 그대로, 객체는 `name`(문자열, 비어 있지 않고 공백뿐 아님)만, 그 밖은 `TypeError`. `id` 는 읽지 않음 | `map`/`forEach` 로 순회(구멍 건너뜀) / `String(item)` 변환 / 빈·공백 라벨 허용 / `name` 대신 `id` 사용 / `id` 필수로 만듦 | B4·B5 |
| R16 | label 은 원문 그대로(trim·이스케이프·절단 금지), index 는 배열 위치 | `label.trim()` / 8자 절단을 build 에 적용 / 이스케이프를 build 에 적용 | B1·B9·V10(교차) |
| R17 | **각도식 `360 * i / n`**: 인접 `===`, 첫 시작 0, 마지막 끝 정확히 360, 폭 합 360(≤ 1e-9) | `i * (360 / n)`(n = 39 등에서 마지막 ≠ 360) / `start + 360/n` 누적(n = 7 등에서 마지막 ≠ 360) / `Math.round`·`toFixed` 로 각도 반올림 / 마지막 칸 `endAngle = 359` | B6(n = 2..200 전수, `===` 단언) |
| R18 | 색: 8색 팔레트 `i % 8`, 마지막 칸 인덱스가 0 이면 1 로 — 인접(래핑 포함) 불일치, `(i, n)` 결정적, hex 형식 | 마지막 칸 보정 제거(n = 9·17 에서 첫 칸과 같음) / 보정 값을 앞 칸 색(7)으로 / `Math.random` 색 / 팔레트 1~2색(인접 충돌) | B7 |
| R19 | slice 키는 정확히 `index,label,startAngle,endAngle,color` | 키 추가·누락·이름 변경 | B1·B5 |
| R20 | **렌더 기하**: 점 `x = c + r·sin θ`, `y = c − r·cos θ`, 호 `sweep = 1`, `large = (폭 > 180 ? 1 : 0)`, 중심 `(size/2,size/2)`, `rx === ry`, 끝점이 중심에서 `rx` 거리 | `sin`/`cos` 뒤바꿈(3시 기준) / `y = c + r·cos θ`(상하 반전) / `sweep = 0`(반시계 호) / `large` 반전 / `rx ≠ ry` / `M` 점이 중심이 아님 / 각도를 라디안 변환 누락 | V4·V5·V6·V12 |
| R21 | 정확히 180° 칸은 `large = 0`(`> 180` 에서만 1); n = 2 끝점은 지름의 양끝 | `>= 180`/`> 179` / n = 2 에서 한 칸을 360° 로 그림 — **`>=` 변이는 시각적으로 동치이나 계약으로 고정**(V5 가 `large === 0` 을 단언하므로 빨강이 나야 함) | V5 |
| R22 | 라벨 위치: 앵커 `(c + 0.92R, c)` 를 `rotate(mid − 90, c, c)` 로 → 칸 중앙 방향, 방사형 | `rotate(mid)` 로 `−90` 누락 / `startAngle` 기준 / `c` 를 회전 중심에서 누락 | V4(⑥) |
| R23 | SVG 에 **포인터·스크립트·이벤트·외부 참조가 없다**: 요소 집합 `{svg,g,path,text}`, `data-index` 는 배열 위치 | 포인터 `<polygon>` 추가 / `<script>` 삽입 / `onclick` 속성 / `<title>` 등 추가 요소 | V1 |
| R24 | 라벨 **텍스트와 color 속성은 전부 `escapeXml`**: 5문자 매핑 `& < > " '` → `&amp; &lt; &gt; &quot; &#39;`, **단일 패스**(이중 이스케이프 없음) | `&` 치환 누락 / `'` 또는 `"` 누락 / `&` 를 마지막에 치환(이미 만든 `&lt;` 가 `&amp;lt;` 로 이중 이스케이프) / `&#39;` → `&apos;` / color 속성 미이스케이프 / 텍스트 또는 속성 둘 중 하나만 이스케이프 | V7·V8 |
| R25 | XML 1.0 비허용 문자 제거(`U+0000–0008, 000B, 000C, 000E–001F, FFFE, FFFF`, 짝 없는 서로게이트), 탭·LF·CR·이모지는 유지 | 제거 로직 삭제 / 일부 범위 누락(`\u000B` 제외) / 서로게이트 쌍까지 제거 / 탭 제거 | V9 |
| R26 | 라벨 표시: **이스케이프 전**, **코드포인트** 단위, 8 초과 시 앞 7 + `…`(정확히 8은 그대로) | 이스케이프 후 절단(`&amp;` 가 `&am…`) / `String#slice`(UTF-16 단위, 이모지 깨짐) / `>= 8`·`> 7` off-by-one / 절단 위치 8 | V10 |
| R27 | `renderWheelSvg` 검증: slices 배열 아님 `TypeError`, 길이 `< 2` `RangeError`; 원소 형식·각도 범위(`0 ≤ s < e ≤ 360`, 폭 `< 360`) ; `size` 기본 320, `10 ≤ size ≤ 4096`, `TypeError`/`RangeError` 구분 | 검증 제거(NaN 경로) / 폭 360 허용 / `size` 0 허용 / `null` 을 기본값으로 처리 / `RangeError` ↔ `TypeError` 교체 | V2·V3 |
| R28 | 수치 포맷: 소수 셋째 자리 반올림, 유한값만, `-0` 은 `0`, 지수 표기·`NaN` 없음 | 포맷 함수 제거(긴 소수) / `-0` 출력 / 반올림 대신 `toFixed(0)` | V11·V4(허용오차 0.002 이내) |
| R29 | `renderWheelSvg` 는 결정적(같은 입력 → 같은 문자열) | `Math.random`/시각을 id 에 사용 | V11 |
| R30 | 모듈은 **import 가 없고 DOM 을 쓰지 않으며** 로드 시 부작용이 없다 | `import fs from 'node:fs'` / `document.createElementNS` / 로드 시 `console.log`·전역 변경 | E2(DOM 없는 Node 에서 동작 → `document` 접근은 ReferenceError). **import 유무는 테스트 대상이 아님** — Verify 가 `grep -nE "^import\|require\(" src/roulette-wheel.mjs` 가 비어 있는지와 `git diff --stat` 로 `package.json` 불변을 직접 확인 |
| R31 | 정지각의 경계 여유: 포인터는 항상 목표 칸 `[start,end)` 안, 경계에서 ≥ `180/n − 1e-6` 떨어짐 | 중앙 대신 경계 쪽 점 / `total` 을 정수로 `Math.round` / `toFixed(0)` | C3(여유 단언)·V6 |

---

## 코드베이스 지식 · 함정

- **저장소 상태**: `src/` 에는 `menu-engine.mjs`(TSK-01-01, main 머지됨), `tests/` 에는 `baseline.test.mjs`·`menu-engine.test.mjs`. `package.json` 은 `"type": "module"`, `engines.node >= 22`, `scripts.test = "node --test tests/*.test.mjs"`. 이 모듈은 menu-engine 과 같은 폴더·스타일(세미콜론 없음, 작은따옴표, 2칸 들여쓰기, 한국어 주석)을 따른다. 위 `menu-engine` 파일은 **읽기 전용**이다.
- **menu-engine 의 메뉴 객체**는 `{ id, name, category, price, tags }` 이므로 `{ id, name }` 항목으로 그대로 이 모듈에 넘길 수 있다(`name` 이 label, 객체 참조가 `winner` 로 돌아옴).
- **테스트 글롭**: 테스트는 `tests/` **바로 아래** `*.test.mjs` 여야 한다. 글롭을 넓히지 말 것(`.claude/skills/` 안의 스킬 테스트는 실행 대상이 아니다).
- **`Array#map`/`forEach` 는 희소 배열의 구멍을 건너뛴다.** `items.map(labelOf)` 로 검증하면 `new Array(3)` 나 `['A', , 'C']` 가 **오류 없이 통과**해 구멍이 있는 휠이 만들어진다. 인덱스 `for` 루프로 검사한다(B4).
- **`k / n` 으로 `random` 을 주면 안 된다.** `Math.floor((k / n) * n)` 이 `k − 1` 이 되는 경우가 실제로 있다(n = 22 에서 `(15/22)*22 = 14.999999999999998`, n = 23 의 k = 13, n = 26 의 k = 15 …; **n ≤ 1000 에서 18,657 쌍**). `(k + 0.5) / n` 은 같은 범위 전수(n ≤ 1000, 모든 k)에서 실패 0 이다. 테스트는 `pick(k, n) = () => (k + 0.5) / n` 만 쓴다. (이 부동소수 인공물 자체를 단언하는 테스트는 두지 않는다 — 구현을 개선해도 깨지는 테스트가 되기 때문이다.)
- **`total % 360` 직관의 함정**: 홀수 n 의 정중앙 칸에서는 옳은 식과 틀린 식이 같은 칸을 가리켜 **틀린 구현이 테스트를 통과**한다. 그래서 C3 은 모든 k 를 돌고 짝수 n 을 포함하며, 틀린 해석이 다른 칸을 가리키는지를 별도로 단언한다.
- **경계값 정확도**: `0.25`·`0.5`·`0.75` 는 이진 정확이라 `u = 0.25, n = 4` 의 `u·n = 1` 이 정확하다 → 칸 1(C7). 임의 소수(예 `0.1 + 0.2`)를 경계로 쓰지 않는다.
- **SVG 호의 `large-arc`/`sweep`**: `sweep = 1` 이 SVG(y 아래 방향 좌표계)에서 시계방향이다. 호 끝점을 소수 셋째 자리로 반올림하면 정확히 180° 에서 끝점이 지름에서 1e-3 어긋날 수 있으나 그림 차이는 보이지 않는다(대신 테스트는 끝점 위치를 ±0.002 로 비교).
- **허용 오차**: 기하 테스트의 각도 허용오차는 0.01°(반지름 144px 에서 소수 셋째 자리 반올림 오차 ≈ 0.0004°), 거리 허용오차는 0.002 px. 정지각 테스트(C3)의 `1e-6` 은 `total ≤ 360,360` 에서 부동소수 오차(≈1e-10)보다 충분히 크다.
- **`node:test` 모킹**: `t.mock.method(Math, 'random', () => 0.375)` 는 테스트 종료 시 자동 복원. 기본값은 **호출 시점**에 평가되므로 모킹이 먹는다(R8).
- **`assert.throws(fn, RangeError)`** 는 `instanceof` 판정이다. `TypeError` 와 `RangeError` 는 서로 서브클래스가 아니므로 클래스 구분 단언이 의미 있다. 오류 **메시지 문구는 단언하지 않는다**(국문 문구 변경에 취약). 메시지에는 어떤 인자(`items[2]`, `turns`, `random`, `size`, `slices[1].startAngle` …)가 잘못됐는지를 담는다.
- **정규식 유니코드**: 짝 없는 서로게이트 제거는 `\p{Cs}` + `u` 플래그를 쓴다(Node 24 에서 `\p{Cs}` 는 짝 없는 서로게이트만 매치, `😀` 같은 정상 쌍은 매치하지 않음을 실측). 제어문자 클래스는 `/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/`.
- **병렬 작업 충돌 방지**: TSK-01-03/04 가 각자 다른 파일을 만든다. 이 작업은 자기 두 파일과 `docs/tasks/TSK-01-02/` 만 건드린다. `package.json`·`.claude/`·`baseline.test.mjs`·`.env` 는 수정하지 않는다(`.env` 는 읽지도 출력하지도 않는다).
- **Build 중 임시 변이**를 `src/roulette-wheel.mjs` 에 넣었다면 커밋 전 원복 필수. 커밋은 파일명을 명시하고(`git add -A` 금지), 모든 커밋에 `--trailer "DFlow-Order: e4e397a5-7dbe-41a0-8e96-10d3f80286fd"` 를 붙인다. 이 Design Phase 에서는 커밋하지 않았다(오케스트레이터 몫).
- **윈도우**: 개발 셸이 Windows(Git Bash/PowerShell)다. 경로는 `/` 를 쓰고, 새 파일은 LF 로 저장한다.
- **외부 패키지·playwright 금지**: 브라우저 렌더 확인은 게이트가 아니며 오케스트레이터가 별도로 한다. 이 작업의 테스트는 SVG 를 **문자열 파싱**으로만 검증한다.

---

## TSK-02-01 인수 메모 (통합 작업자용)

이 모듈은 **수정 없이 import** 된다: `import { buildWheelSlices, computeSpinResult, renderWheelSvg } from './roulette-wheel.mjs'` (브라우저 `<script type="module">` 에서도 그대로 로드된다 — Node 내장 import·DOM 접근 없음).

### 1. 한 번 돌리기 — 권장 흐름

```js
const result = computeSpinResult(items, { turns: 5, random })   // items: 2개 이상(문자열 또는 {id,name})
wheelBox.innerHTML = renderWheelSvg(result.slices)               // 칸 그림
// 회전: 아래 2번 참고
// 애니메이션 종료 후: result.winner 를 표시
```

### 2. 회전은 **SVG 를 통째로 시계방향으로**, 포인터는 **SVG 밖의 고정 요소**

- `renderWheelSvg` 가 돌려주는 SVG 에는 **포인터가 없다**. 휠 전체를 돌리면 SVG 안의 포인터도 같이 돌아 12시 고정이 깨지므로 일부러 뺐다. 포인터는 휠 컨테이너 위쪽 중앙에 **별도의 고정 요소**(CSS 삼각형 등)로 얹는다.
- 회전 각도는 `transform: rotate(${result.totalDegrees}deg)` (**양수 = 시계방향**). 회전 중심은 SVG 요소의 정중앙(바깥 `<svg>` 는 CSS 박스를 가지며 `transform-origin` 기본값이 `50% 50%` 이므로 별도 설정 불필요; 반지름 `0.45·size` 휠이 뷰박스 중앙에 있음).
- `transition: transform 4s cubic-bezier(.17,.67,.12,.99)` 처럼 감속 곡선을 줘도 **최종 정지각은 `totalDegrees` 로만 정해진다**. `totalDegrees` 를 반올림하거나 `% 360` 하지 말고 그대로 CSS 에 넣는다(`% 360` 로 줄이면 회전 바퀴 수가 사라져 애니메이션이 짧아질 뿐 정지 위치는 같다).

```html
<div class="wheel-box" style="position:relative;display:inline-block;line-height:0">
  <div class="wheel-pointer" style="position:absolute;left:50%;top:-4px;transform:translateX(-50%);z-index:2;
       border-left:12px solid transparent;border-right:12px solid transparent;border-top:24px solid #d33"></div>
  <div class="wheel-rotor" style="transition:transform 4s cubic-bezier(.17,.67,.12,.99)"> <!-- 여기에 SVG 문자열 -->  </div>
</div>
<!-- spin: rotor.style.transform = `rotate(${result.totalDegrees}deg)` -->
```

(위 구성을 Design 단계에서 Edge headless 로 직접 렌더해 n = 4 의 칸 0·1·2 가 12시 포인터 밑에 정확히 온다는 것을 확인했다 — 아래 「Design 에서 확인한 것」.)

### 3. 두 번째 스핀 — 회전 상태를 리셋하거나 누적 규칙을 지킨다

`totalDegrees` 는 **휠이 각도 0 에 있을 때**의 절대 회전량이다. 이미 2025° 에 서 있는 휠에 새 `total` 을 그냥 대입하면 CSS 는 현재값에서 새 값으로 보간한다(새 값이 더 작으면 **반시계로 되감기**) 최종 시각 각도는 `total mod 360` 이라 위치는 맞지만 애니메이션이 틀어진다. 둘 중 하나를 쓴다.

- (권장) 스핀 시작 전 `transition = 'none'; transform = 'rotate(0deg)'; rotor.getBoundingClientRect()`(강제 리플로) 후 `transition` 을 복구하고 새 `total` 대입. 또는 `renderWheelSvg` 로 SVG 를 새로 꽂는다(새 요소는 0 에서 시작).
- 누적하려면 `target = Math.ceil(current / 360) * 360 + result.totalDegrees` (`current` = 직전 최종 회전값). 360 의 배수를 더하므로 `target mod 360 = total mod 360` 이 유지되고 항상 시계방향으로 더 돈다(Design 에서 `current = 2025`, `total = 1935` → `4095`, `4095 % 360 = 135 = 1935 % 360` 확인). **`current + total` 로 더하면 안 된다**(`current` 가 360 의 배수가 아니면 정지 위치가 틀어진다).

### 4. 메뉴 엔진(TSK-01-01)과 연결 — **특정 칸에 세우기**

휠은 `random` 으로 칸을 고르므로(균등), **가중 추첨은 `pickWeightedMenu` 가 한 결과를 휠에 "맞춰 세우는" 방식**으로 연결한다:

```js
const candidates = filterMenus(DEFAULT_MENUS, { category, maxPrice, excludeIds })
if (candidates.length === 0) { /* 조건에 맞는 메뉴 없음 */ }
else if (candidates.length === 1) { /* 칸이 1개면 휠을 못 그림(RangeError) — 결과를 바로 표시 */ }
else {
  const picked = pickWeightedMenu(candidates, { recentIds, random })    // 감점 가중 추첨(결과가 진짜 당첨)
  const k = candidates.indexOf(picked)                                  // 휠 칸 번호
  const result = computeSpinResult(candidates, {
    turns: 5,
    random: () => (k + 0.5) / candidates.length,                        // k 번 칸 중앙으로
  })
  // result.targetIndex === k, result.winner === picked (같은 객체 참조)
}
```

- **`random` 주입값은 `(k + 0.5) / n` 으로 준다.** `k / n` 은 부동소수 때문에 `k − 1` 번 칸이 될 수 있다(위 함정 절의 실측). `[k/n, (k+1)/n)` 안의 값이면 수학적으로는 모두 k 번이지만 **칸 중앙 `(k + 0.5)/n` 만이 양 경계에서 반 칸씩 떨어져 안전하다.**
- 휠이 직접 난수로 칸을 고르게 하려면(가중 없이) `random` 을 생략하면 된다(`Math.random`).
- 이 모듈의 칸은 입력 배열 순서대로 12시부터 시계방향으로 배치된다. 메뉴 id 로 칸을 찾으려면 `candidates.findIndex((m) => m.id === picked.id)`.
- 항목이 2개 미만이면 `RangeError`(`buildWheelSlices`·`computeSpinResult`·`renderWheelSvg` 모두). UI 에서 미리 걸러야 한다.
- **이 설계의 두 모듈 사이에는 코드 의존이 없다.** `menu-engine` 의 `pickWeightedMenu` 결과 객체(`{id,name,…}`)가 곧 이 모듈의 `{id,name}` 항목이다.

### 5. 렌더 결과의 성질 (알아 둘 것)

- 라벨은 **8 코드포인트 초과 시 앞 7자 + `…`** 로 표시된다(원문은 `slices[i].label` 에 그대로 있으니 당첨 문구는 `result.winner` 로 표시). 칸이 매우 많으면(대략 24 초과) 글자가 겹칠 수 있다 — 시각 문제이며 게이트가 아니다.
- 글자는 방사형이라 12시 칸은 세로로 선다. 모양을 바꾸려면 이 모듈이 아니라 CSS 쪽에서 `.wheel-slice text` 를 다룬다(`font-size`·`fill` 은 속성이라 CSS 로 덮어쓸 수 있다).
- 색은 `slices[i].color` 로 고정된 hex 이며 슬라이스를 가공해 `renderWheelSvg` 에 넘기면 바꿀 수 있다(`color` 는 이스케이프되어 속성 밖으로 못 나간다).
- `size` 는 기본 320, `10 ≤ size ≤ 4096`. CSS 로 `svg { width: 100%; height: auto }` 처럼 스케일해도 `viewBox` 가 있으므로 회전 중심·기하는 유지된다.
- 오류 클래스: 형식 오류 `TypeError`, 값 오류 `RangeError`. UI 는 `RangeError`(항목 부족)를 사용자 메시지로 번역한다.

---

## Design 에서 확인한 것 (실제 계산·실행)

리포 밖 스크래치 프로토타입(`C:\Users\DKSYSTEMS\AppData\Local\Temp\claude\s\090053969829\scratchpad\tsk-01-02-design\`)으로 확인했다. 소스·테스트 파일은 만들지 않았다.

- n = 2..300 전수: 인접 칸 이음 `===` 불일치 0, 첫 시작 0·마지막 끝 360 정확, 폭 합 오차 0, 인접(래핑 포함) 색 충돌 0.
- `i * (360 / n)` 는 n = 39, 78, 156, 161, 169, 175 에서 마지막 끝 ≠ 360(변이 B6 근거). `start + 360/n` 누적은 n ≤ 300 중 260 개 n 에서 ≠ 360.
- turns ∈ {0, 1, 5, 999, 1000} × n = 2..300 × 모든 k(총 225,745 케이스): 포인터가 목표 칸 `[start, end)` 안에 들어가지 않은 경우 0, `turns·360 < total < (turns+1)·360` 위반 0, 최소 경계 여유 0.59999999998° (n = 300 의 `180/n = 0.6` 와 일치).
- turns = 5 에서 틀린 해석(`total % 360`)과 옳은 식이 같은 칸을 가리키는 (n, k) 는 **전부 `k = (n−1)/2`**(홀수 n 의 중앙 칸)뿐임을 확인(예 n = 3 의 k = 1, 5 의 2, 7 의 3, 9 의 4).
- n = 4 칸 1, 5바퀴: 옳은 `total = 2025`(포인터 135), 틀린 해석 `1935`(포인터 225 → 칸 2). turns = 2.5 면 `total = 1125` → 포인터 315 → 칸 3.
- `Math.floor(((k+0.5)/n)*n) === k`: n = 2..1000 모든 k 에서 성립(실패 0). `Math.floor((k/n)*n) === k` 는 18,657 쌍에서 실패(예 n = 22 의 k = 15 → 14.999999999999998). `1 − 2^-53` → 칸 n−1: n = 2..100000 실패 0.
- 이스케이프 프로토타입: `a&b<c>d"e'f &amp;` → `a&amp;b&lt;c&gt;d&quot;e&#39;f &amp;amp;`, `\u0000 \u0001 \u000B \uFFFE` 와 짝 없는 `\ud83d` 제거·탭/개행/`😀` 유지. `/\p{Cs}/u` 는 짝 없는 서로게이트만 매치(`'\ud83d'` true, `'😀'` false).
- **브라우저 렌더(Edge headless, 시계방향 CSS 회전 + 12시 고정 삼각 포인터)**: n = 4 `['김밥','비빔밥','짜장면','우동']`, `k = 0, 1, 2` 일 때 `rotate(totalDegrees)` 후 포인터 바로 아래에 각각 김밥·비빔밥·짜장면 칸이 정확히 위치했다(`totalDegrees` 2115, 2025, 1935). `k = 3` 은 스크린샷 창 밖이라 **눈으로 확인하지 못했다**(계산으로만 확인).
- 누적 스핀 공식: `current = 2025`, `total = 1935` → `target = 4095`, `4095 % 360 = 135 = 1935 % 360` 확인.

확인하지 못한 것: (1) SVG 의 `sweep-flag = 1` 이 시계방향이라는 것은 위 Edge 렌더에서 칸 모양이 올바른 것으로 간접 확인했으나 Chrome·Firefox·Safari 별 렌더는 보지 않았다. (2) 방사형 라벨의 가독성(24칸 이상에서의 겹침)은 계산하지 않았다 — 게이트 아님. (3) `Intl.Segmenter` 기반 자소 단위 절단은 채택하지 않았으므로 ZWJ 이모지 시퀀스가 중간에서 잘리는 동작은 확인하지 않았다(알려진 한계로 기록). (4) 테스트 코드 자체는 작성하지 않았으므로 위 34개 테스트가 실제로 각 변이를 잡는지는 Build·Verify 에서 확인해야 한다.
