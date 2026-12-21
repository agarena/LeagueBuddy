'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { createUpdateDownloader, preserveSharecode, sanitizeFileName, normalizeSha256 } = require('../core/update-downloader')

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').toUpperCase()

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-update-test-'))
}

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({ server, base: `http://127.0.0.1:${port}` })
    })
  })
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()))
}

function makeDownloader(userDataDir, extra = {}) {
  const states = []
  const downloader = createUpdateDownloader({
    userDataDir,
    allowInsecureLocalhost: true,
    retryDelayMs: 0,
    retries: 2,
    onState: (s) => states.push(s),
    ...extra,
  })
  return { downloader, states }
}

function latestFor(base, payload, overrides = {}) {
  return {
    version: '1.1.20',
    downloadUrl: `${base}/LeagueBuddy-1.1.20-202612211200-x64.zip?sharecode=abc123`,
    sha256: sha(payload),
    size: payload.length,
    ...overrides,
  }
}

test('helpers preserve sharecode across redirects and sanitize file names', () => {
  assert.equal(
    preserveSharecode('https://a.example/x?sharecode=abc', 'https://a.example/y.zip'),
    'https://a.example/y.zip?sharecode=abc'
  )
  assert.equal(
    preserveSharecode('https://a.example/x?sharecode=abc', 'https://other.example/y.zip?sharecode=zzz'),
    'https://other.example/y.zip?sharecode=zzz'
  )
  assert.equal(normalizeSha256('a'.repeat(64)), 'A'.repeat(64))
  assert.equal(normalizeSha256('bad'), '')
  assert.equal(sanitizeFileName('https://x/y/LeagueBuddy-1.1.20-202612211200-x64.zip', '1.1.20', 0), 'LeagueBuddy-1.1.20-202612211200-x64.zip')
  assert.match(sanitizeFileName('https://x/download', '1.1.20', Date.UTC(2026, 11, 21, 4, 0)), /^LeagueBuddy-1\.1\.20-202612211200-x64\.zip$/)
})

