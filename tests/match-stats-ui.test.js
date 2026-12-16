'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Module = require('node:module')
const { transformSync } = require('esbuild')

function loadSource(relativePath, loader = 'js') {
  const filename = path.join(__dirname, '..', relativePath)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader, format: 'cjs', target: 'node18', jsx: 'automatic' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

const grid = {
  timeZone: 'Asia/Shanghai',
  weekdays: Array.from({ length: 7 }, (_, index) => ({ index, label: `周${index}` })),
  timeBuckets: ['00:00-06:00', '06:00-12:00', '12:00-18:00', '18:00-24:00'].map((label, index) => ({ index, label })),
  cells: [],
}
for (let weekday = 0; weekday < 7; weekday += 1) {
  for (let timeBucket = 0; timeBucket < 4; timeBucket += 1) {
    grid.cells.push({ weekday, weekdayLabel: `周${weekday}`, timeBucket, timeLabel: grid.timeBuckets[timeBucket].label, games: 0, wins: 0, losses: 0, winRate: 0 })
  }
}
grid.cells[3] = { weekday: 0, weekdayLabel: '周0', timeBucket: 3, timeLabel: '18:00-24:00', games: 6, wins: 4, losses: 2, winRate: 4 / 6 }

test('heatmap defaults to all days combined and can split workday/weekend', () => {
  const { buildHeatmapData } = loadSource('src/lib/matchStats.js')

  const data = buildHeatmapData(grid, 5)
  assert.deepEqual(data.yLabels, ['每天'])
  assert.equal(data.xLabels.length, 4)
  assert.equal(data.datasets[0].data.length, 4)
  assert.deepEqual(data.datasets[0].data[3], {
    x: '18:00-24:00', y: '每天', games: 6, wins: 4, losses: 2, winRate: 4 / 6, sampleSufficient: true,
    backgroundColor: 'hsl(145, 45%, 28%)',
  })
  assert.equal(data.datasets[0].data[0].sampleSufficient, false)
  assert.equal(data.datasets[0].data[0].backgroundColor, '#1b2230')
  assert.match(heatmapTooltipText({ raw: data.datasets[0].data[3] }, 5), /每天 18:00-24:00[\s\S]*胜率 66\.7%[\s\S]*6 场[\s\S]*4 胜 2 负/)
  assert.match(heatmapTooltipText({ raw: data.datasets[0].data[0] }, 5), /样本不足[\s\S]*至少 5 场/)

  const split = buildHeatmapData(grid, 5, 'workweek')
  assert.deepEqual(split.yLabels, ['周一至周五', '周六周日'])
  assert.equal(split.datasets[0].data.length, 8)
  const workday = split.datasets[0].data.find((cell) => cell.y === '周一至周五' && cell.x === '18:00-24:00')
  assert.equal(workday.games, 6)
  assert.equal(workday.wins, 4)
  const weekend = split.datasets[0].data.find((cell) => cell.y === '周六周日' && cell.x === '18:00-24:00')
  assert.equal(weekend.games, 0)
  assert.equal(weekend.backgroundColor, '#1b2230')
})

function heatmapTooltipText(context, minimumSample) {
  const { getHeatmapTooltip } = loadSource('src/lib/matchStats.js')
  return getHeatmapTooltip(context).join('\n')
}

test('mode chart emits Chart.js object points with finite x/y values', () => {
  const { buildModeChartData } = loadSource('src/lib/matchStats.js')
  const data = buildModeChartData([
    { mode: 'CLASSIC', label: '经典', games: 10, wins: 6, losses: 4, winRate: 0.6 },
    { mode: 'ARAM', label: '极地大乱斗', games: 4, wins: 3, losses: 1, winRate: 0.75 },
  ])
  assert.deepEqual(data.labels, ['经典', '极地大乱斗'])
  assert.deepEqual(data.datasets[0].data.map(({ x, y }) => ({ x, y })), [
    { x: '经典', y: 60 },
    { x: '极地大乱斗', y: 75 },
  ])
  assert.deepEqual(data.datasets[1].data.map(({ x, y }) => ({ x, y })), [
    { x: '经典', y: 10 },
    { x: '极地大乱斗', y: 4 },
  ])
  for (const dataset of data.datasets) {
    for (const point of dataset.data) {
      assert.equal(typeof point.x, 'string')
      assert.equal(Number.isFinite(point.y), true)
    }
  }
})

test('mode chart distinguishes insufficient samples in both datasets and tooltip', () => {
  const { buildModeChartData, getModeTooltip } = loadSource('src/lib/matchStats.js')
  const data = buildModeChartData([
    { mode: 'CLASSIC', label: '经典', games: 10, wins: 6, losses: 4, winRate: 0.6 },
    { mode: 'ARAM', label: '极地大乱斗', games: 4, wins: 3, losses: 1, winRate: 0.75 },
  ], 5)
  assert.deepEqual(data.datasets[0].data.map((mode) => mode.sampleSufficient), [true, false])
  assert.deepEqual(data.datasets[1].data.map((mode) => mode.sampleSufficient), [true, false])
  assert.notEqual(data.datasets[0].backgroundColor[0], data.datasets[0].backgroundColor[1])
  assert.notEqual(data.datasets[1].backgroundColor[0], data.datasets[1].backgroundColor[1])
  assert.match(getModeTooltip({ raw: data.datasets[0].data[1], dataset: data.datasets[0] }, 5).join('\n'), /样本不足[\s\S]*至少 5 场/)
  assert.match(getModeTooltip({ raw: data.datasets[0].data[0], dataset: data.datasets[0] }, 5).join('\n'), /：60\.0%/)
  assert.match(getModeTooltip({ raw: data.datasets[1].data[0], dataset: data.datasets[1], datasetIndex: 1 }, 5).join('\n'), /场次：10 场/)
  assert.match(getModeTooltip({ raw: { label: '经典', y: 60, sampleSufficient: true }, dataset: { label: '胜率 (%)' } }, 5).join('\n'), /：60\.0%/)
  assert.match(getModeTooltip({ raw: { label: '经典', y: 10, sampleSufficient: true }, dataset: { label: '场次' }, datasetIndex: 1 }, 5).join('\n'), /场次：10 场/)
})

test('percent formatting handles fractions, whole rates and unavailable values', () => {
  const { formatPercent } = loadSource('src/lib/matchStats.js')
  assert.equal(formatPercent(4 / 6), '66.7%')
  assert.equal(formatPercent(1), '100.0%')
  assert.equal(formatPercent(0), '0.0%')
  assert.equal(formatPercent(null), '—')
  assert.equal(formatPercent(Number.NaN), '—')
})

test('teammate rows sort by win rate or games without mutating input and flag small samples', () => {
  const { sortTeammates, buildTeammateRows } = loadSource('src/lib/matchStats.js')
  const rows = [
    { puuid: 'a', gameName: '甲', games: 8, wins: 4, losses: 4, winRate: 0.5 },
    { puuid: 'b', gameName: '乙', games: 5, wins: 4, losses: 1, winRate: 0.8 },
    { puuid: 'c', gameName: '丙', games: 5, wins: 3, losses: 2, winRate: 0.6 },
  ]
  assert.deepEqual(sortTeammates(rows, 'winRate').map((row) => row.puuid), ['b', 'c', 'a'])
  assert.deepEqual(sortTeammates(rows, 'games').map((row) => row.puuid), ['a', 'b', 'c'])
  assert.deepEqual(rows.map((row) => row.puuid), ['a', 'b', 'c'])
  assert.deepEqual(buildTeammateRows(rows, 8).map((row) => row.sampleSufficient), [true, false, false])
})

test('teammate sorting puts sufficient samples first before rate or games', () => {
  const { sortTeammates, buildTeammateRows } = loadSource('src/lib/matchStats.js')
  const rows = [
    { puuid: 'tiny-perfect', gameName: '一场大神', games: 1, wins: 1, losses: 0, winRate: 1 },
    { puuid: 'large-many', gameName: '多场队友', games: 12, wins: 6, losses: 6, winRate: 0.5 },
    { puuid: 'large-best', gameName: '优秀队友', games: 5, wins: 4, losses: 1, winRate: 0.8 },
  ]
  assert.deepEqual(sortTeammates(rows, 'winRate', 5).map((row) => row.puuid), ['large-best', 'large-many', 'tiny-perfect'])
  assert.deepEqual(sortTeammates(rows, 'games', 5).map((row) => row.puuid), ['large-many', 'large-best', 'tiny-perfect'])
  const built = buildTeammateRows(rows, 5, 'winRate')
  assert.deepEqual(built.map((row) => row.puuid), ['large-best', 'large-many', 'tiny-perfect'])
  assert.deepEqual(built.map((row) => row.sampleSufficient), [true, true, false])
  assert.deepEqual(rows.map((row) => row.puuid), ['tiny-perfect', 'large-many', 'large-best'])
})

test('recommendation and state copy distinguish insufficient samples, empty and errors', () => {
  const { getRecommendationCopy, getStatsMessage } = loadSource('src/lib/matchStats.js')
  assert.match(getRecommendationCopy({ eligible: true, ...grid.cells[3] }, 5), /周0 18:00-24:00[\s\S]*66\.7%[\s\S]*6 场/)
  assert.match(getRecommendationCopy({ eligible: false, minimumSample: 5 }, 5), /样本不足[\s\S]*至少 5 场/)
  assert.match(getStatsMessage({ status: 'loading' }), /加载/)
  assert.match(getStatsMessage({ status: 'error', error: '未检测到客户端' }), /未检测到客户端/)
  assert.match(getStatsMessage({ status: 'success', summary: { games: 0 } }), /暂无战绩/)
  assert.equal(getStatsMessage({ status: 'success', summary: { games: 0, storedCount: 0 } }), '', '空库由空态引导块承接，不叠加暂无战绩')
  assert.match(getStatsMessage({ status: 'success', summary: { games: 0, storedCount: 10 } }), /暂无战绩/)
})

test('stats page reloads when connection state changes and clears stale sync failure', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(source, /function MatchStatsPage\(\{[^}]*connected = false/)
  assert.match(source, /\}, \[client, visible, mode, version, connected\]\)/)
  assert.match(source, /if \(connected\) setSyncError\(''\)/)
  assert.match(source, /连接后本页会自动更新/)
})

