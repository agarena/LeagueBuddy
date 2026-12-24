'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createGate, actionSummary, PARAM_SUMMARY_LIMIT } = require('../core/ai/gate')
const { createAiService, registerAiIpc } = require('../electron/ai-service')

const ROOT = path.resolve(__dirname, '..')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'leaguebuddy-ai-gate-'))
}

function withGate(fn, options = {}) {
  const dir = tempDir()
  const nowValue = options.nowValue || 1766500000000
  const gate = createGate({ dir, now: () => nowValue })
  try {
    return fn(gate, dir, nowValue)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('总开关默认关闭：read 始终允许，write/privileged 被拦', () => {
  withGate((gate, dir) => {
    const state = gate.getState()
    assert.equal(state.writeEnabled, false)
    assert.equal(state.stopped, false)
    assert.equal(state.stoppedAt, null)
    assert.equal(state.stopReason, '')
    assert.equal(state.lastError, null)
    assert.equal(gate.isWriteAllowed('read'), true)
    assert.equal(gate.isWriteAllowed('write'), false)
    assert.equal(gate.isWriteAllowed('privileged'), false)
    assert.equal(gate.isWriteAllowed('unknown'), false)
    assert.equal(fs.existsSync(path.join(dir, 'ai', 'gate.json')), false)
  })
})

test('开启总开关后 write/privileged 允许并落盘到 userdata/ai/gate.json', () => {
  withGate((gate, dir) => {
    const next = gate.setWriteEnabled(true)
    assert.equal(next.writeEnabled, true)
    assert.equal(gate.isWriteAllowed('write'), true)
    assert.equal(gate.isWriteAllowed('privileged'), true)
    assert.equal(gate.isWriteAllowed('read'), true)
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'ai', 'gate.json'), 'utf8'))
    assert.deepEqual(saved, { writeEnabled: true, stopped: false, stoppedAt: null, stopReason: '' })
    const reloaded = createGate({ dir })
    assert.equal(reloaded.getState().writeEnabled, true)
    assert.equal(reloaded.isWriteAllowed('write'), true)
    const off = gate.setWriteEnabled(false)
    assert.equal(off.writeEnabled, false)
    assert.equal(gate.isWriteAllowed('write'), false)
  })
})

test('一键停止拦住所有写能力，恢复后保留 writeEnabled 原值', () => {
  withGate((gate, dir, nowValue) => {
    gate.setWriteEnabled(true)
    const stopped = gate.stopAll({ reason: '顶栏一键停止' })
    assert.equal(stopped.stopped, true)
    assert.equal(stopped.stoppedAt, nowValue)
    assert.equal(stopped.stopReason, '顶栏一键停止')
    assert.equal(gate.isWriteAllowed('write'), false)
    assert.equal(gate.isWriteAllowed('privileged'), false)
    assert.equal(gate.isWriteAllowed('read'), true)
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'ai', 'gate.json'), 'utf8'))
    assert.equal(persisted.stopped, true)
    assert.equal(persisted.writeEnabled, true)

    const resumed = gate.resume()
    assert.equal(resumed.stopped, false)
    assert.equal(resumed.stoppedAt, null)
    assert.equal(resumed.stopReason, '')
    assert.equal(resumed.writeEnabled, true)
    assert.equal(gate.isWriteAllowed('write'), true)

    gate.setWriteEnabled(false)
    gate.stopAll({ reason: '再停一次' })
    const resumedOff = gate.resume()
    assert.equal(resumedOff.writeEnabled, false)
    assert.equal(gate.isWriteAllowed('write'), false)
  })
})

test('停止时关闭/开启总开关不会绕过停止状态', () => {
  withGate((gate) => {
    gate.stopAll({ reason: 'stop' })
    gate.setWriteEnabled(true)
    assert.equal(gate.isWriteAllowed('write'), false)
    assert.equal(gate.isWriteAllowed('privileged'), false)
    assert.equal(gate.isWriteAllowed('read'), true)
  })
})

test('执行日志一行一条 JSON：时间、能力名、参数摘要、结果、触发规则', () => {
  withGate((gate, dir, nowValue) => {
    const entry = gate.logAction({
      capability: 'lobby.startMatchmaking',
      params: { queueId: 420, note: '小A进房' },
      ok: true,
      ruleId: 'auto-start-1',
      at: nowValue,
    })
    assert.equal(entry.capability, 'lobby.startMatchmaking')
    assert.equal(entry.ruleId, 'auto-start-1')
    assert.equal(entry.ok, true)
    assert.equal(entry.error, '')
    assert.equal(entry.at, new Date(nowValue).toISOString())

    gate.logAction({ capability: 'ready.accept', params: {}, ok: false, error: '客户端未响应', at: nowValue + 1000 })
    const logPath = path.join(dir, 'ai-actions.log')
    const raw = fs.readFileSync(logPath, 'utf8')
    const lines = raw.trim().split('\n')
    assert.equal(lines.length, 2)
    const first = JSON.parse(lines[0])
    assert.deepEqual(Object.keys(first).sort(), ['at', 'capability', 'error', 'ok', 'params', 'ruleId'])
    assert.equal(first.params, '{"queueId":420,"note":"小A进房"}')
    const second = JSON.parse(lines[1])
    assert.equal(second.ok, false)
    assert.equal(second.error, '客户端未响应')
    assert.equal(second.ruleId, '')
    assert.equal(second.at, new Date(nowValue + 1000).toISOString())
  })
})

