import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from 'node:util'
import { execFileSync } from 'node:child_process'
import * as wheel from '../src/roulette-wheel.mjs'
import { buildWheelSlices, computeSpinResult, renderWheelSvg } from '../src/roulette-wheel.mjs'

// ---------------------------------------------------------------------------
// 헬퍼·픽스처 — 난수는 주입 스텁 또는 Math.random 모킹만 쓴다(실제 난수 의존 금지).
// 좌표계: 각도 0 = 12시, 시계방향 증가. 휠을 시계방향으로 total 만큼 돌리고 12시 고정 포인터를 본다.
// ---------------------------------------------------------------------------

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

const S4 = deepFreeze(['A', 'B', 'C', 'D'])
const rnd = (v) => () => v
// k 번 칸 중앙으로 보내는 난수. k / n 은 부동소수 때문에 k - 1 번 칸이 될 수 있어 쓰지 않는다.
const pick = (k, n) => () => (k + 0.5) / n
const names = (n) => Array.from({ length: n }, (_, i) => `m${i}`)

// 옳은 식: 포인터 밑에 오는 휠 좌표
const pointerOf = (total) => (360 - (total % 360)) % 360
// 틀린 해석(total % 360) — 판별력 확인용으로만 쓴다
const wrongPointerOf = (total) => total % 360

function sliceIndexAt(slices, angle) {
  const found = slices.filter((s) => s.startAngle <= angle && angle < s.endAngle)
  assert.equal(found.length, 1, `각도 ${angle} 를 포함하는 칸이 정확히 하나가 아니다`)
  return found[0].index
}

// 각도 차이(0~180). 360 경계를 넘나드는 비교용
const angDiff = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180)
const norm360 = (a) => ((a % 360) + 360) % 360

const ENTITY_FREE_AMP = /&(?!(?:amp|lt|gt|quot|#39);)/

// 5개 엔티티를 단일 패스로 되돌린다(라운드트립 검증용)
function decodeXml(s) {
  const map = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }
  return s.replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => map[m])
}

function attrsOf(text) {
  const out = {}
  for (const m of text.matchAll(/([A-Za-z][A-Za-z:-]*)="([^"]*)"/g)) out[m[1]] = m[2]
  return out
}

// 작은 토크나이저 — 태그 균형, 속성 형태, 엔티티 외 & 없음, 텍스트·속성값에 < 없음을 확인한다.
function assertWellFormed(svg) {
  const tagRe = /<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z][A-Za-z:-]*="[^"]*")*)\s*(\/?)>/y
  const stack = []
  const tagNames = new Set()
  const attrNames = new Set()
  let pos = 0
  let sawRoot = false
  while (pos < svg.length) {
    const lt = svg.indexOf('<', pos)
    const text = svg.slice(pos, lt === -1 ? svg.length : lt)
    assert.ok(!/[<>]/.test(text), `텍스트 노드에 < > 가 있다: ${inspect(text)}`)
    assert.ok(!ENTITY_FREE_AMP.test(text), `텍스트 노드에 엔티티 아닌 &: ${inspect(text)}`)
    if (stack.length === 0) assert.ok(text.trim() === '', `루트 밖 텍스트: ${inspect(text)}`)
    if (lt === -1) break
    tagRe.lastIndex = lt
    const m = tagRe.exec(svg)
    assert.ok(m, `잘못된 태그 (위치 ${lt}): ${inspect(svg.slice(lt, lt + 80))}`)
    const [, closing, name, attrText, selfClose] = m
    tagNames.add(name)
    if (closing) {
      assert.equal(stack.pop(), name, `태그 짝 불일치: ${name}`)
    } else {
      for (const am of attrText.matchAll(/\s+([A-Za-z][A-Za-z:-]*)="([^"]*)"/g)) {
        attrNames.add(am[1])
        assert.ok(!/[<>]/.test(am[2]), `속성값에 < > : ${inspect(am[2])}`)
        assert.ok(!ENTITY_FREE_AMP.test(am[2]), `속성값에 엔티티 아닌 &: ${inspect(am[2])}`)
      }
      if (stack.length === 0) {
        assert.equal(sawRoot, false, '루트가 둘 이상')
        sawRoot = true
        assert.equal(name, 'svg')
      }
      if (!selfClose) stack.push(name)
    }
    pos = tagRe.lastIndex
  }
  assert.equal(stack.length, 0, `닫히지 않은 태그: ${stack.join(',')}`)
  assert.ok(sawRoot)
  return { tagNames, attrNames }
}

const D_RE = /^M (\S+) (\S+) L (\S+) (\S+) A (\S+) (\S+) 0 ([01]) ([01]) (\S+) (\S+) Z$/

// <g class="wheel-slice" data-index="i">…</g> 를 순서대로 뽑아 기하(각도)를 복원한다.
function parseWheel(svg) {
  const groups = [...svg.matchAll(/<g class="wheel-slice" data-index="(\d+)">([\s\S]*?)<\/g>/g)]
  return groups.map((g) => {
    const body = g[2]
    const pathM = /<path\s+([^>]*?)\s*\/>/.exec(body)
    assert.ok(pathM, `path 없음: ${inspect(body)}`)
    const pathAttrs = attrsOf(pathM[1])
    const dM = D_RE.exec(pathAttrs.d)
    assert.ok(dM, `path d 형식 불일치: ${inspect(pathAttrs.d)}`)
    const num = (s) => Number(s)
    const center = { x: num(dM[1]), y: num(dM[2]) }
    const p1 = { x: num(dM[3]), y: num(dM[4]) }
    const p2 = { x: num(dM[9]), y: num(dM[10]) }
    const textM = /<text\s+([^>]*)>([\s\S]*?)<\/text>/.exec(body)
    assert.ok(textM, `text 없음: ${inspect(body)}`)
    const textAttrs = attrsOf(textM[1])
    const rotM = /^rotate\((\S+) (\S+) (\S+)\)$/.exec(textAttrs.transform)
    assert.ok(rotM, `rotate 형식 불일치: ${inspect(textAttrs.transform)}`)
    return {
      index: Number(g[1]),
      d: pathAttrs.d,
      dTokens: pathAttrs.d.split(' '),
      fill: pathAttrs.fill,
      center,
      p1,
      p2,
      rx: num(dM[5]),
      ry: num(dM[6]),
      large: Number(dM[7]),
      sweep: Number(dM[8]),
      textAttrs,
      textRaw: textM[2],
      rotate: { a: num(rotM[1]), cx: num(rotM[2]), cy: num(rotM[3]) },
      start: angleOf(p1, center),
      end: angleOf(p2, center),
    }
  })
}