test('download follows redirect keeping sharecode, reports progress, verifies size and sha256', async () => {
  const dir = tempDir()
  const payload = crypto.randomBytes(300 * 1024)
  const hits = []
  const { server, base } = await startServer((req, res) => {
    hits.push(req.url)
    if (req.url.startsWith('/LeagueBuddy-1.1.20-202612211200-x64.zip')) {
      res.writeHead(302, { Location: '/cdn/LeagueBuddy-1.1.20-202612211200-x64.zip', 'Set-Cookie': 'route=node1; Path=/' })
      res.end()
      return
    }
    if (req.url.startsWith('/cdn/LeagueBuddy-1.1.20-202612211200-x64.zip')) {
      assert.equal(new URL(req.url, base).searchParams.get('sharecode'), 'abc123')
      assert.match(req.headers.cookie || '', /route=node1/)
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': payload.length })
      res.end(payload)
      return
    }
    res.writeHead(404)
    res.end()
  })
  try {
    const { downloader, states } = makeDownloader(dir)
    await downloader.init()
    const fsOld = path.join(dir, 'updates', 'LeagueBuddy-1.1.1-202612201758-x64.zip')
    fs.mkdirSync(path.dirname(fsOld), { recursive: true })
    fs.writeFileSync(fsOld, 'old')
    const result = await downloader.download(latestFor(base, payload))
    assert.equal(result.status, 'ready')
    assert.equal(result.version, '1.1.20')
    assert.equal(result.size, payload.length)
    assert.equal(result.progress, 100)
    assert.equal(fs.existsSync(result.stagedPath), true)
    assert.equal(fs.readFileSync(result.stagedPath).equals(payload), true)
    assert.equal(fs.existsSync(fsOld), false, 'old staged zips are pruned')
    assert.ok(states.some((s) => s.status === 'downloading'))
    assert.ok(states.some((s) => s.status === 'verifying'))
    assert.equal(states[states.length - 1].status, 'ready')
    assert.equal(downloader.getStaged('1.1.20').path, result.stagedPath)
    assert.equal(downloader.getStaged('0.0.1'), null)
    const verified = await downloader.verifyStaged('1.1.20')
    assert.equal(verified.size, payload.length)
    assert.equal(fs.existsSync(downloader.getLogFile()), true)
    assert.equal(hits.length >= 2, true)
  } finally {
    await closeServer(server)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('checksum mismatch removes partial file and reports known error', async () => {
  const dir = tempDir()
  const payload = Buffer.from('x'.repeat(2048))
  const { server, base } = await startServer((req, res) => {
    res.writeHead(200, { 'Content-Length': payload.length })
    res.end(payload)
  })
  try {
    const { downloader } = makeDownloader(dir)
    const latest = latestFor(base, payload, { sha256: '0'.repeat(64) })
    await assert.rejects(() => downloader.download(latest), (e) => e.code === 'UPDATE_CHECKSUM_MISMATCH')
    const state = downloader.getState()
    assert.equal(state.status, 'error')
    assert.equal(state.errorCode, 'UPDATE_CHECKSUM_MISMATCH')
    assert.equal(state.known.code, 'UPDATE_CHECKSUM_MISMATCH')
    const files = fs.readdirSync(path.join(dir, 'updates'))
    assert.equal(files.some((f) => f.endsWith('.part') || f.endsWith('.zip')), false)
    assert.equal(downloader.getStaged('1.1.20'), null)
  } finally {
    await closeServer(server)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('size mismatch aborts before writing and does not retry 404', async () => {
  const dir = tempDir()
  const payload = Buffer.from('y'.repeat(4096))
  let hits = 0
  let mode = 'size'
  const { server, base } = await startServer((req, res) => {
    hits += 1
    if (mode === '404') {
      res.writeHead(404)
      res.end('missing')
      return
    }
    res.writeHead(200, { 'Content-Length': payload.length })
    res.end(payload)
  })
  try {
    const { downloader } = makeDownloader(dir)
    await assert.rejects(
      () => downloader.download(latestFor(base, payload, { size: payload.length + 1 })),
      (e) => e.code === 'UPDATE_SIZE_MISMATCH'
    )
    assert.equal(downloader.getState().errorCode, 'UPDATE_SIZE_MISMATCH')
    assert.equal(fs.readdirSync(path.join(dir, 'updates')).some((f) => f.endsWith('.part')), false)

    mode = '404'
    hits = 0
    await assert.rejects(
      () => downloader.download(latestFor(base, payload)),
      (e) => e.code === 'UPDATE_HTTP_404'
    )
    assert.equal(hits, 1, '404 must not be retried')
    assert.equal(downloader.getState().known.code, 'UPDATE_DOWNLOAD_FAILED')
  } finally {
    await closeServer(server)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('retries 5xx failures then succeeds', async () => {
  const dir = tempDir()
  const payload = Buffer.from('z'.repeat(8192))
  let hits = 0
  const { server, base } = await startServer((req, res) => {
    hits += 1
    if (hits < 3) {
      res.writeHead(502)
      res.end('bad gateway')
      return
    }
    res.writeHead(200, { 'Content-Length': payload.length })
    res.end(payload)
  })
  try {
    const { downloader } = makeDownloader(dir)
    const result = await downloader.download(latestFor(base, payload))
    assert.equal(result.status, 'ready')
    assert.equal(hits, 3)
  } finally {
    await closeServer(server)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cancel aborts active download and cleans partial file; concurrent download is rejected', async () => {
  const dir = tempDir()
  const payload = Buffer.alloc(512 * 1024, 7)
  const { server, base } = await startServer((req, res) => {
    res.writeHead(200, { 'Content-Length': payload.length })
    res.write(payload.subarray(0, 64 * 1024))
    const timer = setInterval(() => {
      if (req.destroyed || res.destroyed) {
        clearInterval(timer)
        return
      }
      res.write(payload.subarray(0, 4096))
    }, 20)
    res.on('close', () => clearInterval(timer))
  })
  try {
    const { downloader, states } = makeDownloader(dir)
    const latest = latestFor(base, payload)
    const promise = downloader.download(latest)
    const started = Date.now()
    while (Date.now() - started < 2000 && downloader.getState().received === 0) {
      await new Promise((r) => setTimeout(r, 10))
    }
    await assert.rejects(() => downloader.download(latest), (e) => e.code === 'UPDATE_BUSY')
    assert.equal(downloader.cancel(), true)
    await assert.rejects(() => promise, (e) => e.code === 'UPDATE_CANCELED')
    const state = downloader.getState()
    assert.equal(state.status, 'canceled')
    assert.equal(state.error, '已取消下载')
    assert.equal(fs.readdirSync(path.join(dir, 'updates')).some((f) => f.endsWith('.part') || f.endsWith('.zip')), false)
    assert.ok(states.some((s) => s.status === 'canceled'))
    assert.equal(downloader.cancel(), false)
  } finally {
    await closeServer(server)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('disk space precheck fails cleanly without requesting; untrusted URL is rejected', async () => {
  const dir = tempDir()
  let hits = 0
  const { server, base } = await startServer((req, res) => {
    hits += 1
    res.writeHead(200, { 'Content-Length': 10 })
    res.end(Buffer.alloc(10))
  })
  try {
    const { downloader } = makeDownloader(dir, {
      statfs: () => ({ bsize: 4096, bavail: 10 }),
    })
    const payload = Buffer.alloc(1024)
    await assert.rejects(() => downloader.download(latestFor(base, payload)), (e) => e.code === 'UPDATE_DISK_FULL')
    assert.equal(hits, 0)
    assert.equal(downloader.getState().known.code, 'UPDATE_DISK_FULL')

    const other = makeDownloader(tempDir(), { allowInsecureLocalhost: false })
    await assert.rejects(
      () => other.downloader.download({ version: '1.1.20', downloadUrl: 'http://evil.example/x.zip', sha256: 'a'.repeat(64), size: 1 }),
      (e) => e.code === 'UPDATE_DOWNLOAD_FAILED'
    )
    await assert.rejects(
      () => other.downloader.download({ version: '1.1.20', downloadUrl: 'https://evil.example/x.zip', sha256: 'a'.repeat(64), size: 1 }),
      (e) => e.code === 'UPDATE_DOWNLOAD_FAILED'
    )
  } finally {
    await closeServer(server)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('download rejects incomplete metadata and tampered staged file', async () => {
  const dir = tempDir()
  const { downloader } = makeDownloader(dir)
  await assert.rejects(
    () => downloader.download({ version: '1.1.20', downloadUrl: 'https://skin-advisor-58797.app.workbuddy.host/x.zip', sha256: '', size: 10 }),
    (e) => e.code === 'UPDATE_PACKAGE_INVALID'
  )
  const payload = Buffer.from('abc')
  const stagedPath = path.join(dir, 'updates', 'LeagueBuddy-1.1.20-202612211200-x64.zip')
  fs.mkdirSync(path.dirname(stagedPath), { recursive: true })
  fs.writeFileSync(stagedPath, payload)
  // 借用内部状态难以直接设置，验证文件缺失时明确失败
  assert.equal(downloader.getStaged('1.1.20'), null)
  await assert.rejects(() => downloader.verifyStaged('1.1.20'), (e) => e.code === 'UPDATE_PACKAGE_INVALID')
  fs.rmSync(dir, { recursive: true, force: true })
})
