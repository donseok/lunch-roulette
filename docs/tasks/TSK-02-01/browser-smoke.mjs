// TSK-02-01 브라우저 스모크 — npm test 밖의 검증 기록용 스크립트(외부 패키지 0개)
//
// 실행: node docs/tasks/TSK-02-01/browser-smoke.mjs   (작업 디렉터리 무관)
// 종료 코드: 0 = 전부 통과, 1 = 단언 실패, 2 = 브라우저를 찾지 못함
//
// 이 PC 의 Edge/Chrome 을 headless 로 띄우고 Node 내장 WebSocket 으로 CDP 를 직접 구동한다.
// 서버는 `node src/server.mjs` 를 PORT=0 으로 스폰해 실제 CLI 경로를 함께 확인한다.
// 클릭·입력·키는 Input.dispatch* 로 보내는 실제 입력이다(<select> 만 값 대입 + change 이벤트).
// 승자가 아니라 불변식을 단언한다: Math.random 은 시드 고정이지만 결과는 기록·가중치에 따라 달라진다.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_MENUS, filterMenus } from '../../../src/menu-engine.mjs'
import { categoriesOf } from '../../../src/app.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..', '..', '..')
const SCREENS = path.join(HERE, 'screens')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------------------------------------------------------------------
// 결과 기록
// ---------------------------------------------------------------------------

const results = []
function check(id, description, ok, detail = '') {
  results.push({ id, ok: Boolean(ok) })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${description}${!ok && detail ? ` — ${detail}` : ''}`)
}

// ---------------------------------------------------------------------------
// 브라우저·서버 기동
// ---------------------------------------------------------------------------

function findBrowser() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean)
  return candidates.find((p) => fs.existsSync(p)) ?? null
}

function startServerCli() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PORT: '0' }
    delete env.NODE_TEST_CONTEXT
    const child = spawn(process.execPath, [path.join(REPO, 'src', 'server.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let out = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error(`서버 URL 을 받지 못했습니다: ${out}`)) }, 8000)
    child.stdout.on('data', (chunk) => {
      out += chunk
      const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out)
      if (m) {
        clearTimeout(timer)
        resolve({ child, base: `http://127.0.0.1:${m[1]}` })
      }
    })
    child.once('close', (code) => { clearTimeout(timer); reject(new Error(`서버가 종료됐습니다(code ${code}): ${out}`)) })
  })
}

async function launchBrowser(exe) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-smoke-'))
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true })
  let wsUrl = null
  for (let i = 0; i < 150 && wsUrl === null; i += 1) {
    await sleep(100)
    try {
      const [port, p] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)
      wsUrl = `ws://127.0.0.1:${port}${p}`
    } catch { /* 아직 없다 */ }
  }
  if (wsUrl === null) throw new Error('브라우저의 디버깅 포트를 열지 못했습니다')

  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('CDP 연결 실패')) })
  let nextId = 0
  const pending = new Map()
  const listeners = new Set()
  ws.onmessage = (message) => {
    const msg = JSON.parse(message.data)
    if (msg.id !== undefined) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      if (p) msg.error ? p.reject(new Error(`${p.method}: ${msg.error.message}`)) : p.resolve(msg.result)
    } else {
      for (const fn of listeners) fn(msg)
    }
  }
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = (nextId += 1)
    pending.set(id, { resolve, reject, method })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })

  async function close() {
    try { await Promise.race([send('Browser.close'), sleep(3000)]) } catch { /* 이미 닫힘 */ }
    for (let i = 0; i < 50 && proc.exitCode === null; i += 1) await sleep(100)
    if (proc.exitCode === null) {
      // 우리가 띄운 프로세스 트리만 정리한다(사용자의 Edge 는 건드리지 않는다).
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' })
      else proc.kill('SIGKILL')
      await sleep(500)
    }
    try { ws.close() } catch { /* 무시 */ }
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }) } catch { /* 프로필 정리는 최선 */ }
  }
  return { send, listeners, close }
}

// ---------------------------------------------------------------------------
// 페이지 하나를 다루는 헬퍼
// ---------------------------------------------------------------------------

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
}

const SEED_SCRIPT = (seed) => `(() => { let a = ${seed} >>> 0; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } })()`

