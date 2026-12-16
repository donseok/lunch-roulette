import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { DEFAULT_MENUS, filterMenus } from '../src/menu-engine.mjs'
import { createHistoryStore } from '../src/history-store.mjs'
import {
  ELEMENT_IDS, SPIN_TURNS, SPIN_MS, SPIN_FALLBACK_MARGIN_MS, RECENT_LIMIT, HISTORY_LIST_LIMIT, TOP_LIMIT, MAX_PARTICIPANTS,
  DEFAULT_PARTICIPANT_COUNT, BILL_UNIT, initApp,
  parseWholeNumber, parseWeight, translateFilter, categoriesOf, getCandidates, sameCandidates, planSpin, nextRotation,
  resolveTotalText, suggestTotal, buildBillInput, computeSettlement, buildHistoryInput, describeStoreError, formatWon,
  formatEntry, getBrowserStorage, createBrowserDeps,
} from '../src/app.mjs'
import { createStaticHandler, startServer, parseRequestPath, isAllowedFile, isPathInside, parsePort, isMainModule } from '../src/server.mjs'

// ---------------------------------------------------------------------------
// 헬퍼 — 난수는 시드 고정 mulberry32 만 쓴다. 실제 시계·4초 대기를 쓰지 않는다.
// ---------------------------------------------------------------------------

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

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..')

// ---------------------------------------------------------------------------
// S12~S16 서버 순수 함수
// ---------------------------------------------------------------------------

test('S12 parseRequestPath 표: 경로 조각·한 번만 디코드·400/403 분류', () => {
  const okCases = [
    ['/', []],
    ['/a/b.mjs?x#y', ['a', 'b.mjs']],
    ['//a///b', ['a', 'b']],
    ['/%E2%9C%93', ['✓']],
    ['/%252e%252e/x', ['%2e%2e', 'x']],
    ['/index.html#frag', ['index.html']],
    ['/a?b=/../c', ['a']],
  ]
  for (const [raw, segments] of okCases) {
    assert.deepEqual(parseRequestPath(raw), { ok: true, segments }, raw)
  }
  for (const raw of ['/%2e%2e/x', '/a/%2E%2E/x', '/.env', '/a/.b', '/.', '/a\\b', '/%5c', '/a:b', '/%3a', '/..', '/a/../b']) {
    assert.deepEqual(parseRequestPath(raw), { ok: false, status: 403 }, raw)
  }
  for (const raw of ['/%00', '/%0a', '/%zz', '/%E0%A4%A', '/%', 'relative', '', undefined, null, 5, '*', 'http://x/y', '\\a', '/a%7f']) {
    assert.deepEqual(parseRequestPath(raw), { ok: false, status: 400 }, String(raw))
  }
  // 제어문자는 콜론·역슬래시보다 먼저 400 (순서 ④ → ⑤)
  assert.deepEqual(parseRequestPath('/a%00:b'), { ok: false, status: 400 })
  assert.deepEqual(parseRequestPath('/a%0a\\b'), { ok: false, status: 400 })
  // 400 이 403 보다 먼저: 점 조각이 있어도 깨진 인코딩이면 400
  assert.deepEqual(parseRequestPath('/.env%zz'), { ok: false, status: 400 })
})

test('S13 isAllowedFile 표: 확장자 허용 목록과 점 조각', () => {
  assert.equal(isAllowedFile([]), false)
  for (const segs of [['index.html'], ['a.MJS'], ['x', 'y.css'], ['A.Html']]) {
    assert.equal(isAllowedFile(segs), true, segs.join('/'))
  }
  for (const segs of [['a.json'], ['a'], ['.env'], ['x', '.git', 'config.css'], ['a.mjs.'], ['a.html.bak'], ['a.mjs', 'b'], ['constructor'], ['toString'], ['__proto__'], ['a.png'], ['a.js']]) {
    assert.equal(isAllowedFile(segs), false, segs.join('/'))
  }
})

test('S14 isPathInside 표: relative + 첫 조각 비교', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-inside-'))
  try {
    const root = path.join(tmp, 'root')
    assert.equal(isPathInside(root, root), true)
    assert.equal(isPathInside(root, path.join(root, 'x')), true)
    assert.equal(isPathInside(root, path.join(root, 'a', 'b', 'c.mjs')), true)
    assert.equal(isPathInside(root, `${root}-evil${path.sep}x`), false)
    assert.equal(isPathInside(root, `${root}x`), false)
    assert.equal(isPathInside(root, tmp), false)
    assert.equal(isPathInside(root, path.join(root, '..name', 'x')), true)
    assert.equal(isPathInside(root, path.join(root, '..', 'x')), false)
    assert.equal(isPathInside(root, path.join(root, 'a', '..', '..', 'x')), false)
    if (process.platform === 'win32') {
      assert.equal(isPathInside('C:\\a\\Root', 'c:\\A\\root\\x'), true)
      assert.equal(isPathInside('C:\\a\\root', 'D:\\a\\root\\x'), false)
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('S15 parsePort 표: 엄격한 숫자만', () => {
  assert.equal(parsePort(undefined), 3030)
  assert.equal(parsePort(''), 3030)
  assert.equal(parsePort('0'), 0)
  assert.equal(parsePort('3030'), 3030)
  assert.equal(parsePort('65535'), 65535)
  assert.equal(parsePort('00080'), 80)
  for (const bad of ['65536', 'abc', '-1', '3030.5', ' 3030', '3030abc', '٣٠٣٠', '123456', '3030 ', '0x10', '1e3']) {
    assert.throws(() => parsePort(bad), (err) => err instanceof RangeError && err.message.includes('PORT'), bad)
  }
})

test('S16 isMainModule 표: 경로 정규화와 win32 대소문자', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-main-'))
  try {
    const f = path.join(tmp, 'entry.mjs')
    const g = path.join(tmp, 'other.mjs')
    fs.writeFileSync(f, '')
    fs.writeFileSync(g, '')
    assert.equal(isMainModule(pathToFileURL(f).href, f), true)
    assert.equal(isMainModule(pathToFileURL(f).href, path.relative(process.cwd(), f)), true)
    assert.equal(isMainModule(pathToFileURL(f).href, g), false)
    assert.equal(isMainModule(pathToFileURL(f).href, undefined), false)
    assert.equal(isMainModule(pathToFileURL(f).href, ''), false)
    assert.equal(isMainModule(pathToFileURL(f).href, path.join(tmp, 'missing.mjs')), false)
    assert.equal(isMainModule('not a url', f), false)
    const linkDir = path.join(tmp, 'link')
    fs.symlinkSync(tmp, linkDir, 'junction')
    assert.equal(isMainModule(pathToFileURL(f).href, path.join(linkDir, 'entry.mjs')), true, '링크를 거친 경로도 같은 파일')
    if (process.platform === 'win32') {
      assert.equal(isMainModule(pathToFileURL(f).href, f.toUpperCase()), true)
      assert.equal(isMainModule(pathToFileURL(f).href, f.toLowerCase()), true)
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 서버 시험 헬퍼 — HTTP 는 node:http 로 보낸다(fetch/new URL 은 '..' 를 클라이언트에서 접어 버린다)
// ---------------------------------------------------------------------------

function rawRequest(port, rawPath, { method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method, agent: false, headers: { connection: 'close' } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
      res.on('close', () => {
        if (!res.complete) reject(new Error('응답이 끝까지 오지 않았습니다'))
      })
    })
    req.on('error', reject)
    // 응답이 오지 않는 결함이 시험 전체를 매달아 두지 않고 이 시험의 실패로 드러나게 한다
    const timer = setTimeout(() => {
      reject(new Error('응답 시간 초과'))
      req.destroy()
    }, 5000)
    req.on('close', () => clearTimeout(timer))
    req.end()
  })
}

function within(promise, ms, label) {
  let timer
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}: ${ms}ms 안에 끝나지 않았습니다`)), ms) })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

const text = (r) => r.body.toString('utf8')

function listen(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler)
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function closeServer(server) {
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections?.()
  })
}

const FIXTURE_MARKERS = ['SECRET_MARKER', 'GIT_MARKER', 'CLAUDE_MARKER', 'HIDDEN_MARKER', 'PARENT_MARKER', 'EVIL_MARKER', 'OUTSIDE_MARKER', 'JSON_MARKER', 'SUB_MARKER', 'DIR_MARKER']

// 응답 본문에 비밀 마커가 새지 않았는지(allowed 로 허용한 마커만 예외)
function assertNoLeak(response, allowed = []) {
  const body = text(response)
  for (const marker of FIXTURE_MARKERS) {
    if (!allowed.includes(marker)) assert.ok(!body.includes(marker), `${marker} 가 응답 본문에 새었습니다`)
  }
  if (!allowed.includes('A_MARKER')) assert.ok(!body.includes('A_MARKER'), 'A_MARKER 가 응답 본문에 새었습니다')
}

let fixtureState = null

// 임시 폴더 안에 루트·형제 폴더·링크를 만든다. junction 생성 실패는 건너뛰지 않고 실패로 둔다.
function makeFixture() {
  if (fixtureState) return fixtureState
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-fixture-'))
  const root = path.join(tmp, 'root')
  const put = (rel, content) => {
    const file = path.join(tmp, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
  put('root/index.html', '<!doctype html>\n<meta charset="utf-8">\n<title>점심 룰렛</title>\n<p>안녕하세요 한국어 본문</p>\n')
  put('root/src/a.mjs', 'export const A_MARKER = 1\n')
  put('root/style.css', 'body { color: #000 }\n')
  put('root/data.json', '{"JSON_MARKER": 1}\n')
  put('root/package.json', '{"name": "JSON_MARKER"}\n')
  put('root/noext', 'noext JSON_MARKER\n')
  put('root/sub/readme.html', '<p>SUB_MARKER</p>\n')
  put('root/folder.html/inner.txt', 'DIR_MARKER\n')
  put('root/.env', 'SECRET_MARKER=1\n')
  put('root/.git/config', 'GIT_MARKER\n')
  put('root/.claude/x.mjs', 'export const CLAUDE_MARKER = 1\n')
  put('root/src/.hidden.mjs', 'export const HIDDEN_MARKER = 1\n')
  put('secret.mjs', 'export const PARENT_MARKER = 1\n')
  put('root-evil/secret.html', '<p>EVIL_MARKER</p>\n')
  put('outside/leak.mjs', 'export const OUTSIDE_MARKER = 1\n')
  fs.symlinkSync(path.join(tmp, 'outside'), path.join(root, 'link-out'), 'junction')
  fs.symlinkSync(path.join(root, '.claude'), path.join(root, 'viewlinks'), 'junction')
  let fileSymlink = true
  try {
    fs.symlinkSync(path.join(tmp, 'secret.mjs'), path.join(root, 'ln.mjs'), 'file')
  } catch (err) {
    fileSymlink = false
    console.log(`# 파일 심링크를 만들 수 없어 ln.mjs 항목만 건너뜁니다: ${err.code}`)
  }
  fixtureState = { tmp, root, fileSymlink, server: null, port: 0 }
  return fixtureState
}

async function fixtureServer() {
  const fx = makeFixture()
  if (!fx.server) {
    fx.server = await listen(createStaticHandler(fx.root))
    fx.port = fx.server.address().port
  }
  return fx
}

after(async () => {
  if (!fixtureState) return
  if (fixtureState.server) await closeServer(fixtureState.server)
  fs.rmSync(fixtureState.tmp, { recursive: true, force: true })
})

const FIXED_TEXT = { 400: '잘못된 요청입니다', 403: '접근할 수 없습니다', 404: '찾을 수 없습니다', 405: '허용되지 않는 메서드입니다', 500: '서버 오류입니다' }

// ---------------------------------------------------------------------------
// S1~S11 정적 핸들러
// ---------------------------------------------------------------------------

test('S1 기본 서빙: / · 쿼리 · 해시 · 하위 경로 · 한국어 본문 보존', async () => {
  const fx = await fixtureServer()
  const indexBytes = fs.readFileSync(path.join(fx.root, 'index.html'))
  const paths = ['/', '/index.html', '/?a=1', '/index.html#x', '/index.html?x=1#y']
  for (const p of paths) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, 200, p)
    assert.deepEqual(r.body, indexBytes, p)
    assert.equal(Number(r.headers['content-length']), indexBytes.length, p)
  }
  assert.ok(text(await rawRequest(fx.port, '/')).includes('안녕하세요 한국어 본문'))
  const a = await rawRequest(fx.port, '/src/a.mjs')
  assert.equal(a.status, 200)
  assert.ok(text(a).includes('A_MARKER'))
  assert.equal((await rawRequest(fx.port, '/style.css')).status, 200)
  if (process.platform === 'win32') {
    assert.equal((await rawRequest(fx.port, '/INDEX.HTML')).status, 200)
    assert.equal((await rawRequest(fx.port, '/SRC/A.MJS')).status, 200)
  }
})

