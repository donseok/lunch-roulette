import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from 'node:util'
import * as engine from '../src/menu-engine.mjs'
import { DEFAULT_MENUS, filterMenus, pickWeightedMenu } from '../src/menu-engine.mjs'

// ---------------------------------------------------------------------------
// 헬퍼·픽스처 — 난수는 주입 스텁 또는 Math.random 모킹만 쓴다(실제 난수 의존 금지).
// ---------------------------------------------------------------------------

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

// 필터 테스트용 자체 픽스처(DEFAULT_MENUS 의 가격·분류에 의존하지 않는다)
const FIX = deepFreeze([
  { id: 'a', name: 'A', category: '한식', price: 8000, tags: ['x'] },
  { id: 'b', name: 'B', category: '한식', price: 10000, tags: ['x'] },
  { id: 'c', name: 'C', category: '중식', price: 10000, tags: ['y'] },
  { id: 'd', name: 'D', category: '일식', price: 12000, tags: ['y'] },
  { id: 'e', name: 'E', category: '한식', price: 15000, tags: ['z'] },
])
const ALL_FIX_IDS = ['a', 'b', 'c', 'd', 'e']
const ids = (list) => list.map((m) => m.id)

// 추첨 테스트용 픽스처 — 전부 recent 여도 가중치 합이 이진 정확값이 되도록 5개.
const mk = (id) => ({ id, name: id, category: '한식', price: 1000, tags: ['t'] })
const P = deepFreeze(['A', 'B', 'C', 'D', 'E'].map(mk))
const [A, B, C, D, E] = P
const r = (v) => () => v

const EXPECTED_DEFAULT = [
  ['kimchi-jjigae', '한식'],
  ['bibimbap', '한식'],
  ['bulgogi-jeongsik', '한식'],
  ['sundae-gukbap', '한식'],
  ['samgyetang', '한식'],
  ['jjajangmyeon', '중식'],
  ['jjamppong', '중식'],
  ['tangsuyuk', '중식'],
  ['chobap-set', '일식'],
  ['tonkatsu', '일식'],
  ['udon', '일식'],
  ['carbonara', '양식'],
  ['burger-set', '양식'],
  ['mushroom-risotto', '양식'],
  ['tteokbokki', '분식'],
  ['gimbap-ramyeon', '분식'],
]
const CATEGORIES = ['한식', '중식', '일식', '양식', '분식']

// ---------------------------------------------------------------------------
// 모듈 표면 / 데이터
// ---------------------------------------------------------------------------

test('E1 export: 이름 있는 export 는 DEFAULT_MENUS, filterMenus, pickWeightedMenu 세 개뿐이다', () => {
  assert.deepEqual(Object.keys(engine).sort(), ['DEFAULT_MENUS', 'filterMenus', 'pickWeightedMenu'])
  assert.equal(engine.default, undefined)
  assert.equal(typeof filterMenus, 'function')
  assert.equal(typeof pickWeightedMenu, 'function')
  assert.ok(Array.isArray(DEFAULT_MENUS))
})

test('D1 DEFAULT_MENUS: 16건 이상', () => {
  assert.ok(DEFAULT_MENUS.length >= 16)
})

test('D2 DEFAULT_MENUS: 모든 원소가 { id, name, category, price, tags } 형태이고 id 는 유일하다', () => {
  assert.ok(DEFAULT_MENUS.length > 0, '빈 배열이면 아래 순회가 공허하게 통과한다')
  for (const m of DEFAULT_MENUS) {
    assert.deepEqual(Object.keys(m).sort(), ['category', 'id', 'name', 'price', 'tags'], inspect(m))
    assert.equal(typeof m.id, 'string')
    assert.ok(m.id.length > 0)
    assert.equal(typeof m.name, 'string')
    assert.ok(m.name.length > 0)
    assert.ok(Number.isInteger(m.price) && m.price > 0, `price: ${inspect(m.price)}`)
    assert.ok(Array.isArray(m.tags) && m.tags.length > 0, `tags: ${inspect(m.tags)}`)
    for (const tag of m.tags) {
      assert.equal(typeof tag, 'string')
      assert.ok(tag.length > 0)
    }
  }
  assert.equal(new Set(DEFAULT_MENUS.map((m) => m.id)).size, DEFAULT_MENUS.length)
})

