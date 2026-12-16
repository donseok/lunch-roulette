# TSK-01-03 설계 — 더치페이 N빵 및 최소 송금 정산 계산기

- 작업: `TSK-01-03` (WP-01 병렬 4모듈 중 3번) · 브랜치 `agent/1ad5a568-split-bill`
- 게이트 기준선: `npm test` → **tests 81 / failures 0**. 게이트 = 신규 실패 0 + 테스트 총수 미감소(81 이상).
- 에이전트 프롬프트(`agent_prompt`): 없음. 제약은 spec 과 `CLAUDE.md` 뿐이다.
- 이 문서는 Build·Verify 와 TSK-02-01 작업자에게 컨텍스트의 전부다. 아래 수치(타이밍·반례·퍼즈 결과)는 Design 중 Node 24.19 에서 임시 프로토타입으로 실측한 값이며, 프로토타입은 저장소에 없다.

---

## 접근 방식

`src/split-bill.mjs` 는 `src/menu-engine.mjs` 와 같은 관례의 **순수 함수 모듈**이다: `import` 없음, 부작용 없음, 세미콜론 없음, 오류 메시지는 한국어, named export 는 `splitBill`, `settleTransfers` 두 개뿐(상수·헬퍼는 모듈 내부).

**splitBill** — 금액을 `unit` 단위의 정수 개수(`U = 총액 안에 든 unit 의 수`)로 바꿔 **최대잔여법(largest remainder)** 으로 나눈다: 각자 `U * (weight/Σweight)` 의 내림값을 먼저 주고, 남은 단위를 소수부가 큰 순서대로 한 개씩 더 준다. 이 방식을 고른 이유는 (1) 모든 몫이 0 이상이고 합이 `U` 와 정확히 같다는 것이 구성상 보장되며(단순 반올림 후 한 사람에게 차액을 몰아주면 150원/3명/unit 100 에서 `[-50, 100, 100]` 이 나온다 — 실측), (2) 단순 반올림의 합이 우연히 맞는 입력에서는 단순 반올림과 **같은 답**을 내고(20만 건 퍼즈에서 불일치 0), (3) 모든 몫이 이상값과 unit 이내로 가깝기 때문이다. `unit` 미만의 끝수(총액이 unit 의 배수가 아닐 때의 나머지)는 가중치가 가장 큰 한 사람이 흡수한다.

**settleTransfers** — 잔액(`balance`)이 0 이 아닌 사람들을 **합이 0 인 그룹의 최대 개수로 분할**(비트마스크 DP)한 뒤 각 그룹 안에서 최대 채권자·최대 채무자 그리디로 송금을 만든다. 그룹 크기가 `s` 이면 정확히 `s-1` 번 송금이므로 전체 송금 수는 `m - (그룹 수)` 이고 이것이 하한과 같다 → **진짜 최소**. 요구사항의 "그리디 매칭"만으로는 최소가 아니다(아래 반례). 0 이 아닌 사람이 20명을 넘으면 DP 비용 때문에 그룹 분할 없이 전체를 그리디로 처리한다(최대 `m-1` 번).

---

## 변경 파일 목록

| 구분 | 경로 | 비고 |
|---|---|---|
| 생성 | `src/split-bill.mjs` | 구현 (Build) |
| 생성 | `tests/split-bill.test.mjs` | 테스트 (Build 에서 **먼저** 작성, `tests/*.test.mjs` 글롭에 걸리도록 `tests/` 바로 아래) |
| 생성 | `docs/tasks/TSK-01-03/design.md` | 이 문서 |
| 생성(후속 Phase) | `docs/tasks/TSK-01-03/` 아래 verify·완료 기록 | 이 디렉터리 안에서만 |
| 수정 금지 | `docs/tasks/TSK-01-03/spec.md`, `state.json`, `package.json`, `.claude/`, 다른 작업 파일, `tests/baseline.test.mjs`, `.env` | 변경 범위 규칙(`CLAUDE.md`) |

기존 파일 수정 없음. 외부 npm 패키지 없음.

---

## 공개 계약

| export | 시그니처 | 반환 |
|---|---|---|
| `splitBill` | `splitBill(participants, totalAmount, options = {})` | `{ name, share, paid, balance }[]` — 입력과 같은 길이·순서, 새 객체, 키 순서 `name, share, paid, balance` |
| `settleTransfers` | `settleTransfers(shares)` | `{ from, to, amount }[]` — `from`=채무자 이름(balance<0), `to`=채권자 이름(balance>0), `amount`>0 |

입력 `participants[i] = { name, weight = 1, paid = 0 }`, `options = { unit = 100 }`. `shares` 는 `splitBill` 결과(또는 `name`·`balance` 만 가진 객체)다. `balance = paid - share`. `settleTransfers` 는 `name`·`balance` 만 읽는다.

### 오류 표 (TypeError / RangeError 구분 원칙)

- **TypeError** = 타입이 틀림: `typeof !== 'number'`, `NaN`, `null`(기본값이 없는 자리), 배열·객체가 아닌 값, 문자열 아님. **숫자 문자열(`'100'`)은 변환하지 않고 TypeError.**
- **RangeError** = 타입은 맞지만 값이 범위 밖: `±Infinity`, 음수·0 이하, 빈 값, 중복, 정밀도 한계 초과, 합계 불일치.
- 검사 순서는 아래 표 위에서 아래(원소는 배열 순서대로, 원소 안에서는 name → weight → paid). 첫 위반이 던져진다. 테스트는 한 번에 한 가지 위반만 만든다.

**splitBill**