function angleOf(p, c) {
  return norm360((Math.atan2(p.x - c.x, -(p.y - c.y)) * 180) / Math.PI)
}

const dist = (p, c) => Math.hypot(p.x - c.x, p.y - c.y)

// ---------------------------------------------------------------------------
// 모듈 표면
// ---------------------------------------------------------------------------

test('E1 export: 이름 있는 export 는 buildWheelSlices, computeSpinResult, renderWheelSvg 세 개뿐이다', () => {
  assert.deepEqual(Object.keys(wheel).sort(), ['buildWheelSlices', 'computeSpinResult', 'renderWheelSvg'])
  assert.equal(wheel.default, undefined)
  assert.equal(typeof buildWheelSlices, 'function')
  assert.equal(typeof computeSpinResult, 'function')
  assert.equal(typeof renderWheelSvg, 'function')
})

test('E2 DOM 이 없는 Node 에서 세 함수가 모두 동작한다', () => {
  assert.equal(typeof document, 'undefined')
  assert.equal(typeof window, 'undefined')
  const slices = buildWheelSlices(S4)
  const result = computeSpinResult(S4, { random: rnd(0.375) })
  const svg = renderWheelSvg(result.slices)
  assert.equal(slices.length, 4)
  assert.equal(typeof svg, 'string')
  assert.ok(svg.length > 0)
})

test('E3 모듈 로드는 전역·콘솔에 부작용이 없다', () => {
  // 이미 로드된 이 프로세스가 아니라 깨끗한 자식 프로세스에서 처음 로드할 때의 변화를 본다.
  const script = [
    "const log = console.log.bind(console)",
    "const before = Object.getOwnPropertyNames(globalThis)",
    "const calls = []",
    "for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = () => calls.push(k)",
    "const mod = await import(process.argv[1])",
    "const added = Object.getOwnPropertyNames(globalThis).filter((k) => !before.includes(k))",
    "log(JSON.stringify({ added, calls, keys: Object.keys(mod).sort() }))",
  ].join(';')
  const url = new URL('../src/roulette-wheel.mjs', import.meta.url).href
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script, url], { encoding: 'utf8' })
  const result = JSON.parse(stdout.trim())
  assert.deepEqual(result.keys, ['buildWheelSlices', 'computeSpinResult', 'renderWheelSvg'])
  assert.deepEqual(result.added, [])
  assert.deepEqual(result.calls, [])
})

// ---------------------------------------------------------------------------
// buildWheelSlices
// ---------------------------------------------------------------------------

