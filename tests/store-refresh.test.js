'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function runConnectionScript({ lockfile, processes, verifyPort = 5999 }) {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-conn-fallback-'))
  try {
    const script = `
      const fs = require('node:fs')
      const os = require('node:os')
      os.tmpdir = () => ${JSON.stringify(cacheDir)}
      const originalExistsSync = fs.existsSync
      fs.existsSync = (file) => String(file).toLowerCase().endsWith('lockfile')
        ? false
        : originalExistsSync(file)
      const originalReadFileSync = fs.readFileSync
      let lockReads = 0
      fs.readFileSync = (file, ...rest) => {
        if (String(file).toLowerCase().endsWith('lockfile')) {
          lockReads += 1
          if (lockReads === 1) return ${JSON.stringify(lockfile)}
          const err = new Error('ENOENT')
          err.code = 'ENOENT'
          throw err
        }
        return originalReadFileSync(file, ...rest)
      }
      // 本用例验证 PowerShell 兜底路径：禁用原生模块/客户端日志，并让 tasklist 失败
      for (const nativePath of [${JSON.stringify(path.join(ROOT, 'core/vendor/akari/akari-input-win64.node'))}, ${JSON.stringify(path.join(ROOT, 'vendor/league-akari/native/win32-x64/addons/akari-input-win64.node'))}]) {
        require.cache[nativePath] = { id: nativePath, filename: nativePath, loaded: true, exports: {} }
      }
      fs.readdirSync = () => []
      const outputs = ${JSON.stringify(processes)}
      let execCalls = 0
      const childProcess = require('node:child_process')
      childProcess.execFile = (cmd, _args, _options, callback) => {
        if (cmd === 'tasklist') {
          process.nextTick(() => callback(Object.assign(new Error('tasklist blocked'), { code: 1 }), '', 'blocked'))
          return
        }
        execCalls += 1
        const out = outputs[Math.min(execCalls - 1, outputs.length - 1)]
        process.nextTick(() => callback(null, out))
      }
      let verifyCalls = 0
      const apiPath = require.resolve(${JSON.stringify(path.join(ROOT, 'core/lcu/api.js'))})
      require.cache[apiPath] = {
        id: apiPath,
        filename: apiPath,
        loaded: true,
        exports: {
          async lcuRequest(conn) {
            verifyCalls += 1
            if (conn.port === ${verifyPort}) return { status: 200, json: { puuid: 'self-puuid' } }
            return { status: 401, json: null }
          }
        }
      }
      const connection = require(${JSON.stringify(path.join(ROOT, 'core/lcu/connection.js'))})
      connection.discover({ force: true }).then((conn) => {
        process.stdout.write(JSON.stringify({ conn, verifyCalls, execCalls }))
      }).catch((err) => {
        console.error(err)
        process.exit(1)
      })
    `
    const result = spawnSync(process.execPath, ['-e', script], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30000
    })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true })
  }
}

test('连接发现跳过失效 lockfile，逐个校验所有客户端进程', () => {
  const out = runConnectionScript({
    lockfile: 'Riot Client:1:9999:stale-token:https',
    processes: [
      [
        'LeagueClientUx.exe --app-port=1111 --remoting-auth-token=bad-token --region=TENCENT --rso_platform_id=HN1',
        'LeagueClientUx.exe --app-port=5999 --remoting-auth-token=good-token --region=TENCENT --rso_platform_id=HN1'
      ].join('\r\n') + '\r\n'
    ]
  })
  assert.ok(out.conn, '应回退到进程参数并连上客户端')
  assert.equal(out.conn.port, 5999)
  assert.equal(out.conn.token, 'good-token')
  assert.equal(out.conn.source, 'process')
  assert.equal(out.verifyCalls, 3)
  assert.equal(out.execCalls, 1)
})