| # | 입력 | 오류 |
|---|---|---|
| 1 | `participants` 가 배열이 아님(`null`, `undefined`, 객체, 문자열) | TypeError |
| 2 | `participants` 가 빈 배열 | RangeError |
| 3 | `totalAmount` 가 number 아님(`'1000'`, `null`, `undefined`, `true`) 또는 `NaN` | TypeError |
| 4 | `totalAmount` 가 `±Infinity`, 음수, `> Number.MAX_SAFE_INTEGER` (`0`·`-0`·`MAX_SAFE_INTEGER` 는 허용) | RangeError |
| 5 | `options` 가 `undefined`/`null` | 허용(`{}` 취급, menu-engine 과 동일) |
| 6 | `options` 가 객체 아님 또는 배열 | TypeError |
| 7 | `options.unit` 이 `undefined`/`null` | 허용(기본 100) |
| 8 | `options.unit` 이 number 아님(`'100'`) 또는 `NaN` | TypeError |
| 9 | `options.unit` 이 `<= 0` 또는 `Infinity`, 또는 `totalAmount / unit > Number.MAX_SAFE_INTEGER`(unit 이 너무 작음) | RangeError |
| 10 | 원소가 객체 아님(`null`, 배열, 원시값, 배열의 빈 칸) | TypeError |
| 11 | `name` 이 문자열 아님(없음 포함) | TypeError |
| 12 | `name.trim() === ''` | RangeError |
| 13 | `weight` 가 `undefined` 면 1. 그 외 number 아님·`null`·`NaN` | TypeError |
| 14 | `weight <= 0` 또는 `Infinity` (`0` 은 거부, 경계) | RangeError |
| 15 | `paid` 가 `undefined` 면 0. 그 외 number 아님·`null`·`NaN` | TypeError |
| 16 | `paid < 0`, `Infinity`, `> MAX_SAFE_INTEGER` (`0`·`-0` 허용) | RangeError |
| 17 | `name.trim()` 이 같은 원소가 둘 이상(대소문자는 구분: `'A'` 와 `'a'` 는 다른 이름) | RangeError |
| 18 | `Σweight` 가 유한하지 않음(가중치 합 오버플로) | RangeError |

`paid` 합계가 `totalAmount` 와 달라도 **오류가 아니다**(spec 에 오류 규정이 없고 `paid` 기본값이 0 이다).

**settleTransfers**

| # | 입력 | 오류 |
|---|---|---|
| 1 | `shares` 가 배열 아님 | TypeError |
| 2 | 빈 배열 | 허용 → `[]` |
| 3 | 원소가 객체 아님 | TypeError |
| 4 | `name` 문자열 아님 / 빈·공백 문자열 | TypeError / RangeError |
| 5 | `balance` 가 number 아님(없음·`'5'` 포함)·`NaN` | TypeError |
| 6 | `balance` 가 `±Infinity` 또는 `abs > MAX_SAFE_INTEGER` | RangeError |
| 7 | `name.trim()` 중복 | RangeError |
| 8 | `(n+1) * Σ\|balance\| > 2**51` (정밀도 한계, n=원소 수) | RangeError |
| 9 | `abs(Σbalance) > tol` (합이 0 이 아님 — 아무도 결제하지 않았거나 초과 결제) | RangeError |

`share`, `paid` 는 읽지도 검증하지도 않는다(garbage 가 들어 있어도 무시).

---

## 결정 사항 (한 줄 사유)

