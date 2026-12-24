'use strict'

const { execFile } = require('node:child_process')
const { runPowerShell } = require('../win/powershell')
const { parseUxCommandLine } = require('./ux-command-line')

const DEFAULT_TTL = 1200
const POWERSHELL_TIMEOUT_MS = 15000
const TASKLIST_TIMEOUT_MS = 6000
const POWERSHELL_BACKOFF_MS = [2000, 5000, 10000]
const PROCESS_NAMES = ['LeagueClientUx.exe', 'LeagueClient.exe']

let cache = { at: 0, data: null, lastGood: null }
let pending = null
let nativeAddon = { loaded: false, value: null }
let psState = { failures: 0, backoffUntil: 0 }

function decodePowerShellOutput(buffer) {
  if (typeof buffer === 'string') return buffer
  if (!buffer) return ''
  const utf8 = buffer.toString('utf8')
  if (utf8.includes('\uFFFD')) {
    try {
      return buffer.toString('latin1')
    } catch {
      return utf8
    }
  }
  return utf8
}

function parseProcessLines(stdout) {
  const out = []
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const sep = line.indexOf('\t')
    if (sep >= 0) {
      const name = line.slice(0, sep).trim()
      const rest = line.slice(sep + 1)
      const sep2 = rest.indexOf('\t')
      const pidText = sep2 >= 0 ? rest.slice(0, sep2) : rest
      const commandLine = sep2 >= 0 ? rest.slice(sep2 + 1) : ''
      const pid = Number(pidText)
      if (!pid) continue
      out.push({ name, pid, commandLine })
      continue
    }
    // 兼容旧探测/测试注入的纯命令行输出
    if (/--app-port=|LeagueClient/i.test(line)) {
      const nameMatch = line.match(/(LeagueClient(?:Ux)?\.exe)/i)
      const pidMatch = line.match(/--app-pid=("[^"]+"|\S+)/)
      const pid = pidMatch ? Number(String(pidMatch[1]).replace(/^"|"$/g, '')) : 0
      out.push({ name: nameMatch ? nameMatch[1] : 'LeagueClientUx.exe', pid, commandLine: line })
    }
  }
  return out
}

function parseTasklistCsv(stdout) {
  const out = []
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(/^"([^"]+)","(\d+)"/)
    if (!match) continue
    const name = match[1]
    const pid = Number(match[2])
    if (!pid) continue
    if (!/^LeagueClient(?:Ux)?\.exe$/i.test(name)) continue
    out.push({ name, pid, commandLine: '' })
  }
  return out
}

function loadNativeProcess() {
  if (nativeAddon.loaded) return nativeAddon.value
  nativeAddon = { loaded: true, value: null }
  const candidates = [
    '../vendor/akari/akari-input-win64.node',
    '../../vendor/league-akari/native/win32-x64/addons/akari-input-win64.node',
  ]
  for (const rel of candidates) {
    try {
      const mod = require(rel)
      if (mod && typeof mod.getPidsByName === 'function' && typeof mod.getCommandLine === 'function') {
        nativeAddon.value = mod
        return mod
      }
    } catch {
      /* 尝试下一个路径 */
    }
  }
  return null
}

function queryNativeProcesses({ native, now = Date.now } = {}) {
  const started = now()
  const addon = native === undefined ? loadNativeProcess() : native
  if (!addon || typeof addon.getPidsByName !== 'function' || typeof addon.getCommandLine !== 'function') {
    return { channel: 'native', ok: false, ux: [], client: [], error: '原生进程模块不可用', elapsedMs: Math.max(0, now() - started) }
  }
  try {
    const ux = []
    const client = []
    for (const name of PROCESS_NAMES) {
      const pids = addon.getPidsByName(name)
      if (!Array.isArray(pids)) continue
      for (const rawPid of pids) {
        const pid = Number(rawPid) || 0
        if (!pid) continue
        let commandLine = ''
        try {
          commandLine = String(addon.getCommandLine(pid) || '')
        } catch {
          commandLine = ''
        }
        const item = { name, pid, commandLine }
        if (/^LeagueClientUx\.exe$/i.test(name)) ux.push(item)
        else client.push(item)
      }
    }
    return { channel: 'native', ok: true, ux, client, error: '', elapsedMs: Math.max(0, now() - started) }
  } catch (error) {
    return {
      channel: 'native',
      ok: false,
      ux: [],
      client: [],
      error: (error && error.message) || String(error),
      elapsedMs: Math.max(0, now() - started),
    }
  }
}