test('S2 헤더·HEAD: 형식별 Content-Type, nosniff 전 응답, CSP, 고정 문구', async () => {
  const fx = await fixtureServer()
  const html = await rawRequest(fx.port, '/index.html')
  const mjs = await rawRequest(fx.port, '/src/a.mjs')
  const css = await rawRequest(fx.port, '/style.css')
  assert.equal(html.headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(mjs.headers['content-type'], 'text/javascript; charset=utf-8')
  assert.equal(css.headers['content-type'], 'text/css; charset=utf-8')
  assert.ok(html.headers['content-security-policy'].includes("script-src 'self'"))
  assert.equal(mjs.headers['content-security-policy'], undefined)
  assert.equal(html.headers['cache-control'], 'no-cache')
  for (const r of [html, mjs, css]) {
    assert.equal(r.headers['x-content-type-options'], 'nosniff')
    assert.equal(Number(r.headers['content-length']), r.body.length)
  }

  const head = await rawRequest(fx.port, '/', { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(Number(head.headers['content-length']), html.body.length)
  assert.equal(head.body.length, 0)
  assert.equal(head.headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(head.headers['x-content-type-options'], 'nosniff')

  const errors = { 400: '/%zz', 403: '/.env', 404: '/nope.html' }
  for (const [status, p] of Object.entries(errors)) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, Number(status), p)
    assert.equal(r.headers['x-content-type-options'], 'nosniff', p)
    assert.equal(r.headers['content-type'], 'text/plain; charset=utf-8', p)
    assert.equal(text(r).trim(), FIXED_TEXT[status], p)
    assert.ok(!text(r).includes(fx.tmp) && !text(r).includes(p.slice(1)), `본문이 경로를 되풀이했습니다: ${p}`)
    assert.equal(Number(r.headers['content-length']), r.body.length, p)
  }
  const post = await rawRequest(fx.port, '/', { method: 'POST' })
  assert.equal(post.headers['x-content-type-options'], 'nosniff')
  assert.equal(text(post).trim(), FIXED_TEXT[405])
})

test('S2b HEAD 는 파일 스트림을 열지 않고, GET 은 연다', async () => {
  const fx = makeFixture()
  let opened = 0
  const server = await listen(createStaticHandler(fx.root, { createReadStream: (file) => { opened += 1; return fs.createReadStream(file) } }))
  const { port } = server.address()
  try {
    const head = await rawRequest(port, '/index.html', { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(opened, 0)
    const get = await rawRequest(port, '/index.html')
    assert.equal(get.status, 200)
    assert.equal(opened, 1)
  } finally {
    await closeServer(server)
  }
})

test('S3 404: 허용 안 된 확장자·디렉터리·없는 파일·끝 점/공백·장치 이름', async () => {
  const fx = await fixtureServer()
  const paths = ['/data.json', '/noext', '/package.json', '/sub', '/sub/', '/src/', '/nope.html', '/src/a.mjs.', '/src/a.mjs%20', '/con.html', '/nul.mjs', '/aux.css', '/src', '/sub/readme.html.', '/folder.html', '/folder.html/']
  for (const p of paths) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, 404, p)
    assertNoLeak(r)
  }
  // 하위 폴더의 허용된 파일은 정상
  const ok = await rawRequest(fx.port, '/sub/readme.html')
  assert.equal(ok.status, 200)
})

test('S4 비밀 경로: 점 조각·링크로 향한 점 폴더는 403, 짧은 이름도 새지 않는다', async () => {
  const fx = await fixtureServer()
  for (const p of ['/.env', '/%2eenv', '/.ENV', '/.git/config', '/.claude/x.mjs', '/src/.hidden.mjs', '/.%2Eclaude/x.mjs', '/viewlinks/x.mjs']) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, 403, p)
    assertNoLeak(r)
  }
  for (const p of ['/CLAUDE~1/x.mjs', '/ENV~1', '/GIT~1/config.css']) {
    const r = await rawRequest(fx.port, p)
    assert.ok(r.status === 403 || r.status === 404, `${p} → ${r.status}`)
    assertNoLeak(r)
  }
})

test('S5 경로 이탈: 인코딩·역슬래시·형제 폴더 모두 403, 이중 인코딩은 404', async () => {
  const fx = await fixtureServer()
  const paths = [
    '/../secret.mjs', '/%2e%2e/secret.mjs', '/..%2fsecret.mjs', '/..%2Fsecret.mjs', '/..%5csecret.mjs', '/..\\secret.mjs',
    '/%2e%2e%2fsecret.mjs', '/src/../../secret.mjs', '/src/%2e%2e/%2e%2e/secret.mjs', '/../root-evil/secret.html',
    '//../secret.mjs', '/....//secret.mjs', '/index.html/../../secret.mjs',
  ]
  for (const p of paths) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, 403, p)
    assertNoLeak(r)
  }
  const double = await rawRequest(fx.port, '/%252e%252e/secret.mjs')
  assert.equal(double.status, 404)
  assertNoLeak(double)
})

test('S6 깨진 입력: 400 이고 서버는 계속 산다', async () => {
  const fx = await fixtureServer()
  for (const p of ['/%zz', '/%', '/%E0%A4%A', '/%00', '/index.html%00.css', '/a%00', 'http://evil/index.html', '*']) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, 400, p)
    assertNoLeak(r)
  }
  assert.equal((await rawRequest(fx.port, '/')).status, 200)
})

test('S7 드라이브·콜론·대체 데이터 스트림: 403', async () => {
  const fx = await fixtureServer()
  for (const p of ['/C:/Windows/win.ini', '/c%3a/x.mjs', '/src/a.mjs::$DATA', '/src/a.mjs:stream', '/src/a.mjs%3a%3a%24DATA']) {
    const r = await rawRequest(fx.port, p)
    assert.equal(r.status, 403, p)
    assertNoLeak(r)
  }
})

test('S8 링크 이탈: 루트 밖 junction·점 폴더 junction·파일 심링크 403', async () => {
  const fx = await fixtureServer()
  const out = await rawRequest(fx.port, '/link-out/leak.mjs')
  assert.equal(out.status, 403)
  assertNoLeak(out)
  const view = await rawRequest(fx.port, '/viewlinks/x.mjs')
  assert.equal(view.status, 403)
  assertNoLeak(view)
  if (fx.fileSymlink) {
    const ln = await rawRequest(fx.port, '/ln.mjs')
    assert.equal(ln.status, 403)
    assertNoLeak(ln)
  }
})

// 다른 드라이브로 가는 junction 은 path.relative 가 절대 경로('Q:\\…')를 돌려줘 점 조각 검사에 걸리지 않는다.
// 루트 포함 재검사만이 막는 경우인데 드라이브가 하나인 PC 에서는 만들 수 없으므로 realpath 결과를 흉내 낸다.
test('S8b 링크 이탈: 정규화한 실제 경로가 루트 밖(다른 드라이브 포함)이면 403', async (t) => {
  const fx = await fixtureServer()
  const server = await listen(createStaticHandler(fx.root))
  const { port } = server.address()
  const outside = process.platform === 'win32' ? 'Q:\\outside\\leak.mjs' : '/outside/leak.mjs'
  const original = fs.promises.realpath
  let redirected = 0
  t.mock.method(fs.promises, 'realpath', async (target, ...rest) => {
    if (path.basename(String(target)) !== 'a.mjs') return original.call(fs.promises, target, ...rest)
    redirected += 1
    return outside
  })
  try {
    const r = await rawRequest(port, '/src/a.mjs')
    assert.equal(redirected, 1)
    assert.equal(r.status, 403)
    assertNoLeak(r)
  } finally {
    await closeServer(server)
  }
})

test('S9 메서드: GET·HEAD 외에는 405 + Allow', async () => {
  const fx = await fixtureServer()
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
    const r = await rawRequest(fx.port, '/', { method })
    assert.equal(r.status, 405, method)
    assert.equal(r.headers.allow, 'GET, HEAD', method)
  }
})

test('S10 스트림 오류: 헤더 전 500, 본문 중 연결 끊김, 이후 새 요청은 정상', async () => {
  const fx = makeFixture()
  let mode = 'immediate'
  const createReadStream = (file) => {
    if (mode === 'immediate') {
      return new Readable({ read() { this.destroy(new Error('boom')) } })
    }
    if (mode === 'midway') {
      let sent = false
      return new Readable({
        read() {
          if (!sent) {
            sent = true
            this.push(Buffer.from('<p>abc'))
            setImmediate(() => this.destroy(new Error('mid-boom')))
          }
        },
      })
    }
    return fs.createReadStream(file)
  }
  const server = await listen(createStaticHandler(fx.root, { createReadStream }))
  const { port } = server.address()
  try {
    const first = await rawRequest(port, '/index.html')
    assert.equal(first.status, 500)
    assert.equal(text(first).trim(), FIXED_TEXT[500])
    assert.ok(!text(first).includes('boom'))
    assert.equal(first.headers['content-security-policy'], undefined)
    assert.equal(first.headers['x-content-type-options'], 'nosniff')
    assert.equal(Number(first.headers['content-length']), first.body.length)

    mode = 'midway'
    // 서버가 연결을 끊어야 한다. 응답 없이 매달려 있다가 시간이 다 된 것은 통과가 아니다
    await assert.rejects(rawRequest(port, '/index.html'), (err) => !/시간 초과/.test(err.message))

    mode = 'normal'
    const after1 = await rawRequest(port, '/index.html')
    assert.equal(after1.status, 200)
    assert.deepEqual(after1.body, fs.readFileSync(path.join(fx.root, 'index.html')))
  } finally {
    await closeServer(server)
  }
})

test('S10c 클라이언트가 응답 도중 끊으면 파일 스트림을 닫는다', async () => {
  const fx = makeFixture()
  let stream = null
  const createReadStream = () => {
    stream = new Readable({ read() { this.push(Buffer.alloc(16384, 97)) } })
    return stream
  }
  const server = await listen(createStaticHandler(fx.root, { createReadStream }))
  const { port } = server.address()
  try {
    await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/index.html', agent: false }, (res) => {
        res.once('data', () => { req.destroy(); resolve() })
        res.on('error', () => {})
      })
      req.on('error', () => {})
      req.once('error', reject)
      req.end()
    }).catch(() => {})
    for (let i = 0; i < 40 && !stream?.destroyed; i += 1) await new Promise((r) => setTimeout(r, 25))
    assert.equal(stream?.destroyed, true, '끊어진 요청의 파일 스트림이 남아 있습니다')
  } finally {
    await closeServer(server)
  }
})

test('S11 생성 인자와 루트: TypeError, 없는 루트는 404, 상대 경로 루트', async () => {
  for (const bad of [123, '', undefined, null, {}]) {
    assert.throws(() => createStaticHandler(bad), TypeError, String(bad))
  }
  const fx = makeFixture()
  const missing = path.join(fx.tmp, 'does-not-exist')
  const s1 = await listen(createStaticHandler(missing))
  try {
    for (const p of ['/', '/index.html', '/src/a.mjs']) {
      const r = await rawRequest(s1.address().port, p)
      assert.equal(r.status, 404, p)
    }
  } finally {
    await closeServer(s1)
  }
  const rel = path.relative(process.cwd(), fx.root)
  const s2 = await listen(createStaticHandler(rel))
  try {
    assert.equal((await rawRequest(s2.address().port, '/')).status, 200)
  } finally {
    await closeServer(s2)
  }
})

// ---------------------------------------------------------------------------
// S17~S18 기동·실제 CLI
// ---------------------------------------------------------------------------

const SERVER_FILE = path.join(REPO_ROOT, 'src', 'server.mjs')

function occupyPort() {
  return new Promise((resolve, reject) => {
    const blocker = net.createServer()
    blocker.once('error', reject)
    blocker.listen(0, '127.0.0.1', () => resolve({ blocker, port: blocker.address().port }))
  })
}

// node:test 가 자식에게 물려주는 NODE_TEST_CONTEXT 는 스폰한 프로세스를 시험 자식으로 오인하게 하므로 지운다.
function childEnv(extra = {}) {
  const env = { ...process.env, ...extra }
  delete env.NODE_TEST_CONTEXT
  return env
}

// 프로세스를 끝까지 실행해 결과를 모은다. 시간이 넘으면 죽이고 timedOut 으로 표시한다.
function runNode(args, { env = childEnv(), timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMs)
    child.stdout.on('data', (c) => { stdout += c })
    child.stderr.on('data', (c) => { stderr += c })
    child.once('error', (err) => { clearTimeout(timer); reject(err) })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr, timedOut })
    })
  })
}

// 서버를 띄우고 stdout 의 URL 에서 실제 포트를 읽는다.
function startCli(env, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_FILE], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`서버 기동 URL 을 받지 못했습니다: ${stdout}`))
    }, timeoutMs)
    child.stdout.on('data', (c) => {
      stdout += c
      const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(stdout)
      if (m) {
        clearTimeout(timer)
        resolve({ child, port: Number(m[1]), stdout: () => stdout })
      }
    })
    child.once('error', (err) => { clearTimeout(timer); reject(err) })
    child.once('close', (code) => { clearTimeout(timer); reject(new Error(`서버가 URL 을 출력하기 전에 종료됐습니다(code ${code}): ${stdout}`)) })
  })
}

test('S17 startServer: 127.0.0.1 바인딩, 정상 응답, 점유된 포트는 EADDRINUSE 로 reject', async () => {
  const fx = makeFixture()
  const server = await startServer({ rootDir: fx.root, port: 0 })
  try {
    assert.equal(server.listening, true)
    assert.equal(server.address().address, '127.0.0.1')
    const res = await fetch(`http://127.0.0.1:${server.address().port}/`)
    assert.equal(res.status, 200)
    assert.ok((await res.text()).includes('안녕하세요'))
  } finally {
    await closeServer(server)
  }
  const { blocker, port } = await occupyPort()
  try {
    await assert.rejects(within(startServer({ rootDir: fx.root, port }), 5000, 'startServer'), (err) => err.code === 'EADDRINUSE')
  } finally {
    await closeServer(blocker)
  }
})