| # | 결정 | 사유 |
|---|---|---|
| D1 | 최대잔여법으로 unit 개수 `U` 를 나눈다. 소수부 정렬: **소수부 큰 순 → 같으면 입력 앞 순번** | 음수·합 불일치가 구성상 불가능, 결정적. 단순 반올림이 합을 맞추면 같은 답 |
| D2 | 소수부는 `Math.round((q - floor(q)) * 1e9)` 정수로 **양자화**해 비교 | `[1, 0.2]`·3300원 처럼 이상적으로 동률인 소수부가 부동소수 잡음(0.5 vs 0.5000000000000009)으로 갈리는 것을 막음(실측) |
| D3 | 남는 단위 수 `extra` 가 n 이상이 될 수 있다 → 정렬 순서를 **순환**하며 한 개씩 배분 | 가중치가 소수일 때 모든 `q` 가 정수 바로 아래로 계산되어 `extra == n` 이 나온다(`[1.5,0.7,0.7]`·2900원, 58만/200만 건) |
| D4 | `extra < 0` 회수 분기(정렬 순서의 **뒤에서부터** 순환하며 `k>0` 인 사람에게서 1 회수) 를 둔다 | `U` 가 2^52 안팎이면 곱셈 오차로 내림값 합이 `U` 를 넘는다(이탈 기록 1). 작은 금액에서는 도달하지 않는다 |
| D5 | `unit` 미만 끝수 `rest = max(0, total - U*unit)` 는 **가중치 최대인 사람(동률이면 앞 순번) 한 명**이 흡수 | 합을 정확히 맞추려면 누군가는 unit 의 배수가 아닌 몫을 가져야 함. 가장 큰 사람의 상대 오차가 가장 작음 |
| D6 | `U` 계산: **unit 이 정수이면(총액은 소수여도 된다) `(total - total % unit) / unit`** — `%` 는 부동소수에서도 정확한 연산이다. unit 이 비정수일 때만 `x = total/unit`, `Math.abs(x - round(x)) < 1e-9` 이면 `round(x)`, 아니면 `floor(x)` | `0.3 / 0.1 = 2.9999999999999996` 같은 잡음 때문에 `[0.1,0.1,0.1]` 이 `[0.2,0.1,0]` 이 되는 것을 막음. 정수 unit 분기는 스냅을 쓰지 않으므로 `300 - 2**-44` 같은 총액을 300 으로 올려 합이 어긋나는 일이 없다 |
| D7 | **합계 정확성 보장 범위**: **정수 `unit`(기본값 100 포함)이면 `totalAmount` 가 소수여도** `shares.reduce((s,x)=>s+x.share, 0) === totalAmount` 가 **정확히 성립**한다. 비정수 `unit`(0.1, 0.01 등)은 부동소수 잡음 수준의 오차만 보장(테스트 값에서 `<= 1e-9`) | 정수 unit 이면 모든 몫과 왼쪽부터의 부분합이 총액의 ulp 의 배수이고 총액 이하라 전부 정확히 표현된다(오케스트레이터가 소수 총액 100만 건에서 불일치 0 확인. 총액도 정수여야 한다는 초안 조건에서는 112,676 건 불일치). 비정수 unit 은 10진 분수가 이진수로 표현되지 않아 보장할 수 없다(`0.1+0.1+0.1 !== 0.3`). 마지막 몫을 ulp 단위로 밀어 맞추는 방법도 시험했으나 40만 건 중 6천 건이 실패해 채택하지 않음 |
| D8 | `totalAmount > MAX_SAFE_INTEGER`, `total/unit > MAX_SAFE_INTEGER` 는 RangeError | 2^53 이상은 정수 덧셈이 정확하지 않아 D7 보장을 못 지킴. 한도 이내 큰 값(`MAX_SAFE_INTEGER`, 3인)은 퍼즈 10만 건에서 합 정확 |
| D9 | 몫 계산은 `q = U * (weight / Σweight)` (비율 먼저) | 큰 가중치에서 `U*weight` 오버플로 방지. 외톨이는 비율이 정확히 1 |
| D10 | `settleTransfers`: 잔액을 **최대 zero-sum 그룹**으로 분할(DP) 후 그룹별 그리디 | 아래 반례처럼 전체 그리디는 최소가 아님. 그룹 크기 `s` 에서 정확히 `s-1` 번이 하한이자 달성값 |
| D11 | DP 상한 **0 이 아닌 사람 20명**. 초과 시 단일 그룹 그리디(최대 `m-1`) | 실측(Node 24, 최악 입력): m=18 15ms · 20 53~80ms · 21 127ms · 22 268ms · 24 1158ms. 20 이하는 브라우저에서도 체감 지연 없음 |
| D12 | `settleTransfers` 에 합이 0 이 아닌 잔액 → **RangeError** | 송금 합계 = 총 채무액 이 불가능한 입력이므로 부분 결과를 돌려주면 거짓 정산이 됨 |
| D13 | 잡음 허용치 `tol = (n+1) * Number.EPSILON * Σ\|balance\|`. 합 검사·그룹 합 0 판정·"0 잔액" 판정(`abs(b) <= tol`)·그리디 잔여 판정에 동일하게 쓴다 | 정수 잔액이면 `(n+1)*Σ ≤ 2**51` 한도 안에서 `tol < 1` 이라 정수 불일치(≥1)를 놓치지 않음. 소수 잔액은 `[0.1, 0.2, -0.3]`(합 5.5e-17)을 통과시킴 |
| D14 | 중복 이름은 두 함수 모두 RangeError(`trim()` 기준, 대소문자 구분) | `from`/`to` 가 이름이라 중복이면 누가 누구인지 모호하고, 같은 이름끼리 송금(자기 송금)이 생길 수 있음. 조용히 합치면 사람이 사라진 것처럼 보임. `'민수'`/`'민수 '` 는 눈으로 구분 불가이므로 같은 이름 취급 |
| D15 | `null` 은 `weight`·`paid` 의 기본값 트리거가 아니다(TypeError). `undefined` 만 기본값 | spec 의 `weight = 1`·`paid = 0` 은 구조분해 기본값 의미. 빈 입력칸 변환은 호출자(UI) 책임 |
| D16 | 출력 `paid` 는 `paid + 0` 으로 `-0` 을 `+0` 으로 정규화 | `assert.deepStrictEqual` 은 `-0` 과 `0` 을 다르게 본다. `total=-0` 도 `Math.max(0, …)` 로 `+0` |

### 그리디 반례 (실측·기록)

잔액 `[-5, -4, 2, 3, 4]`(p0..p4, 합 0):
- **최대 채권자↔최대 채무자 그리디** : `4↔5`(채무 1 남음) → `3↔4`(1 남음) → `2↔1`(채권 1 남음) → `1↔1` = **4 번**.
- **최소** : `{4, -4}` 와 `{2, 3, -5}` 두 그룹 → 1 + 2 = **3 번**. 기대 출력(그룹이 유일): `[{from:'p0',to:'p3',amount:3}, {from:'p0',to:'p2',amount:2}, {from:'p1',to:'p4',amount:4}]`.
- 4명 이하 반례는 없다(전수 확인). 5명이 최소 반례.
- DP 는 20만 건 랜덤에서 독립 브루트포스 최소와 전부 일치했다. 그룹 분할 외 가정(예: 서로 반대 부호만 먼저 소거)은 쓰지 않는다.

---

## 알고리즘 명세

### splitBill

```
검증(오류 표 순서) → 정규화(weight 기본 1, paid 기본 0 + 0, unit 기본 100)
ws[i] = weight, W = ws 를 왼쪽부터 더한 합 (유한하지 않으면 RangeError)
U = D6
q[i] = U * (ws[i] / W);  f[i] = floor(q[i]);  rq[i] = round((q[i] - f[i]) * 1e9)
order = 인덱스를 (rq 내림차순, 인덱스 오름차순) 으로 정렬
extra = U - Σf;  k = f 복사
extra > 0: j = 0,1,2… 순환(j % n) 하며 k[order[j % n]] += 1, extra -= 1  (extra 가 0 이 될 때까지)
extra < 0: j = n-1, n-2… 역방향 순환하며 k[order[j]] > 0 이면 k -= 1, extra += 1
rest = max(0, totalAmount - U * unit)
a = ws 에서 처음으로 최대인 인덱스 (스캔하며 엄격히 `>` 일 때만 갱신)
share[i] = k[i] * unit + (i === a ? rest : 0)
paid[i]  = (입력 paid 또는 0) + 0
balance[i] = paid[i] - share[i]
```

