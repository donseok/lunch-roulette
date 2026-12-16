// 점심 룰렛 & 더치페이 웹앱 조립 (TSK-02-01)
// WP-01 의 4모듈을 그대로 import 하는 얇은 접착층이다.
// 입력 번역·추첨 계획·정산 계산·기록 입력은 DOM 없이 Node 에서 import 할 수 있는 순수 함수이고,
// DOM 은 initApp(document, deps) 한 곳에만 있다. 난수·저장소·시계·타이머·모션 설정은 deps 로 주입한다.

import { DEFAULT_MENUS, filterMenus, pickWeightedMenu } from './menu-engine.mjs'
import { buildWheelSlices, computeSpinResult, renderWheelSvg } from './roulette-wheel.mjs'
import { splitBill, settleTransfers } from './split-bill.mjs'
import { createHistoryStore } from './history-store.mjs'

export const SPIN_MS = 4000
export const SPIN_TURNS = 5
export const SPIN_FALLBACK_MARGIN_MS = 300
export const RECENT_LIMIT = 3
export const HISTORY_LIST_LIMIT = 5
export const TOP_LIMIT = 3
export const MAX_PARTICIPANTS = 20
export const DEFAULT_PARTICIPANT_COUNT = 4
export const BILL_UNIT = 100

// index.html 에 정확히 한 번씩, 이것만 존재해야 한다(시험 A1).
export const ELEMENT_IDS = Object.freeze({
  roulettePanel: 'roulette-panel',
  billPanel: 'bill-panel',
  historyPanel: 'history-panel',
  filterCategory: 'filter-category',
  filterBudget: 'filter-budget',
  filterError: 'filter-error',
  candidateCount: 'candidate-count',
  wheelBox: 'wheel-box',
  wheelPointer: 'wheel-pointer',
  wheelRotor: 'wheel-rotor',
  wheelEmpty: 'wheel-empty',
  wheelSingle: 'wheel-single',
  spinBtn: 'spin-btn',
  result: 'result',
  recordBtn: 'record-btn',
  recordStatus: 'record-status',
  billRows: 'bill-rows',
  billAdd: 'bill-add',
  billTotal: 'bill-total',
  billTotalHint: 'bill-total-hint',
  billApplySuggest: 'bill-apply-suggest',
  billCalc: 'bill-calc',
  billErrors: 'bill-errors',
  billEmpty: 'bill-empty',
  billResult: 'bill-result',
  billSummary: 'bill-summary',
  billTableBody: 'bill-table-body',
  transferList: 'transfer-list',
  transferEmpty: 'transfer-empty',
  historyRecent: 'history-recent',
  historyRecentEmpty: 'history-recent-empty',
  historyTop: 'history-top',
  historyTopEmpty: 'history-top-empty',
  storageNote: 'storage-note',
})

// ---------------------------------------------------------------------------
// 입력 번역 — Number('') === 0, Number('0x10') === 16 이므로 Number(text) 를 직접 쓰지 않는다.
// ---------------------------------------------------------------------------

const EMPTY = Object.freeze({ kind: 'empty' })
const INVALID = Object.freeze({ kind: 'invalid' })

export function parseWholeNumber(text) {
  if (text === undefined || text === null) return EMPTY
  if (typeof text !== 'string') return INVALID
  const trimmed = text.trim()
  if (trimmed === '') return EMPTY
  let digits
  if (/^\d+$/.test(trimmed)) digits = trimmed
  else if (/^\d{1,3}(,\d{3})+$/.test(trimmed)) digits = trimmed.replaceAll(',', '')
  else return INVALID
  const value = Number(digits)
  if (!Number.isSafeInteger(value)) return INVALID
  return { kind: 'value', value }
}

export function parseWeight(text) {
  if (text === undefined || text === null) return EMPTY
  if (typeof text !== 'string') return INVALID
  const trimmed = text.trim()
  if (trimmed === '') return EMPTY
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return INVALID
  const value = Number(trimmed)
  if (!Number.isFinite(value) || !(value > 0)) return INVALID
  return { kind: 'value', value }
}