test('连接发现在多进程参数中按端口匹配路由信息', () => {
  const out = runConnectionScript({
    lockfile: 'LeagueClient:1234:5999:lock-token:https',
    processes: [
      [
        'LeagueClientUx.exe --app-port=1111 --remoting-auth-token=other-token --region=TENCENT --rso_platform_id=HN1',
        'LeagueClientUx.exe --app-port=5999 --remoting-auth-token=lock-token --region=TENCENT --rso_platform_id=HN2'
      ].join('\r\n') + '\r\n'
    ]
  })
  assert.ok(out.conn)
  assert.equal(out.conn.port, 5999)
  assert.equal(out.conn.token, 'lock-token')
  assert.equal(out.conn.region, 'TENCENT')
  assert.equal(out.conn.rsoPlatformId, 'HN2')
  assert.equal(out.verifyCalls, 1)
  assert.equal(out.execCalls, 1)
})

test('神话限时折扣按活动起止时间生效并保留原价字段', () => {
  const ms = require('../core/mythicsale')
  const act = JSON.parse(fs.readFileSync(ms.ACT_FILE, 'utf8').replace(/^\uFEFF/, ''))
  const item = (act.mythicSale && act.mythicSale.items || [])[0]
  assert.ok(item, '活动数据应包含神话折扣条目')
  const start = Date.parse(act.startDate)
  const end = Date.parse(act.endDate)
  assert.ok(Number.isFinite(start) && Number.isFinite(end))
  const meta = ms.meta()
  assert.equal(meta.startAt, start)
  assert.equal(meta.endAt, end)

  const active = ms.getSale(item.skinId, start + 60 * 1000)
  assert.ok(active)
  assert.equal(active.price, item.price)
  assert.equal(active.originalPrice, item.original)
  assert.equal(active.discountPct, Math.round((1 - item.price / item.original) * 100))
  assert.equal(ms.getSale(item.skinId, start - 60 * 1000), null)
  assert.equal(ms.getSale(item.skinId, end + 60 * 1000), null)
})

function loadSkinCardData() {
  const full = path.join(ROOT, 'src/lib/skinCardData.js')
  const { code } = transformSync(fs.readFileSync(full, 'utf8'), {
    loader: 'jsx',
    format: 'cjs',
    target: 'node18',
  })
  const mod = new Module(full, module)
  mod.filename = full
  mod.paths = Module._nodeModulePaths(path.dirname(full))
  mod._compile(code, full)
  return mod.exports
}

test('商城数据支持强制刷新并从失败后重试', async () => {
  const calls = []
  let failNext = true
  global.window = {
    lol: {
      storeItems: async (opts) => {
        calls.push(opts)
        if (failNext) {
          failNext = false
          return { ok: false, error: '读取失败' }
        }
        return { ok: true, data: { items: [{ skinId: 1 }] } }
      }
    }
  }
  try {
    const data = loadSkinCardData()
    const failed = await data.loadStoreItems()
    assert.equal(failed.ok, false)

    const retried = await data.loadStoreItems({ force: true })
    assert.equal(retried.ok, true)
    assert.deepEqual(calls, [{ view: 'all' }, { view: 'all', force: true }])

    const cached = await data.loadStoreItems()
    assert.equal(cached.ok, true)
    assert.equal(calls.length, 2)

    const refreshed = await data.loadStoreItems({ force: true })
    assert.equal(refreshed.ok, true)
    assert.equal(calls.length, 3)
    assert.equal(calls[2].force, true)
  } finally {
    delete global.window
  }
})

test('皮肤图鉴跟随顶栏全局刷新强制重新拉取商城数据', () => {
  const page = fs.readFileSync(path.join(ROOT, 'src/pages/StorePage.jsx'), 'utf8')
  assert.match(page, /reloadTick/)
  assert.match(page, /loadStoreItems\(\{ force \}\)/)
  assert.match(page, /refreshToken/)
  assert.match(page, /setReloadTick\(\(n\) => n \+ 1\)/)
  assert.equal(page.includes('同步藏品'), false, '页面不再有单独刷新按钮')
})