test('B1 buildWheelSlices: 칸 모양과 기본 각도', () => {
  const three = buildWheelSlices(['A', 'B', 'C'])
  assert.equal(three.length, 3)
  three.forEach((s, i) => {
    assert.deepEqual(Object.keys(s).sort(), ['color', 'endAngle', 'index', 'label', 'startAngle'])
    assert.equal(s.index, i)
    assert.equal(s.label, 'ABC'[i])
    assert.match(s.color, /^#[0-9A-F]{6}$/)
  })
  assert.deepEqual(
    three.map((s) => [s.startAngle, s.endAngle]),
    [[0, 120], [120, 240], [240, 360]],
  )
  assert.deepEqual(
    buildWheelSlices(S4).map((s) => [s.startAngle, s.endAngle]),
    [[0, 90], [90, 180], [180, 270], [270, 360]],
  )
  assert.deepEqual(
    buildWheelSlices(['A', 'B']).map((s) => [s.startAngle, s.endAngle]),
    [[0, 180], [180, 360]],
  )
})

test('B2 buildWheelSlices: 2개 미만이면 RangeError', () => {
  assert.throws(() => buildWheelSlices([]), RangeError)
  assert.throws(() => buildWheelSlices(['A']), RangeError)
  assert.throws(() => buildWheelSlices([{ id: 'a', name: 'A' }]), RangeError)
  for (const items of [[], ['A'], [{ id: 'a', name: 'A' }]]) {
    try {
      buildWheelSlices(items)
      assert.fail('던져야 한다')
    } catch (err) {
      assert.equal(err instanceof TypeError, false)
      assert.equal(err instanceof RangeError, true)
    }
  }
  assert.equal(buildWheelSlices(['A', 'B']).length, 2)
})

test('B3 buildWheelSlices: 배열이 아니면 TypeError', () => {
  const bad = [
    undefined,
    null,
    {},
    'AB',
    42,
    new Set(['a', 'b']),
    { length: 2, 0: 'a', 1: 'b' },
    () => [],
  ]
  for (const items of bad) {
    assert.throws(() => buildWheelSlices(items), TypeError, inspect(items))
  }
})

test('B4 buildWheelSlices: 잘못된 원소는 TypeError (희소 배열 구멍 포함)', () => {
  const hole = ['A', 'B', 'C']
  delete hole[1]
  const bad = [
    [null, 'B'],
    ['A', undefined],
    ['A', 42],
    ['A', true],
    ['A', ['B']],
    ['A', Object.assign(['x'], { name: 'Z' })], // 배열은 name 이 있어도 객체 항목으로 인정하지 않는다
    ['A', { id: 'x' }],
    ['A', { id: 'x', name: '' }],
    ['A', { name: 42 }],
    ['A', { name: null }],
    ['A', ''],
    ['A', '   '],
    ['A', { id: 'x', name: '   ' }],
    ['A', () => 'B'],
    ['A', 'B', undefined],
    ['A', , 'C'], // eslint-disable-line no-sparse-arrays
    hole,
    new Array(3),
  ]
  for (const items of bad) {
    assert.throws(() => buildWheelSlices(items), TypeError, inspect(items))
  }
  // 대조: 같은 모양에서 잘못된 부분만 고치면 던지지 않는다
  assert.equal(buildWheelSlices(['A', { id: 'x', name: 'X' }, 'C']).length, 3)
})

test('B5 buildWheelSlices: 문자열과 { id, name } 객체를 섞어 쓸 수 있다', () => {
  const items = deepFreeze([
    '김밥',
    { id: 'ramen', name: '라면' },
    '우동',
    { name: 'id없음' },
    { id: 7, name: 'X', category: '한식' },
  ])
  const slices = buildWheelSlices(items)
  assert.deepEqual(
    slices.map((s) => s.label),
    ['김밥', '라면', '우동', 'id없음', 'X'],
  )
  slices.forEach((s, i) => {
    assert.equal(s.index, i)
    assert.deepEqual(Object.keys(s).sort(), ['color', 'endAngle', 'index', 'label', 'startAngle'])
    assert.equal(s.startAngle, (360 * i) / 5)
    assert.equal(s.endAngle, (360 * (i + 1)) / 5)
  })
})

test('B6 buildWheelSlices: 모든 n 에서 각도 합 360, 이음 정확, 마지막 endAngle 360', () => {
  for (let n = 2; n <= 200; n += 1) {
    const slices = buildWheelSlices(names(n))
    assert.equal(slices.length, n)
    assert.equal(slices[0].startAngle, 0, `n=${n}`)
    assert.equal(slices[n - 1].endAngle, 360, `n=${n} 마지막 endAngle`)
    let sum = 0
    for (let i = 0; i < n; i += 1) {
      const s = slices[i]
      if (i >= 1) assert.equal(slices[i - 1].endAngle, s.startAngle, `n=${n} i=${i} 이음`)
      assert.ok(s.endAngle > s.startAngle, `n=${n} i=${i} 폭 > 0`)
      assert.ok(Math.abs(s.endAngle - s.startAngle - 360 / n) < 1e-9, `n=${n} i=${i} 폭`)
      if (i >= 1) assert.ok(s.startAngle > slices[i - 1].startAngle, `n=${n} 순증가`)
      sum += s.endAngle - s.startAngle
    }
    assert.ok(Math.abs(sum - 360) < 1e-9, `n=${n} 합 ${sum}`)
  }
  assert.ok(Math.abs(buildWheelSlices(names(7))[0].endAngle - 360 / 7) < 1e-9)
  assert.deepEqual(
    buildWheelSlices(names(3)).map((s) => s.endAngle),
    [120, 240, 360],
  )
  assert.deepEqual(
    [0, ...buildWheelSlices(names(4)).map((s) => s.endAngle)],
    [0, 90, 180, 270, 360],
  )
})

test('B7 buildWheelSlices: 인접 칸(마지막↔첫 칸 포함) 색이 다르고 결정적이다', () => {
  for (let n = 2; n <= 100; n += 1) {
    const slices = buildWheelSlices(names(n))
    for (let i = 0; i < n; i += 1) {
      assert.match(slices[i].color, /^#[0-9A-F]{6}$/)
      assert.notEqual(slices[i].color, slices[(i + 1) % n].color, `n=${n} i=${i} 인접 색 충돌`)
    }
    assert.deepEqual(slices, buildWheelSlices(names(n)))
    const relabeled = buildWheelSlices(names(n).map((s) => `다른-${s}`))
    assert.deepEqual(
      relabeled.map((s) => s.color),
      slices.map((s) => s.color),
      `n=${n} 색은 라벨과 무관`,
    )
  }
})

test('B8 buildWheelSlices: 입력을 변경하지 않고 호출마다 새 배열·새 객체를 돌려준다', () => {
  const items = deepFreeze(['A', { id: 'b', name: 'B' }, 'C'])
  const r1 = buildWheelSlices(items)
  const r2 = buildWheelSlices(items)
  assert.notEqual(r1, r2)
  assert.notEqual(r1[0], r2[0])
  assert.deepEqual(r1, r2)
  r1[0].label = 'Z'
  r1.push({ index: 99 })
  const r3 = buildWheelSlices(items)
  assert.equal(r3.length, 3)
  assert.equal(r3[0].label, 'A')
})

test('B9 buildWheelSlices: 라벨은 원문 그대로다(trim·이스케이프·절단 없음), 중복 라벨 허용', () => {
  const labels = [' A ', 'A&B', '<b>', '😀', '가'.repeat(30)]
  const slices = buildWheelSlices(labels)
  assert.deepEqual(
    slices.map((s) => s.label),
    labels,
  )
  assert.equal(slices[4].label.length, 30)
  assert.equal(buildWheelSlices(['A', 'A']).length, 2)
})

// ---------------------------------------------------------------------------
// computeSpinResult
// ---------------------------------------------------------------------------

test('C1 computeSpinResult: 결과는 정확히 네 키이며 slices 는 buildWheelSlices 와 같다', () => {
  const result = computeSpinResult(S4, { turns: 5, random: pick(1, 4) })
  assert.deepEqual(Object.keys(result).sort(), ['slices', 'targetIndex', 'totalDegrees', 'winner'])
  assert.deepEqual(result.slices, buildWheelSlices(S4))
  assert.ok(Number.isInteger(result.targetIndex))
  assert.ok(Number.isFinite(result.totalDegrees))
})

test('C2 computeSpinResult: 손 유도 예 — n=4, 칸 1, 5바퀴 → 2025', () => {
  const r1 = computeSpinResult(S4, { turns: 5, random: rnd(0.375) })
  assert.equal(r1.targetIndex, 1)
  assert.equal(r1.winner, 'B')
  assert.equal(r1.totalDegrees, 2025)
  assert.equal(pointerOf(2025), 135)
  assert.equal(sliceIndexAt(r1.slices, pointerOf(2025)), 1)
  assert.equal(wrongPointerOf(2025), 225)
  assert.equal(sliceIndexAt(r1.slices, wrongPointerOf(2025)), 2, '틀린 해석은 다른 칸(2)을 가리킨다')

  assert.equal(computeSpinResult(S4, { turns: 5, random: rnd(0.125) }).totalDegrees, 2115)
  assert.equal(computeSpinResult(S4, { turns: 5, random: rnd(0.625) }).totalDegrees, 1935)
  assert.equal(computeSpinResult(S4, { turns: 5, random: rnd(0.875) }).totalDegrees, 1845)
})

test('C3 computeSpinResult: 모든 n·k·turns 에서 포인터가 당첨 칸 중앙을 가리킨다(방향 오류 판별)', () => {
  const ns = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 20, 36, 100]
  let checked = 0
  for (const n of ns) {
    const items = deepFreeze(names(n))
    for (let k = 0; k < n; k += 1) {
      for (const turns of [0, 1, 5, 1000]) {
        const tag = `n=${n} k=${k} turns=${turns}`
        const res = computeSpinResult(items, { turns, random: pick(k, n) })
        assert.equal(res.targetIndex, k, tag)
        assert.equal(res.winner, items[k], tag)
        const s = res.slices[k]
        const p = pointerOf(res.totalDegrees)
        assert.ok(s.startAngle <= p && p < s.endAngle, `${tag} 포인터 ${p} 가 [${s.startAngle}, ${s.endAngle}) 밖`)
        const center = (s.startAngle + s.endAngle) / 2
        assert.ok(Math.abs(p - center) < 1e-6, `${tag} 중앙 거리`)
        assert.ok(Math.min(p - s.startAngle, s.endAngle - p) > 180 / n - 1e-6, `${tag} 경계 여유`)
        // 판별력: 틀린 해석(total % 360)은 n-1-k 칸을 가리킨다
        const wrongIdx = sliceIndexAt(res.slices, wrongPointerOf(res.totalDegrees))
        assert.equal(wrongIdx, n - 1 - k, tag)
        if (n % 2 === 0 || k !== (n - 1) / 2) assert.notEqual(wrongIdx, k, `${tag} 틀린 해석이 우연히 맞음`)
        checked += 1
      }
    }
  }
  assert.ok(checked > 900, `격자가 줄었다: ${checked}`)
})

test('C4 computeSpinResult: totalDegrees 는 turns*360 초과 (turns+1)*360 미만이다', () => {
  for (const n of [2, 3, 4, 7, 12, 36]) {
    const items = names(n)
    for (let k = 0; k < n; k += 1) {
      for (const turns of [0, 1, 5, 1000]) {
        const { totalDegrees } = computeSpinResult(items, { turns, random: pick(k, n) })
        assert.ok(totalDegrees > turns * 360, `n=${n} k=${k} turns=${turns} 하한`)
        assert.ok(totalDegrees < (turns + 1) * 360, `n=${n} k=${k} turns=${turns} 상한`)
      }
    }
  }
  assert.equal(computeSpinResult(S4, { turns: 0, random: pick(1, 4) }).totalDegrees, 225)
  assert.equal(computeSpinResult(S4, { turns: 1, random: pick(1, 4) }).totalDegrees, 585)
  assert.equal(computeSpinResult(['A', 'B'], { turns: 5, random: pick(0, 2) }).totalDegrees, 2070)
  assert.equal(computeSpinResult(['A', 'B'], { turns: 5, random: pick(1, 2) }).totalDegrees, 1890)
})

test('C5 computeSpinResult: turns·random 기본값', (t) => {
  const mocked = t.mock.method(Math, 'random', () => 0.375)
  for (const options of [undefined, null, {}, { turns: undefined }, { turns: null }, { random: undefined }, { random: null }]) {
    const res = computeSpinResult(S4, options)
    assert.equal(res.totalDegrees, 2025, inspect(options))
    assert.equal(res.targetIndex, 1, inspect(options))
  }
  assert.equal(computeSpinResult(S4).totalDegrees, 2025)
  mocked.mock.mockImplementation(() => 0.999999)
  assert.equal(computeSpinResult(S4).targetIndex, 3)
  assert.equal(computeSpinResult(S4, { random: null }).targetIndex, 3)
  assert.equal(computeSpinResult(S4, { random: undefined }).targetIndex, 3)
  // random 만 주입하면 turns 기본값 5
  assert.equal(computeSpinResult(S4, { random: rnd(0.375) }).totalDegrees, 2025)
  assert.equal(computeSpinResult(S4, { turns: undefined, random: rnd(0.375) }).totalDegrees, 2025)
  assert.equal(computeSpinResult(S4, { turns: null, random: rnd(0.375) }).totalDegrees, 2025)
  // turns 0 은 5 로 바뀌지 않는다
  assert.equal(computeSpinResult(S4, { turns: 0, random: rnd(0.375) }).totalDegrees, 225)
})

test('C6 computeSpinResult: turns 검증 — 정수·0 이상·1000 이하', () => {
  const calls = []
  const spy = () => {
    calls.push(1)
    return 0.375
  }
  for (const turns of [0, 1, 5, 1000]) {
    assert.doesNotThrow(() => computeSpinResult(S4, { turns, random: spy }), `turns=${turns}`)
  }
  assert.equal(calls.length, 4)
  calls.length = 0
  for (const turns of [-1, -0.5, 1.5, 2.5, 0.5, NaN, Infinity, -Infinity, 1001]) {
    assert.throws(() => computeSpinResult(S4, { turns, random: spy }), RangeError, `turns=${turns}`)
  }
  for (const turns of ['5', true, {}, [], 5n]) {
    assert.throws(() => computeSpinResult(S4, { turns, random: spy }), TypeError, `turns=${inspect(turns)}`)
  }
  assert.equal(calls.length, 0, '오류인 경우 random 은 호출되지 않는다')
  // 소수 turns 를 막는 근거: 허용한다면 정지각이 어긋난다(칸 1 을 노렸는데 칸 3)
  const total = 2.5 * 360 + (360 - 135)
  assert.equal(total, 1125)
  assert.equal(sliceIndexAt(buildWheelSlices(S4), pointerOf(total)), 3)
})

test('C7 computeSpinResult: random 값 → 칸·정지각 (경계·범위 밖)', () => {
  const idx = (u, items = S4) => computeSpinResult(items, { random: rnd(u) }).targetIndex
  assert.equal(idx(0), 0)
  assert.equal(idx(0.2499999), 0)
  assert.equal(idx(0.25), 1)
  assert.equal(idx(0.4999), 1)
  assert.equal(idx(0.5), 2)
  assert.equal(idx(0.75), 3)
  const justBelowOne = 1 - 2 ** -53
  assert.equal(idx(justBelowOne), 3)
  // 같은 칸 안의 서로 다른 u 는 항상 같은 totalDegrees (칸 중앙 정지, 난수 1개)
  const totals = [0.25, 0.3, 0.3749, 0.4999].map((u) => computeSpinResult(S4, { random: rnd(u) }).totalDegrees)
  assert.deepEqual(new Set(totals), new Set([2025]))
  for (const n of [2, 3, 7, 100, 1000]) {
    assert.equal(idx(justBelowOne, names(n)), n - 1, `n=${n}`)
    assert.equal(idx(0, names(n)), 0, `n=${n}`)
  }
  const invalid = [1, 1.5, -0.1, -Number.MIN_VALUE, NaN, Infinity, -Infinity, '0.5', null, undefined, true, 5n]
  for (const u of invalid) {
    assert.throws(() => computeSpinResult(S4, { random: () => u }), RangeError, `u=${inspect(u)}`)
  }
})

test('C8 computeSpinResult: random 을 정확히 한 번, 인자 없이 호출하고 함수가 아니면 TypeError', () => {
  const calls = []
  const random = (...a) => {
    calls.push(a)
    return 0.3
  }
  computeSpinResult(S4, { random })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].length, 0)
  computeSpinResult(S4, { random })
  computeSpinResult(S4, { random })
  assert.equal(calls.length, 3)
  calls.length = 0
  computeSpinResult(names(100), { random })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].length, 0)
  for (const bad of [0.5, 'x', {}, true]) {
    assert.throws(() => computeSpinResult(S4, { random: bad }), TypeError, inspect(bad))
  }
})