test('match card formatting helpers handle relative time, map and queue labels', () => {
  const { formatRelativeTime, mapLabel, queueLabel } = loadSource('src/lib/matchStats.js')
  const now = 1_800_000_000_000
  assert.equal(formatRelativeTime(now - 30 * 60000, now), '30 分钟前')
  assert.equal(formatRelativeTime(now - 3 * 3600000, now), '3 小时前')
  assert.equal(formatRelativeTime(now - 2 * 86400000, now), '2 天前')
  assert.match(formatRelativeTime(now - 5 * 86400000, now), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.equal(mapLabel(11, 'CLASSIC'), '召唤师峡谷')
  assert.equal(mapLabel(12, 'KIWI'), '屠夫之桥')
  assert.equal(queueLabel(2400), '海克斯大乱斗')
  assert.equal(queueLabel(420), '排位赛 单排/双排')
})

test('item icon candidates prefer LCU items.json iconPath then fixed fallbacks', () => {
  const { itemIconUrls } = loadSource('src/lib/matchStats.js')
  assert.deepEqual(
    itemIconUrls(3006, { 3006: { icon: 'lcu://lol-game-data/assets/ASSETS/Items/Icons2D/3006.png' } }),
    [
      'lcu://lol-game-data/assets/ASSETS/Items/Icons2D/3006.png',
      'lcu://lol-game-data/assets/v1/items/3006.png',
      'lcu://lol-game-data/assets/v1/item-icons/3006.png'
    ]
  )
  assert.deepEqual(itemIconUrls(0, {}), [])
})

test('match list card renders Akari-style summary rows', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const matchStats = loadSource('src/lib/matchStats.js')
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('/lib/matchStats.js')) return matchStats
    if (request.endsWith('MatchGameDetail.jsx')) {
      return { default: () => null }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const Card = loadSource('src/components/MatchListCard.jsx', 'jsx').default
    const row = {
      gameId: 1, creation: Date.now() - 2 * 86400000, durationSec: 1745,
      queueId: 420, gameMode: 'CLASSIC', mapId: 11, isCherrySubteam: false, isRanked: true,
      championId: 164, position: 'MIDDLE', kills: 3, deaths: 9, assists: 6, kda: 1, killParticipation: 0.47,
      damageShare: 17, cs: 150, damageDealt: 15044,
      items: [3006, 0, 3072], spells: [4, 14],
      perks: { styles: [{ style: 8000, selections: [8010] }, { style: 8100, selections: [8143] }] },
      augments: [], result: 'loss', isSurrender: true, win: false,
      tags: [{ label: '★ 伤害', color: '#991b1b', content: '全场最高伤害' }],
      players: [
        { puuid: 'self', gameName: '123', tagLine: '87166', championId: 164, teamId: 100, isSelf: true },
        { puuid: 'mate', gameName: '队友甲', tagLine: '1', championId: 103, teamId: 100, isSelf: false },
        { puuid: 'foe', gameName: '对手乙', tagLine: '2', championId: 22, teamId: 200, isSelf: false }
      ]
    }
    const assets = {
      champions: { 164: { name: '青钢影' }, 103: { name: '九尾妖狐' }, 22: { name: '寒冰射手' } },
      spells: { 4: { icon: 'spell4', name: '闪现' } },
      perks: { 8010: { icon: 'perk8010', name: '征服者' } },
      perkStyles: { 8100: { icon: 'style8100', name: '主宰' } },
    }
    const html = renderToStaticMarkup(React.createElement(Card, { row, assets, selfPuuid: 'self', expanded: false, onToggle: () => {} }))
    for (const text of ['青钢影', '投降', 'class="mc-kills">3<', 'class="mc-deaths">9<', 'class="mc-assists">6<', '15,044', '17%', '★ 伤害', '排位赛 单排/双排', '召唤师峡谷', '123', '队友甲', '对手乙', 'mc-card', 'mc-bgtint', 'mc-roster', 'mc-expand']) {
      assert.ok(html.includes(text), `missing ${text}`)
    }
    assert.ok(/天前/.test(html), '应显示相对时间')
    assert.ok(html.includes('47%'), 'KDA 下方应显示参团率')
  } finally {
    Module._load = originalLoad
  }
})

