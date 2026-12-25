'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Module = require('node:module')
const { transformSync, buildSync } = require('esbuild')

function loadSource(relativePath, loader = 'js') {
  const filename = path.join(__dirname, '..', relativePath)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader, format: 'cjs', target: 'node18', jsx: 'automatic' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

function loadBundled(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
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
  assert.match(source, /\[client, mode, version, connected, statsCount\]/)
  assert.match(source, /if \(connected\) setSyncError\(''\)/)
  assert.match(source, /loadLocalStats\(client, \{ mode, count: statsCount \}\)/)
  assert.match(source, /loadTeammates\(client, \{ mode \}\)/)
})

test('claim and stats pages prefetch once connected instead of waiting for tab visibility', () => {
  const claim = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'ClaimPage.jsx'), 'utf8')
  assert.match(claim, /if \(connected && !data && !loadingRef\.current\) load\(false\)/)
  assert.match(claim, /const entering = !enteredRef\.current/)
  assert.match(claim, /load\(entering && !!data\)/)
  assert.equal(/if \(visible && connected && !data/.test(claim), false)

  const stats = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(stats, /\[client, connected, assets\]/)
  assert.match(stats, /\[client, mode, version, connected, statsCount\]/)
  assert.match(stats, /const requestId = \+\+requestRef\.current[\s\S]*?const firstLoad = !dataRef\.current/)
  assert.equal(/useEffect\(\(\) => \{\s*if \(!visible\) return undefined\s*const requestId/.test(stats), false)
})

test('指挥台固定按 1000 场统计，详细战绩才按默认加载局数拉取', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(page, /const statsCount = view === 'dashboard' \? MATCH_SAMPLE_COUNT : loadCount/)
  assert.match(page, /loadLocalStats\(client, \{ mode, count: statsCount \}\)/)
  assert.match(page, /loadGameList\(client, \{ mode, count: statsCount \}\)/)
  assert.match(page, /loadPlayerStats\(client, \{ puuid: target, mode, count: statsCount \}\)/)
  assert.match(page, /loadPlayerGames\(client, \{[\s\S]*?count: statsCount/)
  assert.match(page, /\[client, mode, version, connected, statsCount\]/)
  assert.match(page, /view === 'dashboard'[\s\S]*?战绩指挥台固定按最近最多 1000 场统计/)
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
  const damageColorMod = loadSource('src/lib/damageColor.js')
  const nameVisibilityMod = loadSource('src/lib/nameVisibility.js')
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('/lib/matchStats.js')) return matchStats
    if (request.endsWith('/lib/damageColor.js')) return damageColorMod
    if (request.endsWith('/lib/nameVisibility.js')) return nameVisibilityMod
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
        { puuid: 'self', gameName: '123', tagLine: '87166', championId: 164, teamId: 100, isSelf: true, kills: 10, deaths: 2, assists: 8, damageDealt: 32000, damageTaken: 15000 },
        { puuid: 'mate', gameName: '队友甲', tagLine: '1', championId: 103, teamId: 100, isSelf: false, kills: 4, deaths: 5, assists: 6, damageDealt: 18000, damageTaken: 28000 },
        { puuid: 'foe', gameName: '对手乙', tagLine: '2', championId: 22, teamId: 200, isSelf: false, kills: 2, deaths: 6, assists: 3, damageDealt: 21000, damageTaken: 30000 }
      ]
    }
    const assets = {
      champions: { 164: { name: '青钢影' }, 103: { name: '九尾妖狐' }, 22: { name: '寒冰射手' } },
      spells: { 4: { icon: 'spell4', name: '闪现' } },
      perks: { 8010: { icon: 'perk8010', name: '征服者' } },
      perkStyles: { 8100: { icon: 'style8100', name: '主宰' } },
    }
    const html = renderToStaticMarkup(React.createElement(Card, { row, assets, selfPuuid: 'self', expanded: false, onToggle: () => {} }))
    for (const text of ['青钢影', '投降', 'class="mc-kills">3<', 'class="mc-deaths">9<', 'class="mc-assists">6<', '15,044', '17%', '★ 伤害', '排位赛 单排/双排', '召唤师峡谷', '123', '队友甲', '对手乙', 'mc-card', 'mc-bgtint', 'mc-roster', 'mc-expand', 'mc-player-id', 'mc-player-kda', 'mc-player-dmg', '10/2/8', '4/5/6', '2/6/3', '32.0k', '18.0k', '21.0k', 'mc-stat-badge is-damage', 'mc-stat-badge is-taken', '全队最高伤害 32.0k', '全队最高承伤 28.0k', '全队最高伤害 21.0k', '全队最高承伤 30.0k']) {
      assert.ok(html.includes(text), `missing ${text}`)
    }
    assert.ok(/天前/.test(html), '应显示相对时间')
    assert.ok(html.includes('47%'), 'KDA 下方应显示参团率')
    assert.ok(html.includes('class="mc-player-dmg-num is-hot"'), '队内最高伤害使用金红渐变发光')
    assert.ok(html.includes('--dmg-ramp:linear-gradient(180deg,#ffe3a0 0%,#ff8155 52%,#ff3d3d 100%)'), '最高伤害使用金红渐变')
    assert.ok(html.includes('--dmg-glow:rgba(255, 92, 66, 0.62)'), '最高伤害带光晕')
    assert.ok(html.includes('font-weight:800'), '最高伤害加粗')
    assert.match(html, /style="color:rgb\(166,\s*107,\s*104\);font-weight:500"[^>]*>18\.0k</, '队内最低伤害为压暗的灰玫瑰红')
    assert.ok(html.includes('class="mc-player-dmg-bar"'), '伤害数字下方有热度条')
    assert.ok(html.includes('width:100%;background:linear-gradient(90deg,#ffd27a,#ff4d4d);box-shadow:0 0 6px rgba(255, 90, 60, 0.6)'), '最高伤害热度条满格并带光')
    assert.ok(html.includes('width:56%'), '最低伤害热度条按占比显示')
    const hiddenHtml = renderToStaticMarkup(
      React.createElement(
        nameVisibilityMod.ShowSummonerNameContext.Provider,
        { value: false },
        React.createElement(Card, { row, assets, selfPuuid: 'self', expanded: false, onToggle: () => {} })
      )
    )
    assert.match(hiddenHtml, /玩家[A-Z2-9]{4}/, '关闭显示后名单用随机代码遮住召唤师名')
    assert.ok(!hiddenHtml.includes('队友甲') && !hiddenHtml.includes('对手乙') && !hiddenHtml.includes('>123<'), '关闭显示后名单不含任何召唤师名')
    assert.ok(!hiddenHtml.includes('队友甲#1') && !hiddenHtml.includes('对手乙#2'), '关闭显示后悬停提示也不泄露召唤师名')
    assert.ok(hiddenHtml.includes('mc-player-dmg') && hiddenHtml.includes('10/2/8'), '隐藏名字不影响 KDA 与伤害展示')
  } finally {
    Module._load = originalLoad
  }
})