test('S18 실제 CLI(스폰): PORT 오류·점유 포트는 종료 코드 1, import 만으로는 소켓을 열지 않는다', async () => {
  // (b) 잘못된 PORT
  const bad = await runNode([SERVER_FILE], { env: childEnv({ PORT: 'abc' }) })
  assert.equal(bad.timedOut, false)
  assert.equal(bad.code, 1)
  assert.ok(bad.stderr.includes('PORT'), bad.stderr)
  assert.ok(!/http:\/\//.test(bad.stdout), bad.stdout)

  // (c) 점유된 포트
  const { blocker, port } = await occupyPort()
  try {
    const busy = await runNode([SERVER_FILE], { env: childEnv({ PORT: String(port) }) })
    assert.equal(busy.timedOut, false)
    assert.equal(busy.code, 1)
    assert.ok(busy.stderr.includes(String(port)), busy.stderr)
    assert.ok(!/http:\/\//.test(busy.stdout), busy.stdout)
  } finally {
    await closeServer(blocker)
  }

  // (d) import 는 소켓을 열지 않으므로 프로세스가 스스로 끝난다
  const code = `import(${JSON.stringify(pathToFileURL(SERVER_FILE).href)}).then(() => console.log('imported'))`
  const imported = await runNode(['--input-type=module', '-e', code], { env: childEnv({ PORT: '0' }), timeoutMs: 5000 })
  assert.equal(imported.timedOut, false, '서버 모듈을 import 만 했는데 프로세스가 끝나지 않습니다')
  assert.equal(imported.code, 0)
  assert.equal(imported.stdout.trim(), 'imported')
})

// ---------------------------------------------------------------------------
// U1~U15 순수 로직(app.mjs)
// ---------------------------------------------------------------------------

const menuById = (id) => DEFAULT_MENUS.find((m) => m.id === id)
const idsOf = (list) => list.map((m) => m.id)

test('U1 parseWholeNumber 표: 빈 값·정수·천 단위 쉼표·거절 목록', () => {
  for (const empty of ['', '   ', undefined, null]) {
    assert.deepEqual(parseWholeNumber(empty), { kind: 'empty' }, String(empty))
  }
  const values = [['0', 0], ['12000', 12000], [' 12000 ', 12000], ['12,000', 12000], ['1,000,000', 1000000], ['007', 7], ['9007199254740991', 9007199254740991]]
  for (const [input, value] of values) {
    assert.deepEqual(parseWholeNumber(input), { kind: 'value', value }, input)
  }
  for (const bad of ['1,2000', '1,23', ',000', '1,', '-1', '1.5', '1e3', '0x10', 'abc', 'Infinity', '９００', '9007199254740992', 5, {}, true]) {
    assert.deepEqual(parseWholeNumber(bad), { kind: 'invalid' }, String(bad))
  }
})

test('U2 parseWeight 표: 양의 소수만, 지수·쉼표·무한대 거절', () => {
  assert.deepEqual(parseWeight(''), { kind: 'empty' })
  assert.deepEqual(parseWeight('  '), { kind: 'empty' })
  assert.deepEqual(parseWeight(undefined), { kind: 'empty' })
  for (const [input, value] of [['1', 1], ['0.5', 0.5], ['2.50', 2.5], [' 3 ', 3]]) {
    assert.deepEqual(parseWeight(input), { kind: 'value', value }, input)
  }
  for (const bad of ['0', '0.0', '-1', '.5', '1.', '1e2', 'abc', '1,5', '1' + '0'.repeat(400), 1, '+1']) {
    assert.deepEqual(parseWeight(bad), { kind: 'invalid' }, String(bad).slice(0, 12))
  }
})

test('U3 translateFilter: 빈 값은 키 자체가 없고 0 은 유효한 예산', () => {
  const none = translateFilter({ category: '', budgetText: '' })
  assert.equal(none.ok, true)
  assert.equal('category' in none.options, false)
  assert.equal('maxPrice' in none.options, false)
  assert.deepEqual(translateFilter({ category: '한식', budgetText: ' ' }), { ok: true, options: { category: '한식' } })
  assert.deepEqual(translateFilter({ category: '', budgetText: '10000' }), { ok: true, options: { maxPrice: 10000 } })
  assert.deepEqual(translateFilter({ category: '한식', budgetText: '0' }), { ok: true, options: { category: '한식', maxPrice: 0 } })
  for (const bad of ['abc', '-5', '1.5', '1e3']) {
    const r = translateFilter({ category: '', budgetText: bad })
    assert.equal(r.ok, false, bad)
    assert.ok(r.message.includes('예산'), r.message)
  }
  const undef = translateFilter({ category: undefined, budgetText: '' })
  assert.equal('category' in undef.options, false)
  assert.equal('category' in translateFilter({}).options, false)
})

test('U4 getCandidates·categoriesOf: 실제 메뉴 필터', () => {
  const before = JSON.stringify(DEFAULT_MENUS)
  assert.equal(getCandidates(DEFAULT_MENUS, {}).candidates.length, 16)
  assert.deepEqual(idsOf(getCandidates(DEFAULT_MENUS, { category: '한식', budgetText: '10000' }).candidates), ['kimchi-jjigae', 'bibimbap', 'sundae-gukbap'])
  assert.deepEqual(idsOf(getCandidates(DEFAULT_MENUS, { category: '분식', budgetText: '6000' }).candidates), ['tteokbokki'])
  assert.deepEqual(getCandidates(DEFAULT_MENUS, { category: '', budgetText: '1000' }), { ok: true, candidates: [] })
  const bad = getCandidates(DEFAULT_MENUS, { category: '', budgetText: 'abc' })
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.candidates, [])
  assert.ok(bad.message.includes('예산'))
  assert.deepEqual(categoriesOf(DEFAULT_MENUS), ['한식', '중식', '일식', '양식', '분식'])
  assert.deepEqual(categoriesOf([{ category: '나' }, { category: '가' }, { category: '나' }]), ['나', '가'])
  assert.equal(JSON.stringify(DEFAULT_MENUS), before)
})

test('U5 planSpin 세 갈래: 0개 안내 · 1개 즉시 · 2개 이상 회전', () => {
  assert.deepEqual(planSpin({ candidates: [], recentIds: [], random: () => 0 }), { kind: 'empty' })

  let calls = 0
  const one = [menuById('tteokbokki')]
  const single = planSpin({ candidates: one, recentIds: [], random: () => { calls += 1; return 0 } })
  assert.equal(single.kind, 'single')
  assert.equal(single.winner, one[0])
  assert.equal('totalDegrees' in single, false)
  assert.equal(calls, 0)

  const many = DEFAULT_MENUS.filter((m) => m.category === '한식')
  const plan = planSpin({ candidates: many, recentIds: [], random: () => 0.37 })
  assert.equal(plan.kind, 'spin')
  assert.ok(many.includes(plan.winner))
  assert.equal(plan.candidates[plan.targetIndex], plan.winner)
  assert.equal(plan.slices.length, many.length)
  assert.equal(plan.slices[plan.targetIndex].label, plan.winner.name)
})

test('U6 포인터가 가리키는 칸이 곧 당첨: 칸 중앙 전수 + 구간 훑기', () => {
  for (const n of [2, 3, 7, 16, 22, 39, 100]) {
    const candidates = Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `메뉴${i}` }))
    for (let k = 0; k < n; k += 1) {
      const plan = planSpin({ candidates, recentIds: [], random: () => (k + 0.5) / n })
      assert.equal(plan.targetIndex, k, `n=${n} k=${k}`)
      assert.equal(plan.winner, candidates[k])
    }
  }
  const sets = [
    DEFAULT_MENUS,
    DEFAULT_MENUS.filter((m) => m.category === '한식'),
    filterMenus(DEFAULT_MENUS, { category: '한식', maxPrice: 10000 }),
  ]
  for (const candidates of sets) {
    for (let i = 0; i < 997; i += 1) {
      const u = i / 997
      const plan = planSpin({ candidates, recentIds: [], random: () => u })
      const pointerAngle = (360 - (plan.totalDegrees % 360)) % 360
      const slice = plan.slices[plan.targetIndex]
      assert.ok(pointerAngle >= slice.startAngle && pointerAngle < slice.endAngle, `n=${candidates.length} u=${u}`)
      assert.ok(plan.totalDegrees > SPIN_TURNS * 360 && plan.totalDegrees < (SPIN_TURNS + 1) * 360, `total=${plan.totalDegrees}`)
      assert.equal(plan.winner, candidates[plan.targetIndex])
    }
  }
})

test('U7 최근 메뉴는 감점되고 난수는 정확히 한 번 쓴다', () => {
  const korean = DEFAULT_MENUS.filter((m) => m.category === '한식')
  let calls = 0
  const random = () => { calls += 1; return 0.1 }
  const fresh = planSpin({ candidates: korean, recentIds: [], random })
  assert.equal(fresh.winner.id, 'kimchi-jjigae')
  assert.equal(calls, 1)
  calls = 0
  const penalized = planSpin({ candidates: korean, recentIds: ['kimchi-jjigae', 'bibimbap'], random })
  assert.equal(penalized.winner.id, 'bibimbap')
  assert.equal(calls, 1)
})

test('U8 nextRotation: 누적 회전은 항상 앞으로, 정지 각도 보존', () => {
  assert.equal(nextRotation(0, 2115), 2115)
  assert.equal(nextRotation(2025, 1935), 4095)
  assert.equal(4095 % 360, 1935 % 360)
  assert.equal(nextRotation(2115, 2115), 4275)
  assert.equal(nextRotation(720, 100), 820)
  assert.equal(nextRotation(721, 100), 1180)
  const rnd = mulberry32(8)
  for (let i = 0; i < 300; i += 1) {
    const current = rnd() * 1e5
    const total = 1800 + rnd() * 360
    const next = nextRotation(current, total)
    assert.ok(next >= current + total - 1e-6, `${current} ${total}`)
    const rem = (((next - total) % 360) + 360) % 360
    assert.ok(Math.min(rem, 360 - rem) < 1e-6, `rem=${rem}`)
  }
})

test('U9 resolveTotalText: 사용자가 고친 값은 보존하고 비우면 자동 채움을 재개', () => {
  const m9 = menuById('kimchi-jjigae')
  const m11 = menuById('bulgogi-jeongsik')
  assert.deepEqual(resolveTotalText({ currentText: '', userEdited: false, menu: m9, headcount: 4 }), { text: '36000', userEdited: false })
  assert.deepEqual(resolveTotalText({ currentText: '36000', userEdited: false, menu: m11, headcount: 4 }), { text: '44000', userEdited: false })
  assert.deepEqual(resolveTotalText({ currentText: '50000', userEdited: true, menu: m9, headcount: 4 }), { text: '50000', userEdited: true })
  assert.deepEqual(resolveTotalText({ currentText: '', userEdited: true, menu: m9, headcount: 4 }), { text: '36000', userEdited: false })
  assert.deepEqual(resolveTotalText({ currentText: '  ', userEdited: true, menu: m9, headcount: 4 }), { text: '36000', userEdited: false })
  assert.deepEqual(resolveTotalText({ currentText: '50000', userEdited: false, menu: null, headcount: 4 }), { text: '50000', userEdited: false })
  for (const headcount of [0, NaN, 2.5, undefined, -1]) {
    assert.equal(resolveTotalText({ currentText: '1234', userEdited: false, menu: m9, headcount }).text, '1234', String(headcount))
  }
  assert.deepEqual(resolveTotalText({ currentText: 'abc', userEdited: true, menu: m9, headcount: 4 }), { text: 'abc', userEdited: true })
  assert.equal(suggestTotal(m9, 4), 36000)
  assert.equal(suggestTotal(m9, 0), null)
  assert.equal(suggestTotal(null, 4), null)
})

const rowsOf = (...items) => items.map(([id, name, weightText]) => ({ id, name, weightText }))

test('U10 buildBillInput: 정상 입력 정리, 오류는 한꺼번에 모은다', () => {
  const ok = buildBillInput({ participants: rowsOf([1, ' 민수 ', '1'], [2, '영희', '']), payerId: 2, totalText: '20,000' })
  assert.equal(ok.ok, true)
  assert.equal(ok.total, 20000)
  assert.deepEqual(ok.participants, [{ name: '민수', weight: 1, paid: 0 }, { name: '영희', paid: 20000 }])
  assert.equal('weight' in ok.participants[1], false)
  assert.equal(ok.participants.reduce((s, p) => s + p.paid, 0), 20000)

  const find = (r, field) => r.errors.filter((e) => e.field === field)
  for (const name of ['', '   ']) {
    const r = buildBillInput({ participants: rowsOf([1, name, '1'], [2, '영희', '1']), payerId: 1, totalText: '1000' })
    assert.equal(r.ok, false)
    assert.equal(find(r, 'name').length, 1)
    assert.equal(find(r, 'name')[0].participantId, 1)
    assert.ok(find(r, 'name')[0].message.includes('이름'))
  }
  const dup = buildBillInput({ participants: rowsOf([1, '민수', '1'], [2, '민수 ', '1']), payerId: 1, totalText: '1000' })
  assert.equal(dup.errors.length, 1)
  assert.equal(dup.errors[0].field, 'name')
  assert.equal(dup.errors[0].participantId, 2)
  assert.ok(dup.errors[0].message.includes('중복'))
  for (const weightText of ['0', 'abc', '-1']) {
    const r = buildBillInput({ participants: rowsOf([1, '가', weightText], [2, '나', '1']), payerId: 1, totalText: '1000' })
    assert.equal(find(r, 'weight').length, 1, weightText)
    assert.equal(find(r, 'weight')[0].participantId, 1)
    assert.ok(find(r, 'weight')[0].message.includes('가중치'))
  }
  for (const totalText of ['', '0', 'abc', '-3', '1.5']) {
    const r = buildBillInput({ participants: rowsOf([1, '가', '1']), payerId: 1, totalText })
    assert.equal(find(r, 'total').length, 1, totalText)
    assert.ok(find(r, 'total')[0].message.includes('총액'), totalText)
  }
  const none = buildBillInput({ participants: [], payerId: 1, totalText: '1000' })
  assert.equal(none.ok, false)
  assert.deepEqual(none.errors.map((e) => e.field), ['participants'])
  assert.ok(none.errors[0].message.includes('참가자'))
  const noPayer = buildBillInput({ participants: rowsOf([1, '가', '1']), payerId: 99, totalText: '1000' })
  assert.deepEqual(noPayer.errors.map((e) => e.field), ['payer'])

  const many = buildBillInput({ participants: rowsOf([1, '', '1'], [2, '나', '0']), payerId: 1, totalText: '' })
  assert.equal(many.ok, false)
  assert.deepEqual(many.errors.map((e) => e.field).sort(), ['name', 'total', 'weight'])
})