test('stats page caps main match list at 5 and opens all matches in a modal', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(page, /const MAIN_LIST_LIMIT = 5/)
  assert.match(page, /listGames\.slice\(0, MAIN_LIST_LIMIT\)/)
  assert.match(page, /查看更多（共 \{listGames\.length\} 场）/)
  assert.match(page, /className="mh-modal"/)
  assert.match(page, /import MatchListCard from '\.\.\/components\/MatchListCard\.jsx'/)
  assert.equal(/<ResultBadge|className="mg-list"/.test(page), false)
})

test('mode tabs are ordered by recent 7-day activity and default to the most played mode', () => {
  const { orderMatchModes } = loadSource('src/lib/matchStats.js')
  assert.deepEqual(orderMatchModes(['aram', 'solo', 'normal', 'flex']).map(([value]) => value), ['aram', 'solo', 'normal', 'flex'])
  assert.deepEqual(orderMatchModes(null).map(([value]) => value), ['normal', 'solo', 'flex', 'aram'])
  assert.deepEqual(orderMatchModes(['flex']).map(([value]) => value)[0], 'flex')
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(page, /orderMatchModes\(modeOrder\)/)
  assert.match(page, /setModeOrder\(statsResult\.modeOrder\)/)
  assert.match(page, /modeAutoPicked/)
})

