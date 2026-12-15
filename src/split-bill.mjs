// 더치페이 N빵 및 최소 송금 정산 계산기 (TSK-01-03)
// 의존성 0, 부작용 0 의 순수 함수 모듈 — import 문을 두지 않는다.

const DEFAULT_UNIT = 100
// 소수부를 정수로 양자화하는 배율. 이상적으로 같은 소수부(예: 0.5)가 부동소수 잡음으로 갈리지 않게 한다.
const FRACTION_SCALE = 1e9
// 정수가 아닌 unit 으로 나눌 때 0.3 / 0.1 = 2.9999999999999996 같은 잡음을 정수로 되돌리는 허용치.
const SNAP_EPSILON = 1e-9
// 최소 송금(그룹 분할 DP)을 보장하는 최대 인원(잔액이 0 이 아닌 사람 수). 초과하면 단일 그리디.
const MAX_DP_PEOPLE = 20
// settleTransfers 의 (n+1) * Σ|balance| 한도. 넘으면 잡음 허용치가 1 에 가까워져 정수 불일치를 놓칠 수 있다.
const PRECISION_LIMIT = 2 ** 51

// ---------------------------------------------------------------------------
// 검증 — TypeError 는 타입이 틀린 경우, RangeError 는 타입은 맞지만 값이 범위 밖인 경우.
// ---------------------------------------------------------------------------

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertNumber(value, label) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new TypeError(`${label} 는 숫자여야 합니다`)
  }
}

function normalizeName(name, label) {
  if (typeof name !== 'string') throw new TypeError(`${label}.name 은 문자열이어야 합니다`)
  const trimmed = name.trim()
  if (trimmed === '') throw new RangeError(`${label}.name 은 비어 있을 수 없습니다`)
  return trimmed
}

// from/to 가 이름이라 중복되면 누가 누구인지 모호하다. 눈으로 구분되지 않는 '민수'/'민수 ' 도 같은 이름이다.
function assertUniqueNames(trimmedNames) {
  if (new Set(trimmedNames).size !== trimmedNames.length) {
    throw new RangeError('이름이 중복되었습니다')
  }
}

function normalizeOptions(options) {
  if (options === undefined || options === null) return {}
  if (!isRecord(options)) throw new TypeError('options 는 객체여야 합니다')
  return options
}