export function translateFilter({ category, budgetText } = {}) {
  const options = {}
  if (typeof category === 'string' && category !== '') options.category = category
  const budget = parseWholeNumber(budgetText)
  if (budget.kind === 'invalid') {
    return { ok: false, message: '예산은 0 이상의 숫자로 입력하세요. 예: 10000' }
  }
  if (budget.kind === 'value') options.maxPrice = budget.value
  return { ok: true, options }
}

export function categoriesOf(menus) {
  const seen = []
  for (const menu of menus) {
    if (!seen.includes(menu.category)) seen.push(menu.category)
  }
  return seen
}

export function getCandidates(menus, filterInput) {
  const translated = translateFilter(filterInput)
  if (!translated.ok) return { ok: false, message: translated.message, candidates: [] }
  return { ok: true, candidates: filterMenus(menus, translated.options) }
}

export function sameCandidates(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id) return false
  }
  return true
}

// ---------------------------------------------------------------------------
// 추첨 계획 — 당첨은 pickWeightedMenu(최근 메뉴 감점)가 정하고, 휠은 그 칸의 중앙에 세운다.
// 화면에 표시된 당첨 = 포인터가 가리키는 칸 = 기록되는 메뉴가 candidates[k] 한 객체로 묶인다.
// ---------------------------------------------------------------------------

export function planSpin({ candidates, recentIds, random, turns = SPIN_TURNS }) {
  if (candidates.length === 0) return { kind: 'empty' }
  if (candidates.length === 1) return { kind: 'single', winner: candidates[0] }

  const picked = pickWeightedMenu(candidates, { recentIds, random })
  const k = candidates.indexOf(picked)
  const n = candidates.length
  const result = computeSpinResult(candidates, { turns, random: () => (k + 0.5) / n })
  if (result.targetIndex !== k || result.winner !== picked) throw new Error('내부 불일치')
  return { kind: 'spin', candidates, winner: picked, targetIndex: k, totalDegrees: result.totalDegrees, slices: result.slices }
}

// 항상 시계방향으로 누적한다: 현재 각도를 다음 360 의 배수로 올린 뒤 이번 회전량을 더한다.
export function nextRotation(current, totalDegrees) {
  return Math.ceil(current / 360) * 360 + totalDegrees
}

// ---------------------------------------------------------------------------
// 총액 자동 채움
// ---------------------------------------------------------------------------

export function suggestTotal(menu, headcount) {
  if (menu === null || menu === undefined || typeof menu.price !== 'number') return null
  if (!Number.isInteger(headcount) || headcount < 1) return null
  return menu.price * headcount
}

export function resolveTotalText({ currentText, userEdited, menu, headcount }) {
  const blank = String(currentText ?? '').trim() === ''
  const edited = blank ? false : userEdited === true
  if (edited) return { text: currentText, userEdited: true }
  const suggested = suggestTotal(menu, headcount)
  if (suggested !== null) return { text: String(suggested), userEdited: false }
  return { text: currentText, userEdited: edited }
}

// ---------------------------------------------------------------------------
// 정산 입력·계산
// ---------------------------------------------------------------------------