test('D3 DEFAULT_MENUS: category 는 한식·중식·일식·양식·분식 중 하나이며 다섯 분류가 모두 존재한다', () => {
  for (const m of DEFAULT_MENUS) {
    assert.ok(CATEGORIES.includes(m.category), `category: ${inspect(m.category)}`)
  }
  for (const c of CATEGORIES) {
    assert.ok(DEFAULT_MENUS.some((m) => m.category === c), `분류 없음: ${c}`)
  }
})

test('D4 DEFAULT_MENUS: 확정된 id 순서와 분류가 설계와 동일하다(id 안정성)', () => {
  assert.deepEqual(
    DEFAULT_MENUS.map((m) => [m.id, m.category]),
    EXPECTED_DEFAULT,
  )
})

test('D5 DEFAULT_MENUS: 배열·원소·tags 가 모두 동결되어 있다', () => {
  assert.ok(DEFAULT_MENUS.length > 0, '빈 배열이면 아래 순회가 공허하게 통과한다')
  assert.ok(Object.isFrozen(DEFAULT_MENUS))
  for (const m of DEFAULT_MENUS) {
    assert.ok(Object.isFrozen(m), `원소 미동결: ${m.id}`)
    assert.ok(Object.isFrozen(m.tags), `tags 미동결: ${m.id}`)
  }
  assert.throws(() => DEFAULT_MENUS.push(mk('x')), TypeError)
  assert.throws(() => {
    DEFAULT_MENUS[0].price = 1
  }, TypeError)
  assert.throws(() => DEFAULT_MENUS[0].tags.push('x'), TypeError)
})

// ---------------------------------------------------------------------------
// filterMenus
// ---------------------------------------------------------------------------

test('F1 filterMenus: 옵션이 없으면 전체를 담은 새 배열을 반환한다', () => {
  const variants = [
    undefined,
    null,
    {},
    { category: undefined, maxPrice: undefined, excludeIds: undefined },
    { category: null, maxPrice: null, excludeIds: null },
  ]
  for (const options of variants) {
    const result = filterMenus(FIX, options)
    assert.deepEqual(ids(result), ALL_FIX_IDS, inspect(options))
    assert.notEqual(result, FIX, '입력과 같은 배열을 돌려주면 안 된다')
    assert.equal(Object.isFrozen(result), false)
  }
  const noOptions = filterMenus(FIX)
  assert.deepEqual(ids(noOptions), ALL_FIX_IDS)
  assert.notEqual(noOptions, FIX)
})

test('F2 filterMenus: 입력을 변경하지 않고 같은 원소 참조를 입력 순서대로 반환한다', () => {
  const reversed = [...FIX].reverse()
  const snapshot = [...reversed]
  const result = filterMenus(reversed, { category: '한식' })
  assert.deepEqual(ids(result), ['e', 'b', 'a'])
  assert.equal(result[0], FIX[4])
  assert.equal(result[1], FIX[1])
  assert.equal(result[2], FIX[0])
  assert.deepEqual(reversed, snapshot)
  assert.deepEqual(ids(reversed), ['e', 'd', 'c', 'b', 'a'])
  // 정렬 금지: 가격 오름차순이 아니라 입력 순서(가격 15000, 10000, 8000)를 유지한다
  assert.deepEqual(
    result.map((m) => m.price),
    [15000, 10000, 8000],
  )
})

test('F3 filterMenus: category 는 정확히 일치하는 메뉴만 남긴다', () => {
  assert.deepEqual(ids(filterMenus(FIX, { category: '한식' })), ['a', 'b', 'e'])
  assert.deepEqual(ids(filterMenus(FIX, { category: '중식' })), ['c'])
  assert.deepEqual(ids(filterMenus(FIX, { category: '일식' })), ['d'])
})

test('F4 filterMenus: 없는 분류·부분 문자열·공백·빈 문자열은 빈 배열이다(오류 아님)', () => {
  for (const category of ['태국식', '한', ' 한식', '한식 ', '']) {
    assert.deepEqual(filterMenus(FIX, { category }), [], inspect(category))
  }
  // 라틴 문자 분류로 대소문자 정규화가 없음을 확인한다(한글은 대소문자가 없다)
  const latin = [{ id: 'l', name: 'L', category: 'Lunch', price: 1, tags: [] }]
  assert.deepEqual(filterMenus(latin, { category: 'lunch' }), [])
  assert.deepEqual(filterMenus(latin, { category: 'LUNCH' }), [])
  assert.deepEqual(ids(filterMenus(latin, { category: 'Lunch' })), ['l'])
})