test('C9 computeSpinResult: items·options 오류와 검증 순서', () => {
  let called = 0
  const random = () => {
    called += 1
    return 0.3
  }
  assert.throws(() => computeSpinResult(['A'], { random }), RangeError)
  assert.throws(() => computeSpinResult([], { random }), RangeError)
  assert.throws(() => computeSpinResult(undefined, { random }), TypeError)
  assert.throws(() => computeSpinResult({}, { random }), TypeError)
  assert.throws(() => computeSpinResult('AB', { random }), TypeError)
  assert.throws(() => computeSpinResult(['A', null], { random }), TypeError)
  for (const options of ['x', 5, true, []]) {
    assert.throws(() => computeSpinResult(S4, options), TypeError, inspect(options))
  }
  assert.equal(called, 0, '오류인 경우 random 은 호출되지 않는다')
  // 순서: items 가 options 보다 먼저, options 형태가 turns 보다 먼저, turns 가 random 보다 먼저
  assert.throws(() => computeSpinResult([], 'x'), RangeError)
  for (const options of [Object.assign(() => {}, { turns: 1.5 }), Object.assign([], { turns: 1.5 })]) {
    assert.throws(() => computeSpinResult(S4, options), TypeError, inspect(options))
  }
  assert.throws(() => computeSpinResult(S4, { turns: -1, random: 5 }), RangeError)
  assert.throws(() => computeSpinResult(S4, { turns: '5', random: 5 }), TypeError)
  assert.throws(() => computeSpinResult(S4, { turns: 1.5, random: () => 7 }), RangeError)
})

