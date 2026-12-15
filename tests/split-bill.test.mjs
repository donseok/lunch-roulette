import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as bill from '../src/split-bill.mjs'
import { splitBill, settleTransfers } from '../src/split-bill.mjs'

// ---------------------------------------------------------------------------
// 헬퍼 — 난수는 시드 고정 mulberry32 만 쓴다(Math.random 금지: 퍼즈도 결정적이어야 한다).
// ---------------------------------------------------------------------------

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MAX = Number.MAX_SAFE_INTEGER

// 이름 p0, p1, … 에 가중치를 붙인 참가자 목록
const P = (...weights) => weights.map((weight, i) => ({ name: `p${i}`, weight }))
const shares = (rows) => rows.map((x) => x.share)
const sumShare = (rows) => rows.reduce((s, x) => s + x.share, 0)
// 이름 n0, n1, … 에 잔액을 붙인 settleTransfers 입력
const B = (...balances) => balances.map((balance, i) => ({ name: `n${i}`, balance }))

// 독립 브루트포스 최소 송금 수: 첫 비-0 사람을 반대 부호 한 명과 상쇄하는 DFS.
// 구현의 비트마스크 DP 와 코드를 공유하지 않는다.
function bruteMin(balances) {
  const memo = new Map()
  const dfs = (b) => {
    const i = b.findIndex((x) => x !== 0)
    if (i < 0) return 0
    const key = b.join(',')
    if (memo.has(key)) return memo.get(key)
    let best = Infinity
    for (let j = i + 1; j < b.length; j++) {
      if (b[i] * b[j] < 0) {
        const next = b.slice()
        next[j] += next[i]
        next[i] = 0
        best = Math.min(best, 1 + dfs(next))
      }
    }
    memo.set(key, best)
    return best
  }
  return dfs(balances)
}

// 송금을 적용한 뒤의 이름별 잔액
function applyTransfers(rows, transfers) {
  const left = new Map(rows.map((x) => [x.name, x.balance]))
  for (const t of transfers) {
    left.set(t.from, left.get(t.from) + t.amount)
    left.set(t.to, left.get(t.to) - t.amount)
  }
  return left
}

// 정수 잔액 벡터에 대한 공통 검증: 최소 길이·잔액 0·방향·양수·합계
function assertValidSettlement(balances, transfers) {
  const rows = B(...balances)
  assert.equal(transfers.length, bruteMin(balances), `최소 송금 수 ${JSON.stringify(balances)}`)
  for (const v of applyTransfers(rows, transfers).values()) assert.equal(v, 0)
  const byName = new Map(rows.map((x) => [x.name, x.balance]))
  let sum = 0
  for (const t of transfers) {
    assert.ok(t.amount > 0 && Number.isInteger(t.amount), `amount ${t.amount}`)
    assert.notEqual(t.from, t.to)
    assert.ok(byName.get(t.from) < 0, 'from 은 채무자')
    assert.ok(byName.get(t.to) > 0, 'to 는 채권자')
    sum += t.amount
  }
  const debt = balances.filter((x) => x < 0).reduce((s, x) => s - x, 0)
  assert.equal(sum, debt)
}

// ---------------------------------------------------------------------------
// 모듈 표면
// ---------------------------------------------------------------------------

test('E1 export 는 settleTransfers, splitBill 두 개뿐이고 default 가 없다', () => {
  assert.deepEqual(Object.keys(bill).sort(), ['settleTransfers', 'splitBill'])
  assert.equal(typeof bill.splitBill, 'function')
  assert.equal(typeof bill.settleTransfers, 'function')
  assert.equal('default' in bill, false)
})

// ---------------------------------------------------------------------------
// splitBill — 배분·끝수
// ---------------------------------------------------------------------------

test('A1 균등 배분: [1,1,1]·1000 → [400,300,300]', () => {
  const rows = splitBill(P(1, 1, 1), 1000)
  assert.deepEqual(shares(rows), [400, 300, 300])
  assert.equal(sumShare(rows), 1000)
})

test('A2 차등 배분: 정확히 나누어지면 그대로, 아니면 소수부 큰 쪽이 올림', () => {
  assert.deepEqual(shares(splitBill(P(1, 2, 3), 6000)), [1000, 2000, 3000])
  assert.deepEqual(shares(splitBill(P(1, 2), 1000)), [300, 700])
  // 가중치를 무시하고 균등으로 나누면 [500,500] 이 된다
  assert.deepEqual(shares(splitBill(P(1, 3), 1000)), [300, 700])
})

test('A3 단순 반올림의 합이 맞는 입력은 단순 반올림과 같은 답: [16,14,70]·1000', () => {
  assert.deepEqual(shares(splitBill(P(16, 14, 70), 1000)), [200, 100, 700])
})