test('F5 filterMenus: maxPrice 경계값은 포함한다', () => {
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 10000 })), ['a', 'b', 'c'])
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 9999 })), ['a'])
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 8000 })), ['a'])
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 7999 })), [])
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 15000 })), ALL_FIX_IDS)
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 1e9 })), ALL_FIX_IDS)
})

test('F6 filterMenus: maxPrice 0 은 유효한 한도라 제한 없음이 아니라 빈 배열이다', () => {
  assert.deepEqual(filterMenus(FIX, { maxPrice: 0 }), [])
})

test('F7 filterMenus: maxPrice 가 생략되거나 null 이면 가격 제한이 없다', () => {
  for (const options of [{}, { maxPrice: undefined }, { maxPrice: null }]) {
    assert.deepEqual(ids(filterMenus(FIX, options)), ALL_FIX_IDS, inspect(options))
  }
})

test('F8 filterMenus: excludeIds 는 지정한 id 만 제외한다', () => {
  assert.deepEqual(ids(filterMenus(FIX, { excludeIds: ['a', 'e'] })), ['b', 'c', 'd'])
  assert.deepEqual(ids(filterMenus(FIX, { excludeIds: ['b'] })), ['a', 'c', 'd', 'e'])
})

test('F9 filterMenus: excludeIds 가 비어 있거나 없는 id 뿐이면 아무것도 제외하지 않는다', () => {
  for (const excludeIds of [[], ['zzz'], ['A'], [1]]) {
    assert.deepEqual(ids(filterMenus(FIX, { excludeIds })), ALL_FIX_IDS, inspect(excludeIds))
  }
  // 형 변환 없음: 숫자 id 1 과 문자열 id '1' 은 다른 값이다
  const mixed = [
    { id: 1, name: 'N', category: '한식', price: 1, tags: [] },
    { id: '1', name: 'S', category: '한식', price: 1, tags: [] },
  ]
  assert.deepEqual(filterMenus(mixed, { excludeIds: ['1'] }).map((m) => m.name), ['N'])
  assert.deepEqual(filterMenus(mixed, { excludeIds: [1] }).map((m) => m.name), ['S'])
})

test('F10 filterMenus: 세 조건은 AND 로 결합된다', () => {
  assert.deepEqual(ids(filterMenus(FIX, { category: '한식', maxPrice: 10000 })), ['a', 'b'])
  assert.deepEqual(
    ids(filterMenus(FIX, { category: '한식', maxPrice: 10000, excludeIds: ['a'] })),
    ['b'],
  )
  assert.deepEqual(filterMenus(FIX, { category: '중식', excludeIds: ['c'] }), [])
  assert.deepEqual(filterMenus(FIX, { category: '한식', maxPrice: 7999 }), [])
  // 두 조건만 있는 조합도 각각 AND
  assert.deepEqual(ids(filterMenus(FIX, { maxPrice: 10000, excludeIds: ['a'] })), ['b', 'c'])
  assert.deepEqual(ids(filterMenus(FIX, { category: '한식', excludeIds: ['a'] })), ['b', 'e'])
})

test('F11 filterMenus: DEFAULT_MENUS 에 대해 결과가 모두 조건을 만족하고 빠진 메뉴는 모두 조건을 어긴다', () => {
  const options = { category: '한식', maxPrice: 10000, excludeIds: ['kimchi-jjigae'] }
  const result = filterMenus(DEFAULT_MENUS, options)
  const ok = (m) => m.category === '한식' && m.price <= 10000 && m.id !== 'kimchi-jjigae'
  assert.ok(result.length >= 1)
  assert.ok(result.every(ok))
  for (const m of DEFAULT_MENUS) {
    if (!result.includes(m)) assert.equal(ok(m), false, `조건을 만족하는데 빠짐: ${m.id}`)
  }
  const all = filterMenus(DEFAULT_MENUS)
  assert.equal(all.length, DEFAULT_MENUS.length)
  assert.notEqual(all, DEFAULT_MENUS)
})