test('heatmap chart maps per-cell colors and sizes through dataset scriptable options', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(source, /backgroundColor: \(ctx\) => \(ctx\.raw && ctx\.raw\.backgroundColor\) \|\| 'transparent'/)
  assert.match(source, /width: \(ctx\) =>/)
  assert.match(source, /height: \(ctx\) =>/)
})

test('heatmap date grouping defaults to no weekday split and toggles workday/weekend', () => {
  const { HEATMAP_DAY_MODES } = loadSource('src/lib/matchStats.js')
  assert.deepEqual(HEATMAP_DAY_MODES, [['all', '不区分周几'], ['workweek', '工作日 / 周末']])
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(page, /useState\(HEATMAP_DAY_MODES\[0\]\[0\]\)/)
  assert.match(page, /buildHeatmapData\(data\?\.timeGrid, minimumSample, dayMode\)/)
  assert.match(page, /setDayMode\(value\)/)
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8')
  assert.match(css, /\.mode-slider\.compact \.mode-slider-thumb[\s\S]*width: calc\(\(100% - 4px\) \/ 2\)/)
})

test('LP displays are removed from the stats page and game detail', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.equal(/LpChip|formatLpChip|LP 净变化|lpSummary/.test(page), false)
  const detail = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'MatchGameDetail.jsx'), 'utf8')
  assert.equal(/selfLp|lpDelta|lp-chip/.test(detail), false)
  const lib = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'matchStats.js'), 'utf8')
  assert.equal(/formatLpChip/.test(lib), false)
})