test('C10 computeSpinResult: winner 는 원본 항목이다(참조 동일)', () => {
  const m = deepFreeze([
    { id: 'a', name: 'A', category: '한식', price: 9000, tags: ['x'] },
    { id: 'b', name: 'B', category: '중식', price: 8000, tags: ['y'] },
    'C',
  ])
  const r0 = computeSpinResult(m, { random: pick(0, 3) })
  assert.ok(r0.winner === m[0], '같은 참조여야 한다')
  assert.equal(r0.slices[0].label, 'A')
  const r1 = computeSpinResult(m, { random: pick(1, 3) })
  assert.ok(r1.winner === m[1])
  assert.equal(r1.slices[1].label, 'B')
  const r2 = computeSpinResult(m, { random: pick(2, 3) })
  assert.equal(r2.winner, 'C')
})

test('C11 computeSpinResult: 입력을 변경하지 않고 같은 입력·같은 난수면 결과가 같다', () => {
  const items = deepFreeze(['A', { id: 'b', name: 'B' }, 'C', 'D'])
  const options = deepFreeze({ turns: 3, random: pick(1, 4) })
  const r1 = computeSpinResult(items, options)
  const r2 = computeSpinResult(items, options)
  assert.deepEqual(r1, r2)
  assert.notEqual(r1.slices, r2.slices)
  r1.slices.push({ index: 99 })
  r1.slices[0].label = 'Z'
  const r3 = computeSpinResult(items, options)
  assert.equal(r3.slices.length, 4)
  assert.equal(r3.slices[0].label, 'A')
})

// ---------------------------------------------------------------------------
// renderWheelSvg
// ---------------------------------------------------------------------------

test('V1 renderWheelSvg: SVG 문자열 구조', () => {
  const slices = buildWheelSlices(S4)
  const svg = renderWheelSvg(slices)
  assert.equal(typeof svg, 'string')
  assert.ok(svg.trim().startsWith('<svg '))
  assert.ok(svg.trim().endsWith('</svg>'))
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'))
  assert.ok(svg.includes('viewBox="0 0 320 320"'))
  assert.ok(svg.includes('width="320"'))
  assert.ok(svg.includes('height="320"'))
  const { tagNames } = assertWellFormed(svg)
  assert.deepEqual([...tagNames].sort(), ['g', 'path', 'svg', 'text'])
  const groups = [...svg.matchAll(/<g class="wheel-slice" data-index="(\d+)">/g)].map((m) => Number(m[1]))
  assert.deepEqual(groups, [0, 1, 2, 3])
  assert.equal((svg.match(/<path\b/g) ?? []).length, 4)
  assert.equal((svg.match(/<text\b/g) ?? []).length, 4)
  const parsed = parseWheel(svg)
  assert.deepEqual(
    parsed.map((p) => p.fill),
    slices.map((s) => s.color),
  )
  assert.deepEqual(
    parsed.map((p) => p.textRaw),
    ['A', 'B', 'C', 'D'],
  )
  for (const bad of [/<script/i, /<foreignObject/i, /<image/i, /href/i, /\son\w+=/i, /<polygon/i, /<circle/i]) {
    assert.ok(!bad.test(svg), `${bad} 가 있으면 안 된다`)
  }
})

test('V2 renderWheelSvg: size 기본값과 검증', () => {
  const slices = buildWheelSlices(S4)
  const base = renderWheelSvg(slices, 320)
  assert.equal(renderWheelSvg(slices), base)
  assert.equal(renderWheelSvg(slices, undefined), base)
  const s200 = renderWheelSvg(slices, 200)
  assert.ok(s200.includes('viewBox="0 0 200 200"'))
  assert.ok(s200.includes('width="200"'))
  assert.ok(s200.includes('d="M 100 100 '))
  const s640 = renderWheelSvg(slices, 640)
  assert.ok(s640.includes('d="M 320 320 '))
  for (const size of [10, 4096, 100.5]) {
    assert.doesNotThrow(() => renderWheelSvg(slices, size), `size=${size}`)
  }
  assert.ok(renderWheelSvg(slices, 100.5).includes('viewBox="0 0 100.5 100.5"'))
  for (const size of [0, -1, 9.99, 4097, NaN, Infinity, -Infinity]) {
    assert.throws(() => renderWheelSvg(slices, size), RangeError, `size=${size}`)
  }
  for (const size of ['320', null, true, {}]) {
    assert.throws(() => renderWheelSvg(slices, size), TypeError, `size=${inspect(size)}`)
  }
})

