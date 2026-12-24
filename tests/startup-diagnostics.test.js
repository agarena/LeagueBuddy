'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { diagnoseStartupLog } = require('../core/startup-diagnosis')
const {
  ERRORS,
  CODE_ALIASES,
  getKnownError,
  normalizeCode,
  listErrorCodes,
} = require('../core/error-catalog')

const NEW_CODES = ['GPU_ACCEL_UNAVAILABLE', 'SINGLE_INSTANCE_EXISTS', 'SHUTDOWN_TIMEOUT', 'PERMISSION_DENIED']

function codesOf(result) {
  return result.findings.map((item) => item.code)
}

function findByCode(result, code) {
  return result.findings.find((item) => item.code === code)
}

function assertFindingShape(finding) {
  assert.equal(typeof finding.code, 'string')
  assert.ok(finding.code.length > 0)
  assert.equal(typeof finding.title, 'string')
  assert.ok(finding.title.length > 0)
  assert.equal(typeof finding.reason, 'string')
  assert.ok(finding.reason.length > 0)
  assert.ok(Array.isArray(finding.solutions))
  assert.ok(finding.solutions.length >= 1)
  assert.ok(finding.solutions.every((item) => typeof item === 'string' && item.length > 0))
  assert.equal(typeof finding.evidence, 'string')
  assert.ok(finding.evidence.length > 0)
  assert.equal(typeof finding.at, 'string')
  assert.ok(['info', 'warning', 'error'].includes(finding.severity))
}

test('new error catalog entries are complete and aliases normalize', () => {
  for (const code of NEW_CODES) {
    const entry = ERRORS[code]
    assert.ok(entry, `missing catalog entry ${code}`)
    assert.equal(typeof entry.title, 'string')
    assert.ok(entry.title.length > 0)
    assert.equal(typeof entry.reason, 'string')
    assert.ok(entry.reason.length > 0)
    assert.ok(Array.isArray(entry.solutions) && entry.solutions.length >= 1)
    assert.ok(entry.solutions.every((item) => typeof item === 'string' && item.length > 0))
    assert.ok(Array.isArray(entry.actions) && entry.actions.length >= 1)
    assert.ok(listErrorCodes().includes(code))
    const known = getKnownError(code)
    assert.equal(known.code, code)
    assert.deepEqual(known.solutions, entry.solutions)
  }
  assert.equal(normalizeCode('GPU_CRASH'), 'GPU_ACCEL_UNAVAILABLE')
  assert.equal(normalizeCode('RESIDUAL_PROCESS'), 'SINGLE_INSTANCE_EXISTS')
  assert.equal(normalizeCode('EXIT_WAIT_TIMEOUT'), 'SHUTDOWN_TIMEOUT')
  assert.equal(normalizeCode('ACCESS_DENIED'), 'PERMISSION_DENIED')
  assert.equal(normalizeCode('WEGAME_EACCES'), 'WEGAME_LAUNCH_FAILED')
  assert.equal(normalizeCode('NO_CLIENT'), 'CLIENT_NOT_RUNNING')
  assert.equal(normalizeCode('NEEDS_ELEVATION'), 'CLIENT_RUNNING_NO_ACCESS')
  assert.equal(getKnownError('NOT_A_REAL_CODE'), null)
  for (const [alias, target] of Object.entries(CODE_ALIASES)) {
    assert.ok(ERRORS[target], `alias ${alias} points to missing ${target}`)
  }
})

test('empty, null and whitespace input return no findings and a readable summary', () => {
  for (const input of ['', '   ', '\r\n\t', null, undefined]) {
    const result = diagnoseStartupLog(input)
    assert.deepEqual(result.findings, [])
    assert.equal(typeof result.summary, 'string')
    assert.ok(result.summary.length > 0)
  }
})

test('healthy startup log produces no findings', () => {
  const text = [
    '=== LeagueBuddy startup ===',
    'version: 1.1.62',
    'electron: 33.4.11',
    '[2026-12-24T00:00:00.000Z] 窗口已显示（启动 150ms）',
    '[2026-12-24T00:00:00.100Z] 启动页已加载（启动 500ms）',
    '[2026-12-24T00:00:00.200Z] 启动页已显示（启动 600ms）',
    '[2026-12-24T00:00:01.000Z] 主界面已加载（启动 900ms）',
    '[2026-12-24T00:00:01.100Z] 主界面已就绪（首个请求 client:getState）（启动 1000ms）',
  ].join('\n')
  const result = diagnoseStartupLog(text)
  assert.deepEqual(result.findings, [])
  assert.match(result.summary, /未发现已知故障/)
  assert.match(result.summary, /正常加载/)
})