test('stats page splits detailed archive into its own view with paginated/filterable match cards', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  const log = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'MatchLogPanel.jsx'), 'utf8')
  const switcher = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'MatchViewSwitcher.jsx'), 'utf8')
  assert.match(switcher, /战绩指挥台/)
  assert.match(switcher, /详细战绩/)
  assert.equal(switcher.includes('当前对局'), false)
  assert.match(switcher, /rd-viewsw-thumb/)
  assert.match(switcher, /--rd-view-index/)
  assert.match(log, /PAGE_SIZE = 20/)
  assert.match(log, /rd-archive-bar/)
  assert.match(log, /rd-archive-pager/)
  assert.match(log, /renderGameCard/)
  assert.match(page, /<MatchViewSwitcher/)
  assert.match(page, /<MatchLogPanel/)
  assert.equal(page.includes('LiveGamePage'), false)
  assert.match(page, /rd-view-dashboard/)
  assert.match(page, /rd-view-archive/)
  assert.equal(page.includes('rd-view-live'), false)
  assert.match(page, /import MatchListCard from '\.\.\/components\/MatchListCard\.jsx'/)
})

test('mode tabs are ordered by recent activity and default to all modes', () => {
  const { orderMatchModes, MATCH_MODES } = loadSource('src/lib/matchStats.js')
  assert.deepEqual(orderMatchModes(['aram', 'solo', 'normal', 'flex']).map(([value]) => value), ['aram', 'solo', 'normal', 'flex'])
  assert.deepEqual(orderMatchModes(null).map(([value]) => value), ['normal', 'solo', 'flex', 'aram'])
  assert.deepEqual(orderMatchModes(['flex']).map(([value]) => value)[0], 'flex')
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  const modeSwitch = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'MatchModeSwitch.jsx'), 'utf8')
  assert.match(page, /useState\('all'\)/)
  assert.equal(/modeAutoPicked/.test(page), false, '首次进入不应自动跳到最常玩模式')
  assert.match(page, /modeOrderForTabs/)
  assert.match(modeSwitch, /rank\.get\(a\) \?\? 99\) - \(rank\.get\(b\) \?\? 99\)/)
  assert.match(modeSwitch, /const tabs = buildModeTabs\(modeOrder\)/)
  assert.match(modeSwitch, /return \['all', \.\.\.ordered\]/)
  assert.equal(new Set(MATCH_MODES.map(([value]) => value)).size, 4)
})