검증된 예: `[1,1,1]`·1000 → `[400,300,300]` · `[1,1,1]`·1050 → `[450,300,300]` · `[1,1,1]`·150 → `[150,0,0]` · `[1,1,1,1]`·600 → `[200,200,100,100]` · `[1,2]`·150 → `[0,150]` · `[1.5,0.7,0.7]`·2900 → `[1500,700,700]` · `[1,0.2]`·3300 → `[2800,500]` · `[1,1,1]`·0.3·unit 0.1 → `[0.1,0.1,0.1]` · `[1,1,1]`·100.07·unit 0.01 → `[33.36,33.36,33.35]` · `[16,14,70]`·1000 → `[200,100,700]` · `[1,1,1]`·`MAX_SAFE_INTEGER`·unit 1 → `[3002399751580331, 3002399751580330, 3002399751580330]`.

### settleTransfers

```
검증(오류 표 순서) → S = Σ|balance|, tol = (n+1) * EPSILON * S
(n+1)*S > 2**51 → RangeError;  abs(Σbalance) > tol → RangeError
active = |balance| > tol 인 원소를 입력 순서대로 (길이 m);  m === 0 이면 []
m <= 20: 그룹 분할 (DP)
  sums[mask] = sums[mask & (mask-1)] + b[ctz(mask)]       (ctz = 31 - Math.clz32(mask & -mask))
  dp[0] = 0;  dp[mask] = max_{i∈mask} dp[mask ^ (1<<i)] + (abs(sums[mask]) <= tol ? 1 : 0)
  choice[mask] = 최댓값을 주는 가장 작은 i (엄격히 `>` 로만 갱신)
  복원: mask = 전체, group = [];  while mask != 0: i = choice[mask]; group.push(i); mask ^= 1<<i;
        if abs(sums[mask]) <= tol (mask == 0 포함): group 확정, 새 group 시작
  각 group 을 인덱스 오름차순 정렬, group 들을 첫 인덱스 오름차순 정렬
m >  20: 그룹 하나 = active 전체
각 그룹에서 그리디:
  채권자 = balance > 0, 채무자 = balance < 0 (잔여 = abs)
  반복: 잔여 > tol 인 채권자 중 최대(동률은 앞 순번), 잔여 > tol 인 채무자 중 최대(동률은 앞 순번) 를 고른다. 한쪽이라도 없으면 그룹 종료
        amount = min(채권 잔여, 채무 잔여);  { from: 채무자.name, to: 채권자.name, amount } 추가;  양쪽 잔여에서 amount 차감
송금 목록 = 그룹 순서대로 이어 붙인 것 (그룹 내부는 생성 순서)
```

- 메모리: `Float64Array(2^m)` + `Uint8Array(2^m)` 둘(m=20 이면 약 10MB). `dp` 는 `Uint8`(최대 20).
- 정수 잔액이면 그룹 크기 `s` 에서 정확히 `s-1` 번이다(그리디 한 단계가 두 사람을 동시에 0 으로 만들면 그룹이 더 쪼개져 최대성에 모순; 마지막 단계만 예외).
- 소수 잔액은 `amount` 에 잡음이 남을 수 있고(`0.09999999999999998`), 잔여 찌꺼기(≤ tol)는 버려 **찌꺼기 송금이 생기지 않는다**.

---

## 테스트 전략

`tests/split-bill.test.mjs` 에 `node:test` + `node:assert/strict`. 외부 의존 없음. menu-engine 테스트 관례를 따른다: 번호 붙은 이름(`'A1 …'`), `deepFreeze` 로 얼린 픽스처, 모듈 표면 검사.

- **헬퍼**: `deepFreeze`; `mulberry32(seed)` 시드 난수(실제 `Math.random` 금지 — 결정적 퍼즈); `P(...)`(참가자 빌더); `sumShare = (rows) => rows.reduce((s, x) => s + x.share, 0)`; **독립 브루트포스 최소 송금 수** `bruteMin(balances)`(첫 비-0 사람을 반대 부호의 사람 하나와 상쇄하는 DFS, `min 1 + dfs(...)`; 구현의 DP 와 코드를 공유하지 않는다); `applyTransfers(balances, transfers)` 로 송금 후 잔액이 전부 0 인지 확인.
- **unit 이 정수이면 `assert.equal`/`deepStrictEqual` 로 정확 비교**(총액이 소수여도), 비정수 unit 만 `Math.abs(diff) <= 1e-9`.
- 오류 테스트는 클래스를 정확히 구분한다(`assert.throws(fn, TypeError)` 와 `RangeError` 는 서로 상속이 아니므로 구분됨). 메시지 문구는 단정하지 않는다.
- 변이 검증: 불변 규칙마다 일부러 틀린 구현을 넣어 빨강을 확인한다(Build 에서 필수).

### 테스트 목록

모듈 표면
- **E1** export 는 `settleTransfers`, `splitBill` 두 개뿐, default 없음, 둘 다 함수.

