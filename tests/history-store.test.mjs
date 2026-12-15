import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as mod from '../src/history-store.mjs'
import { pickWeightedMenu } from '../src/menu-engine.mjs'

const { createHistoryStore } = mod

// ---------------------------------------------------------------------------
// 헬퍼·픽스처 — 실제 시계·난수·파일·네트워크에 기대지 않는다.
// 모든 기록은 ISO 문자열 date 를 명시한다(현재 시각이 필요한 A4·L4 만 Date.now 모킹).
// ---------------------------------------------------------------------------

// 모의 storage: 메서드는 getItem·setItem 둘뿐이다(removeItem·clear·length 를 일부러 두지 않는다 —
// 구현이 그것을 부르면 TypeError 로 죽어 빨강). calls·raw·failGet·failSet 은 메서드가 아닌 관찰·주입용 속성이다.
function mockStorage(initial = {}) {
  const m = new Map(Object.entries(initial))
  const api = {
    calls: { get: [], set: [] },
    failGet: null,
    failSet: null,
    raw: (key) => (m.has(key) ? m.get(key) : null),
    getItem(key) {
      api.calls.get.push([key])
      if (api.failGet) throw api.failGet
      return m.has(key) ? m.get(key) : null
    },
    setItem(key, value) {
      api.calls.set.push([key, value])
      if (api.failSet) throw api.failSet
      m.set(key, value)
    },
  }
  return api
}

const day = (n, h = 3) => `2026-12-${String(n).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`

const rec = (menuId, date, over = {}) => ({
  menuId,
  menuName: menuId.toUpperCase(),
  category: '한식',
  totalAmount: 1000,
  headcount: 2,
  date,
  ...over,
})

const VALID = rec('kimchi-jjigae', '2026-12-16T03:00:00.000Z', {
  menuName: '김치찌개',
  totalAmount: 36000,
  headcount: 4,
})

const ENTRY_KEYS = ['category', 'date', 'headcount', 'menuId', 'menuName', 'totalAmount']
const idsOf = (list) => list.map((e) => e.menuId)

function storeWith(records, key = 'k') {
  const storage = mockStorage()
  const store = createHistoryStore(storage, key)
  for (const r of records) store.addEntry(r)
  return { storage, store }
}

// ---------------------------------------------------------------------------
// 모듈 표면 · 생성 검증
// ---------------------------------------------------------------------------

test('E1 export: 이름 있는 export 는 createHistoryStore 하나뿐이고 반환 객체는 메서드 다섯 개다', () => {
  assert.deepEqual(Object.keys(mod), ['createHistoryStore'])
  assert.equal(mod.default, undefined)
  assert.equal(typeof mod.createHistoryStore, 'function')
  const store = createHistoryStore()
  assert.deepEqual(Object.keys(store).sort(), ['addEntry', 'clear', 'listEntries', 'recentMenuIds', 'topMenus'])
  for (const name of Object.keys(store)) assert.equal(typeof store[name], 'function', name)
})

test('E2 생성: storage 가 getItem/setItem 함수를 갖지 않으면 TypeError', () => {
  const bad = [{}, { getItem() {} }, { setItem() {} }, { getItem: 1, setItem: 2 }, 'x', 5, true, []]
  for (const candidate of bad) {
    assert.throws(() => createHistoryStore(candidate), TypeError, `storage=${JSON.stringify(candidate)}`)
  }
  assert.doesNotThrow(() => createHistoryStore())
  assert.doesNotThrow(() => createHistoryStore(null))
  assert.doesNotThrow(() => createHistoryStore(undefined))
  assert.doesNotThrow(() => createHistoryStore(mockStorage()))
})

test('E3 생성: storageKey 는 비어 있지 않은 문자열이어야 한다', () => {
  for (const candidate of ['', null, 5, {}, true]) {
    assert.throws(() => createHistoryStore(mockStorage(), candidate), TypeError, `key=${String(candidate)}`)
  }
  assert.doesNotThrow(() => createHistoryStore(mockStorage(), undefined))
  assert.doesNotThrow(() => createHistoryStore(mockStorage(), 'k'))
  // storage 가 null 이어도 키 검증은 한다
  assert.throws(() => createHistoryStore(null, ''), TypeError)
})

// ---------------------------------------------------------------------------
// 영속(메모리·모의 storage) · 키 분리
// ---------------------------------------------------------------------------

test('M1 메모리: storage 가 null 이어도 기록이 저장되고 조회된다', () => {
  for (const store of [createHistoryStore(null), createHistoryStore(), createHistoryStore(undefined)]) {
    store.addEntry(rec('a', day(1)))
    store.addEntry(rec('b', day(2)))
    assert.equal(store.listEntries().length, 2)
    assert.deepEqual(store.recentMenuIds().sort(), ['a', 'b'])
  }
})

test('M2 메모리: 저장소 인스턴스끼리 기록을 공유하지 않는다', () => {
  const s1 = createHistoryStore(null)
  const s2 = createHistoryStore()
  s1.addEntry(rec('a', day(1)))
  assert.deepEqual(s2.listEntries(), [])
  s2.addEntry(rec('b', day(2)))
  assert.deepEqual(idsOf(s1.listEntries()), ['a'])
  assert.deepEqual(idsOf(s2.listEntries()), ['b'])
})

test('M3 모의 storage: 기록이 JSON 배열로 추가 순서대로 저장된다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('a', '2026-12-10T03:00:00.000Z'))
  store.addEntry(rec('b', '2026-12-15T03:00:00.000Z'))
  const saved = JSON.parse(storage.raw('k'))
  assert.ok(Array.isArray(saved))
  assert.equal(saved.length, 2)
  assert.equal(saved[0].menuId, 'a')
  assert.equal(saved[1].menuId, 'b')
  for (const item of saved) {
    assert.deepEqual(Object.keys(item).sort(), ENTRY_KEYS)
    assert.equal(typeof item.date, 'string')
    assert.equal(new Date(item.date).toISOString(), item.date)
  }
})