test('M3 time matrix adapts columns and omits empty 00–06 bucket', () => {
  const { buildTime } = loadBundled('src/lib/matchDeck.js')
  const cells = []
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let timeBucket = 0; timeBucket < 4; timeBucket += 1) {
      cells.push({ weekday, timeBucket, games: timeBucket === 0 ? 0 : (weekday === 0 && timeBucket === 3 ? 6 : 1), wins: timeBucket === 0 ? 0 : (weekday === 0 && timeBucket === 3 ? 4 : 0), losses: 0, winRate: 0 })
    }
  }
  const stats = {
    timeGrid: {
      timeBuckets: [
        { index: 0, label: '00:00-06:00', startHour: 0, endHour: 6 },
        { index: 1, label: '06:00-12:00', startHour: 6, endHour: 12 },
        { index: 2, label: '12:00-18:00', startHour: 12, endHour: 18 },
        { index: 3, label: '18:00-24:00', startHour: 18, endHour: 24 }
      ],
      weekdays: Array.from({ length: 7 }, (_, index) => ({ index, label: `周${index}` })),
      cells
    }
  }
  const time = buildTime(stats, 30, 0.5)
  assert.equal(time.activeBuckets.length, 3, '无对局的 00–06 列不应出现')
  assert.equal(time.activeBuckets.some((bucket) => bucket.index === 0), false)
  assert.equal(time.columns, 3)
  assert.equal(time.matrix[0].cells.length, 3)
})

