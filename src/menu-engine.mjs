// 메뉴 데이터 및 조건 필터·추첨 엔진 (TSK-01-01)
// 의존성 0, 부작용 0 의 순수 함수 모듈 — import 문을 두지 않는다.

const RECENT_WEIGHT = 0.25
const NORMAL_WEIGHT = 1

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

// id 는 히스토리 저장소가 recentIds 로 재사용하므로 한 번 확정되면 바꾸지 않는다.
export const DEFAULT_MENUS = deepFreeze([
  { id: 'kimchi-jjigae', name: '김치찌개', category: '한식', price: 9000, tags: ['찌개', '매운맛', '국물'] },
  { id: 'bibimbap', name: '비빔밥', category: '한식', price: 9000, tags: ['밥', '채소', '든든'] },
  { id: 'bulgogi-jeongsik', name: '불고기 정식', category: '한식', price: 11000, tags: ['고기', '정식', '든든'] },
  { id: 'sundae-gukbap', name: '순대국밥', category: '한식', price: 9000, tags: ['국밥', '국물', '든든'] },
  { id: 'samgyetang', name: '삼계탕', category: '한식', price: 16000, tags: ['보양', '국물'] },
  { id: 'jjajangmyeon', name: '짜장면', category: '중식', price: 7000, tags: ['면', '달콤'] },
  { id: 'jjamppong', name: '짬뽕', category: '중식', price: 9000, tags: ['면', '매운맛', '국물'] },
  { id: 'tangsuyuk', name: '탕수육 정식', category: '중식', price: 12000, tags: ['튀김', '달콤'] },
  { id: 'chobap-set', name: '초밥 세트', category: '일식', price: 15000, tags: ['초밥', '생선'] },
  { id: 'tonkatsu', name: '돈카츠', category: '일식', price: 11000, tags: ['튀김', '고기'] },
  { id: 'udon', name: '우동', category: '일식', price: 8000, tags: ['면', '국물'] },
  { id: 'carbonara', name: '까르보나라', category: '양식', price: 13000, tags: ['파스타', '크림'] },
  { id: 'burger-set', name: '수제버거 세트', category: '양식', price: 12000, tags: ['버거', '패스트'] },
  { id: 'mushroom-risotto', name: '버섯 리조또', category: '양식', price: 13000, tags: ['쌀', '크림'] },
  { id: 'tteokbokki', name: '떡볶이 세트', category: '분식', price: 6000, tags: ['매운맛', '간식'] },
  { id: 'gimbap-ramyeon', name: '김밥&라면', category: '분식', price: 7000, tags: ['김밥', '라면', '간식'] },
])

function normalizeOptions(options) {
  if (options === undefined || options === null) return {}
  if (typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options 는 객체여야 합니다')
  }
  return options
}

function normalizeIdList(value, name) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new TypeError(`${name} 는 배열이어야 합니다`)
  return value
}

export function filterMenus(menus, options = {}) {
  if (!Array.isArray(menus)) throw new TypeError('menus 는 배열이어야 합니다')
  const { category, maxPrice, excludeIds } = normalizeOptions(options)

  const hasMaxPrice = maxPrice !== undefined && maxPrice !== null
  if (hasMaxPrice && (typeof maxPrice !== 'number' || !Number.isFinite(maxPrice) || maxPrice < 0)) {
    throw new TypeError('maxPrice 는 0 이상의 유한한 숫자여야 합니다')
  }
  const hasCategory = category !== undefined && category !== null
  const excluded = new Set(normalizeIdList(excludeIds, 'excludeIds'))

  return menus.filter((menu) => {
    if (hasCategory && menu.category !== category) return false
    if (hasMaxPrice && !(typeof menu.price === 'number' && menu.price <= maxPrice)) return false
    if (excluded.has(menu.id)) return false
    return true
  })
}

export function pickWeightedMenu(menus, options = {}) {
  if (!Array.isArray(menus)) throw new TypeError('menus 는 배열이어야 합니다')
  const { recentIds, random } = normalizeOptions(options)
  const recent = new Set(normalizeIdList(recentIds, 'recentIds'))
  if (random !== undefined && random !== null && typeof random !== 'function') {
    throw new TypeError('random 은 함수여야 합니다')
  }

  if (menus.length === 0) return null

  const weights = menus.map((menu) => (recent.has(menu.id) ? RECENT_WEIGHT : NORMAL_WEIGHT))
  const total = weights.reduce((sum, w) => sum + w, 0)
  const draw = typeof random === 'function' ? random : Math.random
  const target = draw() * total

  let acc = 0
  for (let i = 0; i < menus.length; i += 1) {
    acc += weights[i]
    if (target < acc) return menus[i]
  }
  return menus[menus.length - 1]
}