export function buildBillInput({ participants, payerId, totalText }) {
  const errors = []
  const list = Array.isArray(participants) ? participants : []
  if (list.length === 0) errors.push({ field: 'participants', message: '참가자가 한 명 이상 있어야 합니다' })

  const seen = new Set()
  const cleaned = []
  list.forEach((p, index) => {
    const label = `참가자 ${index + 1}`
    const name = String(p.name ?? '').trim()
    if (name === '') {
      errors.push({ field: 'name', participantId: p.id, message: `${label}: 이름을 입력하세요` })
    } else if (seen.has(name)) {
      errors.push({ field: 'name', participantId: p.id, message: `${label}: 이름이 중복됩니다 (${name})` })
    } else {
      seen.add(name)
    }
    const weight = parseWeight(p.weightText)
    if (weight.kind === 'invalid') {
      errors.push({ field: 'weight', participantId: p.id, message: `${label}: 가중치는 0보다 큰 숫자로 입력하세요. 예: 1, 1.5` })
    }
    cleaned.push({ id: p.id, name, weight })
  })

  const payer = cleaned.find((p) => p.id === payerId)
  if (list.length > 0 && payer === undefined) errors.push({ field: 'payer', message: '결제한 사람을 선택하세요' })

  const total = parseWholeNumber(totalText)
  if (total.kind === 'empty') errors.push({ field: 'total', message: '총액을 입력하세요' })
  else if (total.kind === 'invalid') errors.push({ field: 'total', message: '총액은 숫자로 입력하세요. 예: 36000' })
  else if (total.value < 1) errors.push({ field: 'total', message: '총액은 1원 이상이어야 합니다' })

  if (errors.length > 0) return { ok: false, errors }

  return {
    ok: true,
    total: total.value,
    payerName: payer.name,
    participants: cleaned.map((p) => {
      const entry = { name: p.name }
      if (p.weight.kind === 'value') entry.weight = p.weight.value
      entry.paid = p.id === payerId ? total.value : 0
      return entry
    }),
  }
}

export function computeSettlement(input) {
  const built = buildBillInput(input)
  if (!built.ok) return built
  try {
    // 정산 수치는 모듈 결과를 그대로 쓴다. 앱이 다시 계산하지 않는다.
    const rows = splitBill(built.participants, built.total, { unit: BILL_UNIT })
    const transfers = settleTransfers(rows)
    return { ok: true, total: built.total, headcount: built.participants.length, payerName: built.payerName, rows, transfers }
  } catch (err) {
    if (err instanceof TypeError || err instanceof RangeError) {
      return { ok: false, errors: [{ field: 'form', message: err.message }] }
    }
    throw err
  }
}

// ---------------------------------------------------------------------------
// 기록 입력·서식
// ---------------------------------------------------------------------------

export function buildHistoryInput({ menu, totalText, headcount, date }) {
  const input = { menuId: menu.id, menuName: menu.name, category: menu.category }
  const total = parseWholeNumber(totalText)
  if (total.kind === 'value') input.totalAmount = total.value
  if (Number.isInteger(headcount) && headcount >= 1) input.headcount = headcount
  if (date !== undefined) input.date = date
  return input
}

export function describeStoreError(err) {
  if (err instanceof TypeError) return `기록 내용이 올바르지 않습니다: ${err.message}`
  return '기록을 저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.'
}

export function formatWon(n) {
  if (!Number.isFinite(n)) return `${String(n)}원`
  const grouped = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${n < 0 ? '-' : ''}${grouped}원`
}

const pad2 = (n) => String(n).padStart(2, '0')

export function formatEntry(entry) {
  const d = new Date(entry.date)
  const when = `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const parts = [when, entry.category, `${entry.headcount}명`]
  if (entry.totalAmount > 0) parts.push(formatWon(entry.totalAmount))
  return { title: entry.menuName, meta: parts.join(' · ') }
}

// ---------------------------------------------------------------------------
// 브라우저 의존성
// ---------------------------------------------------------------------------

export function getBrowserStorage(globalObj = globalThis) {
  try {
    const storage = globalObj.localStorage
    return storage === undefined || storage === null ? null : storage
  } catch {
    return null
  }
}

export function createBrowserDeps(globalObj = globalThis) {
  const storage = getBrowserStorage(globalObj)
  let history
  let storageFallback = storage === null
  try {
    history = createHistoryStore(storage)
  } catch {
    history = createHistoryStore()
    storageFallback = true
  }
  return {
    history,
    random: () => Math.random(),
    now: () => Date.now(),
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) },
    reducedMotion: () => globalObj.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true,
    storageFallback,
  }
}