test('F12 filterMenus: 가격이 숫자가 아닌 원소는 maxPrice 필터에서 제외된다', () => {
  const dirty = [{ id: 's', name: 'S', category: '한식', price: '5000', tags: [] }, FIX[0]]
  assert.deepEqual(ids(filterMenus(dirty, { maxPrice: 10000 })), ['a'])
})

const NON_ARRAY_MENUS = [
  undefined,
  null,
  {},
  'abc',
  42,
  new Set(FIX),
  { filter() { return [] }, length: 0 },
  () => [],
]
for (const bad of NON_ARRAY_MENUS) {
  test(`F13 filterMenus: TypeError — menus 가 배열이 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => filterMenus(bad), TypeError)
    assert.throws(() => filterMenus(bad, { category: '한식' }), TypeError)
  })
}

const BAD_MAX_PRICES = [-1, -0.01, -Infinity, Infinity, NaN, '5000', '', true, {}, []]
for (const bad of BAD_MAX_PRICES) {
  test(`F14 filterMenus: TypeError — maxPrice 가 음수·비유한·숫자가 아니다 (${inspect(bad)})`, () => {
    assert.throws(
      () => filterMenus(FIX, { maxPrice: bad }),
      (err) => err instanceof TypeError && err.name === 'TypeError',
    )
  })
}

test('F15 filterMenus: TypeError — 빈 배열이거나 다른 조건이 있어도 잘못된 maxPrice 는 던진다', () => {
  assert.throws(() => filterMenus([], { maxPrice: -1 }), TypeError)
  assert.throws(() => filterMenus([], { maxPrice: NaN }), TypeError)
  assert.throws(() => filterMenus(FIX, { category: '태국식', maxPrice: NaN }), TypeError)
  assert.throws(() => filterMenus(FIX, { category: '한식', excludeIds: ['a'], maxPrice: -5 }), TypeError)
})

for (const bad of ['x', 5, true, []]) {
  test(`F16 filterMenus: TypeError — options 가 객체가 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => filterMenus(FIX, bad), TypeError)
  })
}