test('A4 음수 방지: 총액이 unit 보다 작거나 unit 의 배수가 아니어도 share 는 0 이상', () => {
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 150)), [150, 0, 0])
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 100)), [100, 0, 0])
  for (const total of [0, 1, 50, 99, 100, 101, 150, 199, 250, 350, 1050]) {
    for (const rows of [splitBill(P(1, 1, 1), total), splitBill(P(1, 1, 1, 1, 1, 1, 1), total)]) {
      assert.ok(rows.every((x) => x.share >= 0), `total ${total}`)
      assert.equal(sumShare(rows), total)
    }
  }
})

test('A5 unit 미만 끝수는 가중치 최대 한 사람이 흡수(동률이면 앞 순번)', () => {
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 1050)), [450, 300, 300])
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 50)), [50, 0, 0])
  assert.deepEqual(shares(splitBill(P(1, 2), 150)), [0, 150])
  // 가중치 최대가 동률이면 앞 순번: 1번 2번이 같은 최대, 흡수자는 1번
  assert.deepEqual(shares(splitBill(P(1, 2, 2), 250)), [0, 150, 100])
  // 흡수자가 단위 몫도 받는 경우
  assert.deepEqual(shares(splitBill(P(1, 1), 1090)), [590, 500])
  // 총액이 unit 으로 딱 떨어지면 끝수는 없다
  assert.deepEqual(shares(splitBill(P(1, 2), 300)), [100, 200])
})

test('A6 소수부 동률은 앞 순번이 먼저 올림: [1,1,1,1]·600', () => {
  assert.deepEqual(shares(splitBill(P(1, 1, 1, 1), 600)), [200, 200, 100, 100])
  assert.deepEqual(shares(splitBill(P(1, 1, 1, 1, 1), 700)), [200, 200, 100, 100, 100])
  // 소수부가 전부 0.5 인 경우: 반올림하면 4명 모두 올림되어 음수 몫이 생긴다
  assert.deepEqual(shares(splitBill(P(1, 1, 1, 1), 200)), [100, 100, 0, 0])
  assert.deepEqual(shares(splitBill(P(1, 1, 1, 1), 250)), [150, 100, 0, 0])
})

test('A7 총액 0 이면 share 전부 0(+0), paid 는 그대로', () => {
  const rows = splitBill([{ name: 'a', paid: 50 }, { name: 'b' }], 0)
  assert.ok(rows.every((x) => Object.is(x.share, 0)))
  assert.deepEqual(rows.map((x) => x.paid), [50, 0])
  assert.deepEqual(rows.map((x) => x.balance), [50, 0])
})

test('A8 unit 옵션과 기본값', () => {
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 1000, { unit: 1 })), [334, 333, 333])
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 2000, { unit: 500 })), [1000, 500, 500])
  const base = splitBill(P(1, 1, 1), 1000, { unit: 100 })
  assert.deepEqual(base, splitBill(P(1, 1, 1), 1000))
  for (const options of [undefined, null, {}, { unit: undefined }, { unit: null }]) {
    assert.deepEqual(splitBill(P(1, 1, 1), 1000, options), base)
  }
  // 기본 unit 이 100 이라는 증거: 100 단위가 아닌 몫이 나오지 않는다
  assert.deepEqual(shares(splitBill(P(1, 1, 1), 1000)), [400, 300, 300])
})

test('A9 부동소수 잡음이 있는 가중치에서도 배분이 안정적이다', () => {
  // 가중치가 소수이면 모든 몫이 정수 바로 아래로 계산돼 남는 단위 수가 n 이 된다(순환 배분)
  assert.deepEqual(shares(splitBill(P(1.5, 0.7, 0.7), 2900)), [1500, 700, 700])
  // 이상적으로 소수부가 같다(0.5) — 양자화하지 않으면 잡음으로 순서가 뒤집힌다
  assert.deepEqual(shares(splitBill(P(1, 0.2), 3300)), [2800, 500])
  const rows = splitBill(P(0.1, 0.2, 0.7), 1000)
  assert.equal(sumShare(rows), 1000)
  assert.deepEqual(shares(rows), [100, 200, 700])
})