function execTasklistQuery(exeName, { exec = execFile, now = Date.now } = {}) {
  const started = now()
  return new Promise((resolve) => {
    try {
      exec(
        'tasklist',
        ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'],
        { encoding: 'utf8', timeout: TASKLIST_TIMEOUT_MS, windowsHide: true },
        (error, stdout, stderr) => {
          const elapsedMs = Math.max(0, now() - started)
          if (error) {
            resolve({
              ok: false,
              stdout: String(stdout || ''),
              stderr: String(stderr || error.message || ''),
              exitCode: typeof error.code === 'number' ? error.code : null,
              killed: !!error.killed,
              signal: error.signal || null,
              elapsedMs,
            })
            return
          }
          resolve({
            ok: true,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            exitCode: 0,
            killed: false,
            signal: null,
            elapsedMs,
          })
        }
      )
    } catch (error) {
      resolve({
        ok: false,
        stdout: '',
        stderr: (error && error.message) || String(error),
        exitCode: null,
        killed: false,
        signal: null,
        elapsedMs: Math.max(0, now() - started),
      })
    }
  })
}

async function queryTasklistProcesses({ exec, now = Date.now } = {}) {
  const started = now()
  const [uxRes, clientRes] = await Promise.all([
    execTasklistQuery('LeagueClientUx.exe', { exec, now }),
    execTasklistQuery('LeagueClient.exe', { exec, now }),
  ])
  const ok = uxRes.ok || clientRes.ok
  const ux = uxRes.ok ? parseTasklistCsv(uxRes.stdout).filter((p) => /^LeagueClientUx\.exe$/i.test(p.name)) : []
  const client = clientRes.ok ? parseTasklistCsv(clientRes.stdout).filter((p) => /^LeagueClient\.exe$/i.test(p.name)) : []
  const failed = [uxRes, clientRes].find((res) => !res.ok) || null
  return {
    channel: 'tasklist',
    ok,
    ux,
    client,
    error: ok ? (failed ? failed.stderr : '') : (failed ? failed.stderr : 'tasklist 失败'),
    exitCode: failed ? failed.exitCode : 0,
    killed: failed ? failed.killed : false,
    signal: failed ? failed.signal : null,
    elapsedMs: Math.max(0, now() - started),
  }
}

async function queryLeagueProcesses({ exec, now = Date.now } = {}) {
  const script = [
    "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe' OR Name='LeagueClient.exe'\"",
    '| ForEach-Object { "$($_.Name)`t$($_.ProcessId)`t$(($_.CommandLine -replace "`r?`n", " "))" }',
  ].join(' ')
  const started = now()
  const res = await runPowerShell(script, { timeout: POWERSHELL_TIMEOUT_MS, exec })
  const lines = parseProcessLines(res.stdout)
  const ux = []
  const client = []
  for (const line of lines) {
    if (/^LeagueClientUx\.exe$/i.test(line.name)) ux.push(line)
    else if (/^LeagueClient\.exe$/i.test(line.name)) client.push(line)
  }
  return {
    channel: 'powershell',
    ok: res.ok,
    ux,
    client,
    error: res.ok ? '' : (res.stderr || 'PowerShell 探测失败'),
    exitCode: res.exitCode != null ? res.exitCode : (typeof res.code === 'number' ? res.code : null),
    killed: !!res.killed,
    signal: res.signal || null,
    elapsedMs: res.elapsedMs != null ? res.elapsedMs : Math.max(0, now() - started),
  }
}

function parseUxClients(processes) {
  const clients = []
  for (const proc of processes || []) {
    const parsed = parseUxCommandLine(proc.commandLine || '', proc.pid || null)
    if (parsed) {
      if (!parsed.pid && proc.pid) parsed.pid = proc.pid
      clients.push(parsed)
    }
  }
  return clients
}