test('M3 time panel is a single matrix with bottom/right totals, top-3 slots and text analysis', () => {
  const panel = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'TimePanel.jsx'), 'utf8')
  assert.equal(/不分周几/.test(panel), false, '不再提供单独的“不分周几”视图页签')
  assert.equal(/rd-time-toggle/.test(panel), false, '不再渲染独立视图切换器')
  assert.match(panel, /time\.activeBuckets\.map/)
  for (const text of [
    'rd-time-layout',
    'rd-time-side',
    'rd-col-total-head',
    '按日期',
    '按时段',
    'rd-heat-total',
    'rd-row-total',
    'rd-col-total',
    'rd-grand-total',
    'buildTimeTotals',
    '胜率前三',
    'TOP 3 TIME SLOTS',
    'rd-top3-list',
    'buildTopTimeSlots',
    'rd-inspector',
    'ANALYSIS · 单元格读数',
    'ANALYSIS · 时段分析',
    'buildTimeInspectorModel'
  ]) {
    assert.ok(panel.includes(text), `TimePanel missing ${text}`)
  }
  assert.equal(/rd-dist|时段分布|VOLUME \/ WIN|rd-summary-slots/.test(panel), false, '右侧不再使用旧分布条/汇总卡样式')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'deck', 'matches.css'), 'utf8')
  assert.match(css, /grid-template-columns: 44px repeat\(var\(--rd-cols, 3\), minmax\(0, 1fr\)\) minmax\(74px, 0\.85fr\)/)
  assert.match(css, /\.rd-time-layout\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1\.62fr\) minmax\(188px, 0\.88fr\)/)
  assert.match(css, /\.rd-heat-total\s*\{/)
  assert.match(css, /\.rd-top3-item\s*\{/)
  assert.match(css, /\.rd-inspector\s*\{/)
})

test('M3 time inspector, totals and top-3 slots follow sample-based conditional logic', () => {
  const { buildTimeInspectorModel, buildTimeTotals, buildTopTimeSlots, buildTime } = loadBundled('src/lib/matchDeck.js')
  const cells = []
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let timeBucket = 0; timeBucket < 4; timeBucket += 1) {
      const games = timeBucket === 0 ? 0 : 20
      const wins = timeBucket === 0 ? 0 : (weekday === 5 && timeBucket === 3 ? 16 : 10)
      cells.push({ weekday, weekdayLabel: `周${weekday}`, timeBucket, timeLabel: ['00:00-06:00', '06:00-12:00', '12:00-18:00', '18:00-24:00'][timeBucket], games, wins, losses: games - wins, winRate: games ? wins / games : 0 })
    }
  }
  const stats = {
    timeGrid: {
      timeBuckets: [
        { index: 0, label: '00:00-06:00', startHour: 0, endHour: 6 },
        { index: 1, label: '06:00-12:00', startHour: 6, endHour: 12 },
        { index: 2, label: '12:00-18:00', startHour: 12, endHour: 18 },
        { index: 3, label: '18:00-24:00', startHour: 18, endHour: 24 }
      ],
      weekdays: Array.from({ length: 7 }, (_, index) => ({ index, label: `周${index}` })),
      cells
    }
  }
  const time = buildTime(stats, 420, 0.5)
  const candidate =  time.candidate

  const candidateModel = buildTimeInspectorModel({ time, total: 420, baseline: 0.5, hovered: null })
  assert.equal(candidateModel.kind, 'candidate')
  assert.equal(candidateModel.tag.solid, true)
  assert.match(candidateModel.copy, /区间下界高于个人基线|仅作探索性提示/)
  assert.equal(candidateModel.facts.length, 3)
  assert.ok(candidateModel.facts.some((fact) => fact.label === '95% 区间'))

  const hoverStrong = { weekdayLabel: '周六', timeLabel: '18:00-24:00', games: 24, wins: 16, losses: 8, winRate: 2 / 3, delta: 16.7, sufficient: true, ci: { low: 0.53, high: 0.8 } }
  const hoverModel = buildTimeInspectorModel({ time, total: 420, baseline: 0.5, hovered: hoverStrong })
  assert.equal(hoverModel.kind, 'cell')
  assert.equal(hoverModel.headline, '66.7%')
  assert.equal(hoverModel.deltaTone, 'up')
  assert.match(hoverModel.copy, /较个人基线 50\.0% 高 16\.7 个百分点/)

  const hoverThin = { weekdayLabel: '周五', timeLabel: '06:00-12:00', games: 3, wins: 1, losses: 2, winRate: 1 / 3, delta: -16.7, sufficient: false, ci: { low: 0.06, high: 0.79 } }
  const thinModel = buildTimeInspectorModel({ time, total: 420, baseline: 0.5, hovered: hoverThin })
  assert.match(thinModel.copy, /样本不足 5 场/)
  assert.equal(thinModel.headlineTone, 'down')

  const mediumModel = buildTimeInspectorModel({ time, total: 420, baseline: 0.5, hovered: { ...hoverStrong, games: 10, wins: 5, losses: 5, winRate: 0.5, delta: 0, sufficient: true } })
  assert.match(mediumModel.copy, /样本 10 场，波动较大/)

  const emptyCellModel = buildTimeInspectorModel({ time, total: 420, baseline: 0.5, hovered: { weekdayLabel: '周一', timeLabel: '00:00-06:00', games: 0, wins: 0, losses: 0, winRate: null, delta: null, sufficient: false } })
  assert.equal(emptyCellModel.kind, 'cell-empty')
  assert.match(emptyCellModel.copy, /没有记录/)

  const noCandidateTime = { ...time, candidate: null, strongMatrix: false }
  const lowSampleModel = buildTimeInspectorModel({ time: noCandidateTime, total: 12, baseline: 0.5, hovered: null })
  assert.equal(lowSampleModel.kind, 'empty')
  assert.match(lowSampleModel.copy, /当前模式只有 12 场/)
  const strongNoCandidate = buildTimeInspectorModel({ time: { ...time, candidate: null, strongMatrix: true }, total: 120, baseline: 0.5, hovered: null })
  assert.match(strongNoCandidate.copy, /没有单格样本达到 15 场/)

  const totals = buildTimeTotals(time, 0.5)
  assert.equal(totals.rowTotals.length, 7)
  const saturday = totals.rowTotals.find((row) => row.weekday === 5)
  assert.equal(saturday.games, 60)
  assert.equal(saturday.wins, 36)
  assert.equal(saturday.winRate, 0.6)
  assert.equal(saturday.sufficient, true)
  assert.equal(totals.grand.games, 420)
  assert.ok(Math.abs(totals.grand.winRate - 216 / 420) < 1e-9)
  assert.ok(Math.abs(totals.grand.delta - (216 / 420 - 0.5) * 100) < 1e-9)

  const top = buildTopTimeSlots(time, { limit: 3, minGames: 15, baseline: 0.5 })
  assert.equal(top.length, 3)
  assert.equal(top[0].weekday, 5)
  assert.equal(top[0].timeBucket, 3)
  assert.equal(top[0].rank, 1)
  assert.match(top[0].shortLabel, /周5 · 18:00–24:00/)
  assert.equal(top[0].winRate, 0.8)
  assert.equal(top[0].games, 20)
  assert.ok(top.every((slot) => slot.games >= 15 && slot.rank >= 1 && slot.rank <= 3))
  assert.equal(new Set(top.map((slot) => slot.key)).size, 3)
  assert.deepEqual(
    { weekday: top[0].weekday, timeBucket: top[0].timeBucket },
    { weekday: candidate.weekday, timeBucket: candidate.timeBucket },
    '胜率前三第一名与右侧文本分析的候选时段保持一致'
  )
  const topWithLowSample = buildTopTimeSlots({ ...time, matrix: time.matrix.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, games: 10 })) })) }, { limit: 3, minGames: 15 })
  assert.equal(topWithLowSample.length, 0, '样本不足 15 场的时段不进入胜率前三')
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

