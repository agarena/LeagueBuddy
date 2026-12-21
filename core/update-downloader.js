'use strict'

const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const https = require('node:https')
const crypto = require('node:crypto')
const { redactSensitive } = require('./diagnostics')
const { getKnownError } = require('./error-catalog')

const DEFAULT_ALLOWED_HOSTS = Object.freeze(['skin-advisor-58797.app.workbuddy.host'])
const MAX_DOWNLOAD_BYTES = 1536 * 1024 * 1024
const DISK_HEADROOM = 64 * 1024 * 1024

function makeError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function normalizeSha256(value) {
  const raw = String(value || '').trim().toLowerCase()
  return /^[a-f0-9]{64}$/.test(raw) ? raw.toUpperCase() : ''
}

function preserveSharecode(fromUrl, toUrl) {
  try {
    const from = new URL(fromUrl)
    const to = new URL(toUrl)
    if (from.hostname.toLowerCase() !== to.hostname.toLowerCase()) return to.href
    const code = from.searchParams.get('sharecode')
    if (code && !to.searchParams.get('sharecode')) to.searchParams.set('sharecode', code)
    return to.href
  } catch {
    return toUrl
  }
}

function localStamp(nowMs) {
  const d = new Date(nowMs + 8 * 60 * 60 * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`
}

function sanitizeFileName(url, version, nowMs) {
  try {
    const base = decodeURIComponent(path.posix.basename(new URL(url).pathname || ''))
    if (/^LeagueBuddy-[0-9A-Za-z.+-]+-\d{12}-x64\.zip$/.test(base)) return base
  } catch {
    /* 使用合成文件名 */
  }
  const safeVersion = String(version || '0.0.0').replace(/[^0-9A-Za-z.+-]/g, '') || '0.0.0'
  return `LeagueBuddy-${safeVersion}-${localStamp(nowMs)}-x64.zip`
}

function mapFsError(err) {
  if (!err) return makeError('UPDATE_DOWNLOAD_FAILED', '写入更新包失败')
  if (err.code === 'ENOSPC' || err.code === 'EDQUOT') return makeError('UPDATE_DISK_FULL', '磁盘空间不足，无法保存更新包')
  if (err.code === 'EACCES' || err.code === 'EPERM') return makeError('UPDATE_APPLY_PERMISSION', '没有权限写入更新缓存目录')
  return makeError('UPDATE_DOWNLOAD_FAILED', err.message || '写入更新包失败')
}

function createUpdateDownloader(options = {}) {
  const userDataDir = options.userDataDir
  if (!userDataDir) throw new Error('createUpdateDownloader 需要 userDataDir')
  const updatesDir = path.join(userDataDir, 'updates')
  const logFile = path.join(userDataDir, 'update.log')
  const resultFile = path.join(updatesDir, 'last-result.json')
  const fsImpl = options.fsImpl || fs
  const now = options.now || (() => Date.now())
  const allowedHosts = (options.allowHosts || DEFAULT_ALLOWED_HOSTS).map((h) => String(h).toLowerCase())
  const allowInsecureLocalhost = !!options.allowInsecureLocalhost
  const maxRedirects = Number.isInteger(options.maxRedirects) ? options.maxRedirects : 5
  const retries = Number.isInteger(options.retries) ? Math.max(0, options.retries) : 2
  const retryDelayMs = Number.isFinite(options.retryDelayMs) ? Math.max(0, options.retryDelayMs) : 800
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 30000
  const logger = typeof options.logger === 'function' ? options.logger : () => {}
  const onState = typeof options.onState === 'function' ? options.onState : () => {}

  let state = {
    status: 'idle',
    version: '',
    url: '',
    fileName: '',
    received: 0,
    total: 0,
    progress: 0,
    error: '',
    errorCode: '',
    known: null,
    stagedPath: '',
    sha256: '',
    size: 0,
    at: 0,
  }
  let active = null

  function emit(patch) {
    state = { ...state, ...patch, at: now() }
    try { onState(state) } catch { /* 忽略界面回调错误 */ }
    return { ...state }
  }

  function appendLog(message, error) {
    const line = `[${new Date(now()).toISOString()}] ${message}${error ? ' | ' + ((error && error.stack) || error) : ''}`
    const safe = redactSensitive(line)
    try {
      fsImpl.mkdirSync(path.dirname(logFile), { recursive: true })
      fsImpl.appendFileSync(logFile, safe + '\n', 'utf8')
    } catch {
      /* 日志写失败不阻断更新 */
    }
    try { logger(safe) } catch { /* 忽略 */ }
  }

  function ensureUpdatesDir() {
    try {
      fsImpl.mkdirSync(updatesDir, { recursive: true })
      return true
    } catch (err) {
      throw mapFsError(err)
    }
  }

  function validateDownloadUrl(rawUrl) {
    let u
    try {
      u = new URL(String(rawUrl || ''))
    } catch {
      throw makeError('UPDATE_DOWNLOAD_FAILED', '更新下载地址无效')
    }
    const host = u.hostname.toLowerCase()
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
    if (u.protocol === 'https:') {
      if (!allowedHosts.includes(host) && !(allowInsecureLocalhost && isLocal)) {
        throw makeError('UPDATE_DOWNLOAD_FAILED', '更新下载地址不是官方域名，已拒绝')
      }
      return u.href
    }
    if (u.protocol === 'http:' && allowInsecureLocalhost && isLocal) return u.href
    throw makeError('UPDATE_DOWNLOAD_FAILED', '更新下载地址必须使用 HTTPS')
  }

  function cleanupParts() {
    try {
      for (const name of fsImpl.readdirSync(updatesDir)) {
        if (name.endsWith('.part')) {
          try { fsImpl.rmSync(path.join(updatesDir, name), { force: true }) } catch { /* 忽略 */ }
        }
      }
    } catch { /* 目录不存在 */ }
  }

  function pruneStaged(keepPath) {
    try {
      for (const name of fsImpl.readdirSync(updatesDir)) {
        if (!/^LeagueBuddy-.*\.zip$/i.test(name)) continue
        const full = path.join(updatesDir, name)
        if (keepPath && path.resolve(full) === path.resolve(keepPath)) continue
        try { fsImpl.rmSync(full, { force: true }) } catch { /* 可能被占用 */ }
      }
    } catch { /* 忽略 */ }
  }

  function checkDiskSpace(neededBytes) {
    const statfs = options.statfs || (typeof fsImpl.statfsSync === 'function' ? fsImpl.statfsSync.bind(fsImpl) : null)
    if (!statfs) return
    let st
    try { st = statfs(updatesDir) } catch { return }
    const bsize = Number(st && (st.bsize || st.frsize)) || 0
    const bavail = Number(st && (st.bavail != null ? st.bavail : st.bfree)) || 0
    if (bsize > 0 && bavail > 0) {
      const free = bsize * bavail
      if (free < neededBytes + DISK_HEADROOM) {
        throw makeError('UPDATE_DISK_FULL', `磁盘剩余空间不足（需要约 ${Math.ceil((neededBytes + DISK_HEADROOM) / 1048576)} MB，可用 ${Math.floor(free / 1048576)} MB）`)
      }
    }
  }

  function fetchOnce(initialUrl, destPath, expectedSize) {
    const requestModule = (u) => (u.protocol === 'https:' ? https : http)
    return new Promise((resolve, reject) => {
      let settled = false
      const finishOk = (value) => { if (settled) return; settled = true; resolve(value) }
      const finishErr = (err) => { if (settled) return; settled = true; reject(err) }

      const perform = (target, redirectsLeft, cookie) => {
        if (active && active.canceled) return finishErr(makeError('UPDATE_CANCELED', '已取消下载'))
        let u
        try { u = new URL(target) } catch { return finishErr(makeError('UPDATE_DOWNLOAD_FAILED', '更新下载地址无效')) }
        const req = requestModule(u).get(
          u.href,
          {
            timeout: timeoutMs,
            headers: {
              Accept: 'application/octet-stream',
              'User-Agent': 'LeagueBuddy-updater',
              ...(cookie ? { Cookie: cookie } : {}),
            },
          },
          (res) => {
            if (active) active.req = req
            const code = res.statusCode || 0
            if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
              res.resume()
              let next
              try {
                next = preserveSharecode(initialUrl, new URL(res.headers.location, target).href)
                validateDownloadUrl(next)
              } catch (err) {
                return finishErr(err)
              }
              const setCookies = res.headers['set-cookie']
              let nextCookie = cookie || ''
              if (setCookies && setCookies.length) {
                const pairs = setCookies.map((item) => String(item).split(';')[0].trim()).filter(Boolean)
                nextCookie = [nextCookie, ...pairs].filter(Boolean).join('; ')
              }
              return perform(next, redirectsLeft - 1, nextCookie)
            }
            if (code === 403) { res.resume(); return finishErr(makeError('UPDATE_HTTP_403', '服务器拒绝下载（403）')) }
            if (code === 404) { res.resume(); return finishErr(makeError('UPDATE_HTTP_404', '更新包不存在（404）')) }
            if (code >= 500) { res.resume(); return finishErr(makeError('UPDATE_HTTP_5XX', `服务器异常（${code}）`)) }
            if (code !== 200) { res.resume(); return finishErr(makeError('UPDATE_DOWNLOAD_FAILED', `下载失败（HTTP ${code}）`)) }

            const headerLength = Number(res.headers['content-length']) || 0
            const total = expectedSize > 0 ? expectedSize : headerLength
            if (expectedSize > 0 && headerLength > 0 && headerLength !== expectedSize) {
              res.resume()
              return finishErr(makeError('UPDATE_SIZE_MISMATCH', `更新包大小与版本信息不一致（期望 ${expectedSize}，服务器 ${headerLength}）`))
            }

            let out
            try {
              out = fsImpl.createWriteStream(destPath, { flags: 'w' })
            } catch (err) {
              res.resume()
              return finishErr(mapFsError(err))
            }
            const hash = crypto.createHash('sha256')
            let received = 0
            let streamDone = false
            let lastEmit = 0
            const abort = (err) => {
              if (streamDone) return
              streamDone = true
              try { res.destroy() } catch { /* 忽略 */ }
              try { out.destroy() } catch { /* 忽略 */ }
              finishErr(err)
            }
            emit({ status: 'downloading', received: 0, total, progress: 0 })
            res.on('data', (chunk) => {
              if (active && active.canceled) return abort(makeError('UPDATE_CANCELED', '已取消下载'))
              received += chunk.length
              if (received > MAX_DOWNLOAD_BYTES) return abort(makeError('UPDATE_PACKAGE_INVALID', '更新包体积超出允许范围'))
              if (expectedSize > 0 && received > expectedSize) {
                return abort(makeError('UPDATE_SIZE_MISMATCH', '更新包大小超出预期，已中止下载'))
              }
              hash.update(chunk)
              if (!out.write(chunk)) {
                res.pause()
                out.once('drain', () => res.resume())
              }
              const t = now()
              if (t - lastEmit >= 120) {
                lastEmit = t
                emit({
                  received,
                  total,
                  progress: total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0,
                })
              }
            })
            res.on('end', () => {
              if (streamDone) return
              out.end()
              out.on('finish', () => {
                if (streamDone) return
                streamDone = true
                finishOk({ received, sha256: hash.digest('hex').toUpperCase(), total })
              })
            })
            res.on('error', (err) => abort(mapNetworkError(err)))
            out.on('error', (err) => abort(mapFsError(err)))
          }
        )
        if (active) active.req = req
        req.on('timeout', () => req.destroy(makeError('UPDATE_DOWNLOAD_FAILED', '下载超时')))
        req.on('error', (err) => {
          if (settled) return
          finishErr(mapNetworkError(err))
        })
      }

      perform(initialUrl, maxRedirects, '')
    })
  }

  function mapNetworkError(err) {
    if (!err) return makeError('UPDATE_DOWNLOAD_FAILED', '下载失败')
    if (err.code === 'UPDATE_CANCELED' || err.code === 'UPDATE_HTTP_403' || err.code === 'UPDATE_HTTP_404' || err.code === 'UPDATE_HTTP_5XX' || err.code === 'UPDATE_DISK_FULL' || err.code === 'UPDATE_SIZE_MISMATCH' || err.code === 'UPDATE_PACKAGE_INVALID' || err.code === 'UPDATE_DOWNLOAD_FAILED' || err.code === 'UPDATE_APPLY_PERMISSION') return err
    return makeError('UPDATE_DOWNLOAD_FAILED', `网络错误：${err.message || err.code || '连接失败'}`)
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const retryable = (err) => {
    const code = err && err.code
    return code === 'UPDATE_HTTP_5XX' || code === 'UPDATE_DOWNLOAD_FAILED' || !code
  }

  function failState(err, { canceled = false } = {}) {
    const code = (err && err.code) || (canceled ? 'UPDATE_CANCELED' : 'UPDATE_DOWNLOAD_FAILED')
    const message = (err && err.message) || '下载更新包失败'
    const known = canceled ? null : getKnownError(code)
    if (canceled) {
      appendLog('更新下载已取消')
      return emit({ status: 'canceled', error: '已取消下载', errorCode: 'UPDATE_CANCELED', known: null })
    }
    appendLog(`更新下载失败 ${code}: ${message}`, err)
    return emit({ status: 'error', error: message, errorCode: code, known })
  }

  async function download(latest, downloadOptions = {}) {
    if (!latest || typeof latest !== 'object') throw makeError('UPDATE_PACKAGE_INVALID', '缺少更新包信息')
    if (active) throw makeError('UPDATE_BUSY', '已有更新任务在进行')
    const version = String(latest.version || '').trim()
    const sha256 = normalizeSha256(latest.sha256)
    const expectedSize = Math.max(0, Math.round(Number(latest.size) || 0))
    if (!version || !sha256 || expectedSize <= 0) {
      const err = makeError('UPDATE_PACKAGE_INVALID', '线上版本信息缺少有效的 SHA256 或大小，无法安全更新')
      failState(err)
      throw err
    }
    let url
    try {
      url = validateDownloadUrl(latest.downloadUrl)
    } catch (err) {
      failState(err)
      throw err
    }

    const startedAt = now()
    const fileName = sanitizeFileName(url, version, startedAt)
    const finalPath = path.join(updatesDir, fileName)
    const partPath = finalPath + '.part'
    const token = { canceled: false, req: null }
    active = token
    try {
      ensureUpdatesDir()
      cleanupParts()
      pruneStaged(null)
      checkDiskSpace(expectedSize)
      emit({
        status: 'downloading',
        version,
        url,
        fileName,
        received: 0,
        total: expectedSize,
        progress: 0,
        error: '',
        errorCode: '',
        known: null,
        stagedPath: '',
        sha256,
        size: 0,
      })
      appendLog(`开始下载更新 v${version} → ${fileName}（${expectedSize} B）`)
    } catch (err) {
      active = null
      failState(err)
      throw err
    }

    let result = null
    let lastError = null
    try {
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        if (token.canceled) throw makeError('UPDATE_CANCELED', '已取消下载')
        try {
          result = await fetchOnce(url, partPath, expectedSize)
          lastError = null
          break
        } catch (err) {
          lastError = mapNetworkError(err)
          if (token.canceled) throw makeError('UPDATE_CANCELED', '已取消下载')
          if (!retryable(lastError) || attempt >= retries) break
          appendLog(`下载重试 ${attempt + 1}/${retries}: ${lastError.message}`)
          await delay(retryDelayMs * (attempt + 1))
        }
      }
      if (!result) throw lastError || makeError('UPDATE_DOWNLOAD_FAILED', '下载更新包失败')
      if (token.canceled) throw makeError('UPDATE_CANCELED', '已取消下载')

      emit({ status: 'verifying', progress: 100, received: result.received, total: expectedSize })
      let statSize = 0
      try { statSize = fsImpl.statSync(partPath).size } catch { statSize = result.received }
      if (statSize !== expectedSize) {
        throw makeError('UPDATE_SIZE_MISMATCH', `更新包大小校验失败（期望 ${expectedSize}，实际 ${statSize}）`)
      }
      if (normalizeSha256(result.sha256) !== sha256) {
        throw makeError('UPDATE_CHECKSUM_MISMATCH', `更新包 SHA256 校验失败（期望 ${sha256}，实际 ${result.sha256}）`)
      }
      if (token.canceled) throw makeError('UPDATE_CANCELED', '已取消下载')
      try {
        try { fsImpl.rmSync(finalPath, { force: true }) } catch { /* 忽略 */ }
        fsImpl.renameSync(partPath, finalPath)
      } catch (err) {
        throw mapFsError(err)
      }
      active = null
      const done = emit({
        status: 'ready',
        version,
        fileName,
        received: statSize,
        total: expectedSize,
        progress: 100,
        error: '',
        errorCode: '',
        known: null,
        stagedPath: finalPath,
        sha256,
        size: statSize,
      })
      appendLog(`更新包下载并校验完成 v${version}（${fileName}）`)
      return done
    } catch (err) {
      active = null
      try { fsImpl.rmSync(partPath, { force: true }) } catch { /* 忽略 */ }
      if (err && err.code === 'UPDATE_CANCELED') {
        failState(err, { canceled: true })
        throw err
      }
      const mapped = err && err.code ? err : makeError('UPDATE_DOWNLOAD_FAILED', err && err.message)
      failState(mapped)
      throw mapped
    }
  }

  function cancel() {
    if (!active) return false
    active.canceled = true
    try { active.req?.destroy(makeError('UPDATE_CANCELED', '已取消下载')) } catch { /* 忽略 */ }
    return true
  }

  function getState() {
    return { ...state }
  }

  function getStaged(version) {
    if (state.status !== 'ready' || !state.stagedPath) return null
    if (version && state.version !== version) return null
    try {
      const st = fsImpl.statSync(state.stagedPath)
      if (state.size > 0 && st.size !== state.size) return null
    } catch {
      return null
    }
    return {
      path: state.stagedPath,
      version: state.version,
      sha256: state.sha256,
      size: state.size,
      url: state.url,
      fileName: state.fileName,
    }
  }

  async function verifyStaged(version) {
    const staged = getStaged(version)
    if (!staged) throw makeError('UPDATE_PACKAGE_INVALID', '找不到已下载并通过校验的更新包')
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256')
      let size = 0
      let done = false
      const stream = fsImpl.createReadStream(staged.path)
      stream.on('data', (chunk) => { size += chunk.length; hash.update(chunk) })
      stream.on('error', (err) => {
        if (done) return
        done = true
        reject(mapFsError(err))
      })
      stream.on('end', () => {
        if (done) return
        done = true
        const actual = hash.digest('hex').toUpperCase()
        if (staged.size > 0 && size !== staged.size) {
          reject(makeError('UPDATE_SIZE_MISMATCH', '更新包大小在安装前发生变化，请重新下载'))
          return
        }
        if (actual !== staged.sha256) {
          reject(makeError('UPDATE_CHECKSUM_MISMATCH', '更新包 SHA256 在安装前校验失败，请重新下载'))
          return
        }
        resolve({ ...staged, size })
      })
    })
  }

  function readLastResult() {
    try {
      const obj = JSON.parse(fsImpl.readFileSync(resultFile, 'utf8').replace(/^\uFEFF/, ''))
      if (!obj || typeof obj !== 'object') return null
      return {
        status: String(obj.status || ''),
        code: String(obj.code || ''),
        message: String(obj.message || ''),
        version: String(obj.version || ''),
        fromVersion: String(obj.fromVersion || ''),
        at: String(obj.at || ''),
      }
    } catch {
      return null
    }
  }

  function clearLastResult() {
    try { fsImpl.rmSync(resultFile, { force: true }) } catch { /* 忽略 */ }
    return true
  }

  async function init() {
    try {
      fsImpl.mkdirSync(updatesDir, { recursive: true })
      cleanupParts()
      pruneStaged(null)
      try { fsImpl.rmSync(path.join(updatesDir, 'updater.exe'), { force: true }) } catch { /* 忽略旧文件 */ }
    } catch {
      /* 启动清理失败不影响主程序 */
    }
    return getState()
  }

  return {
    init,
    download,
    cancel,
    getState,
    getStaged,
    verifyStaged,
    readLastResult,
    clearLastResult,
    validateDownloadUrl,
    getLogFile: () => logFile,
    getUpdatesDir: () => updatesDir,
    getResultFile: () => resultFile,
  }
}

module.exports = {
  createUpdateDownloader,
  preserveSharecode,
  sanitizeFileName,
  normalizeSha256,
  DEFAULT_ALLOWED_HOSTS,
}
