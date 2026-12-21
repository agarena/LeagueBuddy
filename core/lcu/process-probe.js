'use strict'

const { runPowerShell } = require('../win/powershell')
const { parseUxCommandLine } = require('./ux-command-line')

const DEFAULT_TTL = 1200
let cache = { at: 0, data: null, key: '' }
let pending = null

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

async function queryLeagueProcesses({ exec } = {}) {
  const script = [
    "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe' OR Name='LeagueClient.exe'\"",
    '| ForEach-Object { "$($_.Name)`t$($_.ProcessId)`t$(($_.CommandLine -replace "`r?`n", " "))" }',
  ].join(' ')
  const res = await runPowerShell(script, { timeout: 6000, exec })
  const lines = parseProcessLines(res.stdout)
  const ux = []
  const client = []
  for (const line of lines) {
    if (/^LeagueClientUx\.exe$/i.test(line.name)) ux.push(line)
    else if (/^LeagueClient\.exe$/i.test(line.name)) client.push(line)
  }
  return { ok: res.ok, ux, client, error: res.ok ? '' : res.stderr }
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

async function listLeagueProcesses({ force = false, ttl = DEFAULT_TTL, exec, now = Date.now } = {}) {
  const current = now()
  if (!force && cache.data && current - cache.at < ttl) return cache.data
  if (pending) return pending
  pending = queryLeagueProcesses({ exec })
    .then((data) => {
      cache = { at: now(), data, key: '' }
      return data
    })
    .finally(() => {
      pending = null
    })
  return pending
}

async function probeClients({ force = false, ttl = DEFAULT_TTL, exec, now = Date.now } = {}) {
  const data = await listLeagueProcesses({ force, ttl, exec, now })
  const ux = data.ux || []
  const clients = parseUxClients(ux)
  return {
    ok: data.ok,
    clients,
    ux,
    clientProcesses: data.client || [],
    uxProcessCount: ux.length,
    clientProcessCount: (data.client || []).length,
    hasClientWithoutCommandLine: ux.length > 0 && clients.length === 0,
    error: data.error || '',
  }
}

function resetCache() {
  cache = { at: 0, data: null, key: '' }
  pending = null
}

module.exports = {
  DEFAULT_TTL,
  decodePowerShellOutput,
  parseProcessLines,
  parseUxClients,
  queryLeagueProcesses,
  listLeagueProcesses,
  probeClients,
  resetCache,
}