test('M0–M6 components provide controls, module labels and no LP displays or sample selects', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
  const page = read('src/pages/MatchStatsPage.jsx')
  const files = [
    page,
    read('src/components/match/ScopeBar.jsx'),
    read('src/components/match/MetricsPanel.jsx'),
    read('src/components/match/TrendPanel.jsx'),
    read('src/components/match/TimePanel.jsx'),
    read('src/components/match/ChampionPanel.jsx'),
    read('src/components/match/TeammatesPanel.jsx'),
    read('src/components/match/MatchLogPanel.jsx'),
    read('src/components/match/MatchViewSwitcher.jsx')
  ].join('\n')
  for (const text of ['战绩指挥台', '核心指标', '状态走势', '时段节奏', '英雄池', '常驻队友', '对局日志', '导出 JSON', '生成分享图', '按星期', '胜率前三', '内鬼', '混子', '个百分点']) {
    assert.ok(files.includes(text), `missing ${text}`)
  }
  assert.equal(/LP 净变化|LpChip|lpSummary/.test(files), false, 'LP 净变化已移除')
  assert.equal(/<select[^>]*aria-label="(样本量|同步场数)"/.test(page), false)
  assert.match(page, /defaultLoadCount|loadCount/)
  assert.match(page, /mode, count: statsCount/)
})

