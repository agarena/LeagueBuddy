'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const {
  createZipBuffer,
  crc32,
  defaultBundleFileName,
  collectDiagnosticBundle,
} = require('../core/diagnostics-bundle')
const { exportDiagnosticBundle } = require('../electron/diagnostics')

function findEocd(buf) {
  for (let i = buf.length - 22; i >= 0; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i
  }
  throw new Error('EOCD not found')
}

function readZipEntries(buf) {
  const eocd = findEocd(buf)
  const count = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  const out = []
  let p = cdOffset
  for (let i = 0; i < count; i += 1) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50)
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const crc = buf.readUInt32LE(p + 16)
    const csize = buf.readUInt32LE(p + 20)
    const usize = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8')
    assert.equal(buf.readUInt32LE(localOffset), 0x04034b50)
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = buf.slice(dataStart, dataStart + csize)
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw
    assert.equal(data.length, usize)
    assert.equal(crc32(data), crc)
    out.push({ name, data: data.toString('utf8'), flags, method })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

async function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaguebuddy-diag-'))
  try {
    return await fn(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('defaultBundleFileName uses local YYYYMMDD-HHMM stamp', () => {
  const name = defaultBundleFileName(new Date(2026, 11, 24, 15, 30))
  assert.equal(name, 'LeagueBuddy-诊断包-20261224-1530.zip')
})

test('createZipBuffer writes a readable UTF-8 zip with valid CRC and deflate', () => {
  const longText = '中文诊断内容 '.repeat(400)
  const files = [
    { name: '环境信息.txt', data: longText },
    { name: '状态摘要.json', data: '{"ok":true}' },
    { name: 'empty.txt', data: '' },
  ]
  const buf = createZipBuffer(files, { date: new Date(2026, 11, 24, 15, 30) })
  assert.ok(buf.length > 22)
  const entries = readZipEntries(buf)
  assert.deepEqual(entries.map((entry) => entry.name), ['环境信息.txt', '状态摘要.json', 'empty.txt'])
  assert.equal(entries[0].data, longText)
  assert.equal(entries[1].data, '{"ok":true}')
  assert.equal(entries[2].data, '')
  assert.ok(entries.every((entry) => (entry.flags & 0x0800) !== 0), 'UTF-8 flag is set')
  assert.equal(entries[0].method, 8, 'large text is deflated')
  assert.throws(() => createZipBuffer([{ name: 'a.txt', data: '1' }, { name: 'a.txt', data: '2' }]), /duplicate/)
  assert.throws(() => createZipBuffer([{ name: '../evil.txt', data: '1' }]), /invalid/)
})

test('collectDiagnosticBundle includes all entries and redacts secrets', async () => {
  await withTempDir((root) => {
    const userDataDir = path.join(root, 'userdata')
    const clientDir = path.join(root, 'clientlogs')
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.mkdirSync(clientDir, { recursive: true })
    fs.writeFileSync(path.join(userDataDir, 'startup.log'), [
      '[2026-12-24T07:00:00.000Z] [launcher] 启动器开始运行；baseDir=D:\\Apps\\LeagueBuddy',
      '[2026-12-24T07:00:01.000Z] 已启动主程序 --remoting-auth-token=SecretStartupToken123',
      'Authorization: Basic dXNlcjpwYXNz',
      'password=hunter2',
      'Cookie: session=abc123',
      '',
    ].join('\n'), 'utf8')
    const clientLines = []
    for (let i = 0; i < 250; i += 1) clientLines.push(`line-${i}`)
    clientLines[240] = 'line-240 --riotclient-auth-token=RiotSecret999'
    clientLines[249] = 'line-249 riot:TopSecret@127.0.0.1:12345'
    fs.writeFileSync(path.join(clientDir, 'LeagueClientUx.log'), clientLines.join('\n'), 'utf8')
    fs.writeFileSync(path.join(clientDir, 'LeagueClientUxHelper-gpu-process.log'), 'helper-newer-log\n', 'utf8')
    const helperPath = path.join(clientDir, 'LeagueClientUxHelper-gpu-process.log')
    const future = new Date(Date.now() + 60000)
    fs.utimesSync(helperPath, future, future)

    const bundle = collectDiagnosticBundle({
      env: {
        version: '1.1.59',
        electron: '33.3.1',
        platform: 'win32 x64',
        elevated: true,
        userData: userDataDir,
      },
      display: { size: { width: 2560, height: 1440 }, scaleFactor: 1.25 },
      version: '1.1.59',
      userDataDir,
      clientLogRoots: [clientDir],
      connection: {
        connected: false,
        state: 'waiting_client',
        code: 'CLIENT_NOT_RUNNING',
        reason: '未检测到客户端 token=abc',
        clientRunning: false,
        elevated: false,
        port: 12345,
        summoner: { gameName: 'SecretPlayer', puuid: 'secret-puuid' },
        clients: [{ summoner: { gameName: 'SecretPlayer' } }],
      },
      settings: {
        theme: 'dark',
        defaultLoadCount: 50,
        compat: { lowSpecMode: true },
        automation: {
          autoAccept: true,
          autoStartMatchmaking: false,
          autoAcceptDelaySec: 3,
          autoStartDelaySec: 0,
        },
        banQuery: { provider: '4png', token: 'SuperSecretBanToken' },
        game: { weGamePath: 'C:\\WeGame\\wegame.exe' },
      },
      now: new Date(2026, 11, 24, 15, 30),
    })

    assert.equal(bundle.fileName, 'LeagueBuddy-诊断包-20261224-1530.zip')
    const map = new Map(bundle.entries.map((entry) => [entry.name, entry.data]))
    assert.deepEqual([...map.keys()], [
      '环境信息.txt',
      'startup.log',
      '启动器日志.txt',
      '启动诊断.txt',
      '错误归类.txt',
      '客户端日志尾部.txt',
      '状态摘要.json',
    ])

    const envText = map.get('环境信息.txt')
    assert.match(envText, /version: 1\.1\.59/)
    assert.match(envText, /elevated: true/)
    assert.match(envText, /主显示器: 2560x1440 缩放 1\.25x/)

    const startup = map.get('startup.log')
    assert.match(startup, /已启动主程序/)
    assert.match(startup, /<redacted>/)
    assert.doesNotMatch(startup, /SecretStartupToken123/)
    assert.doesNotMatch(startup, /dXNlcjpwYXNz/)
    assert.doesNotMatch(startup, /hunter2/)
    assert.doesNotMatch(startup, /session=abc123/)

    const launcher = map.get('启动器日志.txt')
    assert.match(launcher, /来源: startup\.log 中的启动器记录/)
    assert.match(launcher, /\[launcher\] 启动器开始运行/)

    const catalog = map.get('错误归类.txt')
    assert.match(catalog, /\[CLIENT_NOT_RUNNING\]/)
    assert.match(catalog, /\[WEGAME_NOT_FOUND\]/)
    assert.match(catalog, /NO_CLIENT -> CLIENT_NOT_RUNNING/)

    const clientTail = map.get('客户端日志尾部.txt')
    assert.match(clientTail, /来源: LeagueClientUx\.log/)
    assert.doesNotMatch(clientTail, /helper-newer-log/)
    assert.match(clientTail, /line-50/)
    assert.match(clientTail, /line-249/)
    assert.doesNotMatch(clientTail, /line-0\n/)
    assert.doesNotMatch(clientTail, /RiotSecret999/)
    assert.doesNotMatch(clientTail, /TopSecret/)

    const statusRaw = map.get('状态摘要.json')
    const status = JSON.parse(statusRaw)
    assert.equal(status.version, '1.1.59')
    assert.equal(status.generatedAt, new Date(2026, 11, 24, 15, 30).toISOString())
    assert.equal(status.connection.connected, false)
    assert.equal(status.connection.state, 'waiting_client')
    assert.equal(status.connection.code, 'CLIENT_NOT_RUNNING')
    assert.equal(status.connection.clientCount, 1)
    assert.equal(status.settings.automation.autoAccept, true)
    assert.equal(status.settings.automation.autoStartMatchmaking, false)
    assert.equal(status.settings.automation.autoAcceptDelaySec, 3)
    assert.equal(status.settings.compat.lowSpecMode, true)
    assert.equal(status.settings.banQuery.provider, '4png')
    assert.doesNotMatch(statusRaw, /SecretPlayer/)
    assert.doesNotMatch(statusRaw, /secret-puuid/)
    assert.doesNotMatch(statusRaw, /SuperSecretBanToken/)
    assert.doesNotMatch(statusRaw, /token=abc/)
    assert.doesNotMatch(statusRaw, /summoner/)
  })
})

test('collectDiagnosticBundle omits launcher/client logs when absent and handles missing startup.log', async () => {
  await withTempDir((root) => {
    const userDataDir = path.join(root, 'userdata')
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.writeFileSync(path.join(userDataDir, 'startup.log'), '[2026-12-24T07:00:00.000Z] 普通启动日志\n', 'utf8')
    const bundle = collectDiagnosticBundle({
      env: { version: '1.1.59' },
      userDataDir,
      clientLogRoots: [path.join(root, 'no-such-client-dir')],
      now: new Date(2026, 11, 24, 15, 30),
    })
    assert.deepEqual(bundle.entries.map((entry) => entry.name), [
      '环境信息.txt',
      'startup.log',
      '启动诊断.txt',
      '错误归类.txt',
      '状态摘要.json',
    ])

    const missing = collectDiagnosticBundle({
      env: { version: '1.1.59' },
      userDataDir: path.join(root, 'empty-userdata'),
      clientLogRoots: [path.join(root, 'no-such-client-dir')],
      now: new Date(2026, 11, 24, 15, 30),
    })
    const startup = missing.entries.find((entry) => entry.name === 'startup.log')
    assert.match(startup.data, /未找到 startup\.log/)
  })
})

test('collectDiagnosticBundle truncates startup.log to the recent tail', async () => {
  await withTempDir((root) => {
    const userDataDir = path.join(root, 'userdata')
    fs.mkdirSync(userDataDir, { recursive: true })
    const content = `OLD_MARKER\n${'x'.repeat(260 * 1024)}\nNEW_MARKER\n`
    fs.writeFileSync(path.join(userDataDir, 'startup.log'), content, 'utf8')
    const bundle = collectDiagnosticBundle({
      env: { version: '1.1.59' },
      userDataDir,
      clientLogRoots: [path.join(root, 'no-such-client-dir')],
      now: new Date(2026, 11, 24, 15, 30),
    })
    const startup = bundle.entries.find((entry) => entry.name === 'startup.log').data
    assert.doesNotMatch(startup, /OLD_MARKER/)
    assert.match(startup, /NEW_MARKER/)
    assert.match(startup, /仅保留最近 200KB/)
  })
})

test('collectDiagnosticBundle reads a dedicated launcher.log when present', async () => {
  await withTempDir((root) => {
    const userDataDir = path.join(root, 'userdata')
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.writeFileSync(path.join(userDataDir, 'startup.log'), '[2026-12-24T07:00:00.000Z] 主程序日志\n', 'utf8')
    fs.writeFileSync(
      path.join(userDataDir, 'launcher.log'),
      '[launcher] 外部启动器文件标记 --remoting-auth-token=LauncherSecret\n',
      'utf8'
    )
    const bundle = collectDiagnosticBundle({
      env: { version: '1.1.59' },
      userDataDir,
      clientLogRoots: [path.join(root, 'no-such-client-dir')],
      now: new Date(2026, 11, 24, 15, 30),
    })
    const launcher = bundle.entries.find((entry) => entry.name === '启动器日志.txt')
    assert.ok(launcher)
    assert.match(launcher.data, /来源: launcher\.log/)
    assert.match(launcher.data, /外部启动器文件标记/)
    assert.doesNotMatch(launcher.data, /LauncherSecret/)
  })
})

test('exportDiagnosticBundle returns cancelled and writes nothing when save dialog is cancelled', async () => {
  let picked = null
  let writes = 0
  const fakeFs = {
    writeFileSync: () => { writes += 1 },
  }
  const result = await exportDiagnosticBundle({
    pickSavePath: async (options) => {
      picked = options
      return null
    },
    bundleOptions: { env: { version: '1.1.59' }, clientLogRoots: ['no-such-client-dir'] },
    now: new Date(2026, 11, 24, 15, 30),
    fsImpl: fakeFs,
  })
  assert.deepEqual(result, { ok: false, cancelled: true })
  assert.equal(writes, 0)
  assert.ok(picked)
  assert.match(picked.defaultPath, /^LeagueBuddy-诊断包-\d{8}-\d{4}\.zip$/)
  assert.ok(picked.filters.some((filter) => filter.extensions.includes('zip')))
})

test('exportDiagnosticBundle writes a readable zip to the chosen path', async () => {
  await withTempDir(async (root) => {
    const destination = path.join(root, 'chosen.zip')
    const result = await exportDiagnosticBundle({
      pickSavePath: async () => destination,
      bundleOptions: {
        env: { version: '1.1.59', platform: 'win32 x64' },
        display: { size: { width: 1920, height: 1080 }, scaleFactor: 1 },
        version: '1.1.59',
        userDataDir: path.join(root, 'userdata'),
        clientLogRoots: [path.join(root, 'no-such-client-dir')],
        connection: { connected: false, state: 'disconnected', code: 'CLIENT_NOT_RUNNING' },
        settings: { automation: { autoAccept: false, autoStartMatchmaking: true } },
      },
      now: new Date(2026, 11, 24, 15, 30),
    })
    assert.equal(result.ok, true)
    assert.equal(result.path, destination)
    assert.equal(result.fileName, 'chosen.zip')
    assert.ok(result.size > 0)
    assert.deepEqual(result.entries, ['环境信息.txt', 'startup.log', '启动诊断.txt', '错误归类.txt', '状态摘要.json'])
    assert.ok(fs.existsSync(destination))
    const entries = readZipEntries(fs.readFileSync(destination))
    assert.deepEqual(entries.map((entry) => entry.name), result.entries)
    const env = entries.find((entry) => entry.name === '环境信息.txt').data
    assert.match(env, /version: 1\.1\.59/)
    assert.match(env, /主显示器: 1920x1080 缩放 1x/)
    const status = JSON.parse(entries.find((entry) => entry.name === '状态摘要.json').data)
    assert.equal(status.settings.automation.autoStartMatchmaking, true)
  })
})

test('exportDiagnosticBundle reports write errors without throwing', async () => {
  const result = await exportDiagnosticBundle({
    pickSavePath: async () => 'C:\\blocked\\diag.zip',
    bundleOptions: { env: { version: '1.1.59' }, clientLogRoots: ['no-such-client-dir'] },
    fsImpl: {
      writeFileSync: () => {
        const error = new Error('EACCES: permission denied token=secret-write-token')
        error.code = 'EACCES'
        throw error
      },
    },
  })
  assert.equal(result.ok, false)
  assert.equal(result.cancelled, false)
  assert.match(result.error, /EACCES/)
  assert.doesNotMatch(result.error, /secret-write-token/)
})
