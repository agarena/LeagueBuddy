'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn: defaultSpawn } = require('node:child_process')
const { runPowerShell, quotePowerShell } = require('../win/powershell')

const CACHE_TTL = 60 * 1000
const WEGAME_EXE_NAMES = new Set(['wegame.exe'])
const LAUNCHER_EXE_NAMES = new Set(['launcher.exe'])

function parsePathFromIconValue(raw) {
  if (!raw) return ''
  let text = String(raw).trim()
  const quoted = text.match(/"([^"]+)"/)
  if (quoted) return quoted[1].trim()
  const comma = text.search(/,\s*-?\d+\s*$/)
  if (comma > 0) text = text.slice(0, comma)
  return text.trim().replace(/^"|"$/g, '').trim()
}

function listDrives(fsImpl = fs) {
  const out = []
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    try {
      if (fsImpl.existsSync(`${letter}:\\`)) out.push(`${letter}:`)
    } catch {
      /* ignore */
    }
  }
  return out
}

function isFile(fsImpl, file) {
  try {
    return !!file && fsImpl.statSync(file).isFile()
  } catch {
    return false
  }
}

function isWeGameExe(file, fsImpl = fs) {
  if (!isFile(fsImpl, file)) return false
  return WEGAME_EXE_NAMES.has(path.basename(file).toLowerCase())
}

function isWeGameLauncherExe(file, fsImpl = fs) {
  if (!isFile(fsImpl, file)) return false
  if (!LAUNCHER_EXE_NAMES.has(path.basename(file).toLowerCase())) return false
  return /wegame/i.test(path.basename(path.dirname(file)))
}

function validateWeGamePath(file, fsImpl = fs) {
  if (!file || typeof file !== 'string') return { ok: false, kind: '' }
  const normalized = path.normalize(file)
  if (isWeGameExe(normalized, fsImpl)) return { ok: true, kind: 'wegame', path: normalized }
  if (isWeGameLauncherExe(normalized, fsImpl)) return { ok: true, kind: 'launcher', path: normalized }
  return { ok: false, kind: '' }
}

function commonCandidates({ env = process.env, drives = listDrives() } = {}) {
  const roots = []
  for (const drive of drives) {
    roots.push(
      path.join(`${drive}\\`, 'WeGameApps', '英雄联盟', 'WeGameLauncher', 'launcher.exe'),
      path.join(`${drive}\\`, 'Program Files', 'Tencent', 'WeGame', 'wegame.exe'),
      path.join(`${drive}\\`, 'Program Files (x86)', 'Tencent', 'WeGame', 'wegame.exe'),
      path.join(`${drive}\\`, 'Tencent', 'WeGame', 'wegame.exe'),
      path.join(`${drive}\\`, 'WeGame', 'wegame.exe'),
      path.join(`${drive}\\`, 'Program Files', 'Tencent', 'WeGame', 'WeGameLauncher', 'launcher.exe'),
      path.join(`${drive}\\`, 'Program Files (x86)', 'Tencent', 'WeGame', 'WeGameLauncher', 'launcher.exe'),
      path.join(`${drive}\\`, 'Program Files', 'Tencent', '英雄联盟', 'WeGameLauncher', 'launcher.exe'),
      path.join(`${drive}\\`, 'Program Files (x86)', 'Tencent', '英雄联盟', 'WeGameLauncher', 'launcher.exe')
    )
  }
  for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'LOCALAPPDATA']) {
    const base = env[key]
    if (!base) continue
    roots.push(
      path.join(base, 'Tencent', 'WeGame', 'wegame.exe'),
      path.join(base, 'Programs', 'WeGame', 'wegame.exe'),
      path.join(base, 'Tencent', 'WeGame', 'WeGameLauncher', 'launcher.exe'),
      path.join(base, 'Tencent', '英雄联盟', 'WeGameLauncher', 'launcher.exe')
    )
  }
  return roots
}