async function openPage(browser, base, { seed = 20261216, init = [], viewport = { width: 1280, height: 900, mobile: false } } = {}) {
  const { browserContextId } = await browser.send('Target.createBrowserContext')
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const S = (method, params) => browser.send(method, params, sessionId)

  const errors = []
  browser.listeners.add((msg) => {
    if (msg.sessionId !== sessionId) return
    const { method, params } = msg
    if (method === 'Runtime.exceptionThrown') errors.push(`exception: ${params.exceptionDetails.text} ${params.exceptionDetails.exception?.description ?? ''}`)
    else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) errors.push(`console.${params.type}: ${params.args.map((a) => a.value ?? a.description).join(' ')}`)
    else if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) errors.push(`log.${params.entry.level}: ${params.entry.text} ${params.entry.url ?? ''}`)
  })

  await S('Page.enable')
  await S('Runtime.enable')
  await S('Log.enable')
  if (seed !== null) await S('Page.addScriptToEvaluateOnNewDocument', { source: SEED_SCRIPT(seed) })
  for (const source of init) await S('Page.addScriptToEvaluateOnNewDocument', { source })
  const setViewport = (v) => S('Emulation.setDeviceMetricsOverride', { width: v.width, height: v.height, deviceScaleFactor: 1, mobile: v.mobile })
  await setViewport(viewport)

  const page = {
    errors,
    S,
    setViewport,
    async ev(fnOrSource, ...args) {
      const expression = typeof fnOrSource === 'function' ? `(${fnOrSource})(...${JSON.stringify(args)})` : fnOrSource
      const r = await S('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(`평가 오류: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
      return r.result.value
    },
    async waitFor(fnOrSource, { timeout = 8000, interval = 50, args = [] } = {}) {
      const started = Date.now()
      for (;;) {
        const value = await page.ev(fnOrSource, ...args)
        if (value) return value
        if (Date.now() - started > timeout) throw new Error(`시간 초과: ${String(fnOrSource).slice(0, 80)}`)
        await sleep(interval)
      }
    },
    async booted() {
      await page.waitFor(() => !window.__stale && document.getElementById('candidate-count')?.textContent.startsWith('후보'), { timeout: 10000 })
    },
    async goto(url) {
      await S('Page.navigate', { url })
      await page.booted()
    },
    async reload() {
      await page.ev(() => { window.__stale = true })
      await S('Page.reload')
      await page.booted()
    },
    async click(selector) {
      const pt = await page.ev((sel) => {
        const e = document.querySelector(sel)
        if (!e) return null
        e.scrollIntoView({ block: 'center', inline: 'nearest' })
        const r = e.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }, selector)
      if (pt === null) throw new Error(`요소를 찾을 수 없습니다: ${selector}`)
      await S('Input.dispatchMouseEvent', { type: 'mouseMoved', ...pt })
      await S('Input.dispatchMouseEvent', { type: 'mousePressed', ...pt, button: 'left', clickCount: 1 })
      await S('Input.dispatchMouseEvent', { type: 'mouseReleased', ...pt, button: 'left', clickCount: 1 })
    },
    async press(name) {
      const key = KEYS[name]
      await S('Input.dispatchKeyEvent', { type: 'keyDown', ...key })
      await S('Input.dispatchKeyEvent', { type: 'keyUp', key: key.key, code: key.code, windowsVirtualKeyCode: key.windowsVirtualKeyCode })
    },
    async focusSelect(selector) {
      await page.ev((sel) => { const e = document.querySelector(sel); e.scrollIntoView({ block: 'center' }); e.focus(); e.select() }, selector)
    },
    async typeText(selector, text) {
      await page.focusSelect(selector)
      await S('Input.insertText', { text })
    },
    async clearText(selector) {
      await page.focusSelect(selector)
      await page.press('Backspace')
    },
    async chooseOption(selector, value) {
      await page.ev((sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })) }, selector, value)
    },
    async shot(name, { fullPage = false } = {}) {
      fs.mkdirSync(SCREENS, { recursive: true })
      const params = { format: 'png' }
      if (fullPage) {
        const metrics = await S('Page.getLayoutMetrics')
        const { width, height } = metrics.cssContentSize
        Object.assign(params, { captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.ceil(height), scale: 1 } })
      }
      const { data } = await S('Page.captureScreenshot', params)
      const file = path.join(SCREENS, name)
      fs.writeFileSync(file, Buffer.from(data, 'base64'))
      return fs.statSync(file).size
    },
    async dispose() {
      try { await browser.send('Target.disposeBrowserContext', { browserContextId }) } catch { /* 이미 닫힘 */ }
    },
  }
  return page
}

// 회전하지 않는 #wheel-box 기준으로 포인터(12시) 바로 아래 칸의 data-index 를 읽는다.
// 회전한 #wheel-rotor 의 getBoundingClientRect 는 외접 상자라 쓸 수 없다.
const pointerSliceIndex = (page) => page.ev(() => {
  const box = document.getElementById('wheel-box')
  box.scrollIntoView({ block: 'center' })
  const r = box.getBoundingClientRect()
  const x = r.left + r.width / 2
  const y = r.top + r.height * 0.09
  for (const e of document.elementsFromPoint(x, y)) {
    const g = e.closest('.wheel-slice')
    if (g) return Number(g.dataset.index)
  }
  return null
})