test('loadGameAssets retries after a failed/empty response so names load after connecting', async () => {
  const { loadGameAssets } = loadSource('src/lib/matchStats.js')
  let calls = 0
  const api = {
    matchAssets: async () => {
      calls += 1
      if (calls === 1) return { ok: false, error: '未检测到客户端' }
      return { ok: true, data: { champions: { 164: { name: '青钢影' } } } }
    }
  }
  assert.equal(await loadGameAssets(api), null)
  const data = await loadGameAssets(api)
  assert.equal(data.champions[164].name, '青钢影')
  assert.equal(calls, 2)
})

test('file exports ask for a save location via native dialog and respect cancel', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8')
  assert.match(main, /dialog\.showSaveDialog/)
  assert.match(main, /pickSavePath,/)
  const ipc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'match-stats-ipc.js'), 'utf8')
  assert.match(ipc, /pickPath: pickSavePath/)
  assert.match(ipc, /defaultPath: suggestReportPath\(\)/)
  assert.match(ipc, /if \(!outPath\) return \{ canceled: true \}/)
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.equal((page.match(/response\.data\?\.canceled/g) || []).length, 2)
})

test('excluded copy names mode and queue filters so counts reconcile', () => {
  const { describeExcluded } = loadSource('src/lib/matchStats.js')
  const mixed = describeExcluded({ mode: 455, remake: 27 })
  assert.match(mixed, /模式筛选 455/)
  assert.match(mixed, /重开 27/)
  assert.match(describeExcluded({ queue: 3 }), /队列筛选 3/)
  assert.equal(describeExcluded({}), '')
})

test('match stats request forwards mode, count and refresh force and unwraps failures', async () => {
  const { loadMatchStatsData } = loadSource('src/lib/matchStats.js')
  const calls = []
  const api = { matchStatsLoad: async (options) => { calls.push(options); return { ok: true, data: { summary: { games: 4 } } } } }
  assert.deepEqual(await loadMatchStatsData(api, { mode: 'ranked', count: 500, force: true }), { summary: { games: 4 } })
  assert.deepEqual(calls, [{ mode: 'ranked', count: 500, force: true }])
  await assert.rejects(loadMatchStatsData({ matchStatsLoad: async () => ({ ok: false, error: '读取失败' }) }, {}), /读取失败/)
  await assert.rejects(loadMatchStatsData({ matchStatsLoad: async () => { throw new Error('IPC 断开') } }, {}), /IPC 断开/)
})