test('U11 computeSettlement: 고정 사례, 속성(합계·송금), 모듈 오류 변환', () => {
  const named = (list) => list.map(([name, weight], i) => ({ id: i + 1, name, weightText: String(weight) }))
  const a = computeSettlement({ participants: named([['A', 1], ['B', 1], ['C', 1]]), payerId: 1, totalText: '30000' })
  assert.equal(a.ok, true)
  assert.deepEqual(a.rows.map((r) => r.share), [10000, 10000, 10000])
  assert.deepEqual(a.rows.map((r) => r.balance), [20000, -10000, -10000])
  assert.deepEqual(a.transfers, [{ from: 'B', to: 'A', amount: 10000 }, { from: 'C', to: 'A', amount: 10000 }])
  assert.equal(a.total, 30000)
  assert.equal(a.headcount, 3)
  assert.equal(a.payerName, 'A')

  const b = computeSettlement({ participants: named([['A', 2], ['B', 1], ['C', 1]]), payerId: 2, totalText: '40000' })
  assert.deepEqual(b.rows.map((r) => r.share), [20000, 10000, 10000])
  assert.deepEqual(b.transfers, [{ from: 'A', to: 'B', amount: 20000 }, { from: 'C', to: 'B', amount: 10000 }])

  const c = computeSettlement({ participants: named([['A', 1], ['B', 1], ['C', 1]]), payerId: 3, totalText: '10050' })
  assert.deepEqual(c.rows.map((r) => r.share), [3450, 3300, 3300])
  assert.deepEqual(c.transfers, [{ from: 'A', to: 'C', amount: 3450 }, { from: 'B', to: 'C', amount: 3300 }])

  const solo = computeSettlement({ participants: named([['혼자', 1]]), payerId: 1, totalText: '9000' })
  assert.equal(solo.ok, true)
  assert.equal(solo.rows[0].balance, 0)
  assert.deepEqual(solo.transfers, [])

  const rnd = mulberry32(11)
  const weights = [0.5, 1, 1.5, 2, 3]
  for (let i = 0; i < 300; i += 1) {
    const n = 1 + Math.floor(rnd() * (i % 25 === 0 ? 18 : 10))
    const list = Array.from({ length: n }, (_, j) => [`p${j}`, weights[Math.floor(rnd() * weights.length)]])
    const total = 1 + Math.floor(rnd() * 500000)
    const payerId = 1 + Math.floor(rnd() * n)
    const r = computeSettlement({ participants: named(list), payerId, totalText: String(total) })
    assert.equal(r.ok, true, `case ${i}`)
    assert.equal(r.rows.reduce((s, x) => s + x.share, 0), total)
    const credit = r.rows.filter((x) => x.balance > 0).reduce((s, x) => s + x.balance, 0)
    assert.equal(r.transfers.reduce((s, t) => s + t.amount, 0), credit)
    for (const t of r.transfers) {
      assert.notEqual(t.from, t.to)
      assert.ok(t.amount > 0)
    }
  }

  const huge = computeSettlement({ participants: named([['A', '1' + '0'.repeat(308)], ['B', '1' + '0'.repeat(308)]]), payerId: 1, totalText: '1000' })
  assert.equal(huge.ok, false)
  assert.equal(huge.errors[0].field, 'form')
  const invalid = computeSettlement({ participants: [], payerId: 1, totalText: '1000' })
  assert.equal(invalid.ok, false)
})

test('U12 buildHistoryInput: 빈 값은 키를 생략하고 addEntry 가 받아들인다', () => {
  const menu = DEFAULT_MENUS[0]
  const date = new Date(2026, 11, 16, 12, 5)
  assert.deepEqual(buildHistoryInput({ menu, totalText: '36,000', headcount: 4, date }), {
    menuId: 'kimchi-jjigae', menuName: '김치찌개', category: '한식', totalAmount: 36000, headcount: 4, date,
  })
  for (const totalText of ['', 'abc', undefined]) {
    assert.equal('totalAmount' in buildHistoryInput({ menu, totalText, headcount: 4, date }), false, String(totalText))
  }
  for (const headcount of [0, NaN, 2.5, undefined, -2]) {
    assert.equal('headcount' in buildHistoryInput({ menu, totalText: '1000', headcount, date }), false, String(headcount))
  }
  assert.equal('date' in buildHistoryInput({ menu, totalText: '1000', headcount: 1 }), false)
  for (const input of [
    buildHistoryInput({ menu, totalText: '', headcount: 0 }),
    buildHistoryInput({ menu, totalText: '1,000', headcount: 3, date }),
    buildHistoryInput({ menu, totalText: 'x', headcount: NaN, date }),
  ]) {
    const store = createHistoryStore()
    assert.doesNotThrow(() => store.addEntry(input))
    assert.equal(store.listEntries()[0].menuId, menu.id)
  }
})

test('U13 formatWon·formatEntry·describeStoreError', () => {
  assert.equal(formatWon(36000), '36,000원')
  assert.equal(formatWon(0), '0원')
  assert.equal(formatWon(-3450), '-3,450원')
  assert.equal(formatWon(1234567), '1,234,567원')
  assert.equal(formatWon(999), '999원')
  const date = new Date(2026, 11, 16, 12, 5).toISOString()
  assert.deepEqual(formatEntry({ menuName: '김치찌개', category: '한식', headcount: 4, totalAmount: 36000, date }), { title: '김치찌개', meta: '12/16 12:05 · 한식 · 4명 · 36,000원' })
  assert.equal(formatEntry({ menuName: '김치찌개', category: '한식', headcount: 1, totalAmount: 0, date }).meta, '12/16 12:05 · 한식 · 1명')
  assert.equal(formatEntry({ menuName: 'a', category: 'b', headcount: 2, totalAmount: 5, date: new Date(2026, 0, 3, 9, 7).toISOString() }).meta, '1/3 09:07 · b · 2명 · 5원')
  assert.ok(describeStoreError(new TypeError('x')).includes('올바르지 않습니다'))
  assert.ok(describeStoreError(new TypeError('x')).includes('x'))
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' })
  assert.ok(describeStoreError(quota).includes('저장하지 못했습니다'))
  assert.ok(describeStoreError(new Error('x')).includes('저장하지 못했습니다'))
})

test('U14 getBrowserStorage·createBrowserDeps: 접근 예외는 메모리 폴백', () => {
  const store = { getItem: () => null, setItem: () => {} }
  assert.equal(getBrowserStorage({ get localStorage() { throw new Error('denied') } }), null)
  assert.equal(getBrowserStorage({}), null)
  assert.equal(getBrowserStorage({ localStorage: null }), null)
  assert.equal(getBrowserStorage({ localStorage: store }), store)

  const fallback = createBrowserDeps({ get localStorage() { throw new Error('denied') } })
  assert.equal(fallback.storageFallback, true)
  fallback.history.addEntry({ menuId: 'a', menuName: 'A', category: '한식' })
  assert.equal(fallback.history.listEntries().length, 1)

  const odd = createBrowserDeps({ localStorage: {} })
  assert.equal(odd.storageFallback, true)
  odd.history.addEntry({ menuId: 'a', menuName: 'A', category: '한식' })
  assert.equal(odd.history.listEntries().length, 1)

  const real = createBrowserDeps({ localStorage: store })
  assert.equal(real.storageFallback, false)
  assert.equal(real.reducedMotion(), false)
  assert.equal(createBrowserDeps({ localStorage: store, matchMedia: () => ({ matches: true }) }).reducedMotion(), true)
  assert.equal(createBrowserDeps({ localStorage: store, matchMedia: () => ({ matches: false }) }).reducedMotion(), false)
  assert.equal(typeof real.random(), 'number')
  assert.equal(typeof real.now(), 'number')
  assert.equal(typeof real.timers.setTimeout, 'function')
  const id = real.timers.setTimeout(() => { throw new Error('실행되면 안 됩니다') }, 1000)
  real.timers.clearTimeout(id)
})

test('U14b 실제 의존성: 난수·시각·타이머는 전역 함수에 그대로 이어진다', (t) => {
  const deps = createBrowserDeps({ localStorage: { getItem: () => null, setItem: () => {} } })
  // 난수가 상수로 굳으면 화면은 멀쩡해 보여도 늘 같은 메뉴가 나온다
  for (const value of [0.25, 0.75]) {
    const mocked = t.mock.method(Math, 'random', () => value)
    assert.equal(deps.random(), value)
    mocked.mock.restore()
  }
  for (const value of [FIXED_NOW, FIXED_NOW + 1]) {
    const mocked = t.mock.method(Date, 'now', () => value)
    assert.equal(deps.now(), value)
    mocked.mock.restore()
  }
  const fn = () => {}
  const set = t.mock.method(globalThis, 'setTimeout', () => 'timer-1')
  const clear = t.mock.method(globalThis, 'clearTimeout', () => {})
  const id = deps.timers.setTimeout(fn, 4300)
  deps.timers.clearTimeout(id)
  const calls = [set.mock.calls.map((c) => c.arguments), clear.mock.calls.map((c) => c.arguments)]
  set.mock.restore()
  clear.mock.restore()
  assert.deepEqual(calls, [[[fn, 4300]], [['timer-1']]])
})

test('U16 상수는 설계 값 그대로', () => {
  assert.deepEqual(
    { SPIN_MS, SPIN_TURNS, SPIN_FALLBACK_MARGIN_MS, RECENT_LIMIT, HISTORY_LIST_LIMIT, TOP_LIMIT, MAX_PARTICIPANTS, DEFAULT_PARTICIPANT_COUNT, BILL_UNIT },
    { SPIN_MS: 4000, SPIN_TURNS: 5, SPIN_FALLBACK_MARGIN_MS: 300, RECENT_LIMIT: 3, HISTORY_LIST_LIMIT: 5, TOP_LIMIT: 3, MAX_PARTICIPANTS: 20, DEFAULT_PARTICIPANT_COUNT: 4, BILL_UNIT: 100 },
  )
})

test('U15 sameCandidates: id 순서까지 같아야 같다', () => {
  const [a, b, c] = DEFAULT_MENUS
  assert.equal(sameCandidates([a, b], [a, b]), true)
  assert.equal(sameCandidates([a, b], [b, a]), false)
  assert.equal(sameCandidates([a, b], [a, b, c]), false)
  assert.equal(sameCandidates([a], [b]), false)
  assert.equal(sameCandidates([], []), true)
})

// ---------------------------------------------------------------------------
// F1~F3 4모듈 연동 흐름(DOM 없이, 실제 모듈 + 메모리 저장소)
// ---------------------------------------------------------------------------

test('F1 필터 → 추첨 → 기록 → 정산 → 송금', () => {
  const store = createHistoryStore()
  const { candidates } = getCandidates(DEFAULT_MENUS, { category: '한식', budgetText: '10000' })
  assert.equal(candidates.length, 3)
  const plan = planSpin({ candidates, recentIds: store.recentMenuIds(RECENT_LIMIT), random: () => 0 })
  assert.equal(plan.winner.id, 'kimchi-jjigae')
  const resolved = resolveTotalText({ currentText: '', userEdited: false, menu: plan.winner, headcount: 4 })
  assert.equal(resolved.text, '36000')

  store.addEntry(buildHistoryInput({ menu: plan.winner, totalText: resolved.text, headcount: 4, date: new Date(2026, 11, 16, 12, 0) }))
  const [entry] = store.listEntries()
  assert.equal(entry.menuId, 'kimchi-jjigae')
  assert.equal(entry.category, '한식')
  assert.equal(entry.totalAmount, 36000)
  assert.equal(entry.headcount, 4)
  assert.deepEqual(store.recentMenuIds(3), ['kimchi-jjigae'])
  assert.equal(store.topMenus(3).length, 1)
  assert.equal(store.topMenus(3)[0].count, 1)

  const settlement = computeSettlement({ participants: rowsOf([1, '가', '1'], [2, '나', '1'], [3, '다', '1'], [4, '라', '1']), payerId: 2, totalText: resolved.text })
  assert.deepEqual(settlement.rows.map((r) => r.share), [9000, 9000, 9000, 9000])
  assert.equal(settlement.transfers.length, 3)
  assert.equal(settlement.transfers.reduce((s, t) => s + t.amount, 0), 27000)
  assert.ok(settlement.transfers.every((t) => t.to === '나'))
})

test('F2 기록이 다음 추첨을 바꾼다', () => {
  const store = createHistoryStore()
  const { candidates } = getCandidates(DEFAULT_MENUS, { category: '한식', budgetText: '10000' })
  const draw = () => planSpin({ candidates, recentIds: store.recentMenuIds(RECENT_LIMIT), random: () => 0.12 }).winner
  const first = draw()
  assert.equal(first.id, 'kimchi-jjigae')
  store.addEntry(buildHistoryInput({ menu: first, totalText: '', headcount: 2, date: new Date(2026, 11, 16, 12, 0) }))
  const second = draw()
  assert.equal(second.id, 'bibimbap')
  store.addEntry(buildHistoryInput({ menu: second, totalText: '', headcount: 2, date: new Date(2026, 11, 17, 12, 0) }))
  const top = store.topMenus(3)
  assert.deepEqual(top.map((t) => t.menuId).sort(), ['bibimbap', 'kimchi-jjigae'])
  assert.ok(top.every((t) => t.count === 1))
})

function mapStorage(failOnSet = false) {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (failOnSet) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
      map.set(key, value)
    },
  }
}

