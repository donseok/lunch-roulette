// SVG 룰렛 휠 렌더링 및 각도·당첨 계산 (TSK-01-02)
// 의존성 0, 부작용 0, DOM 미사용의 순수 함수 모듈 — import 문을 두지 않는다.
//
// 좌표계: 각도 0 = 12시, 시계방향으로 증가, 360 = 한 바퀴. 칸 i 는 [360·i/n, 360·(i+1)/n).
// buildWheelSlices 가 이 구간의 유일한 원천이고, computeSpinResult·renderWheelSvg 는 그 값만 읽는다.
// 회전은 휠(SVG)을 시계방향으로 totalDegrees 만큼 돌리고 12시에 고정된 포인터가 가리키는 칸을 당첨으로 본다.

const PALETTE = ['#FFB4A2', '#FFD6A5', '#FDFFB6', '#CAFFBF', '#9BF6FF', '#A0C4FF', '#BDB2FF', '#FFC6FF']
const DEFAULT_TURNS = 5
const MAX_TURNS = 1000
const MIN_SIZE = 10
const MAX_SIZE = 4096
const DEFAULT_SIZE = 320
const MAX_LABEL = 8

// XML 1.0 이 허용하지 않는 문자 + 짝 없는 서로게이트(u 플래그의 \p{Cs} 는 짝 없는 서로게이트만 매치한다)
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Cs}/gu
const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function labelOf(item, index) {
  let label
  if (typeof item === 'string') {
    label = item
  } else if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
    label = item.name
    if (typeof label !== 'string') {
      throw new TypeError(`items[${index}].name 은 문자열이어야 합니다`)
    }
  } else {
    throw new TypeError(`items[${index}] 는 문자열 또는 { id, name } 객체여야 합니다`)
  }
  if (label.trim() === '') {
    throw new TypeError(`items[${index}] 의 라벨이 비어 있습니다`)
  }
  return label
}

// 마지막 칸의 팔레트 인덱스가 0 이면(n = 9, 17, 25 …) 첫 칸과 같은 색이 되므로 1 로 바꾼다.
function colorAt(index, n) {
  let paletteIndex = index % PALETTE.length
  if (index === n - 1 && paletteIndex === 0) paletteIndex = 1
  return PALETTE[paletteIndex]
}

export function buildWheelSlices(items) {
  if (!Array.isArray(items)) {
    throw new TypeError('items 는 배열이어야 합니다')
  }
  if (items.length < 2) {
    throw new RangeError('items 는 2개 이상이어야 합니다')
  }
  const n = items.length
  const slices = []
  // map/forEach 는 희소 배열의 구멍을 건너뛰므로 인덱스 루프를 쓴다.
  for (let i = 0; i < n; i += 1) {
    slices.push({
      index: i,
      label: labelOf(items[i], i),
      // 곱셈 후 나눗셈: i * (360 / n) 은 n = 39 등에서 마지막 endAngle 이 360 이 되지 않는다.
      startAngle: (360 * i) / n,
      endAngle: (360 * (i + 1)) / n,
      color: colorAt(i, n),
    })
  }
  return slices
}

function normalizeOptions(options) {
  if (options === undefined || options === null) return {}
  if (typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options 는 객체여야 합니다')
  }
  return options
}

function normalizeTurns(turns) {
  if (turns === undefined || turns === null) return DEFAULT_TURNS
  if (typeof turns !== 'number') {
    throw new TypeError('turns 는 숫자여야 합니다')
  }
  if (!Number.isInteger(turns) || turns < 0 || turns > MAX_TURNS) {
    throw new RangeError(`turns 는 0 이상 ${MAX_TURNS} 이하의 정수여야 합니다`)
  }
  return turns
}

export function computeSpinResult(items, options = {}) {
  const slices = buildWheelSlices(items)
  const opts = normalizeOptions(options)
  const turns = normalizeTurns(opts.turns)
  // 기본값은 호출 시점의 Math.random 이다(모킹 가능).
  const random = opts.random === undefined || opts.random === null ? Math.random : opts.random
  if (typeof random !== 'function') {
    throw new TypeError('random 은 함수여야 합니다')
  }

  const u = random()
  if (typeof u !== 'number' || !(u >= 0 && u < 1)) {
    throw new RangeError('random() 은 0 이상 1 미만의 숫자여야 합니다')
  }

  const targetIndex = Math.min(slices.length - 1, Math.floor(u * slices.length))
  const target = slices[targetIndex]
  const center = (target.startAngle + target.endAngle) / 2
  return {
    // 휠을 시계방향으로 이 각도만큼 돌리면 12시 포인터 밑에 목표 칸의 정중앙이 온다.
    totalDegrees: turns * 360 + (360 - center),
    targetIndex,
    winner: items[targetIndex],
    slices,
  }
}