test('loadStatsWithRetry heals a transient first failure silently', async () => {
  const { loadStatsWithRetry } = loadSource('src/lib/matchStats.js')
  let calls = 0
  const result = await loadStatsWithRetry(async () => {
    calls += 1
    if (calls === 1) throw new Error('瞬时失败')
    return 'ok'
  }, { retries: 1, delayMs: 5 })
  assert.equal(result, 'ok')
  assert.equal(calls, 2)
})

test('loadStatsWithRetry surfaces persistent failures after retries', async () => {
  const { loadStatsWithRetry } = loadSource('src/lib/matchStats.js')
  let calls = 0
  await assert.rejects(
    loadStatsWithRetry(async () => { calls += 1; throw new Error('持续失败') }, { retries: 2, delayMs: 5 }),
    /持续失败/
  )
  assert.equal(calls, 3)
})

test('loadStatsWithRetry stops retrying after cancellation', async () => {
  const { loadStatsWithRetry } = loadSource('src/lib/matchStats.js')
  let calls = 0
  await assert.rejects(
    loadStatsWithRetry(async () => { calls += 1; throw new Error('首次失败') }, {
      retries: 2,
      delayMs: 5,
      isCancelled: () => calls >= 1,
    }),
    /首次失败/
  )
  assert.equal(calls, 1)
})

test('page renders controls, summary cards and section labels for the local-store UI', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  globalThis.window = { lol: {} }
  const matchStats = loadSource('src/lib/matchStats.js')

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('/lib/matchStats.js')) return matchStats
    if (request.endsWith('/components/MatchGameDetail.jsx')) return { default: () => null }
    if (request.endsWith('/components/MatchListCard.jsx')) return { default: () => null }
    return originalLoad.call(this, request, parent, isMain)
  }
  let MatchStatsPage
  let html
  try {
    MatchStatsPage = loadSource('src/pages/MatchStatsPage.jsx', 'jsx').default
    html = renderToStaticMarkup(React.createElement(MatchStatsPage, { api: {} }))
  } finally { Module._load = originalLoad }
  for (const text of ['战绩统计', '匹配', '单双', '灵活', '大乱斗', '同步战绩', '导出 JSON', '生成分享图', '有效对局', '胜场', '败场', '总胜率', '时段热力图', '不区分周几', '工作日 / 周末', '模式胜率', '英雄榜', '组队胜率', '同队场次', '推荐时段', '对局明细']) {
    assert.ok(html.includes(text), `missing ${text}`)
  }
  assert.equal(html.includes('LP 净变化'), false, 'LP 净变化卡片已移除')
  assert.equal(html.includes('<select'), false, '样本量/同步场数下拉已移除')
  assert.equal(html.includes('aria-label="样本量"'), false)
  assert.equal(html.includes('aria-label="同步场数"'), false)
})

test('mode filter exposes only the four required modes as an animated slider', () => {
  const { MATCH_MODES, MATCH_SAMPLE_COUNT } = loadSource('src/lib/matchStats.js')
  assert.deepEqual(MATCH_MODES, [['normal', '匹配'], ['solo', '单双'], ['flex', '灵活'], ['aram', '大乱斗']])
  assert.equal(MATCH_SAMPLE_COUNT, 1000)
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(page, /className="mode-slider"/)
  assert.match(page, /className="mode-slider-thumb"/)
  assert.match(page, /translateX\(\$\{modeIndex \* 100\}%\)/)
  assert.match(page, /count: MATCH_SAMPLE_COUNT/)
  assert.equal(/<select/.test(page), false, '页面不应再有下拉选择框')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8')
  assert.match(css, /\.mode-slider-thumb[\s\S]*transition:\s*transform/)
})