test('F3 새로고침 유지와 저장 실패', () => {
  const storage = mapStorage()
  const a = createHistoryStore(storage)
  a.addEntry(buildHistoryInput({ menu: DEFAULT_MENUS[0], totalText: '36000', headcount: 4, date: new Date(2026, 11, 16, 12, 0) }))
  const b = createHistoryStore(storage)
  assert.deepEqual(b.listEntries(), a.listEntries())
  assert.equal(b.listEntries().length, 1)

  const full = createHistoryStore(mapStorage(true))
  assert.throws(() => full.addEntry(buildHistoryInput({ menu: DEFAULT_MENUS[0], totalText: '1', headcount: 1 })), (err) => err.name === 'QuotaExceededError')
  assert.deepEqual(full.listEntries(), [])
})

// ---------------------------------------------------------------------------
// A1~A4 정적·계약 시험 (index.html, 소스)
// ---------------------------------------------------------------------------

const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8')
const STYLE_TEXT = [...INDEX_HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
const MARKUP_TEXT = INDEX_HTML.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '')

// id 가 들어 있는 여는 태그 문자열 전체
function openingTagOf(html, id) {
  const m = new RegExp(`<[a-zA-Z][^<>]*\\sid="${id}"[^<>]*>`).exec(html)
  return m ? m[0] : null
}

test('A1 HTML 의 id 와 ELEMENT_IDS 가 정확히 일치한다', () => {
  const found = [...INDEX_HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  const expected = Object.values(ELEMENT_IDS)
  assert.equal(new Set(expected).size, expected.length, 'ELEMENT_IDS 값에 중복이 있습니다')
  for (const id of expected) {
    assert.equal(found.filter((x) => x === id).length, 1, `#${id} 는 정확히 한 번 있어야 합니다`)
  }
  assert.equal(new Set(found).size, found.length, 'HTML 에 중복 id 가 있습니다')
  const extra = found.filter((id) => !expected.includes(id))
  assert.deepEqual(extra, [], `ELEMENT_IDS 에 없는 id: ${extra.join(', ')}`)
})

test('A2 index.html 구조·접근성 정적 검사', () => {
  assert.match(INDEX_HTML, /<html[^>]*\blang="ko"/)
  assert.match(INDEX_HTML, /<meta[^>]*name="viewport"/)
  assert.match(INDEX_HTML, /<meta[^>]*charset="utf-8"/i)
  const scripts = [...INDEX_HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 1)
  assert.match(scripts[0][1], /type="module"/)
  assert.match(scripts[0][1], /src="\/src\/app\.mjs"/)
  assert.equal(scripts[0][2].trim(), '', '인라인 스크립트 본문이 있습니다')
  assert.equal(/\son[a-z]+\s*=/i.test(MARKUP_TEXT), false, '이벤트 속성이 있습니다')
  assert.equal(/https?:\/\//.test(INDEX_HTML), false, '외부 주소가 있습니다')
  assert.match(INDEX_HTML, /<link[^>]*rel="icon"/)

  // 정적 입력 요소는 label[for] 또는 aria-label 이 있어야 한다
  const controls = [...MARKUP_TEXT.matchAll(/<(input|select|textarea)\b[^>]*>/g)]
  assert.ok(controls.length >= 3)
  for (const [tag] of controls) {
    const id = /\sid="([^"]+)"/.exec(tag)?.[1]
    const hasLabel = id !== undefined && new RegExp(`<label[^>]*\\sfor="${id}"`).test(MARKUP_TEXT)
    assert.ok(hasLabel || /\saria-label="[^"]+"/.test(tag), `레이블이 없는 입력: ${tag}`)
  }

  assert.match(openingTagOf(INDEX_HTML, 'result'), /\saria-live="polite"/)
  assert.match(openingTagOf(INDEX_HTML, 'filter-error'), /\srole="alert"/)
  assert.match(openingTagOf(INDEX_HTML, 'bill-errors'), /\srole="alert"/)
  assert.match(openingTagOf(INDEX_HTML, 'record-status'), /\srole="status"/)
  for (const id of ['roulette-panel', 'bill-panel', 'history-panel']) {
    assert.match(openingTagOf(INDEX_HTML, id), /\saria-label="[^"]+"/, id)
  }

  // 포인터는 회전 요소 밖(형제)에 있고 회전 요소는 빈 요소다
  const pointerAt = INDEX_HTML.indexOf('id="wheel-pointer"')
  const rotorAt = INDEX_HTML.indexOf('id="wheel-rotor"')
  assert.ok(pointerAt > 0 && rotorAt > pointerAt, '포인터가 회전 요소보다 앞에 있어야 합니다')
  assert.match(INDEX_HTML, /id="wheel-rotor"[^>]*><\/div>/)
  assert.match(openingTagOf(INDEX_HTML, 'wheel-pointer'), /aria-hidden="true"/)
  assert.match(openingTagOf(INDEX_HTML, 'wheel-rotor'), /aria-hidden="true"/)
  // 초기 상태: 기록 버튼 비활성, 숨김 요소
  assert.match(openingTagOf(INDEX_HTML, 'record-btn'), /\sdisabled/)
  for (const id of ['filter-error', 'wheel-empty', 'wheel-single', 'bill-errors', 'bill-result', 'transfer-empty', 'storage-note']) {
    assert.match(openingTagOf(INDEX_HTML, id), /\shidden/, `${id} 는 처음에 숨겨져야 합니다`)
  }
})

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('A3 색 대비와 CSS 규칙(포커스 링·좁은 화면·hidden)', () => {
  const rootBlock = /:root\s*\{([^}]*)\}/.exec(STYLE_TEXT)?.[1]
  assert.ok(rootBlock, ':root 변수 블록이 있어야 합니다')
  const vars = Object.fromEntries([...rootBlock.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]))
  const pairs = [
    ['--text', '--surface', 4.5], ['--text', '--bg', 4.5], ['--muted', '--surface', 4.5], ['--muted', '--bg', 4.5],
    ['--accent-text', '--accent', 4.5], ['--danger', '--surface', 4.5], ['--ok', '--surface', 4.5], ['--control-border', '--surface', 3.0],
  ]
  for (const [fg, bg, min] of pairs) {
    assert.ok(vars[fg] && vars[bg], `${fg}·${bg} 변수가 필요합니다`)
    assert.ok(contrast(vars[fg], vars[bg]) >= min, `${fg} 대 ${bg} 대비 ${contrast(vars[fg], vars[bg]).toFixed(2)} < ${min}`)
  }
  const focus = /:focus-visible[^{]*\{([^}]*)\}/.exec(STYLE_TEXT)?.[1]
  assert.ok(focus, ':focus-visible 규칙이 있어야 합니다')
  const outline = /outline\s*:\s*(\d+)px/.exec(focus)
  assert.ok(outline && Number(outline[1]) >= 2, '포커스 링 두께는 2px 이상이어야 합니다')
  assert.match(STYLE_TEXT, /@media\s*\(\s*max-width\s*:\s*800px\s*\)/)
  assert.match(STYLE_TEXT, /\[hidden\]\s*\{[^}]*display\s*:\s*none/)
})

test('A4 소스 규약: 외부 패키지 없음, 4모듈 import, innerHTML 은 휠 SVG 와 빈 문자열뿐', () => {
  // 한 줄·여러 줄 import, 부수효과 import('x' 만 쓰는 꼴), 재수출을 모두 모은다
  const importLines = (src) => [
    ...src.matchAll(/^[ \t]*import\s*(?:[^'"()]*?\bfrom\s*)?['"]([^'"]+)['"]/gm),
    ...src.matchAll(/^[ \t]*export\s*(?:\*(?:\s*as\s+\w+)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]/gm),
  ].map((m) => m[1])
  assert.deepEqual(
    importLines("import 'a'\nimport b from 'b'\nimport {\n  c,\n} from \"c\"\nimport * as d from 'd'\nexport { e } from 'e'\nexport * from 'f'\nexport const g = 'g'\n"),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  )
  const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'app.mjs'), 'utf8')
  const serverSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'server.mjs'), 'utf8')
  for (const [name, src] of [['app.mjs', appSrc], ['server.mjs', serverSrc]]) {
    const specs = importLines(src)
    assert.ok(specs.length > 0, name)
    for (const spec of specs) {
      assert.ok(spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('node:'), `${name}: 허용되지 않는 import '${spec}'`)
    }
    assert.equal(/\bimport\s*\(/.test(src), false, `${name}: 동적 import 금지`)
    assert.equal(/\beval\s*\(/.test(src), false, `${name}: eval 금지`)
    assert.equal(/new\s+Function\b/.test(src), false, `${name}: new Function 금지`)
    assert.equal(/document\.write\b/.test(src), false, `${name}: document.write 금지`)
  }
  const appSpecs = importLines(appSrc)
  for (const mod of ['./menu-engine.mjs', './roulette-wheel.mjs', './split-bill.mjs', './history-store.mjs']) {
    assert.ok(appSpecs.includes(mod), `app.mjs 가 ${mod} 를 import 해야 합니다`)
  }
  const htmlLines = appSrc.split(/\r?\n/).filter((line) => !line.trim().startsWith('//') && line.includes('innerHTML'))
  assert.ok(htmlLines.length > 0)
  for (const line of htmlLines) {
    assert.ok(line.includes('renderWheelSvg(') || /innerHTML\s*=\s*''/.test(line), `innerHTML 사용 줄이 허용 범위 밖입니다: ${line.trim()}`)
  }
})

// ---------------------------------------------------------------------------
// 가짜 document — initApp 이 쓰는 DOM 표면만 구현한다(index.html 의 id 에서 요소를 만든다)
// ---------------------------------------------------------------------------

class FakeStyle {
  constructor(owner) {
    this.owner = owner
    this.values = { transition: '', transform: '' }
  }
  get transition() { return this.values.transition }
  set transition(v) { this.values.transition = v; this.owner.doc.log.push(`${this.owner.id}.transition=${v}`) }
  get transform() { return this.values.transform }
  set transform(v) { this.values.transform = v; this.owner.doc.log.push(`${this.owner.id}.transform=${v}`) }
}

class FakeElement {
  constructor(doc, tag, id = '') {
    this.doc = doc
    this.tagName = tag.toUpperCase()
    this.id = id
    this.children = []
    this.parent = null
    this.listeners = {}
    this.attrs = {}
    this.dataset = {}
    this.style = new FakeStyle(this)
    this.value = ''
    this.checked = false
    this.disabled = false
    this.hidden = false
    this.className = ''
    this.type = ''
    this.name = ''
    this.textLog = []
    this.counts = { replaceChildren: 0, append: 0, getBoundingClientRect: 0, remove: 0 }
    this._text = ''
    this._innerHTML = ''
  }

  get textContent() {
    return this.children.length > 0 ? this.children.map((c) => c.textContent).join('') : this._text
  }
  set textContent(v) {
    for (const child of this.children) child.parent = null
    this.children = []
    this._text = String(v)
    this.textLog.push(this._text)
  }

  get innerHTML() { return this._innerHTML }
  set innerHTML(v) {
    for (const child of this.children) child.parent = null
    this.children = []
    this._innerHTML = String(v)
    this.doc.innerHTMLLog.push({ id: this.id, value: this._innerHTML })
  }

  _adopt(node) {
    if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node)
    node.parent = this
    this.children.push(node)
  }
  append(...nodes) {
    this.counts.append += 1
    for (const node of nodes) this._adopt(node)
  }
  replaceChildren(...nodes) {
    this.counts.replaceChildren += 1
    for (const child of this.children) child.parent = null
    this.children = []
    this._text = ''
    for (const node of nodes) this._adopt(node)
  }
  remove() {
    this.counts.remove += 1
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this)
    this.parent = null
  }

  addEventListener(type, fn) {
    ;(this.listeners[type] ??= []).push(fn)
  }
  dispatch(type, init = {}) {
    const event = { type, target: this, preventDefault() {}, ...init }
    for (const fn of [...(this.listeners[type] ?? [])]) fn(event)
  }
  focus() { this.doc.activeElement = this }
  setAttribute(name, value) { this.attrs[name] = String(value) }
  getAttribute(name) { return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null }
  removeAttribute(name) { delete this.attrs[name] }
  getBoundingClientRect() {
    this.counts.getBoundingClientRect += 1
    this.doc.log.push(`${this.id}.reflow`)
    return { left: 0, top: 0, width: 0, height: 0 }
  }
}

class FakeDocument {
  constructor() {
    this.byId = new Map()
    this.log = []
    this.innerHTMLLog = []
    this.activeElement = null
  }
  getElementById(id) { return this.byId.get(id) ?? null }
  createElement(tag) { return new FakeElement(this, tag) }
}

// html 의 id 마다 요소를 만든다. 정적 hidden·disabled·value 와 단순 텍스트, select 의 option 도 옮긴다.
function makeFakeDocument(html, { omit } = {}) {
  const doc = new FakeDocument()
  for (const m of html.matchAll(/<([a-z0-9]+)\b([^<>]*?)\sid="([^"]+)"([^<>]*)>/g)) {
    const [whole, tag, pre, id, post] = m
    if (id === omit) continue
    const el = new FakeElement(doc, tag, id)
    const attrs = ` ${pre} ${post} `
    el.hidden = /\shidden[\s>=]/.test(attrs)
    el.disabled = /\sdisabled[\s>=]/.test(attrs)
    el.value = /\svalue="([^"]*)"/.exec(attrs)?.[1] ?? ''
    const rest = html.slice(m.index + whole.length)
    if (tag === 'select') {
      for (const o of /^([\s\S]*?)<\/select>/.exec(rest)[1].matchAll(/<option\s+value="([^"]*)"[^>]*>([^<]*)<\/option>/g)) {
        const option = doc.createElement('option')
        option.value = o[1]
        option._text = o[2]
        el.children.push(option)
        option.parent = el
      }
    } else {
      const inner = new RegExp(`^([^<]*)</${tag}>`).exec(rest)
      if (inner) el._text = inner[1]
    }
    doc.byId.set(id, el)
  }
  return doc
}

