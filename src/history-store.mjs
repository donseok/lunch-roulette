const DEFAULT_KEY = 'lunch-history-v1'
const DEFAULT_LIMIT = 3

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0
}

// 일반 객체(null·배열·원시값 제외)
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toIsoDate(value) {
  let d
  if (value instanceof Date) d = value
  else if (typeof value === 'string') d = new Date(value)
  else throw new TypeError('date 는 Date 또는 날짜 문자열이어야 합니다')
  if (Number.isNaN(d.getTime())) throw new TypeError('date 가 올바른 날짜가 아닙니다')
  return d.toISOString()
}

// 기본값 없는 6필드 검증 — addEntry 는 기본값을 채운 뒤, 읽기 복구는 저장된 원본 그대로 호출한다.
function buildEntry(raw) {
  if (!isNonEmptyString(raw.menuId)) throw new TypeError('menuId 는 비어 있지 않은 문자열이어야 합니다')
  if (!isNonEmptyString(raw.menuName)) throw new TypeError('menuName 은 비어 있지 않은 문자열이어야 합니다')
  if (!isNonEmptyString(raw.category)) throw new TypeError('category 는 비어 있지 않은 문자열이어야 합니다')
  if (typeof raw.totalAmount !== 'number' || !Number.isFinite(raw.totalAmount) || raw.totalAmount < 0) {
    throw new TypeError('totalAmount 는 0 이상의 유한한 숫자여야 합니다')
  }
  if (!Number.isInteger(raw.headcount) || raw.headcount < 1) {
    throw new TypeError('headcount 는 1 이상의 정수여야 합니다')
  }
  return {
    menuId: raw.menuId,
    menuName: raw.menuName,
    category: raw.category,
    totalAmount: raw.totalAmount,
    headcount: raw.headcount,
    date: toIsoDate(raw.date),
  }
}

function normalizeLimit(limit) {
  if (limit === undefined || limit === null) return DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit < 0) throw new TypeError('limit 은 0 이상의 정수여야 합니다')
  return limit
}

// 전순서: date 시각 내림차순, 같은 시각이면 나중에 추가된 것(저장 배열의 뒤쪽)이 앞.
function newestFirst(entries) {
  return entries
    .map((entry, index) => ({ entry, index, time: Date.parse(entry.date) }))
    .sort((a, b) => b.time - a.time || b.index - a.index)
    .map((x) => x.entry)
}

function createMemoryStorage() {
  const m = new Map()
  return {
    getItem: (key) => (m.has(key) ? m.get(key) : null),
    setItem: (key, value) => {
      m.set(key, value)
    },
  }
}

export function createHistoryStore(storage = null, storageKey = DEFAULT_KEY) {
  if (storage !== null && storage !== undefined) {
    if (typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
      throw new TypeError('storage 는 getItem/setItem 메서드를 가진 객체여야 합니다')
    }
  }
  if (!isNonEmptyString(storageKey)) throw new TypeError('storageKey 는 비어 있지 않은 문자열이어야 합니다')

  // 메서드는 항상 backend.getItem(...) 꼴로 불러 수신 객체(this)를 유지한다(localStorage 는 this 가 필요하다).
  const backend = storage === null || storage === undefined ? createMemoryStorage() : storage

  // 저장 순서(오래된 것 앞)의 유효 항목 배열. 매 호출 새로 읽고 새 객체를 만든다.
  // failOnGetError 가 true 면 getItem 예외를 그대로 던진다(addEntry: 못 읽었으면 쓰지 않는다).
  function readAll(failOnGetError) {
    let raw
    try {
      raw = backend.getItem(storageKey)
    } catch (err) {
      if (failOnGetError) throw err
      return []
    }
    if (typeof raw !== 'string') return []
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      return []
    }
    if (!Array.isArray(parsed)) return []
    const entries = []
    for (const item of parsed) {
      if (!isRecord(item)) continue
      try {
        entries.push(buildEntry(item))
      } catch {
        // 불량 항목만 버린다
      }
    }
    return entries
  }

  function write(entries) {
    backend.setItem(storageKey, JSON.stringify(entries))
  }

  function addEntry(input) {
    if (!isRecord(input)) throw new TypeError('addEntry 의 인자는 객체여야 합니다')
    const entry = buildEntry({
      menuId: input.menuId,
      menuName: input.menuName,
      category: input.category,
      totalAmount: input.totalAmount === undefined || input.totalAmount === null ? 0 : input.totalAmount,
      headcount: input.headcount === undefined || input.headcount === null ? 1 : input.headcount,
      date: input.date === undefined || input.date === null ? new Date(Date.now()) : input.date,
    })
    const entries = readAll(true)
    entries.push(entry)
    write(entries)
    return { ...entry }
  }

  function listEntries() {
    return newestFirst(readAll(false))
  }

  function recentMenuIds(limit = DEFAULT_LIMIT) {
    const max = normalizeLimit(limit)
    const ids = []
    const seen = new Set()
    for (const entry of newestFirst(readAll(false))) {
      if (ids.length >= max) break
      if (seen.has(entry.menuId)) continue
      seen.add(entry.menuId)
      ids.push(entry.menuId)
    }
    return ids
  }

  function topMenus(limit = DEFAULT_LIMIT) {
    const max = normalizeLimit(limit)
    // 전순서의 첫 등장(= 가장 최근 기록) 순으로 삽입되므로, 안정 정렬하면 동점은 최근에 먹은 메뉴가 앞이다.
    const tally = new Map()
    for (const entry of newestFirst(readAll(false))) {
      const found = tally.get(entry.menuId)
      if (found) found.count += 1
      else tally.set(entry.menuId, { menuId: entry.menuId, menuName: entry.menuName, count: 1 })
    }
    return [...tally.values()].sort((a, b) => b.count - a.count).slice(0, max)
  }

  function clear() {
    write([])
  }

  return { addEntry, listEntries, recentMenuIds, topMenus, clear }
}
