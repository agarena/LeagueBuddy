'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  probeLeagueProcesses,
  listLeagueProcesses,
  queryLeagueProcesses,
  resetCache,
  POWERSHELL_TIMEOUT_MS,
  POWERSHELL_BACKOFF_MS,
} = require('../core/lcu/process-probe')

const UX_CMD = 'LeagueClientUx.exe --app-port=51234 --remoting-auth-token=tok-123 --app-pid=1234 --region=HN1 --rso_platform_id=HN1'

function nativeOk(overrides = {}) {
  return {
    getPidsByName: (name) => (name === 'LeagueClientUx.exe' ? [1234] : []),
    getCommandLine: (pid) => (pid === 1234 ? UX_CMD : ''),
    ...overrides,
  }
}

function tasklistOutput(lines) {
  return (cmd, args, opts, cb) => {
    const filter = String((args && args[1]) || '')
    if (/LeagueClientUx\.exe/i.test(filter)) cb(null, lines.ux || '', '')
    else cb(null, lines.client || '', '')
  }
}

function timeoutExec(record) {
  return (cmd, args, opts, cb) => {
    if (record) record.push({ cmd, args, opts })
    cb(Object.assign(new Error('Command failed: powershell.exe'), { killed: true, signal: 'SIGTERM', code: null }), '', '')
  }
}

function failTasklist(record) {
  return (cmd, args, opts, cb) => {
    if (record) record.push({ cmd, args, opts })
    cb(Object.assign(new Error('tasklist failed'), { code: 1 }), '', 'boom')
  }
}

test('原生进程探测成功时解析端口/token，且不启动 PowerShell 或 tasklist', async () => {
  resetCache()
  let spawned = 0
  const res = await probeLeagueProcesses({
    native: nativeOk(),
    readClientLog: () => { spawned += 1; return null },
    exec: () => { spawned += 1 },
    execTasklist: () => { spawned += 1 },
    now: () => 1000,
  })
  assert.equal(res.ok, true)
  assert.equal(res.channel, 'native')
  assert.equal(res.clients.length, 1)
  assert.equal(res.clients[0].port, 51234)
  assert.equal(res.clients[0].token, 'tok-123')
  assert.equal(res.clients[0].pid, 1234)
  assert.equal(res.uxProcessCount, 1)
  assert.equal(res.hasClientWithoutCommandLine, false)
  assert.equal(res.attempts.length, 1)
  assert.equal(res.attempts[0].channel, 'native')
  assert.equal(res.attempts[0].ok, true)
  assert.equal(spawned, 0, '原生成功时不应启动任何外部探测通道')
})

test('原生进程探测成功但确实没有客户端时返回 ok=true 且进程数为 0', async () => {
  resetCache()
  const res = await probeLeagueProcesses({
    native: { getPidsByName: () => [], getCommandLine: () => '' },
    exec: () => { throw new Error('不应启动外部进程') },
    now: () => 1000,
  })
  assert.equal(res.ok, true)
  assert.equal(res.channel, 'native')
  assert.equal(res.clients.length, 0)
  assert.equal(res.uxProcessCount + res.clientProcessCount, 0)
  assert.equal(res.hasClientWithoutCommandLine, false)
})

test('原生不可用或读不到命令行时，从客户端日志兜底且不启动 PowerShell', async () => {
  resetCache()
  let spawned = 0
  const logCalls = []
  const res = await probeLeagueProcesses({
    native: null,
    readClientLog: ({ force }) => {
      logCalls.push(force)
      return { port: 5555, token: 'log-token', source: 'client-log', pid: 2222 }
    },
    exec: () => { spawned += 1 },
    execTasklist: () => { spawned += 1 },
    now: () => 1000,
  })
  assert.equal(res.ok, true)
  assert.equal(res.channel, 'client-log')
  assert.equal(res.clients.length, 1)
  assert.equal(res.clients[0].port, 5555)
  assert.equal(res.clients[0].token, 'log-token')
  assert.equal(res.clients[0].source, 'client-log')
  assert.equal(logCalls.length, 1)
  assert.equal(spawned, 0, '日志兜底成功时不应启动外部进程')
  assert.ok(res.attempts.some((a) => a.channel === 'native' && !a.ok))
  assert.ok(res.attempts.some((a) => a.channel === 'client-log' && a.ok))
})

test('原生和日志都失败时用 tasklist 区分“未运行”与“探测失败”，未运行不调用 PowerShell', async () => {
  resetCache()
  let psCalls = 0
  const empty = '信息: 没有运行的任务匹配指定标准。\r\n'
  const res = await probeLeagueProcesses({
    native: null,
    readClientLog: () => null,
    execTasklist: tasklistOutput({ ux: empty, client: empty }),
    exec: () => { psCalls += 1 },
    now: () => 1000,
  })
  assert.equal(res.ok, true)
  assert.equal(res.channel, 'tasklist')
  assert.equal(res.clients.length, 0)
  assert.equal(res.uxProcessCount, 0)
  assert.equal(res.clientProcessCount, 0)
  assert.equal(psCalls, 0, 'tasklist 确认未运行后不再调用 PowerShell')
  assert.ok(res.attempts.some((a) => a.channel === 'tasklist' && a.ok))
})