splitBill — 배분·끝수
- **A1** 균등: `[1,1,1]`·1000 → shares `[400,300,300]`, 합 1000.
- **A2** 차등: `[1,2,3]`·6000 → `[1000,2000,3000]`; `[1,2]`·1000 → `[300,700]`(소수부 큰 쪽이 올림).
- **A3** 단순 반올림 합이 맞는 입력은 같은 답: `[16,14,70]`·1000 → `[200,100,700]`(단순 반올림도 2+1+7=10).
- **A4** 음수 방지: `[1,1,1]`·150 → `[150,0,0]`, `[1,1,1]`·100 → `[100,0,0]`; 모든 share `>= 0`.
- **A5** unit 미만 끝수 흡수: `[1,1,1]`·1050 → `[450,300,300]`; `[1,1,1]`·50(총액 < unit) → `[50,0,0]`; `[1,2]`·150 → `[0,150]`(가중치 최대 흡수); 가중치 최대가 동률이면 앞 순번.
- **A6** 소수부 동률은 앞 순번: `[1,1,1,1]`·600 → `[200,200,100,100]`.
- **A7** 총액 0 → share 전부 `0`(`Object.is(x,0)`), paid 는 그대로.
- **A8** unit 옵션: unit 1 `[1,1,1]`·1000 → `[334,333,333]`; unit 500 `[1,1,1]`·2000 → `[1000,500,500]`; 기본값 100 == 명시 100; `options` 가 `undefined`/`null`/`{}`/`{unit: undefined}`/`{unit: null}` 이면 동일 결과.
- **A9** 부동소수 잡음 배분: `[1.5,0.7,0.7]`·2900 → `[1500,700,700]`(extra==n 순환); `[1,0.2]`·3300 → `[2800,500]`(소수부 양자화); `[0.1,0.2,0.7]`·1000 처럼 소수 가중치 합 정확.
- **A10** 정수 unit·소수 총액은 합이 `===` 로 정확: `[1,1,1]`·10000.1·unit 100 → `[3400 + (10000.1 - 10000), 3300, 3300]`(흡수자 = 첫 사람), `[1,1,1]`·`300 - 2**-44`(스냅으로 올리면 300 이 되어 어긋남), `[1,1,1]`·0.1·unit 100 → `[0.1,0,0]`. 비정수 unit: `[1,1,1]`·0.3·unit 0.1 → `[0.1,0.1,0.1]`; `[1,1,1]`·100.07·unit 0.01 → `[33.36,33.36,33.35]`; 이 둘의 합만 `<= 1e-9` 오차로 비교(`0.1+0.1+0.1 !== 0.3` 임을 주석으로 명시).
- **A11** 큰 값: `[1,1,1]`·`MAX_SAFE_INTEGER`·unit 1 → 위 값, 합 정확 일치; 총액 `MAX_SAFE_INTEGER` 허용.
- **A13** 시드 퍼즈(소수 총액 × 정수 unit `{1,10,100,500,1000}`, ≥ 5000 건, 총액은 소수 1~2자리와 임의 소수 혼합): 합이 `===` 로 정확, share ≥ 0.
- **A12** 시드 퍼즈(정수, ≥ 5000 건: n 1~8, 가중치 `{0.1,0.5,1,2,3,0.7}`, unit `{1,10,100,500,1000}`, 총액 0~2e5): 합 정확, share ≥ 0·정수, 흡수자 제외 전원 unit 의 배수, `\|share - 이상값\| <= unit + (total % unit)`.

splitBill — 형태·부수효과
- **B1** `balance = paid - share`; paid 기본 0; `Σpaid ≠ total`(작음/큼) 도 오류 없이 계산.
- **B2** 출력 형태: 길이·순서 = 입력, `name` 원문 그대로(앞뒤 공백 보존), 키 순서 `name, share, paid, balance`, 입력과 다른 새 객체.
- **B3** 얼린 입력 불변, 같은 입력 두 번 호출 결과 `deepStrictEqual`.
- **B4** `-0` 비누출: `paid: -0`, `totalAmount: -0`, balance 가 `0` 이 되는 경우 모두 `Object.is(x, 0)`.
- **B5** `weight` 생략 == `weight: 1`.

splitBill — 오류 (오류 표 행 번호와 대응)
- **V1** participants: 배열 아님(`null`,`undefined`,`{}`,`'abc'`) → TypeError; `[]` → RangeError.
- **V2** totalAmount: `'1000'`,`null`,`undefined`,`NaN`,`true` → TypeError; `-1`,`Infinity`,`-Infinity`,`MAX_SAFE_INTEGER + 1` → RangeError; `0`,`-0`,`MAX_SAFE_INTEGER` 통과.
- **V3** options: `1`,`'x'`,`[]` → TypeError; unit `'100'`,`NaN`,`true` → TypeError; unit `0`,`-1`,`Infinity`,`Number.MIN_VALUE`(total/unit 한계 초과) → RangeError; unit `0.01` 통과.
- **V4** 원소·name: 원소 `null`,`1`,`[]`,배열의 빈 칸 → TypeError; name 없음/숫자/`null` → TypeError; `''`,`'   '` → RangeError.
- **V5** weight: `'1'`,`null`,`NaN` → TypeError; `0`,`-1`,`Infinity` → RangeError; `Number.MIN_VALUE` 통과; `[1e308, 1e308]`(합 Infinity) → RangeError.
- **V6** paid: `'0'`,`null`,`NaN` → TypeError; `-1`,`Infinity`,`MAX_SAFE_INTEGER + 1` → RangeError; `0`,`-0` 통과.
- **V7** 중복 이름: `['민수','민수']`, `['민수','민수 ']` → RangeError; `['A','a']` 통과.