function hasClass(el, cls) { return el.className.split(/\s+/).includes(cls) }
function findByClass(root, cls) {
  if (hasClass(root, cls)) return root
  for (const child of root.children) {
    const found = findByClass(child, cls)
    if (found) return found
  }
  return null
}

// 가짜 타이머: 실제로 기다리지 않고 fire 로 직접 실행한다.
function makeTimers() {
  let nextId = 1
  const created = []
  const cleared = []
  const live = new Map()
  return {
    created,
    cleared,
    setTimeout(fn, ms) {
      const id = nextId++
      const timer = { id, fn, ms }
      created.push(timer)
      live.set(id, timer)
      return id
    },
    clearTimeout(id) {
      cleared.push(id)
      live.delete(id)
    },
    pending: () => [...live.values()],
    fire(id) {
      const timer = live.get(id)
      assert.ok(timer, `대기 중인 타이머 ${id} 가 없습니다`)
      live.delete(id)
      timer.fn()
    },
    // 이미 취소·실행된 타이머의 콜백을 늦게 호출하는 상황을 흉내 낸다.
    fireRaw(id) {
      created.find((t) => t.id === id).fn()
    },
  }
}

const FIXED_NOW = new Date(2026, 11, 16, 12, 0).getTime()

function boot({ random = () => 0, history = createHistoryStore(), reducedMotion = () => false, deps = {}, omit } = {}) {
  const doc = makeFakeDocument(INDEX_HTML, { omit })
  const timers = makeTimers()
  const calls = { random: 0 }
  const app = initApp(doc, {
    history,
    random: () => { calls.random += 1; return random() },
    now: () => FIXED_NOW,
    timers,
    reducedMotion,
    ...deps,
  })
  const el = (key) => doc.getElementById(ELEMENT_IDS[key])
  const rotor = el('wheelRotor')
  const finish = () => rotor.dispatch('transitionend', { target: rotor, propertyName: 'transform' })
  const spin = () => {
    el('spinBtn').dispatch('click')
    finish()
  }
  const rows = () => [...el('billRows').children]
  const field = (row, cls) => findByClass(row, cls)
  const type = (element, value, eventType = 'input') => {
    element.value = value
    element.dispatch(eventType)
  }
  return { doc, app, timers, history, calls, el, rotor, finish, spin, rows, field, type }
}

const sliceCount = (html) => (html.match(/class="wheel-slice"/g) ?? []).length
const state = (t) => t.app.getState()

// ---------------------------------------------------------------------------
// D1~D17 DOM 배선
// ---------------------------------------------------------------------------

test('D1 초기 상태: 분류·후보·휠·빈 기록·참가자 4행', () => {
  const t = boot()
  assert.deepEqual(t.el('filterCategory').children.map((o) => o.value), ['', '한식', '중식', '일식', '양식', '분식'])
  assert.equal(t.el('candidateCount').textContent, '후보 16개')
  assert.ok(t.rotor.innerHTML.startsWith('<svg'))
  assert.equal(sliceCount(t.rotor.innerHTML), 16)
  assert.equal(t.el('historyRecentEmpty').hidden, false)
  assert.equal(t.el('historyTopEmpty').hidden, false)
  assert.equal(t.el('historyRecent').children.length, 0)
  assert.equal(t.el('historyTop').children.length, 0)
  assert.equal(t.el('storageNote').hidden, true)
  assert.equal(t.rows().length, 4)
  assert.deepEqual(t.rows().map((r) => t.field(r, 'bill-payer').checked), [true, false, false, false])
  assert.deepEqual(t.rows().map((r) => t.field(r, 'bill-name').value), ['참가자 1', '참가자 2', '참가자 3', '참가자 4'])
  assert.deepEqual(t.rows().map((r) => t.field(r, 'bill-weight').value), ['1', '1', '1', '1'])
  assert.ok(t.rows().every((r) => t.field(r, 'bill-payer').type === 'radio' && t.field(r, 'bill-payer').name === 'payer'), '결제자는 같은 name 의 라디오')
  assert.equal(t.el('billTotal').value, '')
  assert.equal(t.el('recordBtn').disabled, true)
  assert.equal(t.el('spinBtn').disabled, false)
  assert.equal(t.el('billApplySuggest').disabled, true)
  assert.equal(t.el('billEmpty').hidden, false)
  assert.equal(t.el('billResult').hidden, true)
  assert.equal(t.el('wheelRotor').hidden, false)
  assert.equal(t.el('wheelPointer').hidden, false)
  assert.equal(t.el('wheelEmpty').hidden, true)
  assert.equal(t.el('filterError').hidden, true)
  assert.equal(state(t).rotation, 0)
  assert.equal(state(t).spinning, false)
  assert.equal(t.el('billTotalHint').textContent.includes('추천 금액'), true)
})

test('D2 스핀 한 번(전이 경로): 잠금 → transitionend 로 완료', () => {
  const t = boot()
  t.el('spinBtn').dispatch('click')
  for (const key of ['spinBtn', 'filterCategory', 'filterBudget', 'recordBtn']) {
    assert.equal(t.el(key).disabled, true, key)
  }
  assert.equal(t.el('wheelBox').getAttribute('aria-busy'), 'true')
  assert.ok(t.el('result').textContent.includes('돌리는 중'))
  assert.ok(t.el('spinBtn').textContent.includes('돌리는 중'))
  assert.ok(t.rotor.style.transition.includes('4000ms'))
  const plan = state(t).lastPlan
  assert.equal(plan.targetIndex, 0)
  const target = nextRotation(0, plan.totalDegrees)
  assert.equal(t.rotor.style.transform, `rotate(${target}deg)`)
  assert.equal(state(t).rotation, 0, '회전 각도는 완료 시점에 갱신된다')
  assert.equal(t.timers.pending().length, 1)
  assert.equal(t.timers.pending()[0].ms, SPIN_MS + SPIN_FALLBACK_MARGIN_MS)
  const timerId = t.timers.pending()[0].id

  t.finish()
  assert.ok(t.el('result').textContent.includes('김치찌개'))
  assert.equal(t.el('result').dataset.menuId, 'kimchi-jjigae')
  for (const key of ['spinBtn', 'filterCategory', 'filterBudget']) assert.equal(t.el(key).disabled, false, key)
  assert.equal(t.el('recordBtn').disabled, false)
  assert.equal(t.timers.pending().length, 0)
  assert.ok(t.timers.cleared.includes(timerId))
  assert.equal(t.el('wheelBox').getAttribute('aria-busy'), 'false')
  assert.equal(state(t).rotation, target)
  assert.equal(state(t).spinning, false)
  assert.equal(t.rotor.style.transform, `rotate(${state(t).rotation}deg)`)
  assert.equal(t.el('spinBtn').textContent, '룰렛 돌리기')
})

test('D3 종료 안전장치: 타이머만으로 완료, 늦은 이벤트 무시, 엉뚱한 이벤트 무시, 축소 모션 즉시', () => {
  // (a) 전이 이벤트 없이 타이머만
  const a = boot()
  a.el('spinBtn').dispatch('click')
  a.timers.fire(a.timers.pending()[0].id)
  assert.ok(a.el('result').textContent.includes('김치찌개'))
  assert.equal(state(a).spinning, false)

  // (b) 완료 뒤 늦은 transitionend·타이머는 아무것도 바꾸지 않는다
  const b = boot()
  b.el('spinBtn').dispatch('click')
  const lateTimer = b.timers.pending()[0].id
  b.finish()
  const updates = b.el('result').textLog.length
  const rotation = state(b).rotation
  b.finish()
  b.timers.fireRaw(lateTimer)
  assert.equal(b.el('result').textLog.length, updates)
  assert.equal(state(b).rotation, rotation)
  assert.equal(b.history.listEntries().length, 0)

  // (c) 회전 요소가 아닌 대상·다른 속성은 무시
  const c = boot()
  c.el('spinBtn').dispatch('click')
  c.rotor.dispatch('transitionend', { target: c.el('wheelBox'), propertyName: 'transform' })
  c.rotor.dispatch('transitionend', { target: c.rotor, propertyName: 'opacity' })
  assert.equal(state(c).spinning, true)
  assert.ok(c.el('result').textContent.includes('돌리는 중'))
  assert.equal(c.timers.pending().length, 1)

  // (e) 옛 스핀의 늦은 콜백은 새로 시작한 스핀을 끝내지 못한다
  const e = boot()
  e.el('spinBtn').dispatch('click')
  const oldTimer = e.timers.pending()[0].id
  e.finish()
  e.el('spinBtn').dispatch('click')
  assert.equal(state(e).spinning, true)
  e.timers.fireRaw(oldTimer)
  assert.equal(state(e).spinning, true, '옛 타이머가 새 스핀을 끝냈습니다')
  assert.ok(e.el('result').textContent.includes('돌리는 중'))
  e.finish()
  assert.equal(state(e).spinning, false)

  // (d) 모션 줄이기: 전이 없이 타이머 없이 즉시 완료
  const d = boot({ reducedMotion: () => true })
  d.el('spinBtn').dispatch('click')
  assert.equal(d.rotor.style.transition, 'none')
  assert.equal(d.timers.created.length, 0)
  assert.ok(d.el('result').textContent.includes('김치찌개'))
  assert.equal(state(d).spinning, false)
  assert.equal(d.rotor.style.transform, `rotate(${state(d).rotation}deg)`)
  assert.equal(state(d).rotation, nextRotation(0, state(d).lastPlan.totalDegrees))
  assert.equal(d.el('recordBtn').disabled, false)
})

test('D4 회전 중 잠금: 스핀 재진입·필터 변경·기록 무시, 컨트롤은 상태값으로 복원', () => {
  const t = boot()
  t.spin()
  t.el('spinBtn').dispatch('click')
  const randomBefore = t.calls.random
  const htmlBefore = t.doc.innerHTMLLog.length
  const timersBefore = t.timers.created.length
  t.el('spinBtn').dispatch('click')
  assert.equal(t.calls.random, randomBefore, '회전 중 재진입은 난수를 쓰지 않는다')
  assert.equal(t.timers.created.length, timersBefore)

  t.el('filterCategory').value = '한식'
  t.el('filterCategory').dispatch('change')
  t.type(t.el('filterBudget'), '1000')
  assert.equal(state(t).candidates.length, 16)
  assert.deepEqual(state(t).filter, { category: '', budgetText: '' })
  assert.equal(t.doc.innerHTMLLog.length, htmlBefore)
  assert.equal(t.el('filterCategory').value, '')
  assert.equal(t.el('filterBudget').value, '')
  t.el('recordBtn').dispatch('click')
  assert.equal(t.history.listEntries().length, 0)
  assert.equal(t.el('recordStatus').textContent, '', '회전 중 기록 클릭이 문구를 남겼습니다')

  t.finish()
  t.type(t.el('filterBudget'), '10000')
  assert.ok(state(t).candidates.length < 16)
  assert.equal(t.el('filterBudget').value, '10000')
})

test('D4b 결과가 없을 때 기록 클릭은 아무 일도 하지 않는다', () => {
  const t = boot()
  t.el('recordBtn').dispatch('click')
  assert.equal(t.history.listEntries().length, 0)
  assert.equal(t.el('recordStatus').textContent, '')
  assert.equal(t.el('recordBtn').textContent, '오늘 점심으로 기록')
})

test('D5 두 번째 스핀: 항상 시계방향으로 누적, 정지 각도 일치', () => {
  const t = boot({ random: () => 0.37 })
  t.spin()
  const first = state(t).rotation
  t.spin()
  const second = state(t).rotation
  const plan = state(t).lastPlan
  assert.ok(second - first >= SPIN_TURNS * 360)
  const rem = (((second - plan.totalDegrees) % 360) + 360) % 360
  assert.ok(Math.min(rem, 360 - rem) < 1e-6, `rem=${rem}`)
  assert.equal(t.rotor.style.transform, `rotate(${second}deg)`)
  assert.equal(t.el('recordBtn').disabled, false)
  assert.ok(t.doc.log.filter((line) => line === 'wheel-rotor.reflow').length >= 2, '전이 시작점을 확정하는 리플로')
})

test('D6 후보 0개·예산 오류: 안내 후 복구', () => {
  const t = boot()
  t.type(t.el('filterBudget'), '1000')
  assert.equal(t.el('wheelEmpty').hidden, false)
  assert.ok(t.el('wheelEmpty').textContent.includes('조건에 맞는 메뉴'))
  assert.equal(t.el('spinBtn').disabled, true)
  assert.equal(t.el('candidateCount').textContent, '후보 0개')
  assert.equal(t.rotor.innerHTML, '')
  assert.equal(t.el('wheelRotor').hidden, true)
  assert.equal(t.el('wheelPointer').hidden, true)

  // 비활성 버튼을 우회해 클릭이 들어와도 추첨하지 않는다
  t.el('spinBtn').dispatch('click')
  assert.equal(t.calls.random, 0)
  assert.equal(state(t).spinning, false)
  assert.equal(state(t).lastResult, null)

  t.type(t.el('filterBudget'), '')
  assert.ok(t.rotor.innerHTML.startsWith('<svg'))
  assert.equal(sliceCount(t.rotor.innerHTML), 16)
  assert.equal(t.el('spinBtn').disabled, false)
  assert.equal(t.el('wheelEmpty').hidden, true)
  assert.equal(t.el('wheelRotor').hidden, false)

  assert.doesNotThrow(() => t.type(t.el('filterBudget'), 'abc'))
  assert.equal(t.el('filterError').hidden, false)
  assert.ok(t.el('filterError').textContent.includes('예산'))
  assert.equal(t.el('spinBtn').disabled, true)
  assert.equal(t.el('wheelEmpty').hidden, false)
  assert.equal(t.el('candidateCount').textContent, '')

  t.type(t.el('filterBudget'), '')
  assert.equal(t.el('filterError').hidden, true)
  assert.equal(sliceCount(t.rotor.innerHTML), 16)
  assert.equal(t.el('spinBtn').disabled, false)
  t.type(t.el('filterBudget'), '0')
  assert.equal(t.el('candidateCount').textContent, '후보 0개')
})