test('M4 모의 storage: 같은 storage 로 만든 새 저장소가 기록을 이어받는다', () => {
  const storage = mockStorage()
  const s1 = createHistoryStore(storage, 'k')
  s1.addEntry(rec('a', day(1)))
  s1.addEntry(rec('b', day(2)))
  const s2 = createHistoryStore(storage, 'k')
  assert.equal(s2.listEntries().length, 2)
  assert.deepEqual(s2.listEntries(), s1.listEntries())
})

test('M5 모의 storage: 같은 storage 를 보는 두 저장소가 서로의 쓰기를 즉시 보고 서로의 기록을 지우지 않는다', () => {
  const storage = mockStorage()
  const s1 = createHistoryStore(storage, 'k')
  const s2 = createHistoryStore(storage, 'k')
  s1.addEntry(rec('a', day(1)))
  assert.deepEqual(idsOf(s2.listEntries()), ['a'])
  s2.addEntry(rec('b', day(2)))
  assert.equal(s1.listEntries().length, 2)
  assert.deepEqual(idsOf(s1.listEntries()), ['b', 'a'])
  s2.addEntry(rec('c', day(3)))
  s1.addEntry(rec('d', day(4)))
  assert.deepEqual(idsOf(s1.listEntries()), ['d', 'c', 'b', 'a'])
  assert.deepEqual(idsOf(s2.listEntries()), ['d', 'c', 'b', 'a'])
  assert.equal(JSON.parse(storage.raw('k')).length, 4)
})

test('M6 모의 storage: 저장소 밖에서 storage 를 바꿔도 다음 호출이 최신 값을 읽는다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  assert.deepEqual(store.listEntries(), [])
  storage.setItem('k', JSON.stringify([rec('a', day(1))]))
  assert.equal(store.listEntries().length, 1)
  assert.deepEqual(store.recentMenuIds(), ['a'])
  storage.setItem('k', '[]')
  assert.deepEqual(store.listEntries(), [])
  assert.deepEqual(store.recentMenuIds(), [])
  assert.deepEqual(store.topMenus(), [])
})

test('M7 저장 키: 기본 키는 lunch-history-v1 이고 지정한 키는 그대로 쓴다', () => {
  const s1 = mockStorage()
  const def = createHistoryStore(s1)
  def.addEntry(rec('a', day(1)))
  def.listEntries()
  def.clear()
  assert.equal(s1.calls.set[0][0], 'lunch-history-v1')
  assert.ok(s1.calls.set.every(([k]) => k === 'lunch-history-v1'))
  assert.ok(s1.calls.get.length > 0)
  assert.ok(s1.calls.get.every(([k]) => k === 'lunch-history-v1'))
  const s1b = mockStorage()
  const def2 = createHistoryStore(s1b)
  def2.addEntry(rec('a', day(1)))
  assert.equal(JSON.parse(s1b.raw('lunch-history-v1')).length, 1)

  const s2 = mockStorage()
  const custom = createHistoryStore(s2, 'my-key')
  custom.addEntry(rec('a', day(1)))
  custom.listEntries()
  custom.clear()
  assert.ok(s2.calls.set.length > 0 && s2.calls.set.every(([k]) => k === 'my-key'))
  assert.ok(s2.calls.get.length > 0 && s2.calls.get.every(([k]) => k === 'my-key'))
  assert.equal(s2.raw('lunch-history-v1'), null)
})

test('M8 모의 storage: 메서드가 this 에 기대는 클래스형 storage 에서도 동작한다', () => {
  class ThisStorage {
    #m = new Map()
    getItem(k) {
      return this.#m.has(k) ? this.#m.get(k) : null
    }
    setItem(k, v) {
      this.#m.set(k, String(v))
    }
  }
  const storage = new ThisStorage()
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('a', day(1)))
  store.addEntry(rec('b', day(2)))
  assert.equal(store.listEntries().length, 2)
  assert.equal(createHistoryStore(storage, 'k').listEntries().length, 2)
  store.clear()
  assert.deepEqual(store.listEntries(), [])
})

test('K1 storageKey 분리: 같은 storage 라도 키가 다르면 섞이지 않고 clear 도 자기 키만 지운다', () => {
  const storage = mockStorage()
  const s1 = createHistoryStore(storage, 'k1')
  const s2 = createHistoryStore(storage, 'k2')
  s1.addEntry(rec('a', day(1)))
  s2.addEntry(rec('b', day(2)))
  s2.addEntry(rec('c', day(3)))
  assert.deepEqual(idsOf(s1.listEntries()), ['a'])
  assert.deepEqual(idsOf(s2.listEntries()), ['c', 'b'])
  const before = storage.raw('k2')
  s1.clear()
  assert.deepEqual(s1.listEntries(), [])
  assert.deepEqual(idsOf(s2.listEntries()), ['c', 'b'])
  assert.equal(storage.raw('k2'), before)
})

test('C1 clear: 모든 기록을 지우고 removeItem 없이도 동작한다', () => {
  const { storage, store } = storeWith([rec('a', day(1)), rec('b', day(2)), rec('c', day(3))])
  assert.equal(storage.removeItem, undefined)
  assert.equal(storage.clear, undefined)
  assert.equal(store.clear(), undefined)
  assert.deepEqual(store.listEntries(), [])
  assert.deepEqual(store.recentMenuIds(), [])
  assert.deepEqual(store.topMenus(), [])
  assert.deepEqual(JSON.parse(storage.raw('k')), [])
  assert.equal(storage.calls.set.at(-1)[1], '[]')
  assert.equal(storage.calls.set.at(-1)[0], 'k')
})