function attemptSummary(attempt) {
  const parts = [
    `通道=${attempt.channel}`,
    `耗时=${attempt.elapsedMs || 0}ms`,
    attempt.ok ? '结果=成功' : '结果=失败',
    `exitCode=${attempt.exitCode == null ? 'null' : attempt.exitCode}`,
    `killed=${attempt.killed ? 'true' : 'false'}`,
    `signal=${attempt.signal || 'null'}`,
  ]
  if (attempt.skipped) parts.push('已跳过')
  if (attempt.error) parts.push(`错误=${String(attempt.error).replace(/\s+/g, ' ').slice(0, 180)}`)
  return parts.join(' ')
}

function formatProbeError(attempts) {
  const list = (attempts || []).filter((a) => !a.ok || a.skipped)
  if (!list.length) return '无法检测客户端进程'
  return list.map(attemptSummary).join('；')
}

function finalizeProbe(result, { started, attempts, now }) {
  const ux = Array.isArray(result.ux) ? result.ux : []
  const client = Array.isArray(result.client) ? result.client : []
  const clients = Array.isArray(result.clients) ? result.clients : parseUxClients(ux)
  return {
    ok: !!result.ok,
    channel: result.channel || '',
    clients,
    ux,
    clientProcesses: client,
    uxProcessCount: ux.length,
    clientProcessCount: client.length,
    hasClientWithoutCommandLine: ux.length > 0 && clients.length === 0,
    error: result.error || '',
    attempts,
    elapsedMs: Math.max(0, now() - started),
  }
}

async function probeLeagueProcesses({
  native,
  exec,
  execTasklist,
  readClientLog,
  force = false,
  now = Date.now,
} = {}) {
  const started = now()
  const attempts = []
  const record = (res) => {
    const attempt = {
      channel: res.channel || '',
      ok: !!res.ok,
      elapsedMs: res.elapsedMs || 0,
      error: res.error || '',
      exitCode: res.exitCode != null ? res.exitCode : null,
      killed: !!res.killed,
      signal: res.signal || null,
    }
    attempts.push(attempt)
    return res
  }

  // 1) 原生 addon：默认通道，不启动外部进程，不依赖 WMI/PowerShell
  const nativeRes = record(queryNativeProcesses({ native, now }))
  let base = null
  if (nativeRes.ok) {
    const parsed = parseUxClients(nativeRes.ux)
    const processCount = nativeRes.ux.length + nativeRes.client.length
    if (parsed.length > 0 || processCount === 0) {
      return finalizeProbe({
        ok: true,
        channel: 'native',
        ux: nativeRes.ux,
        client: nativeRes.client,
        clients: parsed,
      }, { started, attempts, now })
    }
    // 原生找到了进程但读不到命令行：继续尝试日志/兜底通道
    base = nativeRes
  }

  // 2) 客户端日志：非管理员拿不到命令行、或原生探测失败时直接尝试
  if (typeof readClientLog === 'function') {
    let fromLog = null
    try {
      fromLog = readClientLog({ force })
    } catch {
      fromLog = null
    }
    if (fromLog && fromLog.port && fromLog.token) {
      attempts.push({ channel: 'client-log', ok: true, elapsedMs: 0, error: '', exitCode: null, killed: false, signal: null })
      const logClient = { ...fromLog, source: fromLog.source || 'client-log' }
      return finalizeProbe({
        ok: true,
        channel: 'client-log',
        ux: base ? base.ux : [],
        client: base ? base.client : [],
        clients: [logClient],
      }, { started, attempts, now })
    }
    attempts.push({ channel: 'client-log', ok: false, elapsedMs: 0, error: '未从客户端日志读到连接凭据', exitCode: null, killed: false, signal: null })
  }

  // 3) tasklist：只判断在不在跑/PID，用于区分「未运行」与「探测失败」
  if (!base) {
    const taskRes = record(await queryTasklistProcesses({ exec: execTasklist || exec, now }))
    if (taskRes.ok) {
      const parsed = parseUxClients(taskRes.ux)
      const processCount = taskRes.ux.length + taskRes.client.length
      if (parsed.length > 0) {
        return finalizeProbe({
          ok: true,
          channel: 'tasklist',
          ux: taskRes.ux,
          client: taskRes.client,
          clients: parsed,
        }, { started, attempts, now })
      }
      if (processCount === 0) {
        return finalizeProbe({
          ok: true,
          channel: 'tasklist',
          ux: [],
          client: [],
          clients: [],
        }, { started, attempts, now })
      }
      base = taskRes
    }
  }

  // 4) PowerShell 仅作最后兜底：15 秒超时，失败后退避 2s → 5s → 10s
  let psRes = null
  if (now() < psState.backoffUntil) {
    attempts.push({
      channel: 'powershell',
      ok: false,
      skipped: true,
      elapsedMs: 0,
      error: `退避中，剩余 ${Math.max(0, psState.backoffUntil - now())}ms`,
      exitCode: null,
      killed: false,
      signal: null,
    })
  } else {
    psRes = record(await queryLeagueProcesses({ exec, now }))
    if (psRes.ok) {
      psState.failures = 0
      psState.backoffUntil = 0
      const parsed = parseUxClients(psRes.ux)
      const processCount = psRes.ux.length + psRes.client.length
      if (parsed.length > 0 || processCount === 0) {
        return finalizeProbe({
          ok: true,
          channel: 'powershell',
          ux: psRes.ux,
          client: psRes.client,
          clients: parsed,
        }, { started, attempts, now })
      }
      base = psRes
    } else {
      psState.failures += 1
      const backoffMs = POWERSHELL_BACKOFF_MS[Math.min(psState.failures - 1, POWERSHELL_BACKOFF_MS.length - 1)]
      psState.backoffUntil = now() + backoffMs
    }
  }

  if (base && base.ok) {
    return finalizeProbe({
      ok: true,
      channel: base.channel,
      ux: base.ux,
      client: base.client,
      clients: [],
    }, { started, attempts, now })
  }

  return finalizeProbe({
    ok: false,
    channel: attempts.length ? attempts[attempts.length - 1].channel : 'native',
    ux: [],
    client: [],
    clients: [],
    error: formatProbeError(attempts),
  }, { started, attempts, now })
}