test('A10 정수 unit 은 총액이 소수여도 합이 정확히 일치, 비정수 unit 은 잡음 수준 오차', () => {
  const frac = splitBill(P(1, 1, 1), 10000.1)
  assert.deepEqual(shares(frac), [3400 + (10000.1 - 10000), 3300, 3300])
  assert.equal(sumShare(frac), 10000.1)

  // 100 으로 올림 스냅하면 300 이 되어 합이 어긋나는 총액
  const total = 300 - 2 ** -44
  assert.equal(sumShare(splitBill(P(1, 1, 1), total)), total)

  assert.deepEqual(shares(splitBill(P(1, 1, 1), 0.1)), [0.1, 0, 0])

  // 비정수 unit: 0.1+0.1+0.1 !== 0.3 이므로 === 를 보장할 수 없다 → 1e-9 오차로 비교
  const a = splitBill(P(1, 1, 1), 0.3, { unit: 0.1 })
  // 0.1*3 = 0.30000000000000004 > 0.3 이어도 끝수는 음수가 되지 않는다(share 는 정확히 unit 의 배수)
  assert.deepEqual(shares(a), [0.1, 0.1, 0.1])
  a.forEach((x) => assert.ok(Math.abs(x.share - 0.1) <= 1e-9, `share ${x.share}`))
  assert.ok(Math.abs(sumShare(a) - 0.3) <= 1e-9)
  // 총액이 unit 의 배수에 가깝지 않으면 내림한다(3.7 → 3): 0.37 = 0.1*3 + 끝수 0.07
  const c = splitBill(P(1, 1, 1), 0.37, { unit: 0.1 })
  c.forEach((x, i) => assert.ok(Math.abs(x.share - [0.17, 0.1, 0.1][i]) <= 1e-9, `share ${x.share}`))

  const b = splitBill(P(1, 1, 1), 100.07, { unit: 0.01 })
  ;[33.36, 33.36, 33.35].forEach((want, i) => assert.ok(Math.abs(b[i].share - want) <= 1e-9, `share ${b[i].share}`))
  assert.ok(Math.abs(sumShare(b) - 100.07) <= 1e-9)
})

test('A11 큰 값: MAX_SAFE_INTEGER 총액도 합이 정확히 일치', () => {
  const rows = splitBill(P(1, 1, 1), MAX, { unit: 1 })
  assert.deepEqual(shares(rows), [3002399751580331, 3002399751580330, 3002399751580330])
  assert.equal(sumShare(rows), MAX)
  assert.equal(sumShare(splitBill(P(1, 1, 1), MAX)), MAX)
})

test('A14 내림값의 합이 이상값을 넘는 큰 값: 가장 뒤의 최대 소수부 1명이 회수된다', () => {
  // U = 9007199254740989, 10명 균등: 각 q 가 ...098.9 인데 부동소수 곱이 ...099 로 올라 내림값 합이 U + 1
  const total = 9007199254740989
  const rows = splitBill(P(1, 1, 1, 1, 1, 1, 1, 1, 1, 1), total, { unit: 1 })
  assert.equal(sumShare(rows), total)
  assert.deepEqual(shares(rows), [...Array(9).fill(900719925474099), 900719925474098])
})

test('A15 큰 값에서 내림값 합이 U 보다 n 개 넘게 모자라면 정렬 순서를 순환하며 배분한다', () => {
  // 부동소수 오차가 1 을 넘는 규모(U ≈ 7e15): 남는 단위 수(5)가 인원(4)보다 많다
  const total = 6987663450308607
  const weights = [0.7, 1.5, 0.7, 0.000001]
  const rows = splitBill(P(...weights), total, { unit: 1 })
  const W = weights.reduce((s, w) => s + w, 0)
  assert.equal(sumShare(rows), total)
  rows.forEach((x, i) => {
    assert.ok(x.share >= 0)
    assert.ok(Math.abs(x.share - total * (weights[i] / W)) <= 3, `i=${i} share=${x.share}`)
  })
})

test('A16 큰 값에서 내림값 합이 U 를 넘을 때 몫이 0 인 사람에게서는 회수하지 않는다', () => {
  // 가중치가 극소인 마지막 사람은 소수부 순서의 맨 뒤이지만 몫이 0 이므로 -1 이 되면 안 된다
  const total = 8692276769062911
  const weights = [1, 1, 1, 0.3, 1, 0.3, 1e-30]
  const rows = splitBill(P(...weights), total, { unit: 1 })
  assert.equal(sumShare(rows), total)
  assert.ok(rows.every((x) => x.share >= 0))
  assert.equal(rows[6].share, 0)
})

test('A12 퍼즈(정수 총액·가중치 혼합): 합 정확, 비음수 정수, 끝수 흡수자 외 unit 배수, 이상값 근접', () => {
  const rnd = mulberry32(1201)
  const WEIGHTS = [0.1, 0.5, 1, 2, 3, 0.7]
  const UNITS = [1, 10, 100, 500, 1000]
  for (let c = 0; c < 6000; c++) {
    const n = 1 + Math.floor(rnd() * 8)
    const weights = Array.from({ length: n }, () => WEIGHTS[Math.floor(rnd() * WEIGHTS.length)])
    const unit = UNITS[Math.floor(rnd() * UNITS.length)]
    const total = Math.floor(rnd() * 200001)
    const rows = splitBill(P(...weights), total, { unit })
    const info = `case ${c} w=${weights} unit=${unit} total=${total}`
    assert.equal(sumShare(rows), total, info)
    let absorber = 0
    weights.forEach((w, i) => { if (w > weights[absorber]) absorber = i })
    const W = weights.reduce((s, w) => s + w, 0)
    rows.forEach((x, i) => {
      assert.ok(Number.isInteger(x.share) && x.share >= 0, info)
      if (i !== absorber) assert.equal(x.share % unit, 0, info)
      const ideal = (total * weights[i]) / W
      assert.ok(Math.abs(x.share - ideal) <= unit + (total % unit) + 1e-6, `${info} i=${i} share=${x.share} ideal=${ideal}`)
    })
  }
})