test('C2 clear: 비우기 전에도 후에도 새 기록을 추가할 수 있고 새 인스턴스에서도 비어 있다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  assert.doesNotThrow(() => store.clear())
  assert.deepEqual(store.listEntries(), [])
  for (const r of [rec('a', day(1)), rec('b', day(2)), rec('c', day(3))]) store.addEntry(r)
  store.clear()
  store.addEntry(rec('d', day(4)))
  assert.deepEqual(idsOf(store.listEntries()), ['d'])
  store.clear()
  assert.deepEqual(createHistoryStore(storage, 'k').listEntries(), [])
  const mem = createHistoryStore(null)
  mem.addEntry(rec('a', day(1)))
  assert.doesNotThrow(() => mem.clear())
  assert.deepEqual(mem.listEntries(), [])
})

// ---------------------------------------------------------------------------
// addEntry
// ---------------------------------------------------------------------------

test('A1 addEntry: 저장된 항목의 사본을 반환한다', () => {
  const store = createHistoryStore(null)
  const out = store.addEntry({ ...VALID })
  assert.deepEqual(out, VALID)
  out.menuName = '변조'
  delete out.date
  assert.deepEqual(store.listEntries()[0], VALID)
})

test('A2 addEntry: totalAmount 는 0, headcount 는 1 이 기본값이고 null 도 기본값으로 본다', () => {
  const store = createHistoryStore(null)
  const base = { menuId: 'a', menuName: 'A', category: '한식', date: day(1) }
  const d1 = store.addEntry({ ...base })
  assert.equal(d1.totalAmount, 0)
  assert.equal(d1.headcount, 1)
  const d2 = store.addEntry({ ...base, totalAmount: null, headcount: null })
  assert.equal(d2.totalAmount, 0)
  assert.equal(d2.headcount, 1)
  const d3 = store.addEntry({ ...base, totalAmount: undefined, headcount: undefined })
  assert.equal(d3.totalAmount, 0)
  assert.equal(d3.headcount, 1)
  const d4 = store.addEntry({ ...base, totalAmount: 0.5, headcount: 4 })
  assert.equal(d4.totalAmount, 0.5)
  assert.equal(d4.headcount, 4)
  const d5 = store.addEntry({ ...base, totalAmount: 0 })
  assert.equal(d5.totalAmount, 0)
  assert.equal(d5.headcount, 1)
  assert.equal(store.addEntry({ ...base, headcount: 1 }).headcount, 1)
})

test('A3 addEntry: date 는 Date 와 문자열을 받아 ISO UTC 문자열로 정규화한다', () => {
  const cases = [
    [new Date('2026-12-16T03:00:00.000Z'), '2026-12-16T03:00:00.000Z'],
    ['2026-12-16T12:00:00+09:00', '2026-12-16T03:00:00.000Z'],
    ['2026-12-16', '2026-12-16T00:00:00.000Z'],
    ['2026-12-16T03:00:00Z', '2026-12-16T03:00:00.000Z'],
  ]
  for (const [input, expected] of cases) {
    const storage = mockStorage()
    const store = createHistoryStore(storage, 'k')
    const out = store.addEntry(rec('a', input))
    assert.equal(out.date, expected)
    assert.equal(store.listEntries()[0].date, expected)
    assert.equal(JSON.parse(storage.raw('k'))[0].date, expected)
  }
})

test('A4 addEntry: date 를 생략하거나 null 이면 호출 시점의 현재 시각을 쓴다', (t) => {
  const mocked = t.mock.method(Date, 'now', () => Date.UTC(2026, 11, 16, 3, 0, 0))
  const store = createHistoryStore(null)
  const { date: _omit, ...noDate } = rec('a', null)
  assert.equal(store.addEntry({ ...noDate }).date, '2026-12-16T03:00:00.000Z')
  assert.equal(store.addEntry({ ...noDate, date: undefined }).date, '2026-12-16T03:00:00.000Z')
  assert.equal(store.addEntry({ ...noDate, date: null }).date, '2026-12-16T03:00:00.000Z')
  mocked.mock.mockImplementation(() => Date.UTC(2026, 11, 17, 5, 0, 0))
  assert.equal(store.addEntry({ ...noDate }).date, '2026-12-17T05:00:00.000Z')
  assert.equal(store.listEntries()[0].date, '2026-12-17T05:00:00.000Z')
})

test('A5 addEntry: 입력 객체를 변경하지 않고 Date 인스턴스를 나중에 바꿔도 기록은 변하지 않는다', () => {
  const store = createHistoryStore(null)
  const input = Object.freeze({ menuId: 'a', menuName: 'A', category: '한식' })
  assert.doesNotThrow(() => store.addEntry(input))
  assert.deepEqual(Object.keys(input), ['menuId', 'menuName', 'category'])
  const full = rec('b', day(2))
  const snapshot = { ...full }
  store.addEntry(full)
  assert.deepEqual(full, snapshot)

  const keep = new Date('2026-12-16T03:00:00.000Z')
  createHistoryStore(null).addEntry(rec('a', keep))
  assert.equal(keep.toISOString(), '2026-12-16T03:00:00.000Z')

  const d = new Date('2026-12-16T03:00:00.000Z')
  const s2 = createHistoryStore(null)
  s2.addEntry(rec('a', d))
  d.setUTCFullYear(2000)
  assert.equal(s2.listEntries()[0].date, '2026-12-16T03:00:00.000Z')
})

test('A6 addEntry TypeError: menuId·menuName·category 는 비어 있지 않은 문자열이어야 한다', () => {
  const store = createHistoryStore(null)
  for (const field of ['menuId', 'menuName', 'category']) {
    for (const bad of [undefined, null, '', 5, {}, ['a']]) {
      assert.throws(() => store.addEntry({ ...VALID, [field]: bad }), TypeError, `${field}=${JSON.stringify(bad)}`)
    }
  }
  assert.deepEqual(store.listEntries(), [])
  // 공백 문자열은 비어 있지 않으므로 그대로 허용되고 정리·대소문자 변환되지 않는다
  const out = store.addEntry({ ...VALID, menuId: ' Kimchi-JJigae ', menuName: ' 김치 Soup ', category: ' Fusion ' })
  assert.equal(out.menuId, ' Kimchi-JJigae ')
  assert.equal(out.menuName, ' 김치 Soup ')
  assert.equal(out.category, ' Fusion ')
  assert.deepEqual(idsOf(store.listEntries()), [' Kimchi-JJigae '])
  // category 는 5분류로 제한하지 않는다
  for (const category of ['퓨전', '간식', 'Other']) {
    assert.equal(store.addEntry({ ...VALID, category }).category, category)
  }
})