test('D7 후보 1개: 휠 없이 즉시 당첨, 난수·타이머를 쓰지 않는다', () => {
  const t = boot()
  t.type(t.el('filterCategory'), '분식', 'change')
  t.type(t.el('filterBudget'), '6000')
  assert.ok(t.el('wheelSingle').textContent.includes('떡볶이 세트'))
  assert.equal(t.el('wheelSingle').hidden, false)
  assert.equal(t.rotor.innerHTML, '')
  assert.equal(t.el('candidateCount').textContent, '후보 1개')
  assert.equal(t.el('spinBtn').disabled, false)
  t.el('spinBtn').dispatch('click')
  assert.equal(t.timers.created.length, 0)
  assert.equal(t.calls.random, 0)
  assert.ok(t.el('result').textContent.includes('떡볶이 세트'))
  assert.equal(t.el('result').dataset.menuId, 'tteokbokki')
  assert.equal(t.el('recordBtn').disabled, false)
  assert.equal(state(t).spinning, false)
})

test('D8 기록: 한 번만 저장되고 최근 기록·TOP 에 반영', () => {
  const t = boot()
  t.spin()
  assert.equal(t.el('billTotal').value, '36000')
  t.el('recordBtn').dispatch('click')
  const entries = t.history.listEntries()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].menuId, 'kimchi-jjigae')
  assert.equal(entries[0].category, '한식')
  assert.equal(entries[0].headcount, 4)
  assert.equal(entries[0].totalAmount, 36000)
  assert.equal(entries[0].date, new Date(FIXED_NOW).toISOString())
  assert.equal(t.el('recordBtn').disabled, true)
  assert.ok(t.el('recordBtn').textContent.includes('기록 완료'))
  assert.ok(t.el('recordStatus').textContent.includes('기록'))
  assert.equal(t.el('historyRecent').children.length, 1)
  assert.ok(t.el('historyRecent').children[0].textContent.includes('김치찌개'))
  assert.equal(t.el('historyTop').children.length, 1)
  assert.ok(t.el('historyTop').children[0].textContent.includes('1회'))
  assert.equal(t.el('historyRecentEmpty').hidden, true)
  assert.equal(t.el('historyTopEmpty').hidden, true)

  t.el('recordBtn').dispatch('click')
  assert.equal(t.history.listEntries().length, 1, '같은 결과는 한 번만 기록한다')

  t.el('spinBtn').dispatch('click')
  assert.equal(t.el('recordBtn').textContent, '오늘 점심으로 기록')
  assert.equal(t.el('recordStatus').textContent, '')
  t.finish()
  assert.equal(t.el('recordBtn').disabled, false)
})

test('D8c 기록의 인원수는 화면의 참가자 수를 따른다', () => {
  const t = boot()
  t.field(t.rows()[3], 'bill-remove').dispatch('click')
  t.field(t.rows()[2], 'bill-remove').dispatch('click')
  assert.equal(t.rows().length, 2)
  t.spin()
  assert.equal(t.el('billTotal').value, '18000', '가격 x 2명')
  t.el('recordBtn').dispatch('click')
  const entries = t.history.listEntries()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].headcount, 2)
  assert.equal(entries[0].totalAmount, 18000)
})

test('D8b 최근 기록은 최신순 5건, 인기 메뉴는 상위 3건', () => {
  const history = createHistoryStore()
  const ids = ['kimchi-jjigae', 'bibimbap', 'udon', 'tonkatsu', 'jjamppong', 'carbonara', 'tteokbokki']
  ids.forEach((id, i) => {
    const menu = DEFAULT_MENUS.find((m) => m.id === id)
    history.addEntry(buildHistoryInput({ menu, totalText: '9000', headcount: 2, date: new Date(2026, 11, 1 + i, 12, 0) }))
  })
  history.addEntry(buildHistoryInput({ menu: DEFAULT_MENUS.find((m) => m.id === 'udon'), totalText: '9000', headcount: 2, date: new Date(2026, 11, 20, 12, 0) }))
  const t = boot({ history })
  const recent = t.el('historyRecent').children
  assert.equal(recent.length, 5)
  assert.deepEqual(recent.map((li) => li.children[0].textContent), ['우동', '떡볶이 세트', '까르보나라', '짬뽕', '돈카츠'])
  const top = t.el('historyTop').children
  assert.equal(top.length, 3)
  assert.ok(top[0].textContent.includes('우동') && top[0].textContent.includes('2회'))
  assert.equal(t.el('historyRecentEmpty').hidden, true)
  assert.equal(t.el('historyTopEmpty').hidden, true)
})

test('D8d 화면에서 기록한 메뉴는 다음 추첨에서 감점된다(최근 3가지)', () => {
  const t = boot({ random: () => 0.05 })
  t.spin()
  assert.equal(t.el('result').dataset.menuId, 'kimchi-jjigae') // 0.05 × 16 = 0.8 → 첫 칸
  t.spin()
  assert.equal(t.el('result').dataset.menuId, 'kimchi-jjigae') // 기록하지 않았으면 그대로
  t.el('recordBtn').dispatch('click')
  t.spin()
  assert.equal(t.el('result').dataset.menuId, 'bibimbap') // 0.05 × 15.25 = 0.7625 → 첫 칸 폭 0.25 를 지나 둘째 칸

  // 감점 대상은 최근 3가지까지다: 4번째로 오래된 김치찌개는 원래 가중치로 돌아온다
  const history = createHistoryStore()
  for (const [day, id] of [[1, 'kimchi-jjigae'], [2, 'udon'], [3, 'tonkatsu'], [4, 'gimbap-ramyeon']]) {
    const menu = DEFAULT_MENUS.find((m) => m.id === id)
    history.addEntry({ menuId: menu.id, menuName: menu.name, category: menu.category, date: new Date(2026, 11, day, 12) })
  }
  const t2 = boot({ history, random: () => 0.05 })
  t2.spin()
  assert.equal(t2.el('result').dataset.menuId, 'kimchi-jjigae') // 0.05 × 13.75 = 0.6875 < 1
})

test('D9 저장 실패: 화면에 안내하고 재시도할 수 있다', () => {
  const failing = createHistoryStore({
    getItem: () => null,
    setItem: () => { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }) },
  })
  const t = boot({ history: failing })
  t.spin()
  assert.doesNotThrow(() => t.el('recordBtn').dispatch('click'))
  assert.ok(t.el('recordStatus').textContent.includes('저장하지 못했습니다'))
  assert.equal(t.el('recordBtn').disabled, false)
  assert.equal(t.el('historyRecent').children.length, 0)
  assert.equal(t.el('historyRecentEmpty').hidden, false)
  assert.doesNotThrow(() => t.el('recordBtn').dispatch('click'))
  t.spin()
  assert.ok(t.el('result').textContent.includes('김치찌개'))
})

test('D10 필터 변경과 결과 무효화: 후보 집합이 바뀔 때만', () => {
  const t = boot()
  t.spin()
  const reflowsBefore = t.rotor.counts.getBoundingClientRect
  const logStart = t.doc.log.length
  t.type(t.el('filterCategory'), '한식', 'change')
  assert.equal(state(t).candidates.length, 5)
  assert.equal(t.el('result').textContent, '')
  assert.equal(t.el('result').dataset.menuId, undefined)
  assert.equal(t.el('recordBtn').disabled, true)
  assert.equal(state(t).rotation, 0)
  assert.equal(state(t).lastResult, null)
  assert.equal(t.rotor.style.transform, 'rotate(0deg)')
  assert.ok(t.rotor.counts.getBoundingClientRect > reflowsBefore, '휠을 다시 그릴 때 강제 리플로가 필요합니다')
  const log = t.doc.log.slice(logStart)
  const none = log.indexOf('wheel-rotor.transition=none')
  const reset = log.indexOf('wheel-rotor.transform=rotate(0deg)')
  const reflow = log.indexOf('wheel-rotor.reflow')
  const restore = log.lastIndexOf('wheel-rotor.transition=')
  assert.ok(none >= 0 && none < reset, '전이를 끈 뒤에 각도를 되돌립니다')
  assert.ok(reset < reflow && reflow < restore && restore > none, '리플로 뒤에 전이를 복구합니다')
  assert.ok(t.rotor.innerHTML.startsWith('<svg'))
  assert.equal(sliceCount(t.rotor.innerHTML), 5)

  // 같은 후보 집합이 되는 변경은 아무것도 지우지 않는다
  t.spin()
  const resultText = t.el('result').textContent
  const transform = t.rotor.style.transform
  const htmlLogs = t.doc.innerHTMLLog.length
  t.type(t.el('filterBudget'), '99999')
  assert.equal(t.el('result').textContent, resultText)
  assert.equal(t.el('recordBtn').disabled, false)
  assert.equal(t.rotor.style.transform, transform)
  assert.equal(t.doc.innerHTMLLog.length, htmlLogs)
  assert.notEqual(state(t).lastResult, null)
})

test('D11 참가자 행: 추가·삭제는 해당 행만, 타이핑은 다시 그리지 않는다', () => {
  const t = boot()
  const before = t.rows()
  const rowsEl = t.el('billRows')
  assert.equal(rowsEl.counts.replaceChildren, 1)

  t.el('billAdd').dispatch('click')
  assert.equal(t.rows().length, 5)
  assert.equal(t.doc.activeElement, t.field(t.rows()[4], 'bill-name'))
  before.forEach((row, i) => assert.equal(t.rows()[i], row, `기존 ${i + 1}행은 같은 요소`))
  assert.equal(rowsEl.counts.replaceChildren, 1)

  const appends = rowsEl.counts.append
  const nameInput = t.field(t.rows()[1], 'bill-name')
  t.type(nameInput, '영희')
  assert.equal(t.field(t.rows()[1], 'bill-name'), nameInput)
  assert.equal(rowsEl.counts.replaceChildren, 1)
  assert.equal(rowsEl.counts.append, appends)
  assert.equal(state(t).participants[1].name, '영희')
  t.type(t.field(t.rows()[2], 'bill-weight'), '2')
  assert.equal(state(t).participants[2].weightText, '2')

  // 삭제: 해당 행만 사라지고 번호를 다시 매긴다
  const survivors = [t.rows()[0], t.rows()[2], t.rows()[3], t.rows()[4]]
  t.field(t.rows()[1], 'bill-remove').dispatch('click')
  assert.equal(t.rows().length, 4)
  survivors.forEach((row, i) => assert.equal(t.rows()[i], row))
  t.rows().forEach((row, i) => {
    assert.equal(t.field(row, 'bill-name').getAttribute('aria-label'), `참가자 ${i + 1} 이름`)
    assert.equal(t.field(row, 'bill-weight').getAttribute('aria-label'), `참가자 ${i + 1} 가중치`)
    assert.equal(t.field(row, 'bill-payer').getAttribute('aria-label'), `참가자 ${i + 1} 결제자`)
    assert.equal(t.field(row, 'bill-remove').getAttribute('aria-label'), `참가자 ${i + 1} 삭제`)
  })
  assert.equal(t.doc.activeElement, t.el('billAdd'))
  assert.equal(rowsEl.counts.replaceChildren, 1)

  // 결제자 행을 지우면 남은 첫 행이 결제자
  t.field(t.rows()[0], 'bill-remove').dispatch('click')
  assert.equal(t.rows().length, 3)
  assert.deepEqual(t.rows().map((r) => t.field(r, 'bill-payer').checked), [true, false, false])
  assert.equal(state(t).payerId, state(t).participants[0].id)

  // 라디오 change
  const third = t.field(t.rows()[2], 'bill-payer')
  third.checked = true
  third.dispatch('change')
  assert.equal(state(t).payerId, state(t).participants[2].id)
  assert.deepEqual(t.rows().map((r) => t.field(r, 'bill-payer').checked), [false, false, true])

  // 최소 1명
  t.field(t.rows()[0], 'bill-remove').dispatch('click')
  t.field(t.rows()[0], 'bill-remove').dispatch('click')
  assert.equal(t.rows().length, 1)
  assert.equal(t.field(t.rows()[0], 'bill-remove').disabled, true)
  t.field(t.rows()[0], 'bill-remove').dispatch('click')
  assert.equal(t.rows().length, 1)
  assert.equal(t.rows().filter((r) => t.field(r, 'bill-payer').checked).length, 1)

  // 최대 20명
  for (let i = 0; i < 30; i += 1) t.el('billAdd').dispatch('click')
  assert.equal(MAX_PARTICIPANTS, 20)
  assert.equal(t.rows().length, 20)
  assert.equal(t.el('billAdd').disabled, true)
  t.el('billAdd').dispatch('click')
  assert.equal(t.rows().length, MAX_PARTICIPANTS)
  assert.equal(new Set(state(t).participants.map((p) => p.name)).size, MAX_PARTICIPANTS, '기본 이름은 서로 겹치지 않는다')
})