// 소수 셋째 자리로 반올림해 문자열화한다(-0 은 0).
function fmt(value) {
  const text = value.toFixed(3).replace(/\.?0+$/, '')
  return text === '-0' ? '0' : text
}

function stripInvalid(text) {
  return text.replace(XML_INVALID, '')
}

function escapeXml(text) {
  return stripInvalid(text).replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch])
}

// 제어문자 제거 → 코드포인트 단위 절단 → (호출자가) 이스케이프. 자르기가 이스케이프보다 먼저다.
function displayLabel(label) {
  const chars = Array.from(stripInvalid(label))
  return chars.length > MAX_LABEL ? `${chars.slice(0, MAX_LABEL - 1).join('')}…` : chars.join('')
}

function validateSlices(slices) {
  if (!Array.isArray(slices)) {
    throw new TypeError('slices 는 배열이어야 합니다')
  }
  if (slices.length < 2) {
    throw new RangeError('slices 는 2개 이상이어야 합니다')
  }
  for (let i = 0; i < slices.length; i += 1) {
    const s = slices[i]
    if (s === null || typeof s !== 'object' || Array.isArray(s)) {
      throw new TypeError(`slices[${i}] 는 객체여야 합니다`)
    }
    for (const key of ['startAngle', 'endAngle']) {
      if (typeof s[key] !== 'number' || !Number.isFinite(s[key])) {
        throw new TypeError(`slices[${i}].${key} 는 유한한 숫자여야 합니다`)
      }
    }
    for (const key of ['label', 'color']) {
      if (typeof s[key] !== 'string') {
        throw new TypeError(`slices[${i}].${key} 는 문자열이어야 합니다`)
      }
    }
    if (s.startAngle < 0 || s.endAngle > 360 || s.endAngle <= s.startAngle || s.endAngle - s.startAngle >= 360) {
      throw new RangeError(`slices[${i}] 의 각도 범위가 올바르지 않습니다 (0 ≤ startAngle < endAngle ≤ 360, 폭 < 360)`)
    }
  }
}

function validateSize(size) {
  if (typeof size !== 'number') {
    throw new TypeError('size 는 숫자여야 합니다')
  }
  if (!Number.isFinite(size) || size < MIN_SIZE || size > MAX_SIZE) {
    throw new RangeError(`size 는 ${MIN_SIZE} 이상 ${MAX_SIZE} 이하의 숫자여야 합니다`)
  }
}

export function renderWheelSvg(slices, size = DEFAULT_SIZE) {
  validateSlices(slices)
  validateSize(size)

  const c = size / 2
  const radius = 0.45 * size
  const labelX = c + 0.92 * radius
  const point = (deg) => {
    const rad = (deg * Math.PI) / 180
    return `${fmt(c + radius * Math.sin(rad))} ${fmt(c - radius * Math.cos(rad))}`
  }

  const groups = slices.map((s, i) => {
    const large = s.endAngle - s.startAngle > 180 ? 1 : 0
    const mid = (s.startAngle + s.endAngle) / 2
    const d = `M ${fmt(c)} ${fmt(c)} L ${point(s.startAngle)} A ${fmt(radius)} ${fmt(radius)} 0 ${large} 1 ${point(s.endAngle)} Z`
    const path = `<path d="${d}" fill="${escapeXml(s.color)}" stroke="#ffffff" stroke-width="${fmt(size / 160)}"/>`
    const text =
      `<text x="${fmt(labelX)}" y="${fmt(c)}" transform="rotate(${fmt(mid - 90)} ${fmt(c)} ${fmt(c)})"` +
      ` text-anchor="end" dominant-baseline="central" font-size="${fmt(0.045 * size)}" fill="#333333">` +
      `${escapeXml(displayLabel(s.label))}</text>`
    return `<g class="wheel-slice" data-index="${i}">${path}${text}</g>`
  })

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(size)} ${fmt(size)}" width="${fmt(size)}" height="${fmt(size)}">` +
    groups.join('') +
    '</svg>'
  )
}