test('mode slider includes 全部 plus four full-name modes and requests 1000 games per mode', () => {
  const { MATCH_MODES, MATCH_MODE_OPTIONS, MATCH_SAMPLE_COUNT } = loadSource('src/lib/matchStats.js')
  assert.deepEqual(MATCH_MODES, [['normal', '匹配'], ['solo', '单双'], ['flex', '灵活'], ['aram', '大乱斗']])
  assert.deepEqual(MATCH_MODE_OPTIONS, [['all', '全部'], ['normal', '匹配'], ['solo', '单双'], ['flex', '灵活'], ['aram', '大乱斗']])
  assert.equal(MATCH_SAMPLE_COUNT, 1000)
  const scope = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'ScopeBar.jsx'), 'utf8')
  const modeSwitch = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'MatchModeSwitch.jsx'), 'utf8')
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(modeSwitch, /role="tablist"/)
  assert.match(modeSwitch, /aria-label="模式"/)
  assert.match(modeSwitch, /const tabs = buildModeTabs\(modeOrder\)/)
  assert.match(modeSwitch, /return \['all', \.\.\.ordered\]/)
  assert.match(modeSwitch, /rd-mode/)
  assert.match(scope, /rd-scope-strip/)
  assert.match(page, /count: MATCH_SAMPLE_COUNT/)
  assert.match(page, /loadGameList\(client, \{ mode, count: statsCount \}\)/)
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'deck', 'matches.css'), 'utf8')
  assert.match(css, /\.rd-mode\.is-active/)
  assert.match(css, /\.rd-modes/)
})

test('mode switch keeps previous window under sampling overlay and reloads the selected mode', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')
  assert.match(source, /setSwitching\(true\)/)
  assert.match(source, /rd-dashboard' \+ \(switching \? ' is-sampling' : ''\)/)
  assert.match(source, /SAMPLING · 正在重新采样/)
  assert.match(source, /loadLocalStats\(client, \{ mode, count: statsCount \}\)/)
  assert.match(source, /if \(!firstLoad\)|if \(firstLoad\) setStatus\('loading'\)/)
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
  for (const channel of ['matches:load', 'matches:sync', 'matches:local', 'matches:duo', 'matches:games', 'matches:game', 'matches:assets', 'matches:export', 'matches:report:export', 'matches:player:stats', 'matches:player:games', 'matches:player:game', 'matches:player:profile', 'matches:player:summoners', 'matches:player:history']) {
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
    exposed.matchPlayerStats({ puuid: 'p1', mode: 'all' }),
    exposed.matchPlayerGames({ puuid: 'p1', mode: 'solo', viewerPuuid: 'me' }),
    exposed.matchPlayerGameDetail({ puuid: 'p1', gameId: 55 }),
    exposed.matchPlayerProfile({ puuid: 'p1' }),
    exposed.matchPlayerSummoners({ puuids: ['p1'] }),
    exposed.matchPlayerHistory({ puuid: 'p1' }),
  ]).then(() => {
    assert.deepEqual(calls, [
      ['matches:games', { mode: 'all', count: 300 }],
      ['matches:game', { gameId: 123 }],
      ['matches:assets'],
      ['matches:sync', { count: 1000 }],
      ['matches:report:export', {}],
      ['matches:player:stats', { puuid: 'p1', mode: 'all' }],
      ['matches:player:games', { puuid: 'p1', mode: 'solo', viewerPuuid: 'me' }],
      ['matches:player:game', { puuid: 'p1', gameId: 55 }],
      ['matches:player:profile', { puuid: 'p1' }],
      ['matches:player:summoners', { puuids: ['p1'] }],
      ['matches:player:history', { puuid: 'p1' }],
    ])
    const unsubscribe = exposed.onMatchSyncProgress(() => {})
    assert.equal(typeof unsubscribe, 'function')
    unsubscribe()
  })
})