test('A13 퍼즈(소수 총액 × 정수 unit): 합이 === 로 정확, share 는 0 이상', () => {
  const rnd = mulberry32(1301)
  const WEIGHTS = [0.1, 0.5, 1, 2, 3, 0.7]
  const UNITS = [1, 10, 100, 500, 1000]
  for (let c = 0; c < 6000; c++) {
    const n = 1 + Math.floor(rnd() * 8)
    const weights = Array.from({ length: n }, () => WEIGHTS[Math.floor(rnd() * WEIGHTS.length)])
    const unit = UNITS[Math.floor(rnd() * UNITS.length)]
    const kind = rnd()
    const total =
      kind < 0.4 ? Math.round(rnd() * 2e7) / 100
        : kind < 0.7 ? Math.round(rnd() * 2e8) / 1000
          : rnd() * 2e5
    const rows = splitBill(P(...weights), total, { unit })
    assert.equal(sumShare(rows), total, `case ${c} w=${weights} unit=${unit} total=${total}`)
    assert.ok(rows.every((x) => x.share >= 0), `case ${c}`)
  }
})

// ---------------------------------------------------------------------------
// splitBill — 형태·부수효과
// ---------------------------------------------------------------------------

test('B1 balance = paid - share, paid 기본 0, 결제 합계가 총액과 달라도 오류가 아니다', () => {
  const rows = splitBill([{ name: 'a', paid: 1000 }, { name: 'b' }, { name: 'c', paid: 300 }], 1000)
  assert.deepEqual(rows, [
    { name: 'a', share: 400, paid: 1000, balance: 600 },
    { name: 'b', share: 300, paid: 0, balance: -300 },
    { name: 'c', share: 300, paid: 300, balance: 0 },
  ])
  // 결제 합계가 작은 경우·큰 경우
  assert.deepEqual(splitBill([{ name: 'a', paid: 10 }, { name: 'b' }], 1000).map((x) => x.balance), [-490, -500])
  assert.deepEqual(splitBill([{ name: 'a', paid: 5000 }, { name: 'b' }], 1000).map((x) => x.balance), [4500, -500])
})

test('B2 출력 형태: 길이·순서 보존, 이름 원문, 키 순서, 새 객체', () => {
  const input = [{ name: ' 민수 ', weight: 1, paid: 0 }, { name: '영희', weight: 2, paid: 0 }, { name: '철수' }]
  const rows = splitBill(input, 1000)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map((x) => x.name), [' 민수 ', '영희', '철수'])
  for (const row of rows) assert.deepEqual(Object.keys(row), ['name', 'share', 'paid', 'balance'])
  rows.forEach((row, i) => assert.notEqual(row, input[i]))
})

test('B3 입력을 바꾸지 않고, 같은 입력은 같은 결과', () => {
  const input = deepFreeze([{ name: 'a', weight: 1.5, paid: 700 }, { name: 'b', weight: 0.5 }, { name: 'c' }])
  const options = deepFreeze({ unit: 50 })
  const first = splitBill(input, 1234, options)
  const second = splitBill(input, 1234, options)
  assert.deepEqual(first, second)
  assert.deepEqual(input, [{ name: 'a', weight: 1.5, paid: 700 }, { name: 'b', weight: 0.5 }, { name: 'c' }])
})

test('B4 -0 이 출력에 새지 않는다', () => {
  const rows = splitBill([{ name: 'a', paid: -0 }, { name: 'b', paid: -0 }], -0)
  for (const row of rows) {
    assert.ok(Object.is(row.share, 0), 'share')
    assert.ok(Object.is(row.paid, 0), 'paid')
    assert.ok(Object.is(row.balance, 0), 'balance')
  }
  const rows2 = splitBill([{ name: 'a', paid: -0 }, { name: 'b', paid: 0 }], 1000)
  assert.ok(Object.is(rows2[0].paid, 0))
  // 결제액과 부담액이 같아 balance 가 0 이 되는 경우도 +0
  const rows3 = splitBill([{ name: 'a', paid: 400 }, { name: 'b', paid: 300 }], 700)
  assert.deepEqual(shares(rows3), [400, 300])
  assert.ok(rows3.every((x) => Object.is(x.balance, 0)))
})

test('B5 weight 생략은 weight 1 과 같다', () => {
  assert.deepEqual(
    splitBill([{ name: 'a' }, { name: 'b' }, { name: 'c' }], 1000),
    splitBill([{ name: 'a', weight: 1 }, { name: 'b', weight: 1 }, { name: 'c', weight: 1 }], 1000),
  )
  // 생략된 쪽이 1 로 취급된다는 증거(기본값이 다르면 비율이 달라진다)
  assert.deepEqual(shares(splitBill([{ name: 'a' }, { name: 'b', weight: 3 }], 400)), [100, 300])
})