// ---------------------------------------------------------------------------
// DOM 배선 — doc 의 표면은 getElementById·createElement 와 요소의 기본 속성·메서드로 한정한다
// (이벤트 위임·closest·querySelector·classList 는 쓰지 않는다: 행마다 리스너를 직접 단다).
// 사용자 텍스트는 textContent/value/setAttribute 로만 넣고, innerHTML 에는 renderWheelSvg 결과와 '' 만 쓴다.
// ---------------------------------------------------------------------------

const SPIN_EASING = 'cubic-bezier(.17,.67,.12,.99)'
const NO_PLAN_HINT = '메뉴가 정해지면 추천 금액이 표시됩니다.'

export function initApp(doc, deps = {}) {
  const el = {}
  for (const [key, id] of Object.entries(ELEMENT_IDS)) {
    const node = doc.getElementById(id)
    if (node === null || node === undefined) throw new Error(`필수 요소 #${id} 를 찾을 수 없습니다`)
    el[key] = node
  }

  const menus = deps.menus ?? DEFAULT_MENUS
  const history = deps.history ?? createHistoryStore()
  const random = deps.random ?? (() => Math.random())
  const now = deps.now ?? (() => Date.now())
  const timers = deps.timers ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) }
  const reducedMotion = deps.reducedMotion ?? (() => false)
  const storageFallback = deps.storageFallback ?? false
  const spinMs = deps.spinMs ?? SPIN_MS

  const state = {
    filter: { category: '', budgetText: '' },
    candidates: [],
    filterError: '',
    rotation: 0,
    spinning: false,
    lastResult: null,
    recorded: false,
    lastPlan: null,
    participants: [],
    payerId: null,
    totalText: '',
    totalUserEdited: false,
    billCalculated: false,
  }
  let nextParticipantId = 1
  let shownErrors = []
  let pendingSpin = null
  let spinToken = 0
  const rowRefs = new Map()

  // ----- 공통 표시 -----

  function showRecordStatus(text, kind) {
    el.recordStatus.textContent = text
    el.recordStatus.className = kind === 'ok' ? 'msg-ok' : kind === 'error' ? 'msg-error' : 'muted'
  }

  function syncControls() {
    const busy = state.spinning
    el.spinBtn.disabled = busy || state.candidates.length === 0
    el.spinBtn.textContent = busy ? '돌리는 중…' : '룰렛 돌리기'
    el.filterCategory.disabled = busy
    el.filterBudget.disabled = busy
    el.recordBtn.disabled = busy || state.lastResult === null || state.recorded
    el.recordBtn.textContent = state.recorded ? '기록 완료' : '오늘 점심으로 기록'
    el.wheelBox.setAttribute('aria-busy', busy ? 'true' : 'false')
  }

  function renderWheelStatus() {
    const count = state.candidates.length
    const hasError = state.filterError !== ''
    el.filterError.textContent = state.filterError
    el.filterError.hidden = !hasError
    el.candidateCount.textContent = hasError ? '' : `후보 ${count}개`
    const showWheel = count >= 2
    el.wheelBox.hidden = !showWheel
    el.wheelRotor.hidden = !showWheel
    el.wheelPointer.hidden = !showWheel
    if (hasError) el.wheelEmpty.textContent = '예산 입력을 확인하세요.'
    else if (count === 0) el.wheelEmpty.textContent = '조건에 맞는 메뉴가 없습니다. 분류나 예산을 바꿔 보세요.'
    el.wheelEmpty.hidden = !(hasError || count === 0)
    const showSingle = !hasError && count === 1
    if (showSingle) el.wheelSingle.textContent = `후보가 1개뿐이라 바로 정해집니다: ${state.candidates[0].name}`
    el.wheelSingle.hidden = !showSingle
  }

  // 새 휠은 옛 각도에서 시작하거나 되감기지 않아야 한다: 전이를 끄고 각도를 0 으로 되돌린 뒤
  // 강제 리플로로 확정하고 나서야 전이를 복구한다.
  function resetWheel() {
    state.rotation = 0
    el.wheelRotor.style.transition = 'none'
    el.wheelRotor.style.transform = 'rotate(0deg)'
    if (state.candidates.length >= 2) {
      el.wheelRotor.innerHTML = renderWheelSvg(buildWheelSlices(state.candidates))
    } else {
      el.wheelRotor.innerHTML = ''
    }
    el.wheelRotor.getBoundingClientRect()
    el.wheelRotor.style.transition = ''

    state.lastResult = null
    state.lastPlan = null
    state.recorded = false
    el.result.textContent = ''
    delete el.result.dataset.menuId
    showRecordStatus('', 'muted')
    updateSuggestion()
  }

  // ----- 필터 -----

  function applyFilter(force = false) {
    const found = getCandidates(menus, state.filter)
    const changed = force || !sameCandidates(state.candidates, found.candidates)
    state.filterError = found.ok ? '' : found.message
    state.candidates = found.candidates
    if (changed) resetWheel()
    renderWheelStatus()
    syncControls()
  }

  function onFilterChange() {
    if (state.spinning) {
      el.filterCategory.value = state.filter.category
      el.filterBudget.value = state.filter.budgetText
      return
    }
    state.filter = { category: el.filterCategory.value, budgetText: el.filterBudget.value }
    applyFilter()
  }

  // ----- 스핀 -----

  function finishSpin(menu) {
    state.lastResult = menu
    state.recorded = false
    el.result.textContent = `오늘의 메뉴는 ${menu.name}! (${menu.category} · ${formatWon(menu.price)})`
    el.result.dataset.menuId = menu.id
    showRecordStatus('', 'muted')
    autoFillTotal()
    syncControls()
  }

  // transitionend 와 타이머 중 먼저 오는 쪽이 한 번만 처리한다(토큰으로 중복 차단).
  function completeSpin(token) {
    if (pendingSpin === null || pendingSpin.token !== token) return
    const { target, plan, timerId } = pendingSpin
    pendingSpin = null
    if (timerId !== null) timers.clearTimeout(timerId)
    state.rotation = target
    state.spinning = false
    finishSpin(plan.winner)
  }

  function onSpin() {
    if (state.spinning) return
    const plan = planSpin({ candidates: state.candidates, recentIds: history.recentMenuIds(RECENT_LIMIT), random })
    if (plan.kind === 'empty') return

    state.lastResult = null
    state.recorded = false
    delete el.result.dataset.menuId
    showRecordStatus('', 'muted')

    if (plan.kind === 'single') {
      state.lastPlan = null
      finishSpin(plan.winner)
      return
    }

    state.lastPlan = { targetIndex: plan.targetIndex, totalDegrees: plan.totalDegrees }
    state.spinning = true
    el.result.textContent = '돌리는 중…'
    syncControls()
    updateSuggestion()

    const target = nextRotation(state.rotation, plan.totalDegrees)
    spinToken += 1
    pendingSpin = { token: spinToken, plan, target, timerId: null }
    const { token } = pendingSpin

    if (reducedMotion()) {
      el.wheelRotor.style.transition = 'none'
      el.wheelRotor.style.transform = `rotate(${target}deg)`
      completeSpin(token)
      return
    }
    el.wheelRotor.getBoundingClientRect()
    el.wheelRotor.style.transition = `transform ${spinMs}ms ${SPIN_EASING}`
    el.wheelRotor.style.transform = `rotate(${target}deg)`
    pendingSpin.timerId = timers.setTimeout(() => completeSpin(token), spinMs + SPIN_FALLBACK_MARGIN_MS)
  }

  function onTransitionEnd(event) {
    if (event.target !== el.wheelRotor || event.propertyName !== 'transform') return
    if (pendingSpin !== null) completeSpin(pendingSpin.token)
  }

  // ----- 기록 -----

  function renderHistory() {
    const entries = history.listEntries().slice(0, HISTORY_LIST_LIMIT)
    const recent = entries.map((entry) => {
      const { title, meta } = formatEntry(entry)
      const li = doc.createElement('li')
      const titleSpan = doc.createElement('span')
      titleSpan.className = 'title'
      titleSpan.textContent = title
      const metaSpan = doc.createElement('span')
      metaSpan.className = 'meta'
      metaSpan.textContent = meta
      li.append(titleSpan, metaSpan)
      return li
    })
    el.historyRecent.replaceChildren(...recent)
    el.historyRecentEmpty.hidden = entries.length > 0

    const tops = history.topMenus(TOP_LIMIT)
    const ranked = tops.map((item) => {
      const li = doc.createElement('li')
      const nameSpan = doc.createElement('span')
      nameSpan.className = 'title'
      nameSpan.textContent = item.menuName
      const countSpan = doc.createElement('span')
      countSpan.className = 'meta'
      countSpan.textContent = `${item.count}회`
      li.append(nameSpan, countSpan)
      return li
    })
    el.historyTop.replaceChildren(...ranked)
    el.historyTopEmpty.hidden = tops.length > 0
  }

  function onRecord() {
    if (state.spinning || state.lastResult === null || state.recorded) return
    const menu = state.lastResult
    try {
      history.addEntry(buildHistoryInput({ menu, totalText: el.billTotal.value, headcount: state.participants.length, date: new Date(now()) }))
      state.recorded = true
      showRecordStatus(`기록했습니다: ${menu.name}`, 'ok')
    } catch (err) {
      showRecordStatus(describeStoreError(err), 'error')
    }
    renderHistory()
    syncControls()
  }

  // ----- 총액 -----

  function updateSuggestion() {
    const suggested = suggestTotal(state.lastResult, state.participants.length)
    if (suggested === null) {
      el.billTotalHint.textContent = NO_PLAN_HINT
    } else {
      el.billTotalHint.textContent = `추천: ${formatWon(state.lastResult.price)} × ${state.participants.length}명 = ${formatWon(suggested)}`
    }
    el.billApplySuggest.disabled = suggested === null
  }

  function autoFillTotal() {
    const resolved = resolveTotalText({
      currentText: el.billTotal.value,
      userEdited: state.totalUserEdited,
      menu: state.lastResult,
      headcount: state.participants.length,
    })
    state.totalUserEdited = resolved.userEdited
    if (resolved.text !== el.billTotal.value) {
      el.billTotal.value = resolved.text
      invalidateBill() // 옛 총액으로 계산한 정산 결과가 새 총액 아래에 남지 않게 한다
    }
    state.totalText = resolved.text
    updateSuggestion()
  }

  function onTotalInput() {
    state.totalText = el.billTotal.value
    state.totalUserEdited = el.billTotal.value.trim() !== ''
    invalidateBill()
  }

  function onApplySuggest() {
    if (state.lastResult === null) return
    const resolved = resolveTotalText({ currentText: el.billTotal.value, userEdited: false, menu: state.lastResult, headcount: state.participants.length })
    state.totalUserEdited = false
    el.billTotal.value = resolved.text
    state.totalText = resolved.text
    updateSuggestion()
    invalidateBill()
  }

  // ----- 참가자 -----

  function labelRow(index) {
    const refs = rowRefs.get(state.participants[index].id)
    const n = index + 1
    refs.name.setAttribute('aria-label', `참가자 ${n} 이름`)
    refs.weight.setAttribute('aria-label', `참가자 ${n} 가중치`)
    refs.payer.setAttribute('aria-label', `참가자 ${n} 결제자`)
    refs.remove.setAttribute('aria-label', `참가자 ${n} 삭제`)
  }

  function syncPayerRadios() {
    for (const [id, refs] of rowRefs) refs.payer.checked = id === state.payerId
  }

  function updateParticipantControls() {
    const count = state.participants.length
    el.billAdd.disabled = count >= MAX_PARTICIPANTS
    for (const refs of rowRefs.values()) refs.remove.disabled = count <= 1
  }

  function nextDefaultName() {
    const used = new Set(state.participants.map((p) => p.name))
    let n = 1
    while (used.has(`참가자 ${n}`)) n += 1
    return `참가자 ${n}`
  }

  function createRow(participant) {
    const row = doc.createElement('div')
    row.className = 'bill-row'
    row.dataset.participantId = String(participant.id)

    const name = doc.createElement('input')
    name.type = 'text'
    name.className = 'bill-name'
    name.setAttribute('maxlength', '20')
    name.setAttribute('autocomplete', 'off')
    name.value = participant.name

    const weight = doc.createElement('input')
    weight.type = 'text'
    weight.className = 'bill-weight'
    weight.setAttribute('inputmode', 'decimal')
    weight.setAttribute('autocomplete', 'off')
    weight.value = participant.weightText

    const label = doc.createElement('label')
    label.className = 'bill-payer-label'
    const payer = doc.createElement('input')
    payer.type = 'radio'
    payer.name = 'payer'
    payer.className = 'bill-payer'
    payer.checked = participant.id === state.payerId
    label.append(payer)

    const remove = doc.createElement('button')
    remove.type = 'button'
    remove.className = 'btn btn-secondary bill-remove'
    remove.textContent = '삭제'

    row.append(name, weight, label, remove)
    rowRefs.set(participant.id, { row, name, weight, payer, remove })

    // 타이핑은 상태만 갱신한다: DOM 을 다시 그리지 않으므로 포커스·커서·IME 조합이 유지된다.
    name.addEventListener('input', () => {
      participant.name = name.value
      invalidateBill()
    })
    weight.addEventListener('input', () => {
      participant.weightText = weight.value
      invalidateBill()
    })
    payer.addEventListener('change', () => {
      state.payerId = participant.id
      syncPayerRadios()
      invalidateBill()
    })
    remove.addEventListener('click', () => removeParticipant(participant.id))
    return row
  }

  function addParticipant() {
    if (state.participants.length >= MAX_PARTICIPANTS) return
    const participant = { id: nextParticipantId, name: nextDefaultName(), weightText: '1' }
    nextParticipantId += 1
    state.participants.push(participant)
    const row = createRow(participant)
    labelRow(state.participants.length - 1)
    el.billRows.append(row)
    updateParticipantControls()
    autoFillTotal()
    invalidateBill()
    rowRefs.get(participant.id).name.focus()
  }

  function removeParticipant(id) {
    if (state.participants.length <= 1) return
    const index = state.participants.findIndex((p) => p.id === id)
    if (index < 0) return
    rowRefs.get(id).row.remove()
    rowRefs.delete(id)
    state.participants.splice(index, 1)
    if (state.payerId === id) state.payerId = state.participants[0].id
    syncPayerRadios()
    state.participants.forEach((_, i) => labelRow(i))
    updateParticipantControls()
    autoFillTotal()
    invalidateBill()
    el.billAdd.focus()
  }

  // ----- 정산 -----

  function renderBillArea() {
    const hasErrors = shownErrors.length > 0
    el.billErrors.hidden = !hasErrors
    el.billResult.hidden = !state.billCalculated
    el.billEmpty.hidden = hasErrors || state.billCalculated
  }

  function invalidateBill() {
    if (!state.billCalculated) return
    state.billCalculated = false
    renderBillArea()
  }

  function clearErrors() {
    shownErrors = []
    el.billErrors.replaceChildren()
    el.billTotal.removeAttribute('aria-invalid')
    for (const refs of rowRefs.values()) {
      refs.name.removeAttribute('aria-invalid')
      refs.weight.removeAttribute('aria-invalid')
    }
  }

  function showErrors(errors) {
    shownErrors = errors
    state.billCalculated = false
    const items = errors.map((error) => {
      const li = doc.createElement('li')
      li.textContent = error.message
      return li
    })
    el.billErrors.replaceChildren(...items)
    for (const error of errors) {
      if (error.field === 'total') el.billTotal.setAttribute('aria-invalid', 'true')
      const refs = rowRefs.get(error.participantId)
      if (refs === undefined) continue
      if (error.field === 'name') refs.name.setAttribute('aria-invalid', 'true')
      if (error.field === 'weight') refs.weight.setAttribute('aria-invalid', 'true')
    }
    renderBillArea()
  }

  function makeCell(text, className) {
    const td = doc.createElement('td')
    td.textContent = text
    if (className) td.className = className
    return td
  }

  function renderSettlement(result) {
    el.billSummary.textContent = `총액 ${formatWon(result.total)} · ${result.headcount}명 · 결제자 ${result.payerName}`
    const rows = result.rows.map((row) => {
      const tr = doc.createElement('tr')
      const balanceText = row.balance > 0 ? `+${formatWon(row.balance)}` : formatWon(row.balance)
      const balanceClass = row.balance > 0 ? 'num gain' : row.balance < 0 ? 'num loss' : 'num'
      tr.append(makeCell(row.name), makeCell(formatWon(row.share), 'num'), makeCell(formatWon(row.paid), 'num'), makeCell(balanceText, balanceClass))
      return tr
    })
    el.billTableBody.replaceChildren(...rows)
    const transfers = result.transfers.map((t) => {
      const li = doc.createElement('li')
      li.textContent = `${t.from} → ${t.to} : ${formatWon(t.amount)}`
      return li
    })
    el.transferList.replaceChildren(...transfers)
    el.transferEmpty.hidden = transfers.length > 0
  }

  function onCalc() {
    clearErrors()
    const result = computeSettlement({ participants: state.participants, payerId: state.payerId, totalText: el.billTotal.value })
    if (!result.ok) {
      showErrors(result.errors)
      return
    }
    renderSettlement(result)
    state.billCalculated = true
    renderBillArea()
  }

  // ----- 시작 -----

  for (const category of categoriesOf(menus)) {
    const option = doc.createElement('option')
    option.value = category
    option.textContent = category
    el.filterCategory.append(option)
  }

  for (let i = 0; i < DEFAULT_PARTICIPANT_COUNT; i += 1) {
    state.participants.push({ id: nextParticipantId, name: `참가자 ${i + 1}`, weightText: '1' })
    nextParticipantId += 1
  }
  state.payerId = state.participants[0].id
  const initialRows = state.participants.map((participant) => createRow(participant))
  state.participants.forEach((_, i) => labelRow(i))
  el.billRows.replaceChildren(...initialRows)
  updateParticipantControls()

  applyFilter(true)
  renderHistory()
  el.storageNote.hidden = !storageFallback
  renderBillArea()

  el.spinBtn.addEventListener('click', onSpin)
  el.recordBtn.addEventListener('click', onRecord)
  el.billAdd.addEventListener('click', addParticipant)
  el.billCalc.addEventListener('click', onCalc)
  el.billApplySuggest.addEventListener('click', onApplySuggest)
  el.filterCategory.addEventListener('change', onFilterChange)
  el.filterBudget.addEventListener('input', onFilterChange)
  el.billTotal.addEventListener('input', onTotalInput)
  el.wheelRotor.addEventListener('transitionend', onTransitionEnd)

  return {
    getState() {
      return {
        filter: { ...state.filter },
        candidates: [...state.candidates],
        filterError: state.filterError,
        rotation: state.rotation,
        spinning: state.spinning,
        lastResult: state.lastResult,
        lastPlan: state.lastPlan === null ? null : { ...state.lastPlan },
        participants: state.participants.map((p) => ({ ...p })),
        payerId: state.payerId,
        totalText: state.totalText,
        totalUserEdited: state.totalUserEdited,
        billCalculated: state.billCalculated,
      }
    },
  }
}

export function startApp(globalObj = globalThis) {
  const run = () => initApp(globalObj.document, createBrowserDeps(globalObj))
  if (globalObj.document.readyState === 'loading') globalObj.document.addEventListener('DOMContentLoaded', run, { once: true })
  else run()
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') startApp()
