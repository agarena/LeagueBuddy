'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const {
  parsePathFromIconValue,
  validateWeGamePath,
  commonCandidates,
  createWeGameService,
} = require('../core/game/wegame')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-wegame-test-'))
}

function makeFile(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'stub', 'utf8')
  return file
}

test('parsePathFromIconValue handles quoted icon commands and plain paths', () => {
  assert.equal(parsePathFromIconValue('"D:\\Program Files\\Tencent\\WeGame\\wegame.exe",0'), 'D:\\Program Files\\Tencent\\WeGame\\wegame.exe')
  assert.equal(parsePathFromIconValue('E:\\WeGame\\wegame.exe,0'), 'E:\\WeGame\\wegame.exe')
  assert.equal(parsePathFromIconValue('"C:\\测试 目录\\wegame.exe"'), 'C:\\测试 目录\\wegame.exe')
  assert.equal(parsePathFromIconValue(''), '')
})

test('validateWeGamePath accepts WeGame executables in Chinese and spaced paths only', () => {
  const dir = tempDir()
  try {
    const wg = makeFile(path.join(dir, '测试 目录 & 工具', 'wegame.exe'))
    const launcher = makeFile(path.join(dir, '英雄 联盟', 'WeGameLauncher', 'launcher.exe'))
    const other = makeFile(path.join(dir, '测试 目录 & 工具', 'notwegame.exe'))
    assert.equal(validateWeGamePath(wg).ok, true)
    assert.equal(validateWeGamePath(wg).kind, 'wegame')
    assert.equal(validateWeGamePath(launcher).ok, true)
    assert.equal(validateWeGamePath(launcher).kind, 'launcher')
    assert.equal(validateWeGamePath(other).ok, false)
    assert.equal(validateWeGamePath(path.join(dir, 'missing.exe')).ok, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('commonCandidates includes WeGameApps path on each drive and env dirs', () => {
  const list = commonCandidates({ env: { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, drives: ['D:'] })
  assert.ok(list.some((p) => /WeGameApps[\\/]英雄联盟[\\/]WeGameLauncher[\\/]launcher\.exe$/i.test(p)))
  assert.ok(list.some((p) => /Program Files[\\/]Tencent[\\/]WeGame[\\/]wegame\.exe$/i.test(p)))
  assert.ok(list.some((p) => /AppData[\\/]Local[\\/]Programs[\\/]WeGame[\\/]wegame\.exe$/i.test(p)))
})

test('discoverWeGame prefers custom path, then registry/process/common candidates', async () => {
  const dir = tempDir()
  try {
    const customWg = makeFile(path.join(dir, '自定义 WeGame', 'wegame.exe'))
    const regWg = makeFile(path.join(dir, 'reg', 'wegame.exe'))
    const lolLauncher = makeFile(path.join(dir, '英雄联盟', 'WeGameLauncher', 'launcher.exe'))
    const commonWg = makeFile(path.join(dir, 'common', 'wegame.exe'))

    const service1 = createWeGameService({
      queryHints: async () => ({ lol: path.join(dir, '英雄联盟'), wegameIcon: `"${regWg}",0` }),
      commonPaths: () => [commonWg],
      getCustomPath: () => customWg,
    })
    const info1 = await service1.discover({ force: true })
    assert.equal(info1.ok, true)
    assert.equal(info1.executablePath, customWg)
    assert.equal(info1.source, 'custom')
    assert.equal(info1.weGameLauncherPath, lolLauncher)

    const service2 = createWeGameService({
      queryHints: async () => ({ wegameProc: commonWg }),
      commonPaths: () => [],
      getCustomPath: () => '',
    })
    const info2 = await service2.discover({ force: true })
    assert.equal(info2.ok, true)
    assert.equal(info2.executablePath, commonWg)
    assert.equal(info2.source, 'process-wegame')

    const service3 = createWeGameService({
      queryHints: async () => ({}),
      commonPaths: () => [],
      getCustomPath: () => '',
    })
    const info3 = await service3.discover({ force: true })
    assert.equal(info3.ok, false)
    assert.equal(info3.errorCode, 'WEGAME_NOT_FOUND')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('launchWeGame spawns detached without shell and reports errors', async () => {
  const dir = tempDir()
  try {
    const wg = makeFile(path.join(dir, '带 空格 的目录', 'wegame.exe'))
    const calls = []
    const spawn = (exe, args, options) => {
      calls.push({ exe, args, options })
      const child = new EventEmitter()
      child.unref = () => {}
      setImmediate(() => child.emit('spawn'))
      return child
    }
    const service = createWeGameService({
      queryHints: async () => ({}),
      commonPaths: () => [wg],
      spawn,
    })
    const result = await service.launch()
    assert.equal(result.ok, true)
    assert.equal(result.executablePath, wg)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].exe, wg)
    assert.deepEqual(calls[0].args, [])
    assert.equal(calls[0].options.shell, false)
    assert.equal(calls[0].options.detached, true)

    await assert.rejects(
      () => service.launch(path.join(dir, 'not-a-wegame.exe')),
      (error) => error.code === 'WEGAME_NOT_FOUND'
    )

    const failingSpawn = () => {
      const child = new EventEmitter()
      child.unref = () => {}
      setImmediate(() => child.emit('error', new Error('spawn EACCES')))
      return child
    }
    const failing = createWeGameService({
      queryHints: async () => ({}),
      commonPaths: () => [wg],
      spawn: failingSpawn,
    })
    await assert.rejects(() => failing.launch(), (error) => error.code === 'WEGAME_LAUNCH_FAILED')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('launchWeGame falls back to elevated PowerShell launch when direct spawn is denied', async () => {
  const dir = tempDir()
  try {
    const launcher = makeFile(path.join(dir, 'WeGame 目录', 'WeGameLauncher', 'launcher.exe'))
    const logs = []
    let psScript = ''
    const spawn = () => {
      const child = new EventEmitter()
      child.unref = () => {}
      setImmediate(() => child.emit('error', Object.assign(new Error('spawn EACCES'), { code: 'EACCES' })))
      return child
    }
    const service = createWeGameService({
      queryHints: async () => ({}),
      commonPaths: () => [launcher],
      spawn,
      log: (m) => logs.push(m),
      runPowerShell: async (script) => {
        psScript = script
        return { ok: true, stdout: '1234', stderr: '' }
      },
    })
    const result = await service.launch()
    assert.equal(result.ok, true)
    assert.equal(result.elevated, true)
    assert.ok(psScript.includes('Start-Process'))
    assert.ok(psScript.includes("-Verb RunAs"))
    assert.ok(psScript.includes(launcher.replace(/'/g, "''")))
    assert.ok(logs.some((line) => line.includes('权限不足')))

    const failing = createWeGameService({
      queryHints: async () => ({}),
      commonPaths: () => [launcher],
      spawn,
      runPowerShell: async () => ({ ok: false, stdout: '', stderr: '操作已被用户取消' }),
    })
    await assert.rejects(() => failing.launch(), (error) => error.code === 'WEGAME_LAUNCH_FAILED' && /取消/.test(error.message))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