const angleOf = (transform) => {
  const m = /rotate\((-?[\d.]+)deg\)/.exec(transform ?? '')
  return m ? Number(m[1]) : null
}

const readState = (page) => page.ev(() => {
  const $ = (id) => document.getElementById(id)
  return {
    resultId: $('result').dataset.menuId ?? null,
    resultText: $('result').textContent,
    transform: $('wheel-rotor').style.transform,
    recordDisabled: $('record-btn').disabled,
    recordText: $('record-btn').textContent,
    spinDisabled: $('spin-btn').disabled,
    total: $('bill-total').value,
    store: JSON.parse(localStorage.getItem('lunch-history-v1') ?? '[]'),
  }
})

async function spinAndWait(page, timeout = 8000) {
  await page.click('#spin-btn')
  await page.waitFor(() => !!document.getElementById('result').dataset.menuId, { timeout })
}

const visible = (page, selector) => page.ev((sel) => {
  const e = document.querySelector(sel)
  if (!e) return false
  const r = e.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'
}, selector)

// ---------------------------------------------------------------------------
// 시나리오
// ---------------------------------------------------------------------------

async function runContextA(browser, base) {
  const page = await openPage(browser, base)
  try {
    // B0 하네스 자가 점검 — 수집기가 실제로 잡는지 확인해야 "오류 0건" 단언이 공허하지 않다.
    await page.goto(`${base}/`)
    await page.ev(() => { console.error('probe') })
    await page.ev(() => fetch('/__nope__.mjs').then(() => null))
    await sleep(500)
    check('B0', '오류 수집기가 console.error 와 404 리소스를 잡는다', page.errors.length >= 2, `잡힌 수 ${page.errors.length}`)
    page.errors.length = 0

    // B1
    const head = await page.ev(() => ({
      title: document.title, h1: document.querySelector('h1')?.textContent, lang: document.documentElement.lang,
      count: document.getElementById('candidate-count').textContent,
    }))
    const panels = await Promise.all(['#roulette-panel', '#bill-panel', '#history-panel'].map((s) => visible(page, s)))
    check('B1', '/ 가 열리고 앱이 부팅한다(제목·h1·세 패널·후보 16개·lang=ko)',
      head.title.includes('점심') && head.h1 === '점심 룰렛' && head.lang === 'ko' && head.count === '후보 16개' && panels.every(Boolean), JSON.stringify({ head, panels }))

    // B1b 포인터는 회전 요소 밖에 있고 끝이 휠 원의 12시 지점에 닿는다
    const pointer = await page.ev(() => {
      const p = document.getElementById('wheel-pointer').getBoundingClientRect()
      const svg = document.querySelector('#wheel-rotor svg').getBoundingClientRect()
      return {
        tipY: p.bottom, circleTop: svg.top + svg.height * 0.05,
        centerOffset: Math.abs(p.left + p.width / 2 - (svg.left + svg.width / 2)),
        sibling: document.getElementById('wheel-pointer').parentElement === document.getElementById('wheel-rotor').parentElement,
      }
    })
    check('B1b', '포인터는 회전 요소의 형제이고 끝이 원의 12시 지점(±4px)에 가운데 정렬로 닿는다',
      pointer.sibling && Math.abs(pointer.tipY - pointer.circleTop) <= 4 && pointer.centerOffset <= 1, JSON.stringify(pointer))

    // B2
    const list = await page.ev(() => ({
      options: [...document.querySelectorAll('#filter-category option')].map((o) => o.textContent),
      slices: document.querySelectorAll('#wheel-rotor .wheel-slice').length,
      recentEmpty: !document.getElementById('history-recent-empty').hidden,
      topEmpty: !document.getElementById('history-top-empty').hidden,
    }))
    check('B2', '분류 목록·휠 16칸이 데이터로 채워지고 새 프로필은 빈 기록 문구가 보인다',
      JSON.stringify(list.options) === JSON.stringify(['전체', ...categoriesOf(DEFAULT_MENUS)]) && list.slices === 16 && list.recentEmpty && list.topEmpty, JSON.stringify(list))
    await page.shot('desktop-1-initial.png')

    // B3 룰렛 한 번(실제 4초 전이)
    const t0 = Date.now()
    await page.click('#spin-btn')
    await sleep(300)
    const mid = await page.ev(() => ({
      locked: ['spin-btn', 'filter-category', 'filter-budget', 'record-btn'].map((id) => document.getElementById(id).disabled),
      transform: document.getElementById('wheel-rotor').style.transform,
      busy: document.getElementById('wheel-box').getAttribute('aria-busy'),
    }))
    const deg1Early = angleOf(mid.transform)
    await page.waitFor(() => !!document.getElementById('result').dataset.menuId, { timeout: 8000 })
    const elapsed = Date.now() - t0
    const s1 = await readState(page)
    const idx1 = await pointerSliceIndex(page)
    const pointerId1 = idx1 === null ? null : DEFAULT_MENUS[idx1].id
    const nameInText = DEFAULT_MENUS.find((m) => s1.resultText.includes(`오늘의 메뉴는 ${m.name}!`))?.id
    const afterUnlocked = await page.ev(() => ['spin-btn', 'filter-category', 'filter-budget', 'record-btn'].map((id) => document.getElementById(id).disabled))
    check('B3', '룰렛 한 번: 회전 중 잠금·누적 각도≥1800·4초 전이·완료 후 재활성·포인터 칸 = 결과 = 문구의 메뉴',
      mid.locked.every(Boolean) && mid.busy === 'true' && deg1Early >= 1800 && elapsed >= 3500 && elapsed <= 5500
        && afterUnlocked.every((d) => d === false) && pointerId1 === s1.resultId && nameInText === s1.resultId,
      JSON.stringify({ mid, elapsed, afterUnlocked, pointerId1, resultId: s1.resultId, nameInText }))
    const deg1 = angleOf(s1.transform)
    const hittable = await page.ev(() => {
      const r = document.getElementById('spin-btn').getBoundingClientRect()
      const points = [[0.5, 0.5], [0.1, 0.2], [0.9, 0.2], [0.1, 0.8], [0.9, 0.8]]
      return points.map(([fx, fy]) => document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy)?.closest('#spin-btn') !== null)
    })
    check('B3b', '회전한 뒤에도 돌리기 버튼이 회전 요소에 가려지지 않는다(버튼 안 5개 지점에서 클릭 대상 확인)', hittable.every(Boolean), JSON.stringify(hittable))
    const spunSize = await page.shot('desktop-2-spun.png')

    // B4 기록
    await page.click('#record-btn')
    await sleep(200)
    const afterRecord = await page.ev(() => ({
      disabled: document.getElementById('record-btn').disabled,
      text: document.getElementById('record-btn').textContent,
      recent: [...document.querySelectorAll('#history-recent li')].map((li) => li.textContent),
      top: [...document.querySelectorAll('#history-top li')].map((li) => li.textContent),
      recentEmptyHidden: document.getElementById('history-recent-empty').hidden,
      topEmptyHidden: document.getElementById('history-top-empty').hidden,
    }))
    const menu1 = DEFAULT_MENUS.find((m) => m.id === s1.resultId)
    // 버튼을 강제로 다시 켜고 진짜 클릭해도 핸들러가 이중 기록을 막는다.
    await page.ev(() => { document.getElementById('record-btn').disabled = false })
    await page.click('#record-btn')
    await sleep(200)
    const s1b = await readState(page)
    check('B4', '기록: 버튼 비활성·기록 완료, 최근 기록·TOP 1건, 강제로 다시 눌러도 저장은 1건',
      afterRecord.disabled && afterRecord.text.includes('기록 완료') && afterRecord.recent.length === 1 && afterRecord.recent[0].includes(menu1.name)
        && afterRecord.top.length === 1 && afterRecord.top[0].includes('1회') && afterRecord.recentEmptyHidden && afterRecord.topEmptyHidden && s1b.store.length === 1,
      JSON.stringify({ afterRecord, stored: s1b.store.length }))

    // B6 두 번째 스핀(새로고침 전에 각도 누적을 확인한다)
    await spinAndWait(page)
    const s2 = await readState(page)
    const deg2 = angleOf(s2.transform)
    const idx2 = await pointerSliceIndex(page)
    check('B6', '두 번째 스핀: 각도가 시계방향으로 ≥1800 더 누적되고 포인터 칸 = 결과, 기록 버튼 재활성',
      deg2 - deg1 >= 1800 && idx2 !== null && DEFAULT_MENUS[idx2].id === s2.resultId && s2.recordDisabled === false,
      JSON.stringify({ deg1, deg2, idx2, resultId: s2.resultId, recordDisabled: s2.recordDisabled }))
    await page.click('#record-btn')
    await sleep(200)
    const s2b = await readState(page)

    // B5 새로고침 후에도 기록 유지
    await page.reload()
    const afterReload = await page.ev(() => ({
      count: document.getElementById('candidate-count').textContent,
      recent: document.querySelectorAll('#history-recent li').length,
      top: document.querySelectorAll('#history-top li').length,
      slices: document.querySelectorAll('#wheel-rotor .wheel-slice').length,
    }))
    check('B5', '새로고침 후 기록 2건이 최근 기록·TOP 에 그대로 남고 후보 16개로 다시 부팅한다',
      s2b.store.length === 2 && afterReload.recent === 2 && afterReload.top === 2 && afterReload.count === '후보 16개' && afterReload.slices === 16, JSON.stringify({ stored: s2b.store.length, afterReload }))

    // B7 정산 전체 흐름
    await spinAndWait(page)
    const s3 = await readState(page)
    const menu3 = DEFAULT_MENUS.find((m) => m.id === s3.resultId)
    check('B7-a', '당첨 직후 총액 칸이 가격 × 4 로 자동 채워진다', s3.total === String(menu3.price * 4), `total=${s3.total} price=${menu3.price}`)
    await page.click('#bill-rows .bill-row:nth-child(2) .bill-name')
    await page.ev(() => { document.activeElement.__m = 1 })
    await page.ev(() => document.activeElement.select())
    await page.S('Input.insertText', { text: '영희' })
    const kept = await page.ev(() => {
      const a = document.activeElement
      return { same: a === document.querySelector('#bill-rows .bill-row:nth-child(2) .bill-name'), marker: a.__m === 1, value: a.value }
    })
    check('B7-b', '이름 입력 중 행이 다시 그려지지 않는다(같은 요소·포커스·expando 유지)', kept.same && kept.marker && kept.value === '영희', JSON.stringify(kept))
    await page.typeText('#bill-rows .bill-row:nth-child(3) .bill-weight', '2')
    await page.click('#bill-rows .bill-row:nth-child(2) .bill-payer')
    await page.click('#bill-calc')
    await sleep(150)
    const settled = await page.ev(() => {
      const num = (t) => Number(t.replace(/[^\d-]/g, '')) * (t.trim().startsWith('-') ? 1 : 1)
      const rows = [...document.querySelectorAll('#bill-table-body tr')].map((tr) => [...tr.children].map((td) => td.textContent))
      const transfers = [...document.querySelectorAll('#transfer-list li')].map((li) => li.textContent)
      return {
        rows, transfers, num: rows.map((r) => [num(r[1]), num(r[2]), r[3]]),
        total: Number(document.getElementById('bill-total').value),
        summary: document.getElementById('bill-summary').textContent,
        resultHidden: document.getElementById('bill-result').hidden,
        emptyHidden: document.getElementById('bill-empty').hidden,
      }
    })
    const shareSum = settled.num.reduce((s, r) => s + r[0], 0)
    const gain = settled.rows.map((r) => r[3]).filter((t) => t.startsWith('+')).reduce((s, t) => s + Number(t.replace(/[^\d]/g, '')), 0)
    const sent = settled.transfers.reduce((s, t) => s + Number(/ : ([\d,]+)원$/.exec(t)?.[1].replace(/,/g, '') ?? NaN), 0)
    check('B7-c', '정산: 4행 표, 부담액 합 = 총액, 송금 항목마다 → 와 원, 송금 합 = 결제자가 받을 돈',
      !settled.resultHidden && settled.emptyHidden && settled.rows.length === 4 && shareSum === settled.total
        && settled.transfers.length >= 1 && settled.transfers.every((t) => t.includes('→') && t.includes('원') && t.includes('영희')) && sent === gain && gain > 0,
      JSON.stringify({ settled, shareSum, gain, sent }))
    const settledSize = await page.shot('desktop-3-settled.png', { fullPage: true })

    // B7b 참가자 추가/삭제
    await page.click('#bill-add')
    const added = await page.ev(() => ({ rows: document.querySelectorAll('.bill-row').length, focusIsNewName: document.activeElement === document.querySelector('.bill-row:last-child .bill-name') }))
    await page.click('.bill-row:last-child .bill-remove')
    const removed = await page.ev(() => document.querySelectorAll('.bill-row').length)
    await page.click('#bill-rows .bill-row:nth-child(2) .bill-remove')
    const payerLeft = await page.ev(() => ({
      rows: document.querySelectorAll('.bill-row').length,
      checked: [...document.querySelectorAll('.bill-payer')].filter((r) => r.checked).length,
    }))
    check('B7b', '참가자 추가(5행·새 이름칸 포커스)·삭제(4행)·결제자 행 삭제 후 라디오 정확히 1개',
      added.rows === 5 && added.focusIsNewName && removed === 4 && payerLeft.rows === 3 && payerLeft.checked === 1, JSON.stringify({ added, removed, payerLeft }))

    // B8 정산 입력 오류 안내
    const errs = {}
    const calcAndRead = async () => {
      await page.click('#bill-calc')
      await sleep(100)
      return page.ev(() => ({
        hidden: document.getElementById('bill-errors').hidden,
        text: document.getElementById('bill-errors').textContent,
        invalid: [...document.querySelectorAll('[aria-invalid="true"]')].map((e) => e.className || e.id),
        spinEnabled: !document.getElementById('spin-btn').disabled,
      }))
    }
    await page.clearText('#bill-rows .bill-row:nth-child(1) .bill-name')
    errs.name = await calcAndRead()
    await page.typeText('#bill-rows .bill-row:nth-child(1) .bill-name', '민수')
    await page.typeText('#bill-rows .bill-row:nth-child(2) .bill-name', '민수')
    errs.dup = await calcAndRead()
    await page.typeText('#bill-rows .bill-row:nth-child(2) .bill-name', '지영')
    await page.typeText('#bill-rows .bill-row:nth-child(3) .bill-weight', '0')
    errs.weight = await calcAndRead()
    await page.typeText('#bill-rows .bill-row:nth-child(3) .bill-weight', '1')
    await page.clearText('#bill-total')
    errs.total = await calcAndRead()
    check('B8', '정산 입력 오류: 이름 비움·중복·가중치 0·총액 비움을 각각 안내하고 aria-invalid, 룰렛은 계속 활성',
      !errs.name.hidden && errs.name.text.includes('이름') && errs.name.invalid.includes('bill-name')
        && errs.dup.text.includes('중복') && errs.weight.text.includes('가중치') && errs.weight.invalid.includes('bill-weight')
        && errs.total.text.includes('총액') && errs.total.invalid.includes('bill-total') && [errs.name, errs.dup, errs.weight, errs.total].every((e) => e.spinEnabled),
      JSON.stringify(errs))
    await page.typeText('#bill-total', String(menu3.price * 3))
    await page.click('#bill-calc')

    // B9 필터 오류·빈 상태·복구
    await page.typeText('#filter-budget', '1000')
    await sleep(100)
    const empty = await page.ev(() => ({
      emptyVisible: !document.getElementById('wheel-empty').hidden,
      text: document.getElementById('wheel-empty').textContent,
      slices: document.querySelectorAll('.wheel-slice').length,
      spinDisabled: document.getElementById('spin-btn').disabled,
      count: document.getElementById('candidate-count').textContent,
    }))
    const emptySize = await page.shot('desktop-4-empty.png')
    await page.typeText('#filter-budget', 'abc')
    await sleep(100)
    const bad = await page.ev(() => ({ error: document.getElementById('filter-error').textContent, hidden: document.getElementById('filter-error').hidden, spinDisabled: document.getElementById('spin-btn').disabled }))
    await page.clearText('#filter-budget')
    await sleep(100)
    const back = await page.ev(() => {
      const rotor = document.getElementById('wheel-rotor')
      return { slices: document.querySelectorAll('.wheel-slice').length, matrix: getComputedStyle(rotor).transform, inline: rotor.style.transform, spinDisabled: document.getElementById('spin-btn').disabled }
    })
    const identity = back.matrix === 'none' || back.matrix === 'matrix(1, 0, 0, 1, 0, 0)'
    check('B9', '필터: 예산 1000 → 빈 상태 안내·칸 0·버튼 비활성, abc → 예산 오류, 비우면 16칸 복구와 각도 0',
      empty.emptyVisible && empty.text.includes('조건에 맞는 메뉴') && empty.slices === 0 && empty.spinDisabled && empty.count === '후보 0개'
        && !bad.hidden && bad.error.includes('예산') && bad.spinDisabled && back.slices === 16 && identity && !back.spinDisabled,
      JSON.stringify({ empty, bad, back }))

    // B10 후보 1개
    await page.chooseOption('#filter-category', '분식')
    await page.typeText('#filter-budget', '6000')
    await sleep(100)
    const single = await page.ev(() => ({
      count: document.getElementById('candidate-count').textContent,
      visible: !document.getElementById('wheel-single').hidden,
      slices: document.querySelectorAll('.wheel-slice').length,
    }))
    await page.click('#spin-btn')
    await sleep(500)
    const singleResult = await readState(page)
    check('B10', '후보 1개: 휠 없이 안내, 스핀하면 0.5초 안에 떡볶이 세트가 정해지고 기록 가능',
      single.count === '후보 1개' && single.visible && single.slices === 0 && singleResult.resultText.includes('떡볶이 세트') && singleResult.recordDisabled === false, JSON.stringify({ single, singleResult }))
    await page.chooseOption('#filter-category', '')
    await page.clearText('#filter-budget')

    // B11 좁은 화면
    await page.setViewport({ width: 390, height: 844, mobile: true })
    await page.reload()
    const mobile = await page.ev(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect()
      return {
        scrollWidth: document.documentElement.scrollWidth, innerWidth,
        billTop: r('bill-panel').top + scrollY, rouletteBottom: r('roulette-panel').bottom + scrollY,
        heights: ['spin-btn', 'bill-calc', 'bill-add'].map((id) => Math.round(r(id).height)),
        // 참가자 행: 모든 칸이 행 안, 행은 패널 안, 이름 칸 폭이 쓸 만하고 행 높이가 한 줄 수준
        rowFit: [...document.querySelectorAll('.bill-head, .bill-row')].map((row) => {
          const rr = row.getBoundingClientRect()
          const pr = document.getElementById('bill-panel').getBoundingClientRect()
          const cells = [...row.children].map((c) => c.getBoundingClientRect())
          return rr.right <= pr.right + 0.5 && cells.every((c) => c.right <= rr.right + 0.5) && cells[0].width >= 80 && rr.height <= 60
        }),
      }
    })
    const mobile1Size = await page.shot('mobile-1-initial.png')
    await page.S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await page.reload()
    await spinAndWait(page, 3000)
    await page.click('#bill-calc')
    await sleep(150)
    const mobileSettled = await page.ev(() => ({ rows: document.querySelectorAll('#bill-table-body tr').length, scrollWidth: document.documentElement.scrollWidth, innerWidth }))
    const mobile2Size = await page.shot('mobile-2-settled.png', { fullPage: true })
    check('B11-a', '390px: 가로 스크롤 없음·1단 쌓임·주요 버튼 높이 ≥ 40, 정산 결과도 넘치지 않는다',
      mobile.scrollWidth <= mobile.innerWidth && mobile.billTop >= mobile.rouletteBottom && mobile.heights.every((h) => h >= 40) && mobile.rowFit.length > 0 && mobile.rowFit.every(Boolean)
        && mobileSettled.rows === 4 && mobileSettled.scrollWidth <= mobileSettled.innerWidth, JSON.stringify({ mobile, mobileSettled }))
    // 띄어쓰기 없는 긴 이름(입력 상한 20자)이 정산 표·송금·요약·오류 문구를 화면 밖으로 밀어내지 않아야 한다
    const longName = await page.ev(() => {
      const inputs = [...document.querySelectorAll('.bill-name')]
      const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })) }
      const fits = () => {
        const right = document.getElementById('bill-panel').getBoundingClientRect().right
        const parts = [...document.querySelectorAll('.bill-table, #transfer-list li, #bill-summary, #bill-errors li')].filter((e) => e.offsetParent !== null)
        return { count: parts.length, scrollWidth: document.documentElement.scrollWidth, ok: document.documentElement.scrollWidth <= 390 && parts.every((e) => e.getBoundingClientRect().right <= right && e.scrollWidth <= e.clientWidth + 1) }
      }
      put(inputs[0], 'W'.repeat(20))
      put(inputs[1], 'M'.repeat(20))
      document.getElementById('bill-calc').click()
      const settled = { ...fits(), shown: !document.getElementById('bill-result').hidden }
      const nameCell = Math.round(document.querySelector('#bill-table-body td').getBoundingClientRect().width)
      put(inputs[1], 'W'.repeat(20))
      document.getElementById('bill-calc').click()
      const errors = { ...fits(), shown: !document.getElementById('bill-errors').hidden }
      return { settled, errors, nameCell }
    })
    check('B11-c', '390px: 띄어쓰기 없는 20자 이름도 정산 결과·오류 문구가 화면을 넘치지 않는다',
      longName.settled.shown && longName.settled.ok && longName.errors.shown && longName.errors.ok && longName.nameCell >= 60, JSON.stringify(longName))
    await page.setViewport({ width: 1280, height: 900, mobile: false })
    await page.reload()
    const desktopAgain = await page.ev(() => ({
      billLeft: document.getElementById('bill-panel').getBoundingClientRect().left,
      rouletteLeft: document.getElementById('roulette-panel').getBoundingClientRect().left,
    }))
    check('B11-b', '1280px 로 돌아오면 2단(더치페이가 오른쪽)', desktopAgain.billLeft > desktopAgain.rouletteLeft, JSON.stringify(desktopAgain))

    // B12 모션 줄이기(에뮬레이션 유지 중)
    const m0 = Date.now()
    await spinAndWait(page, 3000)
    const reducedElapsed = Date.now() - m0
    const sr = await readState(page)
    const idxR = await pointerSliceIndex(page)
    check('B12', '모션 줄이기: 1초 안에 완료되고 포인터 칸 = 결과', reducedElapsed < 1500 && idxR !== null && DEFAULT_MENUS[idxR].id === sr.resultId, JSON.stringify({ reducedElapsed, idxR, resultId: sr.resultId }))

    // B13 키보드
    await page.reload()
    const focusOrder = []
    const outlines = []
    for (let i = 0; i < 3; i += 1) {
      await page.press('Tab')
      await sleep(50)
      const info = await page.ev(() => {
        const a = document.activeElement
        const s = getComputedStyle(a)
        return { id: a.id, width: parseFloat(s.outlineWidth), style: s.outlineStyle }
      })
      focusOrder.push(info.id)
      outlines.push(info)
    }
    await page.press('Enter')
    await page.waitFor(() => !!document.getElementById('result').dataset.menuId, { timeout: 3000 })
    check('B13', '키보드: Tab 순서 분류 → 예산 → 돌리기, 포커스 링 ≥ 2px, Enter 로 스핀',
      JSON.stringify(focusOrder) === JSON.stringify(['filter-category', 'filter-budget', 'spin-btn']) && outlines.every((o) => o.width >= 2 && o.style !== 'none'), JSON.stringify({ focusOrder, outlines }))

    // B14
    check('B14', '컨텍스트 A 전체에서 콘솔 오류·경고·예외 0건', page.errors.length === 0, page.errors.join(' | '))

    console.log(`SIZE desktop-2-spun.png ${spunSize}B · desktop-3-settled.png ${settledSize}B · desktop-4-empty.png ${emptySize}B · mobile-1-initial.png ${mobile1Size}B · mobile-2-settled.png ${mobile2Size}B`)
  } finally {
    await page.dispose()
  }
}