// ---------------------------------------------------------------------------
// splitBill — 오류
// ---------------------------------------------------------------------------

test('V1 participants: 배열이 아니면 TypeError, 빈 배열이면 RangeError', () => {
  for (const bad of [null, undefined, {}, 'abc', 5]) {
    assert.throws(() => splitBill(bad, 1000), TypeError, String(bad))
  }
  assert.throws(() => splitBill([], 1000), RangeError)
  // 검사 순서: 빈 배열(RangeError) 이 totalAmount 타입 오류보다 먼저
  assert.throws(() => splitBill([], 'x'), RangeError)
})

test('V2 totalAmount 타입·범위·경계', () => {
  for (const bad of ['1000', null, undefined, NaN, true]) {
    assert.throws(() => splitBill(P(1), bad), TypeError, String(bad))
  }
  for (const bad of [-1, Infinity, -Infinity, MAX + 1]) {
    assert.throws(() => splitBill(P(1), bad), RangeError, String(bad))
  }
  assert.deepEqual(shares(splitBill(P(1), 0)), [0])
  assert.deepEqual(shares(splitBill(P(1), -0)), [0])
  assert.deepEqual(shares(splitBill(P(1), MAX)), [MAX])
})

test('V3 options 와 unit 검증', () => {
  for (const bad of [1, 'x', [], true]) {
    assert.throws(() => splitBill(P(1), 1000, bad), TypeError, String(bad))
  }
  for (const bad of ['100', NaN, true]) {
    assert.throws(() => splitBill(P(1), 1000, { unit: bad }), TypeError, String(bad))
  }
  for (const bad of [0, -1, -0.5, Infinity, Number.MIN_VALUE]) {
    assert.throws(() => splitBill(P(1), 1000, { unit: bad }), RangeError, String(bad))
  }
  assert.throws(() => splitBill(P(1), 0, { unit: 0 }), RangeError)
  assert.deepEqual(shares(splitBill(P(1), 1000, { unit: 0.01 })), [1000])
  // 총액/unit 이 정확히 한계(MAX_SAFE_INTEGER)이면 허용
  assert.equal(sumShare(splitBill(P(1, 1), MAX, { unit: 1 })), MAX)
})

test('V4 원소와 name 검증', () => {
  for (const bad of [null, 1, 'x', []]) {
    assert.throws(() => splitBill([{ name: 'a' }, bad], 1000), TypeError, String(bad))
  }
  // 배열의 빈 칸(sparse): 인덱스 순회로 잡아야 한다
  // eslint-disable-next-line no-sparse-arrays
  assert.throws(() => splitBill([{ name: 'a' }, , { name: 'b' }], 1000), TypeError)
  for (const bad of [undefined, 1, null, ['a'], {}]) {
    assert.throws(() => splitBill([{ name: bad }], 1000), TypeError, String(bad))
  }
  assert.throws(() => splitBill([{}], 1000), TypeError)
  for (const bad of ['', '   ', '\t']) {
    assert.throws(() => splitBill([{ name: bad }], 1000), RangeError, JSON.stringify(bad))
  }
})

test('V5 weight 검증', () => {
  for (const bad of ['1', null, NaN, true]) {
    assert.throws(() => splitBill([{ name: 'a', weight: bad }], 1000), TypeError, String(bad))
  }
  for (const bad of [0, -1, -0, Infinity]) {
    assert.throws(() => splitBill([{ name: 'a', weight: bad }], 1000), RangeError, String(bad))
  }
  assert.deepEqual(shares(splitBill([{ name: 'a', weight: Number.MIN_VALUE }], 1000)), [1000])
  assert.throws(
    () => splitBill([{ name: 'a', weight: 1e308 }, { name: 'b', weight: 1e308 }], 1000),
    RangeError,
  )
  // 큰 가중치여도 합이 유한하면 정상 동작
  assert.deepEqual(shares(splitBill([{ name: 'a', weight: 1e307 }, { name: 'b', weight: 1e307 }], 1000)), [500, 500])
})

test('V6 paid 검증', () => {
  for (const bad of ['0', null, NaN, true]) {
    assert.throws(() => splitBill([{ name: 'a', paid: bad }], 1000), TypeError, String(bad))
  }
  for (const bad of [-1, Infinity, MAX + 1]) {
    assert.throws(() => splitBill([{ name: 'a', paid: bad }], 1000), RangeError, String(bad))
  }
  assert.equal(splitBill([{ name: 'a', paid: 0 }], 1000)[0].paid, 0)
  assert.equal(splitBill([{ name: 'a', paid: -0 }], 1000)[0].paid, 0)
  assert.equal(splitBill([{ name: 'a', paid: MAX }], 1000)[0].paid, MAX)
})