test('A7 addEntry TypeError: totalAmount 는 유한한 0 이상의 숫자여야 한다', () => {
  const store = createHistoryStore(null)
  for (const bad of [-1, -0.01, NaN, Infinity, -Infinity, '1000', true, {}, []]) {
    assert.throws(() => store.addEntry({ ...VALID, totalAmount: bad }), TypeError, `totalAmount=${String(bad)}`)
  }
  assert.deepEqual(store.listEntries(), [])
})

test('A8 addEntry TypeError: headcount 는 1 이상의 정수여야 한다', () => {
  const store = createHistoryStore(null)
  for (const bad of [0, -1, 1.5, NaN, Infinity, '2', true, {}]) {
    assert.throws(() => store.addEntry({ ...VALID, headcount: bad }), TypeError, `headcount=${String(bad)}`)
  }
  assert.doesNotThrow(() => store.addEntry({ ...VALID, headcount: 1 }))
  assert.doesNotThrow(() => store.addEntry({ ...VALID, headcount: 7 }))
  assert.equal(store.listEntries().length, 2)
})

test('A9 addEntry TypeError: date 는 올바른 Date 또는 날짜 문자열이어야 한다', () => {
  const store = createHistoryStore(null)
  for (const bad of ['어제', '', '2026-13-45', new Date('x'), 0, 1766000000000, true, {}]) {
    assert.throws(() => store.addEntry({ ...VALID, date: bad }), TypeError, `date=${String(bad)}`)
  }
  assert.deepEqual(store.listEntries(), [])
})

test('A10 addEntry TypeError: 인자가 객체가 아니다', () => {
  const store = createHistoryStore(null)
  assert.throws(() => store.addEntry(), TypeError)
  assert.throws(() => store.addEntry(null), TypeError)
  assert.throws(() => store.addEntry('x'), TypeError)
  assert.throws(() => store.addEntry(5), TypeError)
  assert.throws(() => store.addEntry([]), TypeError)
  assert.throws(() => store.addEntry([VALID]), TypeError)
  // 유효한 필드를 속성으로 가진 배열·함수도 일반 객체가 아니다
  assert.throws(() => store.addEntry(Object.assign([], VALID)), TypeError)
  assert.throws(() => store.addEntry(Object.assign(() => {}, VALID)), TypeError)
  assert.deepEqual(store.listEntries(), [])
})

test('A11 addEntry: 검증에 실패하면 storage 를 읽지도 쓰지도 않는다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  const bads = [
    { ...VALID, menuId: '' },
    { ...VALID, totalAmount: -1 },
    { ...VALID, headcount: 0 },
    { ...VALID, date: '어제' },
    null,
  ]
  for (const bad of bads) {
    assert.throws(() => store.addEntry(bad), TypeError)
    assert.equal(storage.calls.set.length, 0)
    assert.equal(storage.calls.get.length, 0)
  }
  assert.deepEqual(store.listEntries(), [])
})

// ---------------------------------------------------------------------------
// listEntries — 최신순 · 사본
// ---------------------------------------------------------------------------

test('L1 listEntries: 빈 저장소는 빈 배열이고 호출마다 새 배열이다', () => {
  const store = createHistoryStore(null)
  const first = store.listEntries()
  assert.deepEqual(first, [])
  assert.notEqual(store.listEntries(), first)
})

test('L2 listEntries: date 내림차순이며 과거 날짜를 나중에 추가해도 그 날짜 자리에 들어간다', () => {
  const { store } = storeWith([rec('a', day(14)), rec('b', day(16)), rec('c', day(10)), rec('d', day(15))])
  assert.deepEqual(idsOf(store.listEntries()), ['b', 'd', 'a', 'c'])
  // 같은 날 다른 시각·1ms 차이도 시각으로 구분한다
  const sameDay = storeWith([
    rec('a', day(16, 3)),
    rec('b', day(16, 9)),
    rec('c', day(16, 6)),
    rec('x', '2026-12-17T03:00:00.001Z'),
    rec('y', '2026-12-17T03:00:00.000Z'),
  ]).store
  assert.deepEqual(idsOf(sameDay.listEntries()), ['x', 'y', 'b', 'c', 'a'])
})

test('L3 listEntries: 같은 시각이면 나중에 추가된 항목이 앞이고 표기가 달라도 같은 시각으로 본다', () => {
  const same = '2026-12-16T03:00:00.000Z'
  const sameTz = '2026-12-16T12:00:00+09:00'
  const { store } = storeWith([rec('a', same), rec('b', sameTz), rec('c', same)])
  assert.deepEqual(idsOf(store.listEntries()), ['c', 'b', 'a'])
  const mixed = storeWith([
    rec('a', same),
    rec('d', day(15)),
    rec('b', sameTz),
    rec('e', day(17)),
    rec('c', same),
  ]).store
  assert.deepEqual(idsOf(mixed.listEntries()), ['e', 'c', 'b', 'a', 'd'])
})

test('L4 listEntries: date 를 생략한 연속 기록은 추가 순서의 역순(나중이 앞)이다', (t) => {
  t.mock.method(Date, 'now', () => Date.UTC(2026, 11, 16, 3, 0, 0))
  const store = createHistoryStore(null)
  for (const id of ['a', 'b', 'c']) {
    store.addEntry({ menuId: id, menuName: id.toUpperCase(), category: '한식' })
  }
  const list = store.listEntries()
  assert.deepEqual(idsOf(list), ['c', 'b', 'a'])
  assert.ok(list.every((e) => e.date === '2026-12-16T03:00:00.000Z'))
})