test('tasklist 发现客户端在运行但读不到命令行时，PowerShell 超时仍保留 tasklist 结果', async () => {
  resetCache()
  const psCalls = []
  const running = '"LeagueClientUx.exe","4321","Console","1","123,456 K"\r\n'
  const res = await probeLeagueProcesses({
    native: null,
    readClientLog: () => null,
    execTasklist: tasklistOutput({ ux: running, client: '' }),
    exec: timeoutExec(psCalls),
    now: () => 1000,
  })
  assert.equal(res.ok, true)
  assert.equal(res.channel, 'tasklist')
  assert.equal(res.uxProcessCount, 1)
  assert.equal(res.ux[0].pid, 4321)
  assert.equal(res.hasClientWithoutCommandLine, true)
  const psAttempt = res.attempts.find((a) => a.channel === 'powershell')
  assert.ok(psAttempt)
  assert.equal(psAttempt.ok, false)
  assert.equal(psAttempt.killed, true)
  assert.equal(psAttempt.signal, 'SIGTERM')
  assert.ok(psCalls.length === 1)
  assert.equal(psCalls[0].opts.timeout, POWERSHELL_TIMEOUT_MS)
  assert.equal(POWERSHELL_TIMEOUT_MS, 15000)
})

test('所有通道都失败时返回 ok=false 与通道/耗时/exitCode/killed/signal，并按 2s→5s→10s 退避', async () => {
  resetCache()
  const psCalls = []
  const run = (at) => probeLeagueProcesses({
    native: null,
    readClientLog: () => null,
    execTasklist: failTasklist(),
    exec: timeoutExec(psCalls),
    now: () => at,
  })
  const first = await run(1000)
  assert.equal(first.ok, false)
  assert.equal(first.clients.length, 0)
  assert.equal(first.uxProcessCount + first.clientProcessCount, 0)
  assert.match(first.error, /通道=tasklist/)
  assert.match(first.error, /通道=powershell/)
  assert.match(first.error, /耗时=/)
  assert.match(first.error, /killed=true/)
  assert.match(first.error, /signal=SIGTERM/)
  const ps1 = first.attempts.find((a) => a.channel === 'powershell')
  assert.equal(ps1.ok, false)
  assert.equal(ps1.killed, true)
  assert.equal(ps1.signal, 'SIGTERM')
  assert.equal(ps1.exitCode, null)
  assert.ok(ps1.elapsedMs >= 0)
  assert.equal(psCalls.length, 1)

  // 2 秒退避内跳过 PowerShell，不再启动进程
  const second = await run(2000)
  assert.equal(second.ok, false)
  assert.equal(psCalls.length, 1)
  assert.ok(second.attempts.some((a) => a.channel === 'powershell' && a.skipped))
  assert.match(second.error, /退避中/)

  // 2 秒后重试，失败后进入 5 秒退避
  const third = await run(3000)
  assert.equal(third.ok, false)
  assert.equal(psCalls.length, 2)
  const fourth = await run(5000)
  assert.equal(fourth.ok, false)
  assert.equal(psCalls.length, 2, '5 秒退避内跳过')
  assert.equal(POWERSHELL_BACKOFF_MS.join(','), '2000,5000,10000')

  // 退避到期后重试，失败后进入 10 秒退避
  const fifth = await run(8000)
  assert.equal(fifth.ok, false)
  assert.equal(psCalls.length, 3)
  const sixth = await run(15000)
  assert.equal(sixth.ok, false)
  assert.equal(psCalls.length, 3, '10 秒退避内跳过')
})

test('探测失败时不清空上次成功拿到的客户端结果，同时仍标记 ok=false', async () => {
  resetCache()
  const ok = await listLeagueProcesses({ native: nativeOk(), now: () => 1000 })
  assert.equal(ok.ok, true)
  assert.equal(ok.clients[0].port, 51234)

  const failed = await listLeagueProcesses({
    force: true,
    native: null,
    readClientLog: () => null,
    execTasklist: failTasklist(),
    exec: timeoutExec(),
    now: () => 5000,
  })
  assert.equal(failed.ok, false)
  assert.equal(failed.stale, true)
  assert.equal(failed.clients.length, 1, '保留上次成功的客户端凭据')
  assert.equal(failed.clients[0].port, 51234)
  assert.match(failed.error, /通道=powershell/)
})

test('上次成功结果为“无进程”时，后续探测失败不会被当成已检测到客户端', async () => {
  resetCache()
  const empty = await listLeagueProcesses({
    native: { getPidsByName: () => [], getCommandLine: () => '' },
    now: () => 1000,
  })
  assert.equal(empty.ok, true)
  assert.equal(empty.clients.length, 0)

  const failed = await listLeagueProcesses({
    force: true,
    native: null,
    readClientLog: () => null,
    execTasklist: failTasklist(),
    exec: timeoutExec(),
    now: () => 5000,
  })
  assert.equal(failed.ok, false)
  assert.equal(failed.clients.length, 0)
  assert.equal(failed.stale, undefined)
})

test('PowerShell 超时元数据保留 killed/signal/exitCode', async () => {
  resetCache()
  const res = await queryLeagueProcesses({ exec: timeoutExec() })
  assert.equal(res.ok, false)
  assert.equal(res.killed, true)
  assert.equal(res.signal, 'SIGTERM')
  assert.equal(res.exitCode, null)
  assert.ok(res.elapsedMs >= 0)
})

test('原生进程模块导出 getPidsByName / getCommandLine，失败返回空串不崩溃', { skip: process.platform !== 'win32' }, () => {
  const addon = require('../core/vendor/akari/akari-input-win64.node')
  assert.equal(typeof addon.getPidsByName, 'function')
  assert.equal(typeof addon.getCommandLine, 'function')
  const pids = addon.getPidsByName('node.exe')
  assert.ok(Array.isArray(pids))
  assert.ok(pids.includes(process.pid), '应能按进程名枚举到当前 node 进程')
  assert.ok(String(addon.getCommandLine(process.pid)).length > 0, '应能读取当前进程命令行')
  assert.equal(addon.getCommandLine(0), '')
  assert.equal(addon.getCommandLine(99999999), '')
  assert.deepEqual(addon.getPidsByName('__no_such_process__.exe'), [])
})