test('V7 중복 이름: trim 기준으로 거부, 대소문자는 구분', () => {
  assert.throws(() => splitBill([{ name: '민수' }, { name: '민수' }], 1000), RangeError)
  assert.throws(() => splitBill([{ name: '민수' }, { name: '민수 ' }], 1000), RangeError)
  assert.throws(() => splitBill([{ name: ' 민수' }, { name: '영희' }, { name: '민수 ' }], 1000), RangeError)
  assert.equal(splitBill([{ name: 'A' }, { name: 'a' }], 1000).length, 2)
})

// ---------------------------------------------------------------------------
// settleTransfers — 정산
// ---------------------------------------------------------------------------

test('T1 2인 정산', () => {
  assert.deepEqual(
    settleTransfers([{ name: 'a', balance: 500 }, { name: 'b', balance: -500 }]),
    [{ from: 'b', to: 'a', amount: 500 }],
  )
})

test('T2 한 사람이 전액 결제(3인): 송금 2건, 합 2000', () => {
  const out = settleTransfers([{ name: 'a', balance: 2000 }, { name: 'b', balance: -1000 }, { name: 'c', balance: -1000 }])
  assert.deepEqual(out, [{ from: 'b', to: 'a', amount: 1000 }, { from: 'c', to: 'a', amount: 1000 }])
})

test('T3 그리디 반례 [-5,-4,2,3,4]: 3건으로 정확히 일치', () => {
  const out = settleTransfers(B(-5, -4, 2, 3, 4))
  assert.deepEqual(out, [
    { from: 'n0', to: 'n3', amount: 3 },
    { from: 'n0', to: 'n2', amount: 2 },
    { from: 'n1', to: 'n4', amount: 4 },
  ])
})

test('T4 전수 열거(길이 2~6, 값 -3..3, 합 0): 송금 수가 브루트포스 최소와 같다', () => {
  let checked = 0
  const walk = (vec, len) => {
    if (vec.length === len) {
      if (vec.reduce((s, x) => s + x, 0) !== 0) return
      assertValidSettlement(vec, settleTransfers(B(...vec)))
      checked++
      return
    }
    for (let v = -3; v <= 3; v++) walk([...vec, v], len)
  }
  for (let len = 2; len <= 6; len++) walk([], len)
  assert.ok(checked > 10000, `검사한 벡터 ${checked}`)
})

test('T5 퍼즈(길이 2~9, 값 -6..6, 0 잔액 포함): 최소·잔액 0·방향·양수', () => {
  const rnd = mulberry32(501)
  for (let c = 0; c < 3000; c++) {
    const n = 2 + Math.floor(rnd() * 8)
    const vec = Array.from({ length: n - 1 }, () => Math.floor(rnd() * 13) - 6)
    vec.push(0 - vec.reduce((s, x) => s + x, 0))
    assertValidSettlement(vec, settleTransfers(B(...vec)))
  }
})

test('T6 상한 경계: 0 이 아닌 사람 20명까지 최소, 초과하면 단일 그리디', () => {
  const COUNTER = [-5, -4, 2, 3, 4]
  const copies = (k) => Array.from({ length: k }, () => COUNTER).flat()
  const check = (vec) => {
    const out = settleTransfers(B(...vec))
    for (const v of applyTransfers(B(...vec), out).values()) assert.equal(v, 0)
    return out
  }
  // 20명(DP 경로): 반례 4벌 = 최소 12건. 전체 그리디는 12 보다 많다
  assert.equal(check(copies(4)).length, 12)
  // 21명(폴백 그리디): 최소는 13 이지만 그리디는 16
  const v21 = [...copies(3), -1, -1, 2, -1, -1, 2]
  const out21 = check(v21)
  assert.equal(out21.length, 16)
  assert.ok(out21.length <= 20)
  // 잔액이 0 인 사람은 20명 한도에 세지 않는다: 반례 4벌 + 0 잔액 3명도 최소 12건
  const withZeros = [...copies(4), 0, 0, 0]
  assert.equal(check(withZeros).length, 12)
  // 25명(폴백): m-1 이하
  assert.ok(check(copies(5)).length <= 24)
})

test('T7 0 잔액은 송금에 나오지 않는다', () => {
  assert.deepEqual(settleTransfers([]), [])
  assert.deepEqual(settleTransfers(B(0, 0, 0)), [])
  const out = settleTransfers(B(0, 700, 0, -700, 0))
  assert.deepEqual(out, [{ from: 'n3', to: 'n1', amount: 700 }])
  for (const t of out) assert.ok(!['n0', 'n2', 'n4'].includes(t.from) && !['n0', 'n2', 'n4'].includes(t.to))
})