test('L5 listEntries: 반환 배열과 항목을 고쳐도 저장소가 바뀌지 않는다', () => {
  const { storage, store } = storeWith([rec('a', day(1)), rec('b', day(2))])
  const snapshot = store.listEntries()
  const rawBefore = storage.raw('k')
  const r = store.listEntries()
  r.push(rec('x', day(9)))
  r.reverse()
  r[0].menuName = '변조'
  r[0].headcount = 99
  delete r[1].date
  assert.deepEqual(store.listEntries(), snapshot)
  const again = store.listEntries()
  assert.notEqual(again, r)
  assert.notEqual(again[0], snapshot[0])
  assert.notEqual(again[0], store.listEntries()[0])
  assert.equal(storage.raw('k'), rawBefore)

  // 메모리 모드(storage null)도 같다
  const mem = createHistoryStore(null)
  mem.addEntry(rec('a', day(1)))
  mem.addEntry(rec('b', day(2)))
  const memSnapshot = JSON.parse(JSON.stringify(mem.listEntries()))
  const m = mem.listEntries()
  m[0].menuName = '변조'
  m[1].headcount = 99
  m.push(rec('x', day(9)))
  assert.deepEqual(mem.listEntries(), memSnapshot)
  const added = mem.addEntry(rec('c', day(3)))
  added.menuName = '변조'
  assert.equal(mem.listEntries()[0].menuName, 'C')
})

test('L6 listEntries: 항목은 정확히 6개 키만 가진다', () => {
  const { store } = storeWith([rec('a', day(1)), rec('b', day(2), { menuName: '비' })])
  for (const entry of store.listEntries()) {
    assert.deepEqual(Object.keys(entry).sort(), ENTRY_KEYS)
  }
})

// ---------------------------------------------------------------------------
// recentMenuIds
// ---------------------------------------------------------------------------

test('R1 recentMenuIds: 기본 limit 3 으로 최신 메뉴 ID 를 최신 먼저 돌려준다', () => {
  const { store } = storeWith([
    rec('a', day(1)),
    rec('b', day(2)),
    rec('c', day(3)),
    rec('d', day(4)),
    rec('e', day(5)),
  ])
  assert.deepEqual(store.recentMenuIds(), ['e', 'd', 'c'])
  assert.deepEqual(store.recentMenuIds(undefined), ['e', 'd', 'c'])
  assert.deepEqual(store.recentMenuIds(null), ['e', 'd', 'c'])
})

test('R2 recentMenuIds: 중복을 제거하고 limit 은 서로 다른 ID 의 개수다', () => {
  const { store } = storeWith([
    rec('d', day(1)),
    rec('c', day(2)),
    rec('a', day(3)),
    rec('b', day(4)),
    rec('a', day(5)),
  ])
  assert.deepEqual(store.recentMenuIds(), ['a', 'b', 'c'])
  assert.deepEqual(store.recentMenuIds(2), ['a', 'b'])
  const dup = storeWith([rec('b', day(1)), rec('a', day(2)), rec('a', day(3)), rec('a', day(4))]).store
  assert.deepEqual(dup.recentMenuIds(2), ['a', 'b'])
  assert.deepEqual(dup.recentMenuIds(1), ['a'])
  // 중복 판정은 이름이 아니라 menuId 기준이다 — 개명된 메뉴는 하나로, 이름만 같은 메뉴는 따로 센다.
  const renamed = storeWith([
    rec('a', day(1), { menuName: '옛이름' }),
    rec('a', day(2), { menuName: '새이름' }),
    rec('b', day(3)),
  ]).store
  assert.deepEqual(renamed.recentMenuIds(), ['b', 'a'])
  const sameName = storeWith([rec('a', day(1), { menuName: '정식' }), rec('b', day(2), { menuName: '정식' })]).store
  assert.deepEqual(sameName.recentMenuIds(), ['b', 'a'])
})

test('R3 recentMenuIds: 같은 메뉴가 여러 번이면 가장 최근 등장 위치로 센다', () => {
  // 최신순 a, b, a — a 의 가장 최근 등장이 맨 앞이다
  const aba = storeWith([rec('a', day(1)), rec('b', day(2)), rec('a', day(3))]).store
  assert.deepEqual(aba.recentMenuIds(), ['a', 'b'])
  assert.deepEqual(aba.recentMenuIds(1), ['a'])
  // 최신순 b, a, b, a
  const baba = storeWith([rec('a', day(1)), rec('b', day(2)), rec('a', day(3)), rec('b', day(4))]).store
  assert.deepEqual(baba.recentMenuIds(), ['b', 'a'])
  assert.deepEqual(baba.recentMenuIds(1), ['b'])
  // 최신순 a, b, c, b — b 는 둘째 위치(첫 등장)로 센다
  const abcb = storeWith([rec('b', day(1)), rec('c', day(2)), rec('b', day(3)), rec('a', day(4))]).store
  assert.deepEqual(abcb.recentMenuIds(3), ['a', 'b', 'c'])
})

test('R4 recentMenuIds: limit 경계 — 0, 1, 딱 맞는 수, 초과, 빈 저장소', () => {
  const { store } = storeWith([rec('a', day(1)), rec('b', day(2)), rec('c', day(3)), rec('d', day(4))])
  assert.deepEqual(store.recentMenuIds(0), [])
  assert.deepEqual(store.recentMenuIds(1), ['d'])
  assert.deepEqual(store.recentMenuIds(4), ['d', 'c', 'b', 'a'])
  assert.deepEqual(store.recentMenuIds(100), ['d', 'c', 'b', 'a'])
  const empty = createHistoryStore(null)
  for (const limit of [0, 3, 100]) assert.deepEqual(empty.recentMenuIds(limit), [])
})