async function listLeagueProcesses(options = {}) {
  const { force = false, ttl = DEFAULT_TTL, now = Date.now } = options
  const current = now()
  if (!force && cache.data && current - cache.at < ttl) return cache.data
  if (pending) return pending
  pending = probeLeagueProcesses(options)
    .then((data) => {
      let result = data
      if (!data.ok && cache.lastGood && cache.lastGood.clients.length > 0) {
        // 探测失败时不清空上次成功拿到的客户端凭据，避免已连接状态被一次抖动打断
        result = {
          ...data,
          clients: cache.lastGood.clients,
          ux: cache.lastGood.ux,
          clientProcesses: cache.lastGood.clientProcesses,
          uxProcessCount: cache.lastGood.uxProcessCount,
          clientProcessCount: cache.lastGood.clientProcessCount,
          hasClientWithoutCommandLine: cache.lastGood.hasClientWithoutCommandLine,
          stale: true,
        }
      } else if (data.ok) {
        cache.lastGood = data
      }
      cache = { at: current, data: result, lastGood: cache.lastGood }
      return result
    })
    .finally(() => {
      pending = null
    })
  return pending
}

async function probeClients(options = {}) {
  return listLeagueProcesses(options)
}

function resetCache() {
  cache = { at: 0, data: null, lastGood: null }
  pending = null
  psState = { failures: 0, backoffUntil: 0 }
}

module.exports = {
  DEFAULT_TTL,
  POWERSHELL_TIMEOUT_MS,
  POWERSHELL_BACKOFF_MS,
  decodePowerShellOutput,
  parseProcessLines,
  parseTasklistCsv,
  parseUxClients,
  queryNativeProcesses,
  queryTasklistProcesses,
  queryLeagueProcesses,
  probeLeagueProcesses,
  listLeagueProcesses,
  probeClients,
  attemptSummary,
  formatProbeError,
  resetCache,
}