test('T8 잔액 합이 0 이 아니면 RangeError', () => {
  // 아무도 결제하지 않음
  const unpaid = splitBill(P(1, 1, 1), 1000)
  assert.throws(() => settleTransfers(unpaid), RangeError)
  // 초과 결제
  const over = splitBill([{ name: 'a', paid: 2000 }, { name: 'b' }], 1000)
  assert.throws(() => settleTransfers(over), RangeError)
  // 정수 1 차이
  assert.throws(() => settleTransfers(B(1, -1, -1)), RangeError)
  assert.throws(() => settleTransfers(B(1, 1, -1)), RangeError)
  // 큰 금액에서도 1 차이는 잡는다
  assert.throws(() => settleTransfers(B(1e12, -1e12 + 1)), RangeError)
  // 정확히 맞는 결제는 통과
  const ok = splitBill([{ name: 'a', paid: 1000 }, { name: 'b' }, { name: 'c' }], 1000)
  assert.equal(settleTransfers(ok).length, 2)
})

test('T9 소수 잔액: 합이 부동소수 잡음(5.5e-17)이어도 통과, 찌꺼기 송금 없음', () => {
  const rows = B(0.1, 0.2, -0.3)
  assert.ok(0.1 + 0.2 + -0.3 !== 0)
  const out = settleTransfers(rows)
  assert.equal(out.length, 2)
  assert.ok(out.every((t) => t.amount > 0))
  for (const v of applyTransfers(rows, out).values()) assert.ok(Math.abs(v) <= 1e-12, `left ${v}`)
  assert.ok(out.every((t) => t.amount > 1e-12))
  // 큰 소수 잔액: 합의 잡음(3.8e-6)이 절대 상수가 아니라 규모에 비례한 허용치로 걸러진다
  const big = B(1e10 + 0.1, 2e10 + 0.2, -(3e10 + 0.3))
  assert.ok(Math.abs(big.reduce((s, x) => s + x.balance, 0)) > 1e-9)
  const bigOut = settleTransfers(big)
  assert.equal(bigOut.length, 2)
  for (const v of applyTransfers(big, bigOut).values()) assert.ok(Math.abs(v) <= 1e-4, `left ${v}`)
})

test('T10 순서·타이브레이크: 동률은 앞 순번, 그룹은 첫 인덱스 오름차순, 결정적', () => {
  // 채권자 동률 → 앞 순번 먼저
  assert.deepEqual(settleTransfers(B(2, 2, -4)), [
    { from: 'n2', to: 'n0', amount: 2 },
    { from: 'n2', to: 'n1', amount: 2 },
  ])
  // 채무자 동률 → 앞 순번 먼저
  assert.deepEqual(settleTransfers(B(4, -2, -2)), [
    { from: 'n1', to: 'n0', amount: 2 },
    { from: 'n2', to: 'n0', amount: 2 },
  ])
  // 채권자 중 잔액이 큰 쪽이 먼저(앞 순번이 아니라 최대 우선)
  assert.deepEqual(settleTransfers(B(1, 3, -4)), [
    { from: 'n2', to: 'n1', amount: 3 },
    { from: 'n2', to: 'n0', amount: 1 },
  ])
  // 그룹 순서: {n0,n2} 가 {n1,n3} 보다 먼저
  assert.deepEqual(settleTransfers(B(2, -1, -2, 1)), [
    { from: 'n2', to: 'n0', amount: 2 },
    { from: 'n1', to: 'n3', amount: 1 },
  ])
  const again = B(2, -1, -2, 1)
  assert.deepEqual(settleTransfers(again), settleTransfers(again))
})

test('T11 입력을 바꾸지 않고, 새 객체를 돌려주며, share·paid 는 읽지 않는다', () => {
  const input = deepFreeze([
    { name: ' 민수 ', balance: 300, share: 'x', paid: null },
    { name: ' 영희 ', balance: -300, share: {}, paid: 'garbage' },
    { name: '철수', balance: 0 },
  ])
  const out = settleTransfers(input)
  assert.deepEqual(out, [{ from: ' 영희 ', to: ' 민수 ', amount: 300 }])
  assert.deepEqual(Object.keys(out[0]), ['from', 'to', 'amount'])
  assert.ok(!input.includes(out[0]))
  assert.deepEqual(settleTransfers(input), out)
  // 이름 원문(공백 포함) 유지는 위 단정에서 확인
})

test('T12 -0 잔액은 0 잔액 취급, amount 에 -0 이 없다', () => {
  const out = settleTransfers([{ name: 'a', balance: -0 }, { name: 'b', balance: 5 }, { name: 'c', balance: -5 }])
  assert.deepEqual(out, [{ from: 'c', to: 'b', amount: 5 }])
  for (const t of out) assert.ok(!Object.is(t.amount, -0))
  assert.deepEqual(settleTransfers([{ name: 'a', balance: -0 }, { name: 'b', balance: 0 }]), [])
})

// ---------------------------------------------------------------------------
// settleTransfers — 오류
// ---------------------------------------------------------------------------

