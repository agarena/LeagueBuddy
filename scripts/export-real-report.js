'use strict'

// 生涯报告真机导出：连 LCU → 同步真实对局档案 → core 聚合 → 离屏渲染 → PNG。
// 运行（自动发现）：  npx electron scripts/export-real-report.js [--count=300]
// 运行（显式注入）：  npx electron scripts/export-real-report.js --port=9425 --token=xxx --region=TENCENT --rso=TJ101
//   国服 TCLS 客户端 lockfile 为空，凭据需从 LeagueClientUx.exe 启动参数读取（要管理员权限）；
//   显式注入模式用于非管理员会话：先在提权会话里读出参数，再传进来。
// 档案目录与 App 运行时一致（userData/db），同步结果 App 战绩面板可直接复用。
// 输出：docs/生涯报告-真机.png

const { app } = require('electron')
app.disableHardwareAcceleration() // 离屏渲染走软件光栅，与样例脚本一致
app.setName('leaguebuddy') // 与 GUI dev/打包版同 userData（否则单脚本模式落 Roaming/Electron）

const path = require('node:path')

const core = require('../core')
const { lcuRequest } = require('../core/lcu/api')
const { exportReportPng } = require('../electron/report-exporter')

const argv = process.argv.slice(2)
const argOf = (name) => {
  const a = argv.find((x) => x.startsWith(`--${name}=`))
  return a ? a.split('=').slice(1).join('=') : null
}
const COUNT = Number(argOf('count')) || 300

async function main() {
  let conn = null
  const port = argOf('port')
  const token = argOf('token')

  if (port && token) {
    conn = {
      port: Number(port),
      token,
      protocol: 'https',
      region: argOf('region') || null,
      rsoPlatformId: argOf('rso') || null,
      source: 'manual-inject',
    }
    const r = await lcuRequest(conn, '/lol-summoner/v1/current-summoner', { timeout: 8000 })
    if (r.status !== 200 || !r.json) {
      throw Object.assign(new Error(`注入凭据验证失败 status=${r.status} error=${r.error || ''}`), { code: 'CONN_VERIFY_FAILED' })
    }
    conn.summoner = r.json
    console.log('[real] 显式注入连接已验证 summoner=%s puuid=%s',
      r.json.gameName || r.json.displayName, r.json.puuid && r.json.puuid.slice(0, 8) + '…')
  } else {
    const st = await core.status({ force: true })
    if (!st.connected) {
      throw new Error('未检测到客户端：' + (st.reason || '请确认游戏客户端已启动'))
    }
    console.log('[real] 自动发现连接 port=%s source=%s summoner=%s#%s',
      st.port, st.source, st.summoner.gameName, st.summoner.tagLine)
  }

  core.matchesConfigure({ dataDir: path.join(app.getPath('userData'), 'db') })
  core.configure({ cacheDir: path.join(app.getPath('userData'), 'cache') })

  console.log('[real] 开始同步 %d 场...', COUNT)
  const getConnection = conn ? (async () => conn) : undefined
  const sync = await core.matchesSync({ count: COUNT }, { getConnection })
  console.log('[real] 同步完成 fetched=%d added=%d updated=%d stored=%d lpAssigned=%d',
    sync.fetched, sync.added, sync.updated, sync.stored, sync.lpAssigned)

  const report = await core.matchesReportData({})
  const brief = {
    stored: sync.stored,
    validGames: report.numbers && report.numbers.games,
    winRate: report.numbers && report.numbers.winRate,
    title: report.title && report.title.id,
  }
  console.log('[real] 报告聚合 %j', brief)

  const out = path.join(__dirname, '..', 'docs', '生涯报告-真机.png')
  const png = await exportReportPng({ data: report, outPath: out })
  console.log('[real] 导出完成 %s (%dx%d)', out, png.width, png.height)
  app.exit(0)
}

main().catch((err) => {
  console.error('[real] 失败 code=%s %s', err.code || '-', err.message)
  if (err.diagnose) console.error('[real] diagnose %j', err.diagnose)
  app.exit(1)
})