settleTransfers — 정산
- **T1** 2인: `[{name:'a',balance:+500},{name:'b',balance:-500}]` → `[{from:'b',to:'a',amount:500}]`.
- **T2** 한 사람 전액 결제(3인, `[+2000,-1000,-1000]`) → 송금 2 건, 합 2000.
- **T3** 그리디 반례 `[-5,-4,2,3,4]` → 위 기대 출력과 **정확히 일치**(길이 3).
- **T4** 전수 열거: 길이 2~6, 값 `-3..3`, 합 0 인 모든 잔액 벡터에서 `transfers.length === bruteMin` 이고 송금 후 잔액 전부 0.
- **T5** 시드 랜덤(≥ 3000 건, 길이 2~9, 값 `-6..6`, 합 0 으로 보정, 0 잔액 포함): `length === bruteMin`, 송금 후 잔액 전부 0, 모든 `amount > 0`·정수·`from !== to`, `from` 은 balance<0, `to` 는 balance>0, 합 = 총 채무.
- **T6** 상한 경계: 반례 4 벌(0 이 아닌 20명) → 길이 **12**(DP 경로, 최소); 21명(반례 3 벌 + `[-1,-1,2,-1,-1,2]`) → 길이 **16**(폴백 그리디, 최소 13 보다 큼) 이고 송금 후 잔액 0, `<= m-1`; 25명(반례 5 벌)도 `<= m-1` 이고 잔액 0.
- **T7** 0 잔액 제외: 0 인 사람은 `from`/`to` 에 안 나옴; `[]` → `[]`; 전원 0 → `[]`.
- **T8** 합 ≠ 0: 모두 paid 0 인 `splitBill` 결과 → RangeError; 초과 결제 → RangeError; 정수 1 차이(`[+1,-1,-1]` 등) → RangeError; 큰 합계(`[+1e12, -1e12 + 1]`)에서도 RangeError.
- **T9** 소수 잔액: `[0.1, 0.2, -0.3]`(합 5.5e-17) 통과, 송금 2 건, 송금 후 잔액 `abs <= 1e-12`, 찌꺼기(≤ tol) 송금 없음, 모든 amount > 0.
- **T10** 순서·타이브레이크: 잔액 동률이면 앞 순번이 먼저 매칭; 그룹은 최소 인덱스 오름차순으로 출력; 같은 입력 두 번 호출 결과 동일.
- **T11** 얼린 입력 불변; 출력 객체는 새 객체; `share`/`paid` 가 없거나 `'x'` 같은 쓰레기여도 동작; 이름 원문 유지.
- **T12** `-0` 비누출: `balance: -0` 입력은 0 잔액 취급, 모든 `amount` 에 `-0` 없음.

settleTransfers — 오류
- **T13** 오류 표: shares 배열 아님 → TypeError; 원소 `null`/`1` → TypeError; name 없음·숫자 → TypeError, `''`/`'  '` → RangeError; balance 없음·`'5'`·`NaN` → TypeError; `Infinity`·`MAX_SAFE_INTEGER + 1` → RangeError.
- **T14** 중복 이름(`trim` 기준) → RangeError; `'A'`/`'a'` 통과.
- **T15** 정밀도 한계: `(n+1)*Σ|b|` 가 `2**51` 을 넘는 입력 → RangeError, 한도 직전 입력은 통과.

통합
- **X1** `splitBill` → `settleTransfers` 고정 시나리오: 4인(가중치 `[1,1,2,2]`), 총액 12000, 한 명이 전액 결제 → shares·balances·송금 목록을 모두 고정값으로 단정.
- **X2** 시드 퍼즈(≥ 2000 건): 임의 결제 분배(합 = 총액) 로 `splitBill` → `settleTransfers`; 송금 후 잔액 0, `Σamount === 총 채무`, `transfers.length <= 0 이 아닌 사람 수 - 1`.

Build 는 위 목록을 먼저 작성해 **실패를 확인**한 뒤 구현한다. 테스트 총수 목표: 기준선 81 + 위 약 38 개 → 119 개 안팎(최소 요건은 81 이상 + 실패 0).

---

## 수용 기준 매핑

| spec 수용 기준 | 검증 테스트 |
|---|---|
| 균등·차등 가중치 정산 합계 오차 0원 | A1, A2, A5, A8, A10, A11, A12, A13, B1, X2 (정수 unit 은 `===` 로 합 정확, 비정수 unit 만 `<= 1e-9`) |
| 잔액 보정 검증 | A3(단순 반올림과 일치), A4(음수 없음), A5(unit 미만 끝수), A6(동률 규칙), A9(잡음), A10(비정수), B1(balance = paid - share) |
| 다자 결제 최소 송금 목록 정확 계산 | T1~T7, T9, T10, X1, X2 (T3 반례·T4/T5 브루트포스 최소 비교·T6 상한 경계) |
| 잘못된 입력 예외 검증 | V1~V7, T8, T13~T15 |
| `npm test` 전체 통과 | E1 포함 신규 전부 + 기존 81 건, 실패 0, 총수 ≥ 81 |

---

## 불변 규칙 — 이 작업에서 바꾸면 안 되는 것

각 항목은 변이(일부러 틀린 구현)로 바로 옮길 수 있게 썼다. 괄호는 잡아야 할 테스트.