test('参数摘要脱敏密码/token 并截断过长内容', () => {
  const masked = actionSummary({
    password: 'hunter2-secret',
    token: 'tok-123456',
    nested: { apiKey: 'key-abcdef', nickname: '小A' },
    text: 'token=inline-secret&ok=1',
  })
  assert.equal(masked.includes('hunter2-secret'), false)
  assert.equal(masked.includes('tok-123456'), false)
  assert.equal(masked.includes('key-abcdef'), false)
  assert.equal(masked.includes('inline-secret'), false)
  assert.ok(masked.includes('<redacted>'))
  assert.ok(masked.includes('小A'))

  const plain = actionSummary('password=abc123&user=me')
  assert.equal(plain.includes('abc123'), false)
  assert.ok(plain.includes('<redacted>'))

  const long = actionSummary({ blob: 'x'.repeat(2000) })
  assert.ok(long.length <= PARAM_SUMMARY_LIMIT + 1, `摘要应截断，实际长度 ${long.length}`)
  assert.ok(long.endsWith('…'))
  assert.equal(actionSummary(null), '')

  const circular = {}
  circular.self = circular
  assert.match(actionSummary(circular), /circular/)
})

test('recentActions 返回最近记录（新的在前），clearActions 清空', () => {
  withGate((gate) => {
    for (let i = 1; i <= 5; i += 1) {
      gate.logAction({ capability: `lobby.step${i}`, params: { i }, ok: true, ruleId: `rule-${i}` })
    }
    const recent = gate.recentActions(3)
    assert.equal(recent.length, 3)
    assert.deepEqual(recent.map((item) => item.capability), ['lobby.step5', 'lobby.step4', 'lobby.step3'])
    assert.equal(gate.recentActions().length, 5)
    assert.equal(gate.recentActions(0).length, 0)
    assert.equal(gate.clearActions(), true)
    assert.equal(gate.recentActions().length, 0)
    assert.equal(gate.logAction({ capability: 'ready.accept', ok: true }).capability, 'ready.accept')
    assert.equal(gate.recentActions().length, 1)
  })
})

test('gate.json 损坏时回退默认值并记录 lastError，不抛到主流程', () => {
  withGate((gate, dir) => {
    fs.mkdirSync(path.join(dir, 'ai'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'ai', 'gate.json'), '{ broken json', 'utf8')
    const state = gate.getState()
    assert.equal(state.writeEnabled, false)
    assert.equal(state.stopped, false)
    assert.ok(state.lastError && state.lastError.includes('gate.json'))
    assert.equal(gate.isWriteAllowed('write'), false)
    assert.equal(gate.isWriteAllowed('read'), true)
    const fixed = gate.setWriteEnabled(true)
    assert.equal(fixed.writeEnabled, true)
    assert.equal(fixed.lastError, null)
  })
})

test('ai-actions.log 含损坏行时跳过坏行，仍返回正常记录', () => {
  withGate((gate, dir) => {
    gate.logAction({ capability: 'lobby.leave', ok: true })
    fs.appendFileSync(path.join(dir, 'ai-actions.log'), 'not-json\n{"capability":"ready.accept","ok":true}\n', 'utf8')
    const recent = gate.recentActions(10)
    assert.equal(recent.length, 2)
    assert.deepEqual(recent.map((item) => item.capability), ['ready.accept', 'lobby.leave'])
  })
})

test('ai-service 返回 { ok, data } 结构并封装 gate 方法', () => {
  withGate((gate, dir) => {
    const service = createAiService({ gate, userDataDir: dir, version: '1.1.60', now: () => 1766500000000 })
    const initial = service.getState()
    assert.equal(initial.ok, true)
    assert.equal(initial.data.writeEnabled, false)
    assert.equal(initial.data.stopped, false)
    assert.deepEqual(initial.data.recentActions, [])
    assert.equal(initial.data.version, '1.1.60')
    assert.equal(initial.data.userDataDir, dir)

    const enabled = service.setWriteEnabled(true)
    assert.equal(enabled.ok, true)
    assert.equal(enabled.data.writeEnabled, true)

    const stopped = service.stopAll('手动停止')
    assert.equal(stopped.ok, true)
    assert.equal(stopped.data.stopped, true)
    assert.equal(stopped.data.stopReason, '手动停止')
    assert.equal(service.isWriteAllowed('write').data, false)
    assert.equal(service.isWriteAllowed('read').data, true)

    const logged = service.logAction({ capability: 'lobby.startMatchmaking', params: { queueId: 420 }, ok: true, ruleId: 'r1' })
    assert.equal(logged.ok, true)
    assert.equal(logged.data.ruleId, 'r1')
    assert.equal(service.recentActions(5).data.length, 1)
    assert.equal(service.getState().data.recentActions.length, 1)

    const resumed = service.resume()
    assert.equal(resumed.ok, true)
    assert.equal(resumed.data.stopped, false)
    assert.equal(service.isWriteAllowed('write').data, true)

    const cleared = service.clearActions()
    assert.equal(cleared.ok, true)
    assert.equal(cleared.data.recentActions.length, 0)
  })
})