test('V3 renderWheelSvg: slices 직접 입력 검증', () => {
  const ok = deepFreeze([
    { index: 0, label: 'A', startAngle: 0, endAngle: 180, color: '#fff' },
    { index: 1, label: 'B', startAngle: 180, endAngle: 360, color: '#000' },
  ])
  assert.doesNotThrow(() => renderWheelSvg(ok))
  const noIndex = ok.map(({ label, startAngle, endAngle, color }) => ({ label, startAngle, endAngle, color }))
  assert.doesNotThrow(() => renderWheelSvg(noIndex))
  const second = (patch) => [ok[0], { ...ok[1], ...patch }]

  const typeErrors = [
    undefined,
    null,
    {},
    'ab',
    new Set([ok[0], ok[1]]),
    { length: 0 }, // 유사배열은 길이 부족(RangeError)이 아니라 형식 오류다
    [ok[0], null],
    [ok[0], 'x'],
    [ok[0], 5],
    [ok[0], []],
    second({ startAngle: '180' }),
    second({ startAngle: NaN }),
    second({ startAngle: Infinity }),
    second({ startAngle: undefined }),
    second({ endAngle: '360' }),
    second({ endAngle: NaN }),
    second({ endAngle: Infinity }),
    second({ endAngle: undefined }),
    second({ label: undefined }),
    second({ label: 5 }),
    second({ label: null }),
    second({ color: undefined }),
    second({ color: 5 }),
    second({ color: null }),
  ]
  for (const slices of typeErrors) assert.throws(() => renderWheelSvg(slices), TypeError, inspect(slices))

  const rangeErrors = [
    [],
    [ok[0]],
    [{ ...ok[0], startAngle: 0, endAngle: 360 }],
    [{ ...ok[0], startAngle: -1 }, ok[1]],
    second({ endAngle: 361 }),
    second({ startAngle: 200, endAngle: 200 }),
    second({ startAngle: 300, endAngle: 200 }),
    [{ ...ok[0], startAngle: 0, endAngle: 360 }, ok[1]],
  ]
  for (const slices of rangeErrors) assert.throws(() => renderWheelSvg(slices), RangeError, inspect(slices))
  // 빈 라벨 문자열은 허용
  assert.doesNotThrow(() => renderWheelSvg(second({ label: '' })))
})

test('V4 renderWheelSvg: 경로 기하(시작점·끝점·중심각)가 startAngle/endAngle 과 맞는다', () => {
  for (const n of [3, 4, 7, 11, 13, 36]) {
    for (const size of [320, 200]) {
      const slices = buildWheelSlices(names(n))
      const parsed = parseWheel(renderWheelSvg(slices, size))
      assert.equal(parsed.length, n)
      parsed.forEach((p, i) => {
        const tag = `n=${n} size=${size} i=${i}`
        const s = slices[i]
        const c = size / 2
        assert.ok(Math.abs(p.center.x - c) <= 0.002 && Math.abs(p.center.y - c) <= 0.002, `${tag} 중심`)
        const d1 = dist(p.p1, p.center)
        const d2 = dist(p.p2, p.center)
        assert.ok(Math.abs(d1 - d2) <= 0.004, `${tag} 두 끝점 거리`)
        assert.equal(p.rx, p.ry, `${tag} rx === ry`)
        assert.ok(Math.abs(d1 - p.rx) <= 0.002, `${tag} 끝점 거리 ≈ rx`)
        assert.ok(p.rx >= 0.3 * size && p.rx <= size / 2, `${tag} 반지름 범위 ${p.rx}`)
        assert.ok(angDiff(p.start, s.startAngle) < 0.01, `${tag} 시작각 ${p.start} vs ${s.startAngle}`)
        assert.ok(angDiff(p.end, s.endAngle) < 0.01, `${tag} 끝각 ${p.end} vs ${s.endAngle}`)
        assert.equal(p.sweep, 1, `${tag} sweep`)
        assert.equal(p.large, s.endAngle - s.startAngle > 180 ? 1 : 0, `${tag} large`)
        // 라벨: 중심에서 칸 중앙 방향으로 뻗는 방사형
        const mid = (s.startAngle + s.endAngle) / 2
        assert.ok(angDiff(p.rotate.a + 90, mid) < 0.01, `${tag} 라벨 회전 ${p.rotate.a} vs 중앙 ${mid}`)
        assert.equal(p.rotate.cx, c, `${tag} 회전 중심 x`)
        assert.equal(p.rotate.cy, c, `${tag} 회전 중심 y`)
        const ax = Number(p.textAttrs.x)
        assert.ok(ax > c && ax - c <= p.rx, `${tag} 라벨 앵커 ${ax}`)
        assert.equal(Number(p.textAttrs.y), c, `${tag} 라벨 y`)
      })
    }
  }
  // 12시·3시 방향 감각 확인: 4칸의 첫 칸은 12시 → 3시 사분면(오른쪽 위)
  const q = parseWheel(renderWheelSvg(buildWheelSlices(S4)))[0]
  assert.ok(Math.abs(q.p1.x - 160) <= 0.002 && q.p1.y < 160, '시작점은 정확히 위(12시)')
  assert.ok(q.p2.x > 160 && Math.abs(q.p2.y - 160) <= 0.002, '끝점은 정확히 오른쪽(3시)')
})