test('R5 recentMenuIds: 최신 기준은 date 이지 추가 순서가 아니다', () => {
  const { store } = storeWith([rec('b', day(16)), rec('a', day(10))])
  assert.deepEqual(store.recentMenuIds(1), ['b'])
  assert.deepEqual(store.recentMenuIds(), ['b', 'a'])
})

test('R6 recentMenuIds TypeError: limit 은 0 이상의 정수여야 한다(빈 저장소에서도)', () => {
  const bads = [-1, 1.5, NaN, Infinity, '2', true, {}]
  const empty = createHistoryStore(null)
  for (const bad of bads) {
    assert.throws(() => empty.recentMenuIds(bad), TypeError, `limit=${String(bad)}`)
  }
  assert.doesNotThrow(() => empty.recentMenuIds(undefined))
  assert.doesNotThrow(() => empty.recentMenuIds(null))
  const { store } = storeWith([rec('a', day(1)), rec('b', day(2)), rec('c', day(3))])
  for (const bad of bads) {
    assert.throws(() => store.recentMenuIds(bad), TypeError, `limit=${String(bad)}`)
  }
  // 검증은 storage 읽기 전에 한다
  const storage = mockStorage()
  const probe = createHistoryStore(storage, 'k')
  assert.throws(() => probe.recentMenuIds(-1), TypeError)
  assert.equal(storage.calls.get.length, 0)
})

test('R7 recentMenuIds: 반환 배열을 고쳐도 저장소가 바뀌지 않는다', () => {
  const { store } = storeWith([rec('a', day(1)), rec('b', day(2))])
  const r = store.recentMenuIds()
  r.push('zzz')
  r.length = 0
  assert.deepEqual(store.recentMenuIds(), ['b', 'a'])
  assert.equal(store.listEntries().length, 2)
})

test('X1 통합: recentMenuIds() 결과를 pickWeightedMenu 의 recentIds 로 그대로 쓸 수 있다', () => {
  const menus = [{ id: 'x' }, { id: 'y' }]
  const store = createHistoryStore(null)
  const pick = () => pickWeightedMenu(menus, { recentIds: store.recentMenuIds(), random: () => 0.25 })
  assert.equal(pick().id, 'x')
  store.addEntry(rec('x', day(1)))
  assert.equal(pick().id, 'y')
})

// ---------------------------------------------------------------------------
// topMenus
// ---------------------------------------------------------------------------

test('T1 topMenus: 횟수 내림차순이고 항목은 { menuId, menuName, count } 세 키다', () => {
  const { store } = storeWith([
    rec('c', day(1)),
    rec('a', day(2)),
    rec('b', day(3)),
    rec('a', day(4)),
    rec('b', day(5)),
    rec('a', day(6)),
  ])
  assert.deepEqual(store.topMenus(), [
    { menuId: 'a', menuName: 'A', count: 3 },
    { menuId: 'b', menuName: 'B', count: 2 },
    { menuId: 'c', menuName: 'C', count: 1 },
  ])
  for (const item of store.topMenus()) {
    assert.deepEqual(Object.keys(item).sort(), ['count', 'menuId', 'menuName'])
  }
})

test('T2 topMenus: 기본 limit 는 3 이고 limit 를 따른다', () => {
  const records = []
  let d = 1
  for (const [id, n] of [['e', 1], ['d', 2], ['c', 3], ['b', 4], ['a', 5]]) {
    for (let i = 0; i < n; i += 1) records.push(rec(id, day(d++ % 28 + 1)))
  }
  const { store } = storeWith(records)
  assert.deepEqual(store.topMenus().map((m) => m.menuId), ['a', 'b', 'c'])
  assert.equal(store.topMenus(undefined).length, 3)
  assert.equal(store.topMenus(null).length, 3)
  assert.deepEqual(store.topMenus(1).map((m) => m.menuId), ['a'])
  assert.deepEqual(store.topMenus(5).map((m) => m.menuId), ['a', 'b', 'c', 'd', 'e'])
  assert.equal(store.topMenus(99).length, 5)
})

test('T3 topMenus: 동점이면 가장 최근에 먹은 메뉴가 먼저이고 추가 순서·ID 순서에 의존하지 않는다', () => {
  const recs = [rec('a', day(5)), rec('a', day(10)), rec('b', day(6)), rec('b', day(12))]
  const ids = (s) => s.topMenus().map((m) => m.menuId)
  assert.deepEqual(ids(storeWith(recs).store), ['b', 'a'])
  assert.deepEqual(ids(storeWith([...recs].reverse()).store), ['b', 'a'])
  assert.deepEqual(ids(storeWith([recs[2], recs[0], recs[3], recs[1]]).store), ['b', 'a'])
  // 가장 오래된 기록은 a 가 더 최신이지만, 가장 최근 기록은 b 가 더 최신이다
  const oldest = storeWith([rec('a', day(8)), rec('a', day(10)), rec('b', day(1)), rec('b', day(12))]).store
  assert.deepEqual(ids(oldest), ['b', 'a'])
  // 반대 방향: 가장 최근 기록이 a 가 더 최신이면 a 가 앞
  const flipped = storeWith([rec('a', day(8)), rec('a', day(12)), rec('b', day(1)), rec('b', day(10))]).store
  assert.deepEqual(ids(flipped), ['a', 'b'])
  // ID 사전순이 아니다: 'z' 가 더 최근이면 'a' 보다 앞
  const zFirst = storeWith([rec('a', day(1)), rec('a', day(2)), rec('z', day(3)), rec('z', day(4))]).store
  assert.deepEqual(ids(zFirst), ['z', 'a'])
  // 3자 동점도 최근 기록 순
  const three = storeWith([rec('m', day(3)), rec('a', day(9)), rec('z', day(5)), rec('q', day(7))]).store
  assert.deepEqual(ids(three), ['a', 'q', 'z'])
  assert.deepEqual(three.topMenus(4).map((m) => m.menuId), ['a', 'q', 'z', 'm'])
})