test('同步文案区分头部增量、历史补足与常驻队友刷新阶段', () => {
  const { describeSyncStage, describeSyncResult } = loadSource('src/lib/matchStats.js')
  assert.match(describeSyncStage({ stage: 'scan', phase: 'head', requests: 1, scanned: 200 }), /增量同步最新对局[\s\S]*确认已追上缓存/)
  assert.match(describeSyncStage({ stage: 'scan', phase: 'backfill', scanned: 1200, modeCounts: { solo: 300, aram: 280 } }), /补足各模式独立窗口[\s\S]*单排\/双排 300/)
  assert.match(describeSyncStage({ stage: 'teammates', teammate: { stage: 'teammates-start', total: 3, skipped: 1 } }), /3 名常驻队友/)
  assert.match(describeSyncStage({ stage: 'teammates', teammate: { stage: 'teammate-start', name: '队友甲' } }), /队友甲/)
  const hiddenStage = describeSyncStage({ stage: 'teammates', teammate: { stage: 'teammate-start', name: '队友甲' } }, false)
  assert.match(hiddenStage, /玩家[A-Z2-9]{4}/)
  assert.ok(!hiddenStage.includes('队友甲'), '隐藏召唤师名后同步进度不显示队友名')
  assert.match(describeSyncResult({
    added: 2,
    updated: 1,
    stored: 1469,
    scanExhausted: true,
    modes: { solo: { mode: 'solo', stored: 469 }, aram: { mode: 'aram', stored: 1000 }, flex: { mode: 'flex', stored: 0 }, normal: { mode: 'normal', stored: 0 } }
  }), /新增 2 场[\s\S]*更新 1 场[\s\S]*单排\/双排 469 场[\s\S]*大乱斗 1000 场[\s\S]*源端全局历史（约 1000 场）已按模式归档/)
  assert.match(describeSyncResult({ added: 0, stored: 0, partial: true, modes: {} }), /历史窗口继续补足中/)
})

test('同步横幅区分警告态，界面口径说明源端仅提供约 1000 场全局历史且不再按模式补拉', () => {
  const scope = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'ScopeBar.jsx'), 'utf8')
  assert.match(scope, /rd-sync-banner' \+ \(syncError \? ' is-error' : \(!syncBusy && syncDone && syncDone\.warning \? ' is-warn' : ''\)\)/)
  assert.match(scope, /同步部分完成/)
  assert.match(scope, /syncDone && syncDone\.warning/)
  assert.match(scope, /国服接口只提供账号最近约 1000 场全局历史/)
  assert.match(scope, /每模式归档最近最多 1000 场历史/)
  const stats = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'matchStats.js'), 'utf8')
  assert.equal(/按模式补拉/.test(stats), false, '不再展示按模式补拉阶段文案')
})