test('V5 renderWheelSvg: n=2 반원과 호 플래그', () => {
  const [first, second] = parseWheel(renderWheelSvg(buildWheelSlices(['A', 'B'])))
  const c = 160
  const near = (a, b) => Math.abs(a - b) <= 0.002
  assert.ok(near(first.p1.x, c) && near(first.p1.y, c - first.rx), '첫 칸 시작점 = 위')
  assert.ok(near(first.p2.x, c) && near(first.p2.y, c + first.rx), '첫 칸 끝점 = 아래')
  assert.ok(near(first.p2.y - first.p1.y, 2 * first.rx), '지름')
  assert.equal(first.large, 0)
  assert.equal(first.sweep, 1)
  assert.ok(near(second.p1.x, c) && near(second.p1.y, c + second.rx), '둘째 칸 시작점 = 아래')
  assert.ok(near(second.p2.x, c) && near(second.p2.y, c - second.rx), '둘째 칸 끝점 = 위')
  assert.equal(second.large, 0)
  assert.equal(second.sweep, 1)

  const mk = (e1) => [
    { index: 0, label: 'A', startAngle: 0, endAngle: e1, color: '#aaa' },
    { index: 1, label: 'B', startAngle: e1, endAngle: 360, color: '#bbb' },
  ]
  const flags = (e1) => parseWheel(renderWheelSvg(mk(e1))).map((p) => p.large)
  assert.deepEqual(flags(181), [1, 0])
  assert.deepEqual(flags(180), [0, 0])
  assert.deepEqual(flags(270), [1, 0])
  assert.deepEqual(flags(179), [0, 1])
})

test('V6 세 함수 관통: SVG 기하를 12시로 돌렸을 때 당첨 칸이 포인터 아래에 온다', () => {
  for (const n of [2, 3, 4, 7, 12]) {
    const items = names(n)
    for (let k = 0; k < n; k += 1) {
      const tag = `n=${n} k=${k}`
      const r = computeSpinResult(items, { turns: 5, random: pick(k, n) })
      const parsed = parseWheel(renderWheelSvg(r.slices))
      assert.equal(parsed.length, n)
      const widthOf = (p) => ((p.end - p.start) % 360 + 360) % 360
      const under = (sign) =>
        parsed.filter((p) => {
          const s = norm360(p.start + sign * r.totalDegrees)
          return norm360(0 - s) < widthOf(p)
        })
      const cw = under(+1)
      assert.equal(cw.length, 1, `${tag} 시계방향 회전 후 12시 밑 칸 수`)
      assert.equal(cw[0].index, r.targetIndex, `${tag} 시계방향`)
      assert.equal(cw[0].index, k, tag)
      const midScreen = norm360(cw[0].start + widthOf(cw[0]) / 2 + r.totalDegrees)
      assert.ok(angDiff(midScreen, 0) < 0.01, `${tag} 칸 중앙이 12시 에서 ${midScreen}`)
      // 판별력: 반시계로 돌리면 짝수 n 에서는 항상 다른 칸이다
      const ccw = under(-1)
      assert.equal(ccw.length, 1, `${tag} 반시계 12시 밑 칸 수`)
      if (n % 2 === 0 || k !== (n - 1) / 2) assert.notEqual(ccw[0].index, k, `${tag} 반시계로 돌려도 맞으면 판별력이 없다`)
    }
  }
})

test('V7 renderWheelSvg: 라벨의 XML 특수문자 5개 이스케이프', () => {
  const textOf = (label) => parseWheel(renderWheelSvg(buildWheelSlices([label, 'x'])))[0].textRaw
  assert.equal(textOf('&'), '&amp;')
  assert.equal(textOf('<'), '&lt;')
  assert.equal(textOf('>'), '&gt;')
  assert.equal(textOf('"'), '&quot;')
  assert.equal(textOf("'"), '&#39;')
  assert.equal(textOf('A&B'), 'A&amp;B')
  assert.equal(textOf('<b>x</b>'), '&lt;b&gt;x&lt;/b&gt;')
  assert.equal(textOf('a&b<c>"\''), 'a&amp;b&lt;c&gt;&quot;&#39;')
  // 이중 이스케이프 없음: 라벨은 텍스트 데이터다
  assert.equal(textOf('&amp;'), '&amp;amp;')
  assert.equal(textOf('&lt;'), '&amp;lt;')

  const labels = ['&', '<', '>', '"', "'", 'A&B', '<b>x</b>', '&amp;', '&lt;', 'a&b<c>"\'', '<script>', '</text><script>alert(1)</script>']
  const svg = renderWheelSvg(buildWheelSlices(labels))
  assert.ok(!svg.includes('<b>'))
  assert.ok(!svg.includes('<script'))
  assert.ok(!/<\/text><script/.test(svg))
  assert.ok(!ENTITY_FREE_AMP.test(svg), '엔티티가 아닌 & 가 남아 있다')
  assert.equal((svg.match(/<text\b/g) ?? []).length, labels.length)
  assertWellFormed(svg)
  // 라운드트립(8자 이내 라벨)
  const short = labels.filter((l) => [...l].length <= 8)
  const parsed = parseWheel(renderWheelSvg(buildWheelSlices(short)))
  parsed.forEach((p, i) => assert.equal(decodeXml(p.textRaw), short[i]))
  // 주입 시도는 자르기 뒤에도 구조를 못 깬다
  const inj = parseWheel(renderWheelSvg(buildWheelSlices(['</text><script>alert(1)</script>', 'x'])))
  assert.equal(inj[0].textRaw, '&lt;/text&gt;…')
})

test('V8 renderWheelSvg: color 가 속성 밖으로 탈출하지 못한다', () => {
  const evils = ['red" onload="alert(1)', '"><script>x</script>', "a'b", '<>&']
  for (const evil of evils) {
    const slices = buildWheelSlices(['A', 'B', 'C']).map((s, i) => (i === 0 ? { ...s, color: evil } : s))
    const svg = renderWheelSvg(slices)
    const { attrNames } = assertWellFormed(svg)
    assert.ok(!attrNames.has('onload'), evil)
    assert.ok(!svg.includes('<script'), evil)
    const parsed = parseWheel(svg)
    assert.equal(decodeXml(parsed[0].fill), evil)
    assert.equal(parsed.length, 3)
    for (const p of parsed) assert.ok(D_RE.test(p.d), `d 는 숫자뿐: ${p.d}`)
  }
})