test('T4 topMenus: 동점 판정의 최근 기준은 date 이지 추가 순서가 아니다', () => {
  // 추가 순서: a(12-12), b(12-10), a(12-02), b(12-01) — 마지막에 추가된 쪽은 b 지만 가장 최근에 먹은 쪽은 a
  const { store } = storeWith([rec('a', day(12)), rec('b', day(10)), rec('a', day(2)), rec('b', day(1))])
  assert.deepEqual(store.topMenus().map((m) => [m.menuId, m.count]), [['a', 2], ['b', 2]])
})

test('T5 topMenus: 같은 menuId 는 합산하고 이름은 가장 최근 기록의 이름이다', () => {
  const orders = [
    [rec('a', day(1), { menuName: '옛이름' }), rec('a', day(5), { menuName: '새이름' }), rec('a', day(3), { menuName: '중간' })],
    [rec('a', day(5), { menuName: '새이름' }), rec('a', day(3), { menuName: '중간' }), rec('a', day(1), { menuName: '옛이름' })],
    [rec('a', day(3), { menuName: '중간' }), rec('a', day(1), { menuName: '옛이름' }), rec('a', day(5), { menuName: '새이름' })],
  ]
  for (const records of orders) {
    assert.deepEqual(storeWith(records).store.topMenus(), [{ menuId: 'a', menuName: '새이름', count: 3 }])
  }
})

test('T6 topMenus: count 는 기록 건수이며 headcount·totalAmount 로 가중하지 않는다', () => {
  const { store } = storeWith([
    rec('a', day(1), { headcount: 10, totalAmount: 999999 }),
    rec('b', day(2), { headcount: 1 }),
    rec('b', day(3), { headcount: 1 }),
    rec('b', day(4), { headcount: 1 }),
  ])
  assert.deepEqual(store.topMenus().map((m) => [m.menuId, m.count]), [['b', 3], ['a', 1]])
})

test('T7 topMenus: limit 경계와 TypeError', () => {
  const { store } = storeWith([rec('a', day(1)), rec('a', day(2)), rec('b', day(3))])
  assert.deepEqual(store.topMenus(0), [])
  assert.equal(store.topMenus(2).length, 2)
  assert.equal(store.topMenus(50).length, 2)
  const empty = createHistoryStore(null)
  assert.deepEqual(empty.topMenus(), [])
  assert.deepEqual(empty.topMenus(0), [])
  assert.deepEqual(empty.topMenus(10), [])
  const bads = [-1, 1.5, NaN, Infinity, '2', true, {}]
  for (const bad of bads) {
    assert.throws(() => empty.topMenus(bad), TypeError, `limit=${String(bad)}`)
    assert.throws(() => store.topMenus(bad), TypeError, `limit=${String(bad)}`)
  }
  assert.doesNotThrow(() => empty.topMenus(undefined))
  assert.doesNotThrow(() => empty.topMenus(null))
  const storage = mockStorage()
  assert.throws(() => createHistoryStore(storage, 'k').topMenus(-1), TypeError)
  assert.equal(storage.calls.get.length, 0)
})

test('T8 topMenus: 반환값을 고쳐도 저장소가 바뀌지 않는다', () => {
  const { store } = storeWith([rec('a', day(1)), rec('a', day(2)), rec('b', day(3))])
  const expected = store.topMenus()
  const r = store.topMenus()
  r[0].count = 99
  r.pop()
  r[0].menuName = 'x'
  assert.deepEqual(store.topMenus(), expected)
  assert.notEqual(store.topMenus()[0], r[0])
})

// ---------------------------------------------------------------------------
// 깨진 저장값 복구 · 저장 실패
// ---------------------------------------------------------------------------

const OK_JSON = JSON.stringify(rec('a', day(16)))

test('B1 깨진 JSON: 파싱할 수 없는 값은 던지지 않고 빈 결과로 복구한다', () => {
  for (const raw of ['{not json', '', 'undefined', '[1,2', 'NaN']) {
    const store = createHistoryStore(mockStorage({ k: raw }), 'k')
    assert.deepEqual(store.listEntries(), [], raw)
    assert.deepEqual(store.recentMenuIds(), [], raw)
    assert.deepEqual(store.topMenus(), [], raw)
  }
})

test('B2 깨진 값: 파싱은 되지만 배열이 아니면 빈 결과로 복구한다', () => {
  for (const raw of ['null', '{}', '"x"', '5', 'true', OK_JSON]) {
    const store = createHistoryStore(mockStorage({ k: raw }), 'k')
    assert.deepEqual(store.listEntries(), [], raw)
    assert.deepEqual(store.recentMenuIds(), [], raw)
    assert.deepEqual(store.topMenus(), [], raw)
  }
})

test('B3 깨진 값: getItem 이 문자열이 아닌 값을 돌려주면 빈 결과다', () => {
  for (const value of [undefined, null, 5, {}, true]) {
    const store = createHistoryStore(mockStorage({ k: value }), 'k')
    assert.deepEqual(store.listEntries(), [])
    assert.deepEqual(store.recentMenuIds(), [])
    assert.deepEqual(store.topMenus(), [])
  }
  // 문자열이 아닌 값이 우연히 배열로 파싱되는 경우(JSON.parse 는 문자열로 바꿔 읽는다)도 읽지 않는다
  for (const value of [[], [rec('a', day(1))], { toString: () => JSON.stringify([rec('a', day(1))]) }]) {
    const store = createHistoryStore(mockStorage({ k: value }), 'k')
    assert.deepEqual(store.listEntries(), [])
  }
})

const BAD_ITEMS_ARRAY = () => {
  const { menuId: _drop, ...noId } = rec('n1', day(5))
  return [
    rec('a', day(1)),
    null,
    5,
    'x',
    [],
    {},
    noId,
    rec('n2', day(5), { menuId: '' }),
    rec('n3', day(5), { headcount: 0 }),
    rec('n4', day(5), { headcount: 1.5 }),
    rec('n5', day(5), { totalAmount: -1 }),
    rec('n6', day(5), { date: '어제' }),
    rec('n7', day(5), { date: 5 }),
    rec('n8', day(5), { menuName: 5 }),
    rec('n9', day(5), { category: '' }),
    rec('b', day(2)),
    rec('c', day(3), { rating: 5 }),
  ]
}