test('ai-service 在 gate 抛错时返回 { ok: false, error }', () => {
  const broken = {
    getState() { throw new Error('磁盘炸了') },
    setWriteEnabled() { throw new Error('写不进去') },
    recentActions() { throw new Error('读不出来') },
  }
  const service = createAiService({ gate: broken })
  const state = service.getState()
  assert.equal(state.ok, false)
  assert.equal(state.error, '磁盘炸了')
  const set = service.setWriteEnabled(true)
  assert.equal(set.ok, false)
  assert.equal(set.error, '写不进去')
  const recent = service.recentActions()
  assert.equal(recent.ok, false)
  assert.equal(recent.error, '读不出来')
})

test('registerAiIpc 注册 ai:* 通道并透传结果', async () => {
  const dir = tempDir()
  try {
    const gate = createGate({ dir })
    const handlers = {}
    const ipcMain = { handle: (channel, fn) => { handlers[channel] = fn } }
    const broadcasts = []
    const service = createAiService({ gate, userDataDir: dir })
    registerAiIpc(ipcMain, service, (state) => broadcasts.push(state))
    for (const channel of ['ai:getState', 'ai:setWriteEnabled', 'ai:stopAll', 'ai:resume', 'ai:recentActions', 'ai:clearActions']) {
      assert.equal(typeof handlers[channel], 'function', `缺少通道 ${channel}`)
    }
    const initial = await handlers['ai:getState']({})
    assert.equal(initial.ok, true)
    assert.equal(initial.data.writeEnabled, false)
    const stopped = await handlers['ai:stopAll']({}, '顶栏一键停止')
    assert.equal(stopped.ok, true)
    assert.equal(stopped.data.stopped, true)
    assert.ok(broadcasts.length >= 1)
    assert.equal(broadcasts[broadcasts.length - 1].stopped, true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('mock.js 新增 AI 护栏 mock 方法且默认关闭', () => {
  const mock = fs.readFileSync(path.join(ROOT, 'src/mock.js'), 'utf8')
  for (const name of ['aiGateGet', 'aiGateSetWrite', 'aiStopAll', 'aiResume']) {
    assert.ok(mock.includes(`${name}:`), `mock.js 缺少 ${name}`)
  }
  assert.match(mock, /let mockAiGate = \{ writeEnabled: false, stopped: false/)
})

test('AiGateControl 组件：按钮文案齐全、调用护栏接口、样式不写字体声明', () => {
  const component = fs.readFileSync(path.join(ROOT, 'src/components/AiGateControl.jsx'), 'utf8')
  for (const text of ['AI ', '已开启', '已关闭', '关闭并立即停止所有自动操作']) {
    assert.ok(component.includes(text), `AiGateControl 缺少文案：${text}`)
  }
  for (const call of ['aiGateGet', 'aiGateSetWrite', 'aiResume']) {
    assert.ok(component.includes(call), `AiGateControl 缺少接口调用：${call}`)
  }
  assert.equal(component.includes('aiStopAll'), false, '顶栏只保留一个总开关，关闭即停止，不再单独放一键停止按钮')
  assert.match(component, /typeof client\.aiGateGet === 'function'/, '缺少接口缺失兜底')
  assert.match(component, /catch\s*\(/, '缺少调用失败兜底')

  const css = fs.readFileSync(path.join(ROOT, 'src/styles/deck/ai-control.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.equal(/font-family\s*:/.test(css), false, 'ai-control.css 不得声明 font-family')
  assert.equal(/font-size\s*:/.test(css), false, 'ai-control.css 不得声明 font-size')
  assert.equal(/font-weight\s*:/.test(css), false, 'ai-control.css 不得声明 font-weight')
  assert.equal(/(^|[\s;{])font\s*:/.test(css), false, 'ai-control.css 不得使用 font 简写')
  assert.equal(/font-size:\s*\d*\.\d+px/.test(css), false)
  assert.ok(css.includes('--cd-'), 'ai-control.css 应沿用 --cd-* 令牌')
})