test('recognizes WeGame and client discovery failures', () => {
  const result = diagnoseStartupLog([
    '[2026-12-21T15:00:00.000Z] 未找到 WeGame',
    '[2026-12-21T15:00:01.000Z] 未检测到英雄联盟客户端',
  ].join('\n'))
  const wegame = findByCode(result, 'WEGAME_NOT_FOUND')
  const client = findByCode(result, 'CLIENT_NOT_RUNNING')
  assert.ok(wegame)
  assert.ok(client)
  assert.equal(wegame.title, getKnownError('WEGAME_NOT_FOUND').title)
  assert.deepEqual(wegame.solutions, getKnownError('WEGAME_NOT_FOUND').solutions)
  assert.equal(wegame.at, '2026-12-21T15:00:00.000Z')
  assert.equal(client.title, getKnownError('CLIENT_NOT_RUNNING').title)
  result.findings.forEach(assertFindingShape)
})

test('recognizes permission failures and elevation cancel', () => {
  const wegame = diagnoseStartupLog('[2026-12-21T15:26:38.240Z] 启动 WeGame 失败: spawn C:/WeGameApps/launcher.exe EACCES')
  const launch = findByCode(wegame, 'WEGAME_LAUNCH_FAILED')
  assert.ok(launch)
  assert.equal(launch.severity, 'error')
  assert.equal(launch.title, getKnownError('WEGAME_LAUNCH_FAILED').title)

  const retry = diagnoseStartupLog('[2026-12-21T15:33:30.537Z] 直接启动 WeGame 权限不足（EACCES），尝试通过系统管理员权限启动')
  const retryFinding = findByCode(retry, 'WEGAME_LAUNCH_FAILED')
  assert.ok(retryFinding)
  assert.equal(retryFinding.severity, 'warning')

  const canceled = diagnoseStartupLog('[2026-12-22T10:00:00.000Z] 已取消管理员权限请求')
  assert.ok(findByCode(canceled, 'ELEVATE_CANCELED'))

  const failed = diagnoseStartupLog('[2026-12-22T10:00:01.000Z] 以管理员身份重启失败 Error: UAC')
  assert.ok(findByCode(failed, 'ELEVATE_FAILED'))

  const generic = diagnoseStartupLog('[2026-12-22T10:00:02.000Z] Error: EACCES: permission denied, open userdata')
  const denied = findByCode(generic, 'PERMISSION_DENIED')
  assert.ok(denied)
  assert.equal(denied.title, getKnownError('PERMISSION_DENIED').title)
})

test('recognizes unwritable userdata and main UI load failure', () => {
  const userdata = diagnoseStartupLog([
    '[2026-12-22T10:10:00.000Z] 首选数据目录不可用，已回退到 C:/Temp/LeagueBuddy',
    'Error: EACCES: permission denied, mkdir C:/Program Files/LeagueBuddy/userdata',
  ].join('\n'))
  const data = findByCode(userdata, 'USERDATA_UNWRITABLE')
  assert.ok(data)
  assert.equal(data.title, getKnownError('USERDATA_UNWRITABLE').title)

  const load = diagnoseStartupLog('[2026-12-22T10:11:00.000Z] 主界面加载失败 Error: ERR_FILE_NOT_FOUND')
  const loadFinding = findByCode(load, 'STARTUP_LOAD_FAILED')
  assert.ok(loadFinding)
  assert.equal(loadFinding.severity, 'error')
  assert.equal(loadFinding.title, getKnownError('STARTUP_LOAD_FAILED').title)
})

test('recognizes startup watchdog and launcher window timeout', () => {
  const watchdog = diagnoseStartupLog([
    '[2026-12-22T10:20:00.000Z] 启动看门狗触发：主界面长时间未就绪',
    '[2026-12-22T10:20:00.001Z] 启动超时 Error: 等待主界面就绪超过 15 秒',
  ].join('\n'))
  const found = findByCode(watchdog, 'STARTUP_WATCHDOG')
  assert.ok(found)
  assert.equal(found.severity, 'error')
  assert.equal(found.title, getKnownError('STARTUP_WATCHDOG').title)

  const launcher = diagnoseStartupLog('[2026-12-23T21:02:49] [launcher] 等待 30 秒未检测到主程序窗口，主程序 PID=1234 仍在运行')
  const launcherFinding = findByCode(launcher, 'STARTUP_WATCHDOG')
  assert.ok(launcherFinding)
  assert.equal(launcherFinding.at, '2026-12-23T21:02:49')
})