test('B4 깨진 값: 배열 속 불량 항목만 버리고 유효 항목은 보존한다', () => {
  const store = createHistoryStore(mockStorage({ k: JSON.stringify(BAD_ITEMS_ARRAY()) }), 'k')
  const list = store.listEntries()
  assert.deepEqual(idsOf(list), ['c', 'b', 'a'])
  for (const entry of list) assert.deepEqual(Object.keys(entry).sort(), ENTRY_KEYS)
  assert.deepEqual(store.recentMenuIds(10), ['c', 'b', 'a'])
  assert.deepEqual(store.topMenus(10).map((m) => m.menuId), ['c', 'b', 'a'])
})

test('B5 복구: 깨진 값 위에서도 addEntry 가 정상 동작하고 깨진 값을 덮어쓴다', () => {
  const broken = ['{not json', '', 'undefined', '[1,2', 'NaN', 'null', '{}', '"x"', '5', 'true', OK_JSON]
  const nonStrings = [undefined, null, 5, {}, true]
  for (const initial of [...broken, ...nonStrings]) {
    const storage = mockStorage({ k: initial })
    const store = createHistoryStore(storage, 'k')
    assert.doesNotThrow(() => store.addEntry(rec('a', day(1))))
    assert.equal(store.listEntries().length, 1)
    const saved = JSON.parse(storage.raw('k'))
    assert.ok(Array.isArray(saved))
    assert.equal(saved.length, 1)
    assert.equal(createHistoryStore(storage, 'k').listEntries().length, 1)
  }
})

test('B6 복구: 불량 항목이 섞인 배열에 addEntry 하면 유효 항목은 유지되고 불량은 정리된다', () => {
  const storage = mockStorage({ k: JSON.stringify(BAD_ITEMS_ARRAY()) })
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('d', day(4)))
  assert.deepEqual(idsOf(store.listEntries()), ['d', 'c', 'b', 'a'])
  const saved = JSON.parse(storage.raw('k'))
  assert.equal(saved.length, 4)
  for (const item of saved) assert.deepEqual(Object.keys(item).sort(), ENTRY_KEYS)
})

test('B7 읽기는 쓰지 않는다: 깨진 값을 읽어도 setItem 을 부르지 않고 저장값이 그대로다', () => {
  const brokens = ['{not json', '{}', JSON.stringify(BAD_ITEMS_ARRAY()), 5, undefined]
  for (const initial of brokens) {
    const storage = mockStorage({ k: initial })
    const store = createHistoryStore(storage, 'k')
    assert.ok(Array.isArray(store.listEntries()))
    assert.ok(Array.isArray(store.recentMenuIds()))
    assert.ok(Array.isArray(store.topMenus()))
    assert.equal(storage.calls.set.length, 0)
    assert.equal(storage.raw('k'), initial)
  }
  // 정상 값도 읽기만으로는 쓰지 않는다
  const ok = mockStorage()
  const store = createHistoryStore(ok, 'k')
  store.addEntry(rec('a', day(1)))
  const writes = ok.calls.set.length
  store.listEntries()
  store.recentMenuIds()
  store.topMenus()
  assert.equal(ok.calls.set.length, writes)
})

test('B8 getItem 이 던져도 읽기는 빈 결과를 돌려준다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('a', day(1)))
  storage.failGet = new Error('getItem 실패')
  assert.deepEqual(store.listEntries(), [])
  assert.deepEqual(store.recentMenuIds(), [])
  assert.deepEqual(store.topMenus(), [])
  // 읽기가 실패해도 쓰기는 건드리지 않는다
  assert.equal(storage.calls.set.length, 1)
  storage.failGet = null
  assert.equal(store.listEntries().length, 1)
})

test('S1 setItem 이 던지면 addEntry 는 그 오류를 그대로 던지고 기존 기록은 유지된다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('a', day(1)))
  const boom = new Error('quota')
  storage.failSet = boom
  const attempts = storage.calls.set.length
  assert.throws(() => store.addEntry(rec('b', day(2))), (err) => err === boom)
  assert.equal(storage.calls.set.length, attempts + 1)
  assert.deepEqual(idsOf(store.listEntries()), ['a'])
  assert.equal(JSON.parse(storage.raw('k')).length, 1)
  storage.failSet = null
  store.addEntry(rec('b', day(2)))
  assert.deepEqual(idsOf(store.listEntries()), ['b', 'a'])
})

test('S2 setItem 이 던지면 clear 도 그 오류를 그대로 던진다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('a', day(1)))
  store.addEntry(rec('b', day(2)))
  const boom = new Error('quota')
  storage.failSet = boom
  const attempts = storage.calls.set.length
  assert.throws(() => store.clear(), (err) => err === boom)
  assert.equal(storage.calls.set.length, attempts + 1)
  storage.failSet = null
  assert.equal(store.listEntries().length, 2)
})

test('S3 getItem 이 던지면 addEntry 는 그 오류를 그대로 던지고 기존 기록을 덮어쓰지 않는다', () => {
  const storage = mockStorage()
  const store = createHistoryStore(storage, 'k')
  store.addEntry(rec('a', day(1)))
  store.addEntry(rec('b', day(2)))
  const writes = storage.calls.set.length
  const rawBefore = storage.raw('k')
  const boom = new Error('read fail')
  storage.failGet = boom
  assert.throws(() => store.addEntry(rec('c', day(3))), (err) => err === boom)
  assert.equal(storage.calls.set.length, writes)
  assert.equal(storage.raw('k'), rawBefore)
  storage.failGet = null
  assert.equal(store.listEntries().length, 2)
  store.addEntry(rec('c', day(3)))
  assert.equal(store.listEntries().length, 3)
})