test('page clears previous stats and game list when a local request starts', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')

  const requestStarts = source.match(/setStatus\('loading'\)[\s\S]*?loadLocalStats\(/g) || []
  assert.equal(requestStarts.length, 1)
  for (const requestStart of requestStarts) {
    assert.match(requestStart, /setData\(null\)/)
    assert.match(requestStart, /setGameList\(null\)/)
  }
})

test('App navigation includes 战绩 and keeps the stats page mounted', () => {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (/^\.\/(pages|components|lib|mock)/.test(request)) return {}
    if (request === 'react') return originalLoad.call(this, request, parent, isMain)
    return originalLoad.call(this, request, parent, isMain)
  }
  let TABS
  try { ({ TABS } = loadSource('src/App.jsx', 'jsx')) } finally { Module._load = originalLoad }
  assert.ok(TABS.some((tab) => tab.key === 'stats' && tab.label === '战绩'))
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf8')
  assert.match(source, /<MatchStatsPage[\s\S]*?connected=\{connected\}[\s\S]*?visible=\{tab === 'stats'\}/)
})

test('match IPC registers the full M2 channel set through the main handle wrapper', () => {
  const { registerMatchStatsIpc } = require('../electron/match-stats-ipc')
  const channels = []
  const handle = (channel) => channels.push(channel)
  registerMatchStatsIpc(handle)
  for (const channel of ['matches:load', 'matches:sync', 'matches:local', 'matches:duo', 'matches:games', 'matches:game', 'matches:assets', 'matches:export', 'matches:report:export']) {
    assert.ok(channels.includes(channel), `missing ${channel}`)
  }
  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8')
  assert.match(mainSource, /registerMatchStatsIpc\(handle/ )
})

test('IPC handlers wrap engine errors instead of rejecting', async () => {
  const { registerMatchStatsIpc } = require('../electron/match-stats-ipc')
  let handler = null
  const handle = (channel, fn) => {
    if (channel === 'matches:game') {
      handler = async (_event, ...args) => {
        try { return { ok: true, data: await fn(...args) } } catch (error) {
          return { ok: false, error: error.message, code: error.code, status: 0 }
        }
      }
    }
  }
  registerMatchStatsIpc(handle)
  const result = await handler({}, {})
  assert.equal(result.ok, false)
  assert.ok(result.error && result.error.length > 0)
})

test('preload exposes matchStatsLoad on matches:load and preserves the payload', () => {
  let exposed
  const calls = []
  const context = {
    require: (name) => {
      assert.equal(name, 'electron')
      return {
        contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api } },
        ipcRenderer: { invoke: async (...args) => { calls.push(args); return { ok: true } }, on() {}, removeListener() {} },
      }
    },
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.js'), 'utf8'), context)
  return exposed.matchStatsLoad({ mode: 'classic', count: 300, force: true }).then((result) => {
    assert.deepEqual(result, { ok: true })
    assert.deepEqual(calls, [['matches:load', { mode: 'classic', count: 300, force: true }]])
  })
})

test('preload exposes the M2 match channels, payloads and progress subscription', () => {
  let exposed
  const calls = []
  const context = {
    require: (name) => {
      assert.equal(name, 'electron')
      return {
        contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api } },
        ipcRenderer: {
          invoke: async (...args) => { calls.push(args); return { ok: true } },
          on() {}, removeListener() {},
        },
      }
    },
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.js'), 'utf8'), context)
  return Promise.all([
    exposed.matchGames({ mode: 'all', count: 300 }),
    exposed.matchGameDetail({ gameId: 123 }),
    exposed.matchAssets(),
    exposed.matchSync({ count: 1000 }),
    exposed.matchReportExport({}),
  ]).then(() => {
    assert.deepEqual(calls, [
      ['matches:games', { mode: 'all', count: 300 }],
      ['matches:game', { gameId: 123 }],
      ['matches:assets'],
      ['matches:sync', { count: 1000 }],
      ['matches:report:export', {}],
    ])
    const unsubscribe = exposed.onMatchSyncProgress(() => {})
    assert.equal(typeof unsubscribe, 'function')
    unsubscribe()
  })
})