test('D12 정산 입력 검증과 결과 표시', () => {
  const t = boot()
  t.type(t.el('billTotal'), '36000')
  const nameOf = (i) => t.field(t.rows()[i], 'bill-name')
  const errorsText = () => t.el('billErrors').children.map((li) => li.textContent).join('|')

  t.type(nameOf(0), '')
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billErrors').hidden, false)
  assert.ok(errorsText().includes('이름'))
  assert.equal(nameOf(0).getAttribute('aria-invalid'), 'true')
  assert.equal(t.el('billResult').hidden, true)
  assert.equal(t.el('billErrors').children.length, 1)

  t.type(nameOf(0), '민수')
  t.type(nameOf(1), '민수')
  t.el('billCalc').dispatch('click')
  assert.ok(errorsText().includes('중복'))
  assert.equal(nameOf(0).getAttribute('aria-invalid'), null)
  assert.equal(nameOf(1).getAttribute('aria-invalid'), 'true')

  t.type(nameOf(1), '영희')
  t.type(t.field(t.rows()[2], 'bill-weight'), '0')
  t.el('billCalc').dispatch('click')
  assert.ok(errorsText().includes('가중치'))
  assert.equal(t.field(t.rows()[2], 'bill-weight').getAttribute('aria-invalid'), 'true')

  t.type(t.field(t.rows()[2], 'bill-weight'), '1')
  t.type(t.el('billTotal'), '')
  t.el('billCalc').dispatch('click')
  assert.ok(errorsText().includes('총액'))
  assert.equal(t.el('billTotal').getAttribute('aria-invalid'), 'true')

  // 복합 오류는 한 번에 3개
  t.type(nameOf(0), '')
  t.type(t.field(t.rows()[3], 'bill-weight'), 'x')
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billErrors').children.length, 3)
  assert.equal(t.el('billEmpty').hidden, true)

  // 오류 중에도 룰렛은 동작한다
  t.el('spinBtn').dispatch('click')
  assert.equal(state(t).spinning, true)
  t.finish()

  // 바로잡으면 결과가 나온다
  t.type(nameOf(0), '민수')
  t.type(t.field(t.rows()[3], 'bill-weight'), '1')
  t.type(t.el('billTotal'), '36000')
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billErrors').hidden, true)
  assert.equal(t.el('billErrors').children.length, 0)
  assert.equal(nameOf(0).getAttribute('aria-invalid'), null)
  assert.equal(t.el('billTotal').getAttribute('aria-invalid'), null)
  assert.equal(t.el('billResult').hidden, false)
  assert.equal(t.el('billEmpty').hidden, true)
  assert.equal(t.el('billTableBody').children.length, 4)
  const cells = t.el('billTableBody').children.map((tr) => tr.children.map((td) => td.textContent))
  assert.deepEqual(cells[0], ['민수', '9,000원', '36,000원', '+27,000원'])
  assert.deepEqual(cells[1], ['영희', '9,000원', '0원', '-9,000원'])
  assert.equal(t.el('transferList').children.length, 3)
  assert.ok(t.el('transferList').children.every((li) => li.textContent.includes('→') && li.textContent.includes('민수')))
  assert.equal(t.el('transferList').children[0].textContent, '영희 → 민수 : 9,000원')
  assert.ok(t.el('billSummary').textContent.includes('총액 36,000원'))
  assert.ok(t.el('billSummary').textContent.includes('민수'))
  assert.equal(t.el('transferEmpty').hidden, true)

  // 가중치가 다르면 부담액도 달라진다: 앱이 총액 ÷ 인원으로 다시 계산하지 않는다
  t.type(t.field(t.rows()[2], 'bill-weight'), '2')
  t.el('billCalc').dispatch('click')
  const weighted = t.el('billTableBody').children.map((tr) => tr.children.map((td) => td.textContent))
  assert.deepEqual(weighted.map((r) => r[1]), ['7,200원', '7,200원', '14,400원', '7,200원'])
  assert.deepEqual(weighted.map((r) => r[3]), ['+28,800원', '-7,200원', '-14,400원', '-7,200원'])
  assert.equal(t.el('transferList').children.length, 3)
  assert.ok(t.el('transferList').children.some((li) => li.textContent === '참가자 3 → 민수 : 14,400원'))
  t.type(t.field(t.rows()[2], 'bill-weight'), '1')
  t.el('billCalc').dispatch('click')

  // 입력을 바꾸면 오래된 결과를 숨긴다
  t.type(nameOf(1), '철수')
  assert.equal(t.el('billResult').hidden, true)
  assert.equal(t.el('billEmpty').hidden, false)
  assert.equal(state(t).billCalculated, false)
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billResult').hidden, false)
  t.field(t.rows()[2], 'bill-payer').checked = true
  t.field(t.rows()[2], 'bill-payer').dispatch('change')
  assert.equal(t.el('billResult').hidden, true)
  t.el('billCalc').dispatch('click')
  t.el('billAdd').dispatch('click')
  assert.equal(t.el('billResult').hidden, true)
})

test('D12b 혼자 먹는 정산: 송금 없음 안내', () => {
  const t = boot()
  for (let i = 0; i < 3; i += 1) t.field(t.rows()[1], 'bill-remove').dispatch('click')
  t.type(t.el('billTotal'), '9000')
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billResult').hidden, false)
  assert.equal(t.el('transferList').children.length, 0)
  assert.equal(t.el('transferEmpty').hidden, false)
})

test('D13 총액 자동 채움: 고친 값은 보존, 비우면 재개, 추천 적용은 덮어쓴다', () => {
  const t = boot()
  assert.equal(t.el('billApplySuggest').disabled, true)
  t.spin()
  assert.equal(t.el('billTotal').value, '36000')
  assert.ok(t.el('billTotalHint').textContent.includes('9,000원 × 4명'))
  assert.ok(t.el('billTotalHint').textContent.includes('36,000원'))
  assert.equal(t.el('billApplySuggest').disabled, false)

  t.type(t.el('billTotal'), '50000')
  assert.equal(state(t).totalUserEdited, true)
  t.spin()
  assert.equal(t.el('billTotal').value, '50000')
  t.el('billAdd').dispatch('click')
  assert.equal(t.el('billTotal').value, '50000')

  t.type(t.el('billTotal'), '')
  assert.equal(state(t).totalUserEdited, false)
  t.el('billAdd').dispatch('click')
  assert.equal(t.el('billTotal').value, '54000')
  t.field(t.rows()[5], 'bill-remove').dispatch('click')
  assert.equal(t.el('billTotal').value, '45000')

  t.type(t.el('billTotal'), '12345')
  t.el('billApplySuggest').dispatch('click')
  assert.equal(t.el('billTotal').value, '45000')
  assert.equal(state(t).totalUserEdited, false)
  t.el('billAdd').dispatch('click')
  assert.equal(t.el('billTotal').value, '54000')
  assert.ok(t.el('billTotalHint').textContent.includes('6명'))
})

test('D13b 다시 돌려 총액이 자동으로 바뀌면 옛 정산 결과를 숨기고, 총액이 그대로면 유지한다', () => {
  let u = 0
  const t = boot({ random: () => u })
  t.spin()
  assert.equal(t.el('billTotal').value, '36000')
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billResult').hidden, false)

  // 다른 메뉴(김밥&라면 7,000원)가 나와 총액 칸이 바뀐다 → 36,000원 기준의 표·송금이 남으면 안 된다
  u = 0.999
  t.spin()
  assert.equal(t.el('billTotal').value, '28000')
  assert.equal(t.el('billResult').hidden, true)
  assert.equal(t.el('billEmpty').hidden, false)
  assert.equal(state(t).billCalculated, false)

  // 사용자가 총액을 직접 정했으면 다시 돌려도 총액이 그대로이므로 정산 결과도 유효하다
  t.type(t.el('billTotal'), '50000')
  t.el('billCalc').dispatch('click')
  u = 0
  t.spin()
  assert.equal(t.el('billTotal').value, '50000')
  assert.equal(t.el('billResult').hidden, false)
  assert.ok(t.el('billSummary').textContent.includes('50,000원'))
})

test('D14 이스케이프: 사용자 텍스트는 textContent 로만 들어간다', () => {
  const evil = '<img src=x onerror=alert(1)>'
  const history = createHistoryStore()
  history.addEntry({ menuId: 'x', menuName: '<script>alert(1)</script>', category: '한식', totalAmount: 1000, headcount: 2, date: new Date(2026, 11, 15, 12, 0) })
  const t = boot({ history })
  t.type(t.field(t.rows()[0], 'bill-name'), evil)
  t.type(t.el('billTotal'), '4000')
  t.el('billCalc').dispatch('click')
  assert.equal(t.el('billResult').hidden, false)
  assert.equal(t.el('billTableBody').children[0].children[0].textContent, evil)
  assert.ok(t.el('billSummary').textContent.includes(evil))
  assert.ok(t.el('transferList').children.every((li) => li.textContent.includes(evil)))
  assert.ok(t.el('historyRecent').children[0].textContent.includes('<script>alert(1)</script>'))
  assert.ok(t.el('historyTop').children[0].textContent.includes('<script>alert(1)</script>'))
  // 오류 문구에 들어간 이름도 textContent
  t.type(t.field(t.rows()[1], 'bill-name'), evil)
  t.el('billCalc').dispatch('click')
  assert.ok(t.el('billErrors').children.some((li) => li.textContent.includes('중복')))
  for (const { value } of t.doc.innerHTMLLog) {
    assert.ok(value === '' || value.startsWith('<svg'), `허용되지 않는 innerHTML 대입: ${value.slice(0, 30)}`)
  }
})

test('D15 저장소 폴백: 안내를 보이고 메모리로 동작한다', () => {
  const brokenGlobal = { get localStorage() { throw new Error('denied') } }
  const base = createBrowserDeps(brokenGlobal)
  const t = boot({ history: base.history, deps: { storageFallback: base.storageFallback } })
  assert.equal(t.el('storageNote').hidden, false)
  assert.ok(t.el('storageNote').textContent.includes('저장소'))
  t.spin()
  t.el('recordBtn').dispatch('click')
  assert.equal(t.el('historyRecent').children.length, 1)
  const ok = boot()
  assert.equal(ok.el('storageNote').hidden, true)
})

test('D16 이벤트 배선: 요소마다 정확히 한 번, 반복해도 늘지 않는다', () => {
  const t = boot()
  const expected = {
    spinBtn: { click: 1 }, recordBtn: { click: 1 }, billAdd: { click: 1 }, billCalc: { click: 1 }, billApplySuggest: { click: 1 },
    filterCategory: { change: 1 }, filterBudget: { input: 1 }, billTotal: { input: 1 }, wheelRotor: { transitionend: 1 },
  }
  const snapshot = () => Object.fromEntries(Object.keys(expected).map((key) => [key, Object.fromEntries(Object.entries(t.el(key).listeners).map(([type, fns]) => [type, fns.length]))]))
  assert.deepEqual(snapshot(), expected)
  t.spin()
  t.spin()
  t.el('recordBtn').dispatch('click')
  t.type(t.el('filterCategory'), '한식', 'change')
  t.spin()
  t.el('billAdd').dispatch('click')
  assert.deepEqual(snapshot(), expected)
})

test('D17 필수 요소 누락은 즉시 실패, history 를 생략해도 동작', () => {
  for (const id of Object.values(ELEMENT_IDS)) {
    const doc = makeFakeDocument(INDEX_HTML, { omit: id })
    assert.throws(() => initApp(doc, { timers: makeTimers() }), (err) => err instanceof Error && err.message.includes(`#${id}`), id)
  }
  const doc = makeFakeDocument(INDEX_HTML)
  const app = initApp(doc)
  assert.equal(app.getState().candidates.length, 16)
  doc.getElementById('spin-btn').dispatch('click')
  assert.equal(app.getState().spinning, true)
  doc.getElementById('wheel-rotor').dispatch('transitionend', { propertyName: 'transform' })
  assert.equal(app.getState().spinning, false)
  assert.equal(typeof app.getState().lastResult.id, 'string')
})

// ---------------------------------------------------------------------------
// S18a·S19 실제 CLI·실제 리포 루트
// ---------------------------------------------------------------------------

test('S18a 실제 CLI(스폰): 기동 URL 을 출력하고 index.html·모듈을 서빙한다', async () => {
  const cli = await startCli(childEnv({ PORT: '0' }))
  try {
    assert.match(cli.stdout(), /^점심 룰렛 서버: http:\/\/127\.0\.0\.1:\d+\/\r?\n/)
    const root = await rawRequest(cli.port, '/')
    assert.equal(root.status, 200)
    assert.equal(root.headers['content-type'], 'text/html; charset=utf-8')
    assert.deepEqual(root.body, fs.readFileSync(path.join(REPO_ROOT, 'index.html')))
    const app = await rawRequest(cli.port, '/src/app.mjs')
    assert.equal(app.status, 200)
    assert.equal(app.headers['content-type'], 'text/javascript; charset=utf-8')
    assert.equal((await rawRequest(cli.port, '/.env')).status, 403)
  } finally {
    cli.child.kill()
  }
})

test('S19 실제 리포 루트: 앱 파일은 바이트 그대로, 비밀·설정 파일은 막는다', async () => {
  const server = await listen(createStaticHandler(REPO_ROOT))
  const { port } = server.address()
  try {
    const files = [['/', 'index.html', 'text/html; charset=utf-8']]
    for (const name of ['app', 'menu-engine', 'roulette-wheel', 'split-bill', 'history-store']) {
      files.push([`/src/${name}.mjs`, `src/${name}.mjs`, 'text/javascript; charset=utf-8'])
    }
    for (const [url, rel, type] of files) {
      const r = await rawRequest(port, url)
      assert.equal(r.status, 200, url)
      assert.equal(r.headers['content-type'], type, url)
      assert.deepEqual(r.body, fs.readFileSync(path.join(REPO_ROOT, rel)), url)
    }
    // .env 의 내용은 읽지 않는다: 상태·본문 길이·토큰 접두어 유무만 확인한다.
    for (const url of ['/.env', '/.git/config', '/.claude/x.mjs', '/.gitignore']) {
      const r = await rawRequest(port, url)
      assert.equal(r.status, 403, url)
      assert.ok(r.body.length < 100, url)
      assert.ok(!text(r).includes('DFLOW_'), url)
    }
    for (const url of ['/package.json', '/CLAUDE.md', '/README.md', '/tests', '/docs/tasks/TSK-02-01/state.json']) {
      assert.equal((await rawRequest(port, url)).status, 404, url)
    }
  } finally {
    await closeServer(server)
  }
})