test('V9 renderWheelSvg: XML 1.0 비허용 제어문자는 제거하고 정상 문자는 유지한다', () => {
  const textOf = (label) => parseWheel(renderWheelSvg(buildWheelSlices([label, 'x'])))[0].textRaw
  assert.equal(textOf('a\u0000b\u0001c\u000Bd\u001Fe\uFFFEf\uFFFF'), 'abcdef')
  assert.equal(textOf('p\u0008q\u000Cr\u000Es'), 'pqrs')
  assert.equal(textOf('x\ud83dy'), 'xy')
  assert.equal(textOf('x\udc00y'), 'xy')
  const dirty = ['a\u0000b\u0001c\u000Bd\u001Fe\uFFFEf\uFFFF', 'x\ud83dy', 'p\u0008q\u000Cr\u000Es']
  const svg = renderWheelSvg(buildWheelSlices([...dirty, 'ok']))
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(svg))
  assert.ok(!/\p{Cs}/u.test(svg))
  assertWellFormed(svg)
  // 유지: 탭·이모지·한글
  assert.equal(textOf('a\tb'), 'a\tb')
  assert.equal(textOf('a\nb\rc'), 'a\nb\rc')
  assert.equal(textOf('😀ok'), '😀ok')
  assert.equal(textOf('한글'), '한글')
  // 제거 뒤 비어도 구조는 유지된다
  const emptied = renderWheelSvg(buildWheelSlices(['\u0000', 'x']))
  assert.ok(emptied.includes('></text>'))
  assert.equal(parseWheel(emptied)[0].textRaw, '')
  assertWellFormed(emptied)
})

test('V10 renderWheelSvg: 긴 라벨은 이스케이프 전에, 코드포인트 단위로 줄인다', () => {
  const textOf = (label) => parseWheel(renderWheelSvg(buildWheelSlices([label, 'x'])))[0].textRaw
  assert.equal(textOf('ABCDEFGH'), 'ABCDEFGH')
  assert.equal(textOf('ABCDEFGHI'), 'ABCDEFG…')
  assert.equal(textOf('가나다라마바사아자'), '가나다라마바사…')
  assert.equal(textOf('😀'.repeat(9)), '😀'.repeat(7) + '…')
  assert.equal(textOf('😀'.repeat(8)), '😀'.repeat(8))
  assert.match(textOf('&'.repeat(9)), /^(&amp;){7}…$/)
  assert.equal(textOf('a<'.repeat(5)), 'a&lt;a&lt;a&lt;a…')
  assert.equal(textOf('&'.repeat(8)), '&amp;'.repeat(8))
  const svg = renderWheelSvg(buildWheelSlices(['😀'.repeat(9), '&'.repeat(9), 'a<'.repeat(5)]))
  assert.ok(!/\p{Cs}/u.test(svg))
  assertWellFormed(svg)
  // build 의 label 은 원문 그대로
  assert.equal(buildWheelSlices(['ABCDEFGHIJ', 'x'])[0].label, 'ABCDEFGHIJ')
})

test('V11 renderWheelSvg: 결정적이고 입력을 변경하지 않으며 수치가 유한하다', (t) => {
  const slices = deepFreeze(buildWheelSlices(S4))
  assert.equal(renderWheelSvg(slices), renderWheelSvg(slices))
  // 시각·난수가 출력에 섞이면 호출마다 값이 달라지도록 모킹해도 같은 문자열이어야 한다
  let tick = 0
  t.mock.method(Math, 'random', () => (tick += 0.1234567) % 1)
  t.mock.method(Date, 'now', () => (tick += 1000))
  assert.equal(renderWheelSvg(slices), renderWheelSvg(slices))
  assert.equal(renderWheelSvg(slices, 200), renderWheelSvg(slices, 200))
  for (const size of [10, 320, 4096]) {
    for (const n of [2, 7, 36]) {
      const svg = renderWheelSvg(buildWheelSlices(names(n)), size)
      for (const bad of ['NaN', 'Infinity', 'undefined', 'null', '[object']) {
        assert.ok(!svg.includes(bad), `size=${size} n=${n} 에 ${bad}`)
      }
      assert.ok(!/-0(?![\d.])/.test(svg), `size=${size} n=${n} 에 -0`)
      assert.ok(!/\de[+-]?\d/i.test(svg.replace(/#[0-9A-Fa-f]{6}/g, '')), '지수 표기')
      for (const p of parseWheel(svg)) {
        const nums = p.dTokens.filter((tk) => /^[-\d.]/.test(tk))
        assert.ok(nums.length >= 8)
        for (const tk of nums) {
          assert.match(tk, /^-?\d+(\.\d{1,3})?$/, `d 토큰 ${tk}`)
          assert.ok(Number.isFinite(Number(tk)))
        }
      }
    }
  }
  // 반올림 결과가 -0 이 되는 값(회전각 -0.0003)에서도 "-0" 이 나오지 않는다
  const tiny = [
    { index: 0, label: 'a', startAngle: 0, endAngle: 89.9996, color: '#111' },
    { index: 1, label: 'b', startAngle: 89.9996, endAngle: 89.9998, color: '#222' },
    { index: 2, label: 'c', startAngle: 89.9998, endAngle: 360, color: '#333' },
  ]
  const svg = renderWheelSvg(tiny)
  assert.ok(!/-0(?![\d.])/.test(svg), '"-0" 이 출력됐다')
  assertWellFormed(svg)
  assert.equal(parseWheel(svg)[1].rotate.a, 0)
})

test('V12 renderWheelSvg: 큰 n 도 뷰박스 안에 그려지고 칸 수가 맞는다', () => {
  const size = 320
  const slices = buildWheelSlices(names(100))
  const svg = renderWheelSvg(slices, size)
  assertWellFormed(svg)
  assert.equal((svg.match(/<path\b/g) ?? []).length, 100)
  assert.equal((svg.match(/<text\b/g) ?? []).length, 100)
  const parsed = parseWheel(svg)
  assert.equal(parsed.length, 100)
  parsed.forEach((p, i) => {
    for (const pt of [p.center, p.p1, p.p2]) {
      assert.ok(pt.x >= 0 && pt.x <= size && pt.y >= 0 && pt.y <= size, `i=${i} 뷰박스 밖`)
    }
    assert.ok(angDiff(p.start, slices[i].startAngle) < 0.01, `i=${i} 시작각`)
    assert.ok(angDiff(p.end, slices[i].endAngle) < 0.01, `i=${i} 끝각`)
    assert.equal(p.large, 0)
    assert.equal(p.sweep, 1)
  })
  const p36 = parseWheel(renderWheelSvg(buildWheelSlices(names(36))))
  assert.ok(angDiff(p36[35].end, 0) < 0.01, '마지막 칸은 12시에서 끝난다')
  assert.ok(angDiff(p36[0].start, 0) < 0.01, '첫 칸은 12시에서 시작한다')
})