test('T13 settleTransfers 입력 검증 표', () => {
  for (const bad of [null, undefined, {}, 'abc', 5]) {
    assert.throws(() => settleTransfers(bad), TypeError, String(bad))
  }
  for (const bad of [null, 1, 'x', []]) {
    assert.throws(() => settleTransfers([{ name: 'a', balance: 0 }, bad]), TypeError, String(bad))
  }
  for (const bad of [undefined, 1, null]) {
    assert.throws(() => settleTransfers([{ name: bad, balance: 0 }]), TypeError, String(bad))
  }
  for (const bad of ['', '  ']) {
    assert.throws(() => settleTransfers([{ name: bad, balance: 0 }]), RangeError, JSON.stringify(bad))
  }
  for (const bad of [undefined, '5', NaN, null, true]) {
    assert.throws(() => settleTransfers([{ name: 'a', balance: bad }]), TypeError, String(bad))
  }
  assert.throws(() => settleTransfers([{ name: 'a' }]), TypeError)
  for (const bad of [Infinity, -Infinity, MAX + 1, -(MAX + 1)]) {
    assert.throws(() => settleTransfers([{ name: 'a', balance: bad }]), RangeError, String(bad))
  }
})

test('T14 settleTransfers 중복 이름은 RangeError(trim 기준), 대소문자는 구분', () => {
  assert.throws(() => settleTransfers([{ name: 'a', balance: 1 }, { name: 'a', balance: -1 }]), RangeError)
  assert.throws(() => settleTransfers([{ name: 'a', balance: 1 }, { name: 'a ', balance: -1 }]), RangeError)
  assert.deepEqual(
    settleTransfers([{ name: 'A', balance: 1 }, { name: 'a', balance: -1 }]),
    [{ from: 'a', to: 'A', amount: 1 }],
  )
})

test('T15 정밀도 한계: (n+1)*Σ|balance| > 2**51 이면 RangeError, 한도 직전은 통과', () => {
  // n=2 → 6*X <= 2**51 ⇔ X <= 375299968947541
  const X = 375299968947541
  assert.deepEqual(settleTransfers(B(X, -X)), [{ from: 'n1', to: 'n0', amount: X }])
  assert.throws(() => settleTransfers(B(X + 1, -(X + 1))), RangeError)
  assert.throws(() => settleTransfers(B(4e14, -4e14)), RangeError)
  // 원소 수가 늘어도 같은 규칙: n=4 → 5*Σ|b| = 10*X' <= 2**51
  const Y = 225179981368524
  assert.equal(settleTransfers(B(Y, -Y, 0, 0)).length, 1)
  assert.throws(() => settleTransfers(B(Y + 1, -(Y + 1), 0, 0)), RangeError)
})

// ---------------------------------------------------------------------------
// 통합
// ---------------------------------------------------------------------------

test('X1 splitBill → settleTransfers 고정 시나리오', () => {
  const people = [
    { name: 'a', weight: 1 },
    { name: 'b', weight: 1 },
    { name: 'c', weight: 2, paid: 12000 },
    { name: 'd', weight: 2 },
  ]
  const rows = splitBill(people, 12000)
  assert.deepEqual(rows, [
    { name: 'a', share: 2000, paid: 0, balance: -2000 },
    { name: 'b', share: 2000, paid: 0, balance: -2000 },
    { name: 'c', share: 4000, paid: 12000, balance: 8000 },
    { name: 'd', share: 4000, paid: 0, balance: -4000 },
  ])
  assert.deepEqual(settleTransfers(rows), [
    { from: 'd', to: 'c', amount: 4000 },
    { from: 'a', to: 'c', amount: 2000 },
    { from: 'b', to: 'c', amount: 2000 },
  ])
})

test('X2 퍼즈: 결제를 임의로 나눠 정산하면 잔액이 모두 0 이 된다', () => {
  const rnd = mulberry32(2002)
  const WEIGHTS = [0.5, 1, 1, 2, 3]
  for (let c = 0; c < 2500; c++) {
    const n = 2 + Math.floor(rnd() * 5)
    const total = 100 + Math.floor(rnd() * 50000)
    // 결제 분배: n-1 개 임의 분할점으로 합이 total 인 정수 n 개
    const cuts = Array.from({ length: n - 1 }, () => Math.floor(rnd() * (total + 1))).sort((x, y) => x - y)
    const paids = [...cuts, total].map((x, i) => x - (i === 0 ? 0 : cuts[i - 1]))
    const people = paids.map((paid, i) => ({
      name: `p${i}`,
      weight: WEIGHTS[Math.floor(rnd() * WEIGHTS.length)],
      paid,
    }))
    const rows = splitBill(people, total)
    const out = settleTransfers(rows)
    const info = `case ${c}`
    for (const v of applyTransfers(rows, out).values()) assert.equal(v, 0, info)
    const debt = rows.filter((x) => x.balance < 0).reduce((s, x) => s - x.balance, 0)
    assert.equal(out.reduce((s, t) => s + t.amount, 0), debt, info)
    assert.ok(out.length <= rows.filter((x) => x.balance !== 0).length - 1 || debt === 0, info)
  }
})