test('召唤师名隐藏开关统一覆盖所有展示位置（顶栏、总览、战绩名单/详情、队友、Elo、分享图）', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
  const nv = loadSource('src/lib/nameVisibility.js')
  assert.match(nv.HIDDEN_SUMMONER_NAME, /^玩家[A-Z2-9]{4}$/)
  assert.equal(nv.summonerNameText(true, '甲#0001'), '甲#0001')
  assert.equal(nv.summonerNameText(true, '', '未知玩家'), '未知玩家')
  assert.match(nv.summonerNameText(false, '甲#0001'), /^玩家[A-Z2-9]{4}$/)
  assert.match(nv.hiddenNameCode('same'), /^玩家[A-Z2-9]{4}$/)
  assert.equal(nv.hiddenNameCode('same'), nv.hiddenNameCode('same'), '同一玩家在本次会话里代码保持稳定')

  const app = read('src/App.jsx')
  assert.match(app, /<ShowSummonerNameContext\.Provider value=\{showName\}>/)
  assert.match(app, /const \[showName, setShowName\] = useState\(true\)/)
  assert.match(app, /setShowName\(appSettings\.hideSummonerName !== true\)/, '隐藏昵称从统一设置恢复')
  assert.match(app, /updateSettings\(\{ hideSummonerName: !next \}\)/, '切换隐藏昵称时写入统一设置')
  assert.match(app, /className="name-hidden">\{hiddenNameCode\(summoner\.puuid \|\| summoner\.gameName \|\| 'self'\)\}/)
  const shell = read('src/styles/deck/shell.css')
  assert.match(shell, /\.cd-account-info b \.name-hidden \{/)
  assert.equal(/\.cd-account-info[^}]*\.name-hidden[^}]*display:\s*none/.test(shell), false, '隐藏昵称后仍应显示随机代码')

  const overview = read('src/pages/OverviewPage.jsx')
  assert.match(overview, /const showName = useShowSummonerName\(\)/)
  assert.match(overview, /summonerNameText\(showName, `\$\{sm\.gameName\}/)

  const card = read('src/components/MatchListCard.jsx')
  assert.match(card, /const showName = useShowSummonerName\(\)/)
  assert.match(card, /playerDisplayName\(player, assets, showName\)/)
  assert.match(card, /const nameTitle = showName/)
  assert.match(card, /title=\{showName \? \(player\.gameName \|\| ''\) : '召唤师名已隐藏'\}/)

  const detail = read('src/components/MatchGameDetail.jsx')
  assert.match(detail, /mg2-detail/)
  assert.match(detail, /mg2-tabs/)
  assert.match(detail, /adapted/)

  const teammates = read('src/components/match/TeammatesPanel.jsx')
  assert.match(teammates, /const showName = useShowSummonerName\(\)/)
  assert.match(teammates, /summonerNameText\(showName, progress\.name, '', progress\.puuid \|\| progress\.name\)/)
  assert.match(teammates, /summonerNameText\(showName, row\.name \|\| row\.gameName/)
  assert.match(teammates, /title=\{showName \? row\.name : '召唤师名已隐藏'\}/)

  const scope = read('src/components/match/ScopeBar.jsx')
  assert.match(scope, /describeSyncStage\(syncProgress, showName\)/)


  const elo = read('src/pages/EloLabPage.jsx')
  assert.match(elo, /summonerNameText\(showName, p\.name, '未知玩家', p\.puuid \|\| p\.name\)/)
  assert.match(elo, /title=\{showName \? p\.puuid : '召唤师名已隐藏'\}/)

  const stats = read('src/pages/MatchStatsPage.jsx')
  assert.match(stats, /client\.matchReportExport\(\{ hideNames: !showName \}\)/)
  const ipc = read('electron/match-stats-ipc.js')
  assert.match(ipc, /hideNames: !!options\?\.hideNames/)
})

test('战绩展开区页签与海克斯强化按阿卡丽逻辑：无符文隐藏符文页签，大乱斗总览用强化替代补刀', () => {
  const detail = fs.readFileSync(path.join(__dirname, '..', 'src/components/MatchGameDetail.jsx'), 'utf8')
  assert.match(detail, /const perksAvailable = useMemo/)
  assert.match(detail, /sel\.perk !== 0/)
  assert.match(detail, /if \(key === 'runes'\) return perksAvailable/)
  assert.match(detail, /const augmentSlots = useMemo/)
  assert.match(detail, /gameMode === 'CHERRY' \|\| gameMode === 'KIWI'/)
  assert.match(detail, /\(p\.augments \|\| \[\]\)\[5\]\) \? 6 : 5/)
  assert.match(detail, /augmentSlots > 0 \?/)
  assert.match(detail, /mg2-aug-pop/)
  const css = fs.readFileSync(path.join(__dirname, '..', 'src/styles/deck/matches.css'), 'utf8')
  assert.match(css, /\.mg2-aug-pop \{ position: fixed;/)
  assert.match(css, /\.mg2-augment\.is-gold img \{/)
})