for (const bad of ['a', new Set(['a']), 5, {}]) {
  test(`F16 filterMenus: TypeError — excludeIds 가 배열이 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => filterMenus(FIX, { excludeIds: bad }), TypeError)
  })
}

test('F16 filterMenus: excludeIds 가 null·undefined 이면 던지지 않고 전체를 반환한다', () => {
  assert.deepEqual(ids(filterMenus(FIX, { excludeIds: null })), ALL_FIX_IDS)
  assert.deepEqual(ids(filterMenus(FIX, { excludeIds: undefined })), ALL_FIX_IDS)
})

// ---------------------------------------------------------------------------
// pickWeightedMenu
// ---------------------------------------------------------------------------

test('P1 pickWeightedMenu: 빈 배열이면 null 을 반환하고 random 을 호출하지 않는다', () => {
  let calls = 0
  const random = () => {
    calls += 1
    return 0.5
  }
  assert.equal(pickWeightedMenu([], { random }), null)
  assert.equal(pickWeightedMenu([], { random, recentIds: ['x'] }), null)
  assert.equal(calls, 0)
  assert.equal(pickWeightedMenu([]), null)
})

test('P2 pickWeightedMenu: 원소가 하나면 그 원소를 그대로 반환한다', () => {
  const X = deepFreeze(mk('X'))
  for (const v of [0, 0.5, 0.999999]) {
    assert.equal(pickWeightedMenu([X], { random: r(v) }), X)
    assert.equal(pickWeightedMenu([X], { random: r(v), recentIds: ['X'] }), X)
  }
})

test('P3 pickWeightedMenu: recentIds 가 없으면 균등 가중이며 경계는 반개구간이다', () => {
  const four = [A, B, C, D]
  const cases = [
    [0, A],
    [0.2499, A],
    [0.25, B],
    [0.4999, B],
    [0.5, C],
    [0.75, D],
    [0.999999, D],
  ]
  for (const [v, expected] of cases) {
    assert.equal(pickWeightedMenu(four, { random: r(v) }), expected, `random=${v}`)
  }
  assert.equal(pickWeightedMenu([A, B], { random: r(0.5) }), B)
  assert.equal(pickWeightedMenu([A, B], { random: r(0.4999) }), A)
})

const RECENT_4 = ['A', 'B', 'C', 'D']

test('P4 pickWeightedMenu: recentIds 메뉴는 가중치 0.25 로 경계가 이동한다', () => {
  const cases = [
    [0, A],
    [0.1249, A],
    [0.125, B],
    [0.2499, B],
    [0.25, C],
    [0.375, D],
    [0.4999, D],
    [0.5, E],
    [0.999999, E],
  ]
  for (const [v, expected] of cases) {
    assert.equal(pickWeightedMenu(P, { recentIds: RECENT_4, random: r(v) }), expected, `random=${v}`)
  }
})

test('P5 pickWeightedMenu: recentIds 메뉴와 일반 메뉴의 선택 비율은 0.25 : 1 이다', () => {
  const counts = { A: 0, B: 0, C: 0, D: 0, E: 0 }
  for (let i = 0; i < 800; i += 1) {
    counts[pickWeightedMenu(P, { recentIds: RECENT_4, random: r(i / 800) }).id] += 1
  }
  assert.deepEqual(counts, { A: 100, B: 100, C: 100, D: 100, E: 400 })
})

test('P6 pickWeightedMenu: 일부만 recent 인 경우에도 비율이 유지된다', () => {
  const three = [A, B, C]
  const counts = { A: 0, B: 0, C: 0 }
  for (let i = 0; i < 900; i += 1) {
    counts[pickWeightedMenu(three, { recentIds: ['B'], random: r((i + 0.5) / 900) }).id] += 1
  }
  assert.deepEqual(counts, { A: 400, B: 100, C: 400 })
})

test('P7 pickWeightedMenu: 모든 메뉴가 recent 이면 균등과 같다', () => {
  const allRecent = []
  const noneRecent = []
  const counts = { A: 0, B: 0, C: 0, D: 0, E: 0 }
  for (let i = 0; i < 800; i += 1) {
    const random = r((i + 0.5) / 800)
    const x = pickWeightedMenu(P, { recentIds: ['A', 'B', 'C', 'D', 'E'], random })
    const y = pickWeightedMenu(P, { recentIds: [], random })
    allRecent.push(x)
    noneRecent.push(y)
    counts[x.id] += 1
  }
  assert.equal(allRecent.length, 800)
  for (let i = 0; i < 800; i += 1) assert.equal(allRecent[i], noneRecent[i], `i=${i}`)
  assert.deepEqual(counts, { A: 160, B: 160, C: 160, D: 160, E: 160 })
})

test('P8 pickWeightedMenu: recentIds 가 비어 있거나 없는 id 뿐이거나 생략·null 이면 감점이 없다', () => {
  const variants = [
    undefined,
    {},
    { recentIds: [] },
    { recentIds: null },
    { recentIds: ['없는id', 'zzz'] },
  ]
  for (const base of variants) {
    const picks = [0, 0.21, 0.5, 0.99].map((v) => pickWeightedMenu(P, { ...base, random: r(v) }))
    assert.deepEqual(picks, [A, B, C, E], inspect(base))
  }
  const dup = []
  const single = []
  for (let i = 0; i < 20; i += 1) {
    const random = r((i + 0.5) / 20)
    dup.push(pickWeightedMenu(P, { recentIds: ['A', 'A'], random }))
    single.push(pickWeightedMenu(P, { recentIds: ['A'], random }))
  }
  assert.deepEqual(dup, single)
  // 감점이 실제로 작동해야 위 비교가 의미 있다
  assert.notDeepEqual(
    single,
    [...Array(20).keys()].map((i) => pickWeightedMenu(P, { random: r((i + 0.5) / 20) })),
  )
})

test('P9 pickWeightedMenu: random 을 추첨 1회당 정확히 한 번, 인자 없이 호출한다', () => {
  const calls = []
  const random = (...args) => {
    calls.push(args)
    return 0.3
  }
  pickWeightedMenu(P, { random })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].length, 0)
  pickWeightedMenu(P, { random, recentIds: ['A'] })
  pickWeightedMenu(P, { random })
  assert.equal(calls.length, 3)
  assert.ok(calls.every((args) => args.length === 0))
})

test('P10 pickWeightedMenu: random 이 생략되면 Math.random 을 쓴다', (t) => {
  const mock = t.mock.method(Math, 'random', () => 0)
  assert.equal(pickWeightedMenu(P), A)
  mock.mock.mockImplementation(() => 0.999999)
  assert.equal(pickWeightedMenu(P), E)
  assert.equal(pickWeightedMenu(P, { random: undefined }), E)
  assert.equal(pickWeightedMenu(P, { random: null }), E)
  mock.mock.mockImplementation(() => 0.5)
  assert.equal(pickWeightedMenu(P, {}), C)
  assert.equal(pickWeightedMenu(P, { random: null }), C)
  assert.equal(pickWeightedMenu(P, { random: undefined }), C)
  assert.equal(mock.mock.callCount(), 5 + 2)
})

test('P11 pickWeightedMenu: random 이 1 이상(범위 밖)이어도 마지막 메뉴를 반환한다', () => {
  for (const recentIds of [undefined, RECENT_4]) {
    for (const v of [1, 1.5, NaN]) {
      assert.equal(pickWeightedMenu(P, { recentIds, random: r(v) }), E, `random=${v}`)
    }
    assert.equal(pickWeightedMenu(P, { recentIds, random: r(-0.5) }), A)
  }
})

test('P12 pickWeightedMenu: 입력을 변경하지 않고 recentIds 메뉴도 결과 후보에서 제거하지 않는다', () => {
  const recentIds = Object.freeze([...RECENT_4])
  const before = [...P]
  const result = pickWeightedMenu(P, { recentIds, random: r(0.3) })
  assert.ok(P.includes(result))
  assert.equal(result, C)
  assert.deepEqual(P, before)
  assert.equal(P.length, 5)
  assert.deepEqual(recentIds, RECENT_4)
  // recent 메뉴가 실제로 선택될 수 있다
  assert.equal(pickWeightedMenu(P, { recentIds, random: r(0) }), A)
})

// '' 와 { length: 0 } 은 length 만 보면 빈 배열처럼 보이므로 null 로 새지 않아야 한다
for (const bad of [undefined, null, {}, 'abc', '', 42, new Set(P), { length: 0 }]) {
  test(`P13 pickWeightedMenu: TypeError — menus 가 배열이 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => pickWeightedMenu(bad), TypeError)
    assert.throws(() => pickWeightedMenu(bad, { random: r(0.5) }), TypeError)
  })
}