test('recognizes renderer crash, killed and unresponsive states', () => {
  const crashed = diagnoseStartupLog([
    '[2026-12-23T10:59:31.311Z] 渲染进程异常退出 Error: crashed',
    '[2026-12-23T10:59:31.312Z] 主界面异常退出 Error: 渲染进程异常退出：crashed',
  ].join('\n'))
  const crashFinding = findByCode(crashed, 'RENDERER_GONE')
  assert.ok(crashFinding)
  assert.equal(crashFinding.severity, 'error')
  assert.equal(crashFinding.title, getKnownError('RENDERER_GONE').title)

  const killed = diagnoseStartupLog('[2026-12-22T16:04:05.528Z] 渲染进程异常退出 Error: killed')
  const killedFinding = findByCode(killed, 'RENDERER_GONE')
  assert.ok(killedFinding)
  assert.equal(killedFinding.severity, 'warning')

  const unresponsive = diagnoseStartupLog('[2026-12-22T16:05:00.000Z] 主界面无响应')
  const unresponsiveFinding = findByCode(unresponsive, 'RENDERER_GONE')
  assert.ok(unresponsiveFinding)
  assert.equal(unresponsiveFinding.severity, 'warning')
})

test('recognizes GPU crashes and software rendering status, while low-spec suppresses status noise', () => {
  const gpuCrash = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] [early] 子进程异常退出: type=GPU reason=crashed exitCode=1')
  const crashFinding = findByCode(gpuCrash, 'GPU_ACCEL_UNAVAILABLE')
  assert.ok(crashFinding)
  assert.equal(crashFinding.severity, 'error')
  assert.equal(crashFinding.title, getKnownError('GPU_ACCEL_UNAVAILABLE').title)

  const gpuStatus = diagnoseStartupLog('[2026-12-24T00:00:01.000Z] GPU 功能状态: {"2d_canvas":"disabled_software","gpu_compositing":"disabled_software"}')
  const statusFinding = findByCode(gpuStatus, 'GPU_ACCEL_UNAVAILABLE')
  assert.ok(statusFinding)
  assert.equal(statusFinding.severity, 'info')

  const lowSpec = diagnoseStartupLog([
    '[2026-12-24T00:00:00.000Z] [early] 低配兼容模式已启用：关闭硬件加速',
    '[2026-12-24T00:00:01.000Z] GPU 功能状态: {"2d_canvas":"disabled_software","gpu_compositing":"disabled_software"}',
  ].join('\n'))
  assert.deepEqual(codesOf(lowSpec), ['LOW_SPEC_MODE'])
  assert.equal(lowSpec.findings[0].severity, 'info')
  assert.equal(lowSpec.findings[0].title, '低配兼容模式已开启')
})

test('recognizes single instance, residual process and launcher exit code 0', () => {
  const single = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] [early] 单实例锁获取失败：已有 LeagueBuddy 实例或残留进程，本次启动退出')
  const singleFinding = findByCode(single, 'SINGLE_INSTANCE_EXISTS')
  assert.ok(singleFinding)
  assert.equal(singleFinding.title, getKnownError('SINGLE_INSTANCE_EXISTS').title)

  const launcherZero = diagnoseStartupLog('[2026-12-23T21:02:49] [launcher] 主程序已退出，退出码 0x00000000（耗时约 200ms）')
  assert.ok(findByCode(launcherZero, 'SINGLE_INSTANCE_EXISTS'))
})

test('recognizes update check, download, checksum and disk failures', () => {
  const checksum = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] 更新下载失败 UPDATE_CHECKSUM_MISMATCH: 更新包 SHA256 校验失败（期望 a，实际 b）')
  assert.ok(findByCode(checksum, 'UPDATE_CHECKSUM_MISMATCH'))

  const disk = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] 更新下载失败 UPDATE_DISK_FULL: 磁盘剩余空间不足（需要约 200 MB，可用 10 MB）')
  assert.ok(findByCode(disk, 'UPDATE_DISK_FULL'))

  const check = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] 检查更新失败 Error: HTTP 503')
  assert.ok(findByCode(check, 'UPDATE_CHECK_FAILED'))

  const download = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] 更新下载失败 UPDATE_HTTP_403: 服务器拒绝下载（403）')
  assert.ok(findByCode(download, 'UPDATE_DOWNLOAD_FAILED'))

  const retry = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] 下载重试 1/3: 网络错误：connect ETIMEDOUT')
  const retryFinding = findByCode(retry, 'UPDATE_DOWNLOAD_FAILED')
  assert.ok(retryFinding)
  assert.equal(retryFinding.severity, 'warning')
  assert.equal(findByCode(retry, 'LCU_CONNECT_FAILED'), undefined)
})

test('recognizes shutdown wait timeout', () => {
  const result = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] [early] 退出等待服务停止超过 8 秒，强制结束进程，避免残留后台进程挡住下次启动')
  const finding = findByCode(result, 'SHUTDOWN_TIMEOUT')
  assert.ok(finding)
  assert.equal(finding.severity, 'warning')
  assert.equal(finding.title, getKnownError('SHUTDOWN_TIMEOUT').title)
})