async function runContextB(browser, base) {
  const init = [`Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError') }`]
  const page = await openPage(browser, base, { init })
  try {
    await page.S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await page.goto(`${base}/`)
    await spinAndWait(page, 3000)
    await page.click('#record-btn')
    await sleep(200)
    const r = await page.ev(() => ({
      status: document.getElementById('record-status').textContent,
      disabled: document.getElementById('record-btn').disabled,
      recentEmpty: !document.getElementById('history-recent-empty').hidden,
    }))
    check('B-저장실패', '저장 실패: 화면에 안내하고 기록 버튼은 활성 유지, 최근 기록은 비어 있으며 콘솔 오류 0',
      r.status.includes('저장하지 못했습니다') && r.disabled === false && r.recentEmpty && page.errors.length === 0, JSON.stringify({ r, errors: page.errors }))
  } finally {
    await page.dispose()
  }
}

async function runContextC(browser, base) {
  const init = [`Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError') } })`]
  const page = await openPage(browser, base, { init })
  try {
    await page.S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await page.goto(`${base}/`)
    const note = await page.ev(() => ({ visible: !document.getElementById('storage-note').hidden, text: document.getElementById('storage-note').textContent }))
    await spinAndWait(page, 3000)
    await page.click('#record-btn')
    await sleep(200)
    const afterRecord = await page.ev(() => document.querySelectorAll('#history-recent li').length)
    await page.reload()
    const afterReload = await page.ev(() => document.querySelectorAll('#history-recent li').length)
    check('B-폴백', '저장소 접근 예외: 안내가 보이고 메모리로 기록 1건, 새로고침하면 비며 콘솔 오류 0',
      note.visible && note.text.includes('저장소') && afterRecord === 1 && afterReload === 0 && page.errors.length === 0, JSON.stringify({ note, afterRecord, afterReload, errors: page.errors }))
  } finally {
    await page.dispose()
  }
}