**splitBill**
1. **합**: `unit` 이 정수이면 `totalAmount` 가 소수여도 `Σshare === totalAmount`. 변이: `rest` 를 더하지 않음 / `extra` 배분 생략 / `extra` 를 1 적게 배분 / 정수 분기 조건에 `Number.isInteger(totalAmount)` 를 추가(소수 총액이 스냅 분기로 감). (A1,A5,A10,A12,A13)
2. **음수 금지**: 모든 `share >= 0`. 변이: 단순 `Math.round` 후 한 사람에게 차액 몰기. (A4,A12)
3. **`U` 계산**: 정수 unit 분기 `(total - total % unit) / unit`(내림). 변이: `Math.ceil`/`Math.round`/`%` 제거. (A5,A8)
4. **비정수 unit 스냅**: `abs(x - round(x)) < 1e-9` 이면 `round(x)`, 아니면 `floor(x)`. 변이: `floor` 만 / 임계 제거 / `<=`→`>`. (A10)
5. **배분 순서**: 소수부 내림차순 → 인덱스 오름차순. 변이: 인덱스 내림차순, 소수부 오름차순, 가중치 비교 추가. (A2,A6)
6. **소수부 양자화** `round(… * 1e9)`. 변이: 양자화 제거. (A9 의 `[1,0.2]`)
7. **순환 배분**: `extra >= n` 이면 정렬 순서를 순환. 변이: 순환 제거(`order[j]` 만, 최대 n-1 개) 또는 `extra` 를 `n-1` 로 상한. (A15 가 순환 제거를, A9·A12·A13·A15 가 상한을 잡는다 — 이탈 기록 2)
8. **`extra < 0` 회수 분기**: 정렬 순서의 뒤에서부터 `k>0` 인 사람에게서 회수. 큰 금액(U ≈ 2^52 이상)에서 도달한다(이탈 기록 1). 변이: 분기 제거, 앞에서부터 회수, `k>0` 검사 제거. (A14,A16)
9. **끝수 흡수**: `rest = max(0, total - U*unit)` 를 **가중치 최대(동률 첫 번째) 한 사람에게만**. 변이: 인덱스 0 에게, 마지막 최대(`>=`), 전원에게, `max(0, …)` 제거. (A5,A10)
10. **가중치 반영**: `q = U * (w / W)`. 변이: 가중치 무시(균등), `W` 오계산. (A2)
11. **balance 부호·정규화**: `balance = paid - share`, `paid` 기본 0, 출력 paid = `paid + 0`. 변이: `share - paid`, 기본값 1, `+ 0` 제거. (B1,B4)
12. **옵션 기본값**: `unit` 기본 100(`undefined`/`null`), `options` null 허용. 변이: 기본 10, `null` 에서 TypeError. (A8)
13. **오류 분류·경계**: 오류 표대로. 경계: weight `0` 거부, paid `0` 허용, total `0`·`MAX_SAFE_INTEGER` 허용·`+1` 거부, unit `0` 거부, 빈/공백 name 거부, 중복(`trim` 기준)·`'A'`/`'a'` 허용, 숫자 문자열 거부. 변이: 클래스 교체, `<=`↔`<`, 한계 상수 제거, `trim` 제거. (V1~V7)
14. **입력 불변·순서·새 객체·`-0` 비누출**. 변이: 입력 객체를 수정/그대로 반환, 정렬해서 반환. (B2,B3,B4)

**settleTransfers**
15. **최소 송금 수**: 0 이 아닌 사람 `m ≤ 20` 이면 `길이 = m - (최대 zero-sum 그룹 수)`. 변이: 전체 그리디로 대체, DP 의 `+1` 조건 제거, 그룹 경계에서 `mask == 0` 처리 누락, 상한 20 → 19/21. (T3,T4,T5,T6)
16. **그리디 규칙**: 그룹 안에서 잔여 최대 채권자 × 잔여 최대 채무자(동률 앞 순번), `amount = min(둘)`. 변이: 최소끼리/첫 번째끼리 매칭, `amount = max`. (T3 정확 출력,T10)
17. **방향·양수·자기 송금 없음**: `from` = balance<0, `to` = balance>0, `amount > 0`, `from !== to`, 0 잔액 제외, 송금 합계 = 총 채무. 변이: from/to 교체, 0 송금 허용. (T1,T5,T7)
18. **합 0 검사**: `abs(Σbalance) > tol` 이면 RangeError, `tol = (n+1)*EPSILON*Σ|b|`. 정수 1 차이는 거부, 소수 잡음(5.5e-17)은 통과, 한도 `(n+1)*Σ|b| > 2**51` 거부. 변이: 검사 제거, `tol` 을 상수 `1e-9`/`0` 으로, 한도 제거. (T8,T9,T15)
19. **폴백 상한**: `m > 20` 이면 단일 그룹 그리디, 길이 `<= m-1`. 변이: 폴백에서도 DP 시도, 폴백 제거(예외). (T6)
20. **출력 순서**: 그룹은 첫 인덱스 오름차순, 그룹 내 생성 순서. `share`/`paid` 는 읽지 않음. 변이: 그룹 순서 뒤집기, `share` 검증 추가. (T10,T11)

---

## TSK-02-01 연동 메모

```js
import { splitBill, settleTransfers } from './split-bill.mjs'
```

- 호출 전 변환(모듈은 문자열을 변환하지 않는다): 폼 값은 `Number(...)` 로 바꾼 숫자를 넘긴다. 빈 가중치 칸은 **키를 생략**(`undefined`)하고 `null`·`''` 를 넘기지 않는다. 이름은 `trim()` 해서 넘기고, 이름이 비거나 겹치지 않게 입력 단계에서 막는다.
- `splitBill(participants, total, { unit })` 은 `TypeError`/`RangeError` 를 던질 수 있다 → UI 는 `try/catch` 로 `err instanceof TypeError || err instanceof RangeError` 일 때 `err.message`(한국어)를 사용자에게 보여 준다. 정원·금액을 미리 검증하면 대부분 피한다.
- **`settleTransfers` 는 결제 합계가 총액과 같을 때만 호출**한다. 결제 입력 전(전원 `paid` 0)이나 초과 결제에서는 RangeError 가 난다. 호출 전 `participants.reduce((s, p) => s + (p.paid ?? 0), 0) === total` 로 확인(정수 원 단위)하거나, 확인 없이 호출하고 RangeError 를 "결제 합계가 총액과 다릅니다" 로 안내한다. 이때 오류 원인을 메시지 문자열로 구분하지 않는다(문구는 계약이 아님).
- 정산 화면은 `splitBill` 결과 행(`share`, `balance`)과 `settleTransfers` 결과(`from → to : amount`)를 그대로 쓴다. 송금 합계 = 총 채무, 동률·순서는 결정적이라 새로고침 시 화면이 흔들리지 않는다.
- 금액은 정수 원 단위로 넘기는 것이 가장 안전하다(합계 정확 보장은 정수 unit 에서만). 20명을 넘는 모임에서는 송금 수가 최소가 아닐 수 있다(최대 `m-1`).