test('merges repeated occurrences into one finding with count evidence', () => {
  const text = [
    '[2026-12-22T15:46:17.637Z] 连接客户端失败: connect ECONNREFUSED 127.0.0.1:5407',
    '[2026-12-22T15:46:18.653Z] 连接客户端失败: connect ECONNREFUSED 127.0.0.1:5407',
    '[2026-12-22T15:46:20.660Z] 连接客户端失败: connect ECONNREFUSED 127.0.0.1:5407',
  ].join('\n')
  const result = diagnoseStartupLog(text)
  const matches = result.findings.filter((item) => item.code === 'LCU_CONNECT_FAILED')
  assert.equal(matches.length, 1)
  assert.match(matches[0].evidence, /共 3 次/)
  assert.match(matches[0].evidence, /ECONNREFUSED/)
  assert.equal(matches[0].at, '2026-12-22T15:46:20.660Z')
  assert.equal(matches[0].title, getKnownError('LCU_CONNECT_FAILED').title)
})

test('unknown errors fall back to copy-log guidance', () => {
  const result = diagnoseStartupLog('[2026-12-24T00:00:00.000Z] Error: something totally unexpected happened')
  const unknown = findByCode(result, 'UNKNOWN')
  assert.ok(unknown)
  assert.equal(unknown.severity, 'error')
  assert.match(unknown.solutions.join(' '), /复制/)
  assert.match(unknown.solutions.join(' '), /开发者/)
  assert.match(result.summary, /未识别/)
  assertFindingShape(unknown)

  const headerOnly = diagnoseStartupLog('=== LeagueBuddy startup ===\nversion: 1.1.62\nelectron: 33.4.11')
  const headerFinding = findByCode(headerOnly, 'UNKNOWN')
  assert.ok(headerFinding)
  assert.equal(headerFinding.severity, 'warning')
})

test('garbage, control characters and very long input do not throw', () => {
  const garbage = diagnoseStartupLog('\u0000\u0001@@@###%%%\uFFFD乱码乱码')
  assert.ok(Array.isArray(garbage.findings))
  assert.equal(typeof garbage.summary, 'string')
  assert.ok(garbage.findings.length >= 1)
  garbage.findings.forEach(assertFindingShape)

  const longLine = 'x'.repeat(1024 * 1024)
  const longResult = diagnoseStartupLog(longLine)
  assert.ok(Array.isArray(longResult.findings))
  assert.equal(typeof longResult.summary, 'string')

  const manyLines = Array.from({ length: 12000 }, (_, i) => `[2026-12-24T00:00:00.000Z] 连接客户端失败: connect ECONNREFUSED 127.0.0.1:${i}`).join('\n')
  const manyResult = diagnoseStartupLog(manyLines)
  const connect = findByCode(manyResult, 'LCU_CONNECT_FAILED')
  assert.ok(connect)
  assert.equal(typeof manyResult.summary, 'string')
})

test('evidence is redacted before being returned', () => {
  const result = diagnoseStartupLog([
    '[2026-12-24T00:00:00.000Z] 连接客户端失败: --remoting-auth-token=SuperSecret123 --app-port=12345',
    '[2026-12-24T00:00:01.000Z] Authorization: Basic cmlvdDpTZWNyZXQ=',
  ].join('\n'))
  const connect = findByCode(result, 'LCU_CONNECT_FAILED')
  assert.ok(connect)
  assert.doesNotMatch(connect.evidence, /SuperSecret123/)
  assert.match(connect.evidence, /<redacted>/)
  for (const finding of result.findings) assert.doesNotMatch(finding.evidence, /SuperSecret123|cmlvdDpTZWNyZXQ=/)
})

test('every finding has the documented shape and error findings sort before warnings and info', () => {
  const result = diagnoseStartupLog([
    '[2026-12-24T00:00:00.000Z] [early] 低配兼容模式已启用：关闭硬件加速',
    '[2026-12-24T00:00:01.000Z] 未找到 WeGame',
    '[2026-12-24T00:00:02.000Z] 渲染进程异常退出 Error: crashed',
  ].join('\n'))
  assert.ok(result.findings.length >= 3)
  result.findings.forEach(assertFindingShape)
  const ranks = { info: 0, warning: 1, error: 2 }
  for (let i = 1; i < result.findings.length; i += 1) {
    assert.ok(ranks[result.findings[i - 1].severity] >= ranks[result.findings[i].severity])
  }
  assert.equal(result.findings[0].code, 'RENDERER_GONE')
})
