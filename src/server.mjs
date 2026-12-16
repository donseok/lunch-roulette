// 점심 룰렛 로컬 정적 서버 (TSK-02-01)
// Node 내장 http/fs 만 쓴다. 서빙 루트가 리포 루트라 .env·.git·.claude 가 같은 폴더에 있으므로
// "확장자 허용 목록 + 점 조각 차단"을 요청 경로에 한 번, realpath 로 정규화한 경로에 또 한 번 적용한다.

import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_PORT = 3030
const DEFAULT_HOST = '127.0.0.1'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const MESSAGES = {
  400: '잘못된 요청입니다',
  403: '접근할 수 없습니다',
  404: '찾을 수 없습니다',
  405: '허용되지 않는 메서드입니다',
  500: '서버 오류입니다',
}

// ---------------------------------------------------------------------------
// 경로 해석 — 서로 독립인 층(parseRequestPath · isAllowedFile · isPathInside)
// ---------------------------------------------------------------------------

export function parseRequestPath(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/')) return { ok: false, status: 400 }
  const cut = rawUrl.search(/[?#]/)
  const rawPath = cut === -1 ? rawUrl : rawUrl.slice(0, cut)
  let decoded
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return { ok: false, status: 400 }
  }
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return { ok: false, status: 400 }
  if (decoded.includes('\\') || decoded.includes(':')) return { ok: false, status: 403 }
  const segments = decoded.split('/').filter((s) => s !== '')
  if (segments.some((s) => s.startsWith('.'))) return { ok: false, status: 403 }
  return { ok: true, segments }
}

export function isAllowedFile(segments) {
  if (segments.length === 0) return false
  if (segments.some((s) => s.startsWith('.'))) return false
  return Object.hasOwn(MIME, path.extname(segments[segments.length - 1]).toLowerCase())
}

// startsWith 비교 금지: root 대 root-evil 을 구분하고, '..name' 같은 정상 이름은 안쪽으로 본다.
export function isPathInside(rootDir, target) {
  const rel = path.relative(rootDir, target)
  if (rel === '') return true
  if (path.isAbsolute(rel)) return false
  return rel.split(path.sep)[0] !== '..'
}

// ---------------------------------------------------------------------------
// 포트·직접 실행 판정
// ---------------------------------------------------------------------------

export function parsePort(value) {
  if (value === undefined || value === '') return DEFAULT_PORT
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value)) {
    throw new RangeError(`PORT 값이 올바르지 않습니다: 0~65535 사이의 숫자여야 합니다 (받은 값: ${String(value).slice(0, 20)})`)
  }
  const n = Number(value)
  if (n > 65535) {
    throw new RangeError(`PORT 값이 올바르지 않습니다: 0~65535 사이의 숫자여야 합니다 (받은 값: ${value})`)
  }
  return n
}

// import.meta.main 은 Node 22 에 없다. 두 경로를 네이티브 realpath 로 정규화해 비교한다.
export function isMainModule(metaUrl, argv1) {
  if (!argv1) return false
  try {
    const a = fs.realpathSync.native(fileURLToPath(metaUrl))
    const b = fs.realpathSync.native(path.resolve(argv1))
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// 정적 핸들러
// ---------------------------------------------------------------------------

// 이전에 setHeader 로 둔 헤더(CSP·Content-Length 등)가 오류 응답에 남지 않게 먼저 비운다.
function reply(res, status, extraHeaders = {}) {
  const body = Buffer.from(`${MESSAGES[status]}\n`, 'utf8')
  for (const name of res.getHeaderNames()) res.removeHeader(name)
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

export function createStaticHandler(rootDir, options = {}) {
  if (typeof rootDir !== 'string' || rootDir === '') {
    throw new TypeError('rootDir 는 비어 있지 않은 문자열이어야 합니다')
  }
  const { createReadStream = fs.createReadStream } = options ?? {}
  const root = path.resolve(rootDir)
  let realRootPromise = null

  return async function handler(req, res) {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, { Allow: 'GET, HEAD' })

      const parsed = parseRequestPath(req.url)
      if (!parsed.ok) return reply(res, parsed.status)

      const segments = parsed.segments.length === 0 ? ['index.html'] : parsed.segments
      if (!isAllowedFile(segments)) return reply(res, 404)

      const candidate = path.join(root, ...segments)
      if (!isPathInside(root, candidate)) return reply(res, 403)

      // 네이티브 realpath 만 쓴다: JS 구현(fs.realpathSync)은 8.3 짧은 이름(CLAUDE~1)을 풀지 못한다.
      let realRoot
      let real
      try {
        realRootPromise ??= fs.promises.realpath(root)
        realRoot = await realRootPromise
        real = await fs.promises.realpath(candidate)
      } catch {
        realRootPromise = null
        return reply(res, 404)
      }
      if (!isPathInside(realRoot, real)) return reply(res, 403)
      if (!isAllowedFile(path.relative(realRoot, real).split(path.sep))) return reply(res, 403)

      const stat = await fs.promises.stat(real)
      if (!stat.isFile()) return reply(res, 404)

      const ext = path.extname(real).toLowerCase()
      res.statusCode = 200
      res.setHeader('Content-Type', MIME[ext])
      res.setHeader('Content-Length', stat.size)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'no-cache')
      if (ext === '.html') res.setHeader('Content-Security-Policy', CSP)

      if (req.method === 'HEAD') {
        res.end()
        return
      }

      // pipeline 은 오류 시 res 까지 파괴해 500 응답을 보낼 수 없으므로 수동 pipe 를 쓴다.
      const stream = createReadStream(real)
      stream.once('error', () => {
        if (!res.headersSent) reply(res, 500)
        else res.destroy()
      })
      res.once('close', () => stream.destroy())
      stream.pipe(res)
    } catch {
      try {
        if (!res.headersSent) reply(res, 500)
        else res.destroy()
      } catch {
        res.destroy()
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 기동
// ---------------------------------------------------------------------------

const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

export function startServer({ rootDir = REPO_ROOT, port = DEFAULT_PORT, host = DEFAULT_HOST } = {}) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(createStaticHandler(rootDir))
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}

export async function main({ env = process.env, stdout = process.stdout, stderr = process.stderr, rootDir } = {}) {
  let port
  try {
    port = parsePort(env.PORT)
  } catch (err) {
    stderr.write(`${err.message}\n`)
    process.exitCode = 1
    return null
  }

  let server
  try {
    server = await startServer({ rootDir, port })
  } catch (err) {
    if (err?.code === 'EADDRINUSE') {
      stderr.write(`포트 ${port}번은 이미 사용 중입니다. 다른 포트를 지정하세요 (예: PORT=${port + 1})\n`)
    } else {
      stderr.write(`서버를 시작하지 못했습니다 (${err?.code ?? err?.name ?? '알 수 없는 오류'})\n`)
    }
    process.exitCode = 1
    return null
  }

  stdout.write(`점심 룰렛 서버: http://${DEFAULT_HOST}:${server.address().port}/\n`)

  // 열린 keep-alive 연결이 종료를 막지 않게 연결도 함께 닫는다.
  const shutdown = () => {
    server.close()
    server.closeAllConnections()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  server.once('close', () => {
    process.off('SIGINT', shutdown)
    process.off('SIGTERM', shutdown)
  })
  return server
}

if (isMainModule(import.meta.url, process.argv[1])) await main()