function validateTotal(totalAmount) {
  assertNumber(totalAmount, 'totalAmount')
  if (!(totalAmount >= 0 && totalAmount <= Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('totalAmount 는 0 이상 MAX_SAFE_INTEGER 이하의 유한한 숫자여야 합니다')
  }
}

function resolveUnit(options, totalAmount) {
  const { unit = DEFAULT_UNIT } = options
  if (unit === null) return DEFAULT_UNIT
  assertNumber(unit, 'options.unit')
  if (!(unit > 0 && unit < Infinity)) throw new RangeError('options.unit 은 0 보다 큰 유한한 숫자여야 합니다')
  if (totalAmount / unit > Number.MAX_SAFE_INTEGER) throw new RangeError('options.unit 이 totalAmount 에 비해 너무 작습니다')
  return unit
}

function normalizeParticipant(person, index) {
  const label = `participants[${index}]`
  if (!isRecord(person)) throw new TypeError(`${label} 는 객체여야 합니다`)
  const trimmedName = normalizeName(person.name, label)

  const { weight = 1, paid = 0 } = person
  assertNumber(weight, `${label}.weight`)
  if (!(weight > 0 && weight < Infinity)) throw new RangeError(`${label}.weight 는 0 보다 큰 유한한 숫자여야 합니다`)
  assertNumber(paid, `${label}.paid`)
  if (!(paid >= 0 && paid <= Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${label}.paid 는 0 이상 MAX_SAFE_INTEGER 이하의 유한한 숫자여야 합니다`)
  }
  // paid + 0 : -0 을 +0 으로 정규화한다(deepStrictEqual 이 -0 과 0 을 다르게 본다).
  return { name: person.name, trimmedName, weight, paid: paid + 0 }
}

function normalizeParticipants(participants) {
  if (!Array.isArray(participants)) throw new TypeError('participants 는 배열이어야 합니다')
  if (participants.length === 0) throw new RangeError('participants 는 1명 이상이어야 합니다')
  return participants
}

// ---------------------------------------------------------------------------
// splitBill — 최대잔여법
// ---------------------------------------------------------------------------

// 총액 안에 든 unit 의 개수.
function countUnits(total, unit) {
  // unit 이 정수이면 `%` 로 내림한다. `%` 는 부동소수에서도 정확한 연산이라 총액이 소수여도
  // 내림이 자명하다(아래 스냅을 쓰면 300 - 2**-44 가 300 으로 올려져 합이 어긋난다).
  if (Number.isInteger(unit)) return (total - (total % unit)) / unit
  const x = total / unit
  return Math.abs(x - Math.round(x)) < SNAP_EPSILON ? Math.round(x) : Math.floor(x)
}

// 소수부가 큰 순서(같으면 앞 순번)로 사람의 인덱스를 늘어놓는다.
function remainderOrder(fractions) {
  return fractions
    .map((_, i) => i)
    .sort((a, b) => fractions[b] - fractions[a] || a - b)
}

// units 개를 가중치 비율로 나눈 정수 몫. 몫의 합은 항상 units 이고 모든 몫은 0 이상이다.
function allocateUnits(units, weights) {
  const totalWeight = weights.reduce((sum, w) => sum + w, 0)
  if (!Number.isFinite(totalWeight)) throw new RangeError('가중치의 합이 너무 큽니다')

  // 비율을 먼저 구한다: 가중치가 커도 units * weight 가 넘치지 않고, 혼자인 사람은 비율이 정확히 1 이다.
  const ideal = weights.map((w) => units * (w / totalWeight))
  const counts = ideal.map(Math.floor)
  const fractions = ideal.map((q, i) => Math.round((q - counts[i]) * FRACTION_SCALE))
  const order = remainderOrder(fractions)

  let extra = units - counts.reduce((sum, c) => sum + c, 0)
  // 가중치가 소수이면 모든 q 가 정수 바로 아래로 계산돼 extra 가 n 이상이 될 수 있다 → 순환하며 배분한다.
  for (let j = 0; extra > 0; j++, extra--) counts[order[j % order.length]] += 1
  // units 가 2**52 안팎으로 크면 곱셈 오차로 내림값의 합이 units 를 넘을 수 있다 → 소수부가 작은 사람부터 회수한다.
  for (let j = order.length - 1; extra < 0; j = (j - 1 + order.length) % order.length) {
    if (counts[order[j]] > 0) {
      counts[order[j]] -= 1
      extra += 1
    }
  }
  return counts
}

function firstMaxIndex(values) {
  let best = 0
  values.forEach((v, i) => {
    if (v > values[best]) best = i
  })
  return best
}

export function splitBill(participants, totalAmount, options = {}) {
  normalizeParticipants(participants)
  validateTotal(totalAmount)
  const unit = resolveUnit(normalizeOptions(options), totalAmount)

  // 인덱스로 순회한다: 배열의 빈 칸(sparse)도 undefined 로 만나 TypeError 가 된다.
  const people = []
  for (let i = 0; i < participants.length; i++) people.push(normalizeParticipant(participants[i], i))
  assertUniqueNames(people.map((p) => p.trimmedName))

  const weights = people.map((p) => p.weight)
  const units = countUnits(totalAmount, unit)
  const counts = allocateUnits(units, weights)

  // unit 미만 끝수는 가중치가 가장 큰 한 사람(동률이면 앞 순번)이 흡수한다 — 상대 오차가 가장 작다.
  const rest = Math.max(0, totalAmount - units * unit)
  const absorber = firstMaxIndex(weights)

  return people.map((p, i) => {
    const share = counts[i] * unit + (i === absorber ? rest : 0)
    return { name: p.name, share, paid: p.paid, balance: p.paid - share }
  })
}

// ---------------------------------------------------------------------------
// settleTransfers — 최대 zero-sum 그룹 분할(DP) + 그룹별 그리디
// ---------------------------------------------------------------------------

function normalizeShares(shares) {
  if (!Array.isArray(shares)) throw new TypeError('shares 는 배열이어야 합니다')
  const rows = []
  for (let i = 0; i < shares.length; i++) {
    const label = `shares[${i}]`
    const row = shares[i]
    if (!isRecord(row)) throw new TypeError(`${label} 는 객체여야 합니다`)
    const trimmedName = normalizeName(row.name, label)
    assertNumber(row.balance, `${label}.balance`)
    if (!(Math.abs(row.balance) <= Number.MAX_SAFE_INTEGER)) {
      throw new RangeError(`${label}.balance 는 절댓값이 MAX_SAFE_INTEGER 이하인 유한한 숫자여야 합니다`)
    }
    rows.push({ name: row.name, trimmedName, balance: row.balance })
  }
  assertUniqueNames(rows.map((r) => r.trimmedName))
  return rows
}

// 잔액이 0 인 사람이 없을 때 합이 0 인 부분집합들로 가장 많이 쪼갠 그룹 목록(rows 의 인덱스).
// 그룹 크기가 s 이면 정확히 s-1 번 송금하므로 그룹 수가 최대일 때 전체 송금 수가 최소다.
function splitIntoZeroSumGroups(balances, tol) {
  const m = balances.length
  const size = 1 << m
  const sums = new Float64Array(size)
  const best = new Uint8Array(size)
  const choice = new Uint8Array(size)
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask)
    sums[mask] = sums[mask & (mask - 1)] + balances[low]
    const isZeroSum = Math.abs(sums[mask]) <= tol ? 1 : 0
    let top = -1
    for (let i = 0; i < m; i++) {
      if (mask & (1 << i) && best[mask ^ (1 << i)] > top) {
        top = best[mask ^ (1 << i)]
        choice[mask] = i
      }
    }
    best[mask] = top + isZeroSum
  }

  // 한 사람씩 떼어내다가 남은 집합의 합이 0 이 되는 순간 지금까지 뗀 사람들이 한 그룹이다.
  // mask 가 0 이 되면 sums[0] === 0 이므로 마지막 그룹도 위에서 확정된다.
  const groups = []
  let group = []
  let mask = size - 1
  while (mask !== 0) {
    const i = choice[mask]
    group.push(i)
    mask ^= 1 << i
    if (Math.abs(sums[mask]) <= tol) {
      groups.push(group.sort((a, b) => a - b))
      group = []
    }
  }
  return groups.sort((a, b) => a[0] - b[0])
}

// 잔여가 가장 큰 채권자와 가장 큰 채무자(동률이면 앞 순번)를 짝지어 한쪽이 0 이 될 때까지 송금한다.
function greedyTransfers(group, rows, tol) {
  const remaining = group.map((i) => Math.abs(rows[i].balance))
  const pickLargest = (sign) => {
    let best = -1
    group.forEach((rowIndex, k) => {
      const eligible = Math.sign(rows[rowIndex].balance) === sign && remaining[k] > tol
      if (eligible && (best < 0 || remaining[k] > remaining[best])) best = k
    })
    return best
  }

  const transfers = []
  for (;;) {
    const creditor = pickLargest(1)
    const debtor = pickLargest(-1)
    if (creditor < 0 || debtor < 0) return transfers
    const amount = Math.min(remaining[creditor], remaining[debtor])
    transfers.push({ from: rows[group[debtor]].name, to: rows[group[creditor]].name, amount })
    remaining[creditor] -= amount
    remaining[debtor] -= amount
  }
}

export function settleTransfers(shares) {
  const rows = normalizeShares(shares)
  const n = rows.length

  const scale = rows.reduce((sum, r) => sum + Math.abs(r.balance), 0)
  if ((n + 1) * scale > PRECISION_LIMIT) throw new RangeError('잔액이 너무 커서 정확히 정산할 수 없습니다')
  // 잡음 허용치: 정수 잔액이면 한도 안에서 항상 1 미만이라 정수 불일치를 놓치지 않는다.
  const tol = (n + 1) * Number.EPSILON * scale
  if (Math.abs(rows.reduce((sum, r) => sum + r.balance, 0)) > tol) {
    throw new RangeError('잔액의 합이 0 이 아닙니다(결제 합계가 총액과 다릅니다)')
  }

  const active = []
  rows.forEach((r, i) => {
    if (Math.abs(r.balance) > tol) active.push(i)
  })
  if (active.length === 0) return []

  const groups =
    active.length <= MAX_DP_PEOPLE
      ? splitIntoZeroSumGroups(active.map((i) => rows[i].balance), tol).map((g) => g.map((k) => active[k]))
      : [active]
  return groups.flatMap((group) => greedyTransfers(group, rows, tol))
}