// ---------------------------------------------------------------------------
// 진입점
// ---------------------------------------------------------------------------

async function main() {
  const exe = findBrowser()
  if (exe === null) {
    console.log('SKIP 브라우저를 찾지 못했습니다. EDGE_PATH 또는 CHROME_PATH 를 지정하세요 (Edge: Program Files\\Microsoft\\Edge, Chrome: Program Files\\Google\\Chrome).')
    return 2
  }
  console.log(`브라우저: ${exe}`)
  let server = null
  let browser = null
  const watchdog = setTimeout(() => { console.log('FAIL 전체 제한 시간(4분)을 넘었습니다'); process.exit(1) }, 240000)
  try {
    server = await startServerCli()
    console.log(`서버: ${server.base}`)
    browser = await launchBrowser(exe)
    const started = Date.now()
    await runContextA(browser, server.base)
    await runContextB(browser, server.base)
    await runContextC(browser, server.base)
    console.log(`소요 ${((Date.now() - started) / 1000).toFixed(1)}초`)
  } catch (err) {
    check('HARNESS', '스모크 진행 중 예외 없음', false, err.stack ?? String(err))
  } finally {
    clearTimeout(watchdog)
    if (browser) await browser.close()
    if (server) server.child.kill()
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`요약: PASS ${results.length - failed.length} / FAIL ${failed.length} / 전체 ${results.length}`)
  return failed.length === 0 ? 0 : 1
}

process.exitCode = await main()