---

## 담당자 확인 필요 결정

spec 이 정하지 않아 설계자가 정했고, 승인자가 다르게 원할 수 있는 것들이다.

1. **unit 미만 끝수를 가중치 최대 한 명이 흡수**한다. `[1,1,1]`·150 → `[150,0,0]` 처럼 한 사람에게 몰릴 수 있다(대안: 두 번째로 큰 소수부에 분산 — 음수·합 불일치는 어느 쪽이든 없음).
2. **비정수 `unit`(0.1, 0.01 등)일 때만 합계 "정확히 일치"를 보장하지 않는다**(부동소수 잡음 수준의 오차). 정수 unit 은 총액이 소수여도 정확하다(D7). 대안은 비정수 unit 을 RangeError 로 거부하는 것.
3. **추가 RangeError**: `totalAmount`·`paid` > `MAX_SAFE_INTEGER`, `total/unit` > `MAX_SAFE_INTEGER`, `Σweight` 오버플로, `settleTransfers` 의 `(n+1)*Σ|b| > 2**51`. spec 에 없지만 정밀도 보장을 지키기 위한 한도다.
4. **`settleTransfers` 에 합 ≠ 0 → RangeError**(부분 정산을 돌려주지 않음). 결제 입력 전에 호출하면 오류가 나므로 UI 가 막아야 한다.
5. **중복 이름 거부**(`trim` 기준). 같은 이름 두 명을 허용하고 싶다면 `from`/`to` 에 id 를 도입해야 하며 spec 범위를 넘는다.
6. **최소 송금은 0 이 아닌 사람 20명 이하에서만 보장**, 초과 시 그리디(최대 `m-1`).
7. 기타 소소한 결정: 공백만 있는 이름 거부, `weight`/`paid` 의 `null` 은 TypeError, `settleTransfers([])` 는 `[]`, `options` 의 알 수 없는 키는 무시.

---

## 탐색 메모 (다음 Phase 를 위한 코드베이스 지식)

- `npm test` = `node --test tests/*.test.mjs`. 현재 81 건 통과(menu-engine 포함). 새 테스트는 `tests/split-bill.test.mjs` 하나.
- 형제 모듈 `src/menu-engine.mjs` 관례: 2칸 들여쓰기, 작은따옴표, 세미콜론 없음, 파일 머리 주석 한두 줄, `normalizeOptions(options)` 가 `undefined`/`null` → `{}` 이고 객체가 아니거나 배열이면 `TypeError`. 이 모듈도 같은 규칙을 쓰되 `unit` 의 범위 오류는 RangeError.
- menu-engine 테스트에는 `deepFreeze` 가 테스트 파일 안에 복제돼 있다(모듈 간 import 금지에 가깝다). 같은 방식으로 이 테스트에도 복제한다.
- Windows/Node 24 환경. `Number.EPSILON`, `Math.clz32`, `Float64Array`/`Uint8Array` 는 Node 22/24 와 브라우저 모두에서 쓸 수 있는 표준 기능이다.

---

## 이탈 기록

Build(Phase 03)에서 확인한 설계 서술의 정정이다. 공개 계약·알고리즘·기대값은 바뀌지 않았다.

1. **D4·불변 규칙 8 의 `extra < 0` 분기는 도달 가능하다.** 설계는 "200만 건 퍼즈에서 0건"이라 했으나 그 퍼즈는 작은 값만 훑었다. U 가 2^52 안팎으로 커져 곱셈 오차가 1 단위에 이르면 내림값의 합이 U 를 넘는다. 실측 사례: 10명 균등 가중치, `totalAmount = 9007199254740989`, `unit = 1` — 각 q 가 `…098.9` 인데 `U * (1 / 10)` 이 `…099` 로 올라 내림값 합이 U + 1 이다. 분기가 없으면 합이 1 어긋난다. 회수 대상(정렬 순서의 맨 뒤 중 몫이 0 보다 큰 사람)과 `k > 0` 검사도 사례가 있다(`[1,1,1,0.3,1,0.3,1e-30]`, `8692276769062911`). 테스트 A14·A16 으로 고정했다.
2. **D3 의 순환 배분도 같은 규모에서만 `j >= n` 이 된다.** 작은 값에서는 `extra <= n` 이라 `extra == n`(예: `[1.5,0.7,0.7]`·2900)이어도 `j` 가 `n-1` 을 넘지 않아 `% n` 이 쓰이지 않는다. `extra > n` 은 U ≈ 7e15 에서 실측(`[0.7,1.5,0.7,0.000001]`, `6987663450308607`, extra 5 > n 4)했고 테스트 A15 가 이 경로를 덮는다. A9 만으로는 순환 제거 변이를 못 잡는다.
3. 테스트 목록에 A14·A15·A16 을 더했다(총 46 개, 설계 예상 약 38 개). 그 외 항목은 설계 번호 그대로이며 일부 항목에 단정을 추가했다(A6 의 `[1,1,1,1]·200`, A10 의 `0.37`·정확한 `[0.1,0.1,0.1]`, V3 의 `unit 0`·총액 0, T6 의 0 잔액 3명, T9 의 큰 소수 잔액).