async function querySystemHints({ exec, timeout = 6000 } = {}) {
  const script = [
    '$o=@{};',
    "try { $o.lol=(Get-ItemProperty 'HKCU:\\Software\\Tencent\\LOL' -ErrorAction Stop).InstallPath } catch {};",
    "try { $o.wegameIcon=(Get-Item 'HKCU:\\wegame' -ErrorAction Stop).GetValue('') } catch {};",
    "try { $o.wegameProc=(Get-CimInstance Win32_Process -Filter \"Name='wegame.exe'\" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty ExecutablePath) } catch {};",
    'if ($o.Count -gt 0) { $o | ConvertTo-Json -Compress }',
  ].join(' ')
  const res = await runPowerShell(script, { timeout, exec })
  if (!res.ok || !res.stdout) return {}
  try {
    const parsed = JSON.parse(res.stdout.trim())
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function createWeGameService(options = {}) {
  const fsImpl = options.fs || fs
  const env = options.env || process.env
  const exec = options.exec
  const spawn = options.spawn || defaultSpawn
  const log = typeof options.log === 'function' ? options.log : () => {}
  const runPs = options.runPowerShell || runPowerShell
  const now = typeof options.now === 'function' ? options.now : Date.now
  const getCustomPath = typeof options.getCustomPath === 'function' ? options.getCustomPath : () => ''
  const queryHints = options.queryHints || (() => querySystemHints({ exec }))
  const commonPaths = options.commonPaths || (() => commonCandidates({ env, drives: listDrives(fsImpl) }))
  let cache = { at: 0, data: null, pending: null }

  async function discover({ force = false } = {}) {
    if (!force && cache.data && now() - cache.at < CACHE_TTL) return cache.data
    if (!force && cache.pending) return cache.pending
    const run = (async () => {
      let hints = {}
      try {
        hints = await queryHints()
      } catch (error) {
        log('WeGame 系统探测失败: ' + ((error && error.message) || error))
      }
      const verified = []
      const addCandidate = (raw, source) => {
        if (!raw) return
        const candidate = parsePathFromIconValue(raw)
        if (!candidate) return
        const check = validateWeGamePath(candidate, fsImpl)
        if (check.ok) verified.push({ path: check.path, kind: check.kind, source })
      }

      addCandidate(getCustomPath(), 'custom')
      if (hints.lol) {
        const lolRoot = path.normalize(String(hints.lol))
        addCandidate(path.join(lolRoot, 'WeGameLauncher', 'launcher.exe'), 'registry-lol')
        addCandidate(path.join(lolRoot, '..', '..', 'WeGame', 'wegame.exe'), 'registry-lol')
      }
      addCandidate(hints.wegameIcon, 'registry-wegame')
      addCandidate(hints.wegameProc, 'process-wegame')
      for (const file of commonPaths()) {
        addCandidate(file, 'common-path')
      }

      const seen = new Set()
      const unique = []
      for (const item of verified) {
        const key = item.path.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        unique.push(item)
      }
      const wegame = unique.find((x) => x.kind === 'wegame') || null
      const launcher = unique.find((x) => x.kind === 'launcher') || null
      const executablePath = (wegame && wegame.path) || (launcher && launcher.path) || ''
      const data = {
        ok: !!executablePath,
        executablePath,
        weGamePath: wegame ? wegame.path : '',
        weGameLauncherPath: launcher ? launcher.path : '',
        leagueInstallPath: hints.lol ? path.normalize(String(hints.lol)) : '',
        source: (wegame || launcher) ? (wegame || launcher).source : '',
        errorCode: executablePath ? '' : 'WEGAME_NOT_FOUND',
        reason: executablePath ? '' : '未在注册表或常见安装目录中找到 WeGame',
        checkedAt: now(),
      }
      cache = { at: now(), data, pending: null }
      return data
    })()
    if (!force) {
      cache.pending = run.finally(() => {
        if (cache.pending === run) cache.pending = null
      })
      return cache.pending
    }
    return run
  }

  async function launch(customPath) {
    let target = customPath ? parsePathFromIconValue(customPath) : ''
    if (target) {
      const check = validateWeGamePath(target, fsImpl)
      if (!check.ok) {
        throw Object.assign(new Error('选择的程序不是 WeGame 可执行文件'), { code: 'WEGAME_NOT_FOUND' })
      }
      target = check.path
    } else {
      const info = await discover({ force: true })
      if (!info.ok) {
        throw Object.assign(new Error(info.reason || '未找到 WeGame'), { code: 'WEGAME_NOT_FOUND' })
      }
      target = info.executablePath
    }
    log(`启动 WeGame: ${target}`)
    let directError = null
    try {
      await spawnDetached(target)
      return { ok: true, executablePath: target }
    } catch (error) {
      directError = error
    }
    const errCode = directError && directError.code
    if (errCode === 'EACCES' || errCode === 'EPERM') {
      log(`直接启动 WeGame 权限不足（${errCode}），尝试通过系统管理员权限启动`)
      try {
        await launchElevated(target)
        return { ok: true, executablePath: target, elevated: true }
      } catch (error) {
        const message = (error && error.message) || '启动 WeGame 失败'
        log('提权启动 WeGame 失败: ' + message)
        throw Object.assign(new Error(message), { code: 'WEGAME_LAUNCH_FAILED' })
      }
    }
    const message = (directError && directError.message) || '启动 WeGame 失败'
    log('启动 WeGame 失败: ' + message)
    throw Object.assign(new Error(message), { code: 'WEGAME_LAUNCH_FAILED' })
  }

  function spawnDetached(target) {
    return new Promise((resolve, reject) => {
      let settled = false
      let child
      try {
        child = spawn(target, [], { detached: true, stdio: 'ignore', windowsHide: false, shell: false })
      } catch (error) {
        reject(error)
        return
      }
      const finish = (error) => {
        if (settled) return
        settled = true
        if (error) {
          reject(error)
          return
        }
        try {
          if (typeof child.unref === 'function') child.unref()
        } catch {
          /* ignore */
        }
        resolve()
      }
      if (child && typeof child.once === 'function') {
        child.once('error', finish)
        child.once('spawn', () => finish())
        setTimeout(() => finish(), 300)
      } else {
        finish()
      }
    })
  }

  async function launchElevated(target) {
    const workingDir = path.dirname(target)
    const script = `$ErrorActionPreference='Stop'; $p = Start-Process -FilePath ${quotePowerShell(target)} -WorkingDirectory ${quotePowerShell(workingDir)} -Verb RunAs -PassThru; if ($p) { $p.Id }`
    const res = await runPs(script, { timeout: 15000, exec })
    if (!res || !res.ok) {
      const detail = (res && res.stderr && String(res.stderr).trim()) || (res && res.stdout && String(res.stdout).trim()) || '请求管理员权限失败'
      throw new Error('无法以管理员权限启动 WeGame：' + detail.split(/\r?\n/)[0])
    }
    return true
  }

  return {
    discover,
    launch,
    validateWeGamePath: (file) => validateWeGamePath(file, fsImpl),
    isFile: (file) => isFile(fsImpl, file),
    resetCache: () => {
      cache = { at: 0, data: null, pending: null }
    },
  }
}

module.exports = {
  CACHE_TTL,
  parsePathFromIconValue,
  listDrives,
  commonCandidates,
  isWeGameExe,
  isWeGameLauncherExe,
  validateWeGamePath,
  querySystemHints,
  createWeGameService,
}