for (const bad of ['A', new Set(['A']), 5, {}]) {
  test(`P14 pickWeightedMenu: TypeError — recentIds 가 배열이 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => pickWeightedMenu(P, { recentIds: bad }), TypeError)
  })
}

for (const bad of [0.5, 'x', {}, true]) {
  test(`P14 pickWeightedMenu: TypeError — random 이 함수가 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => pickWeightedMenu(P, { random: bad }), TypeError)
  })
}

for (const bad of ['x', 5, true, []]) {
  test(`P14 pickWeightedMenu: TypeError — options 가 객체가 아니다 (${inspect(bad)})`, () => {
    assert.throws(() => pickWeightedMenu(P, bad), TypeError)
  })
}

test('P15 pickWeightedMenu: TypeError — 빈 배열이어도 잘못된 옵션은 null 보다 먼저 던진다', () => {
  assert.throws(() => pickWeightedMenu([], { recentIds: 'x' }), TypeError)
  assert.throws(() => pickWeightedMenu([], { random: 5 }), TypeError)
  assert.throws(() => pickWeightedMenu([], 'x'), TypeError)
})

test('P16 통합 합성: filterMenus 결과를 pickWeightedMenu 에 넘긴다', () => {
  const random = () => 0
  const firstSnack = DEFAULT_MENUS.find((m) => m.category === '분식')
  assert.equal(firstSnack.id, 'tteokbokki')
  assert.equal(pickWeightedMenu(filterMenus(DEFAULT_MENUS, { category: '분식' }), { random }), firstSnack)
  assert.equal(pickWeightedMenu(filterMenus(DEFAULT_MENUS, { maxPrice: 0 }), { random }), null)
  const snackIds = DEFAULT_MENUS.filter((m) => m.category === '분식').map((m) => m.id)
  assert.equal(
    pickWeightedMenu(filterMenus(DEFAULT_MENUS, { category: '분식', excludeIds: snackIds }), { random }),
    null,
  )
})
