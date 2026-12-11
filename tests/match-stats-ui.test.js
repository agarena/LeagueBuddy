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

test('heatmap keeps all 28 slots and marks empty and insufficient samples', () => {
  const { buildHeatmapData } = loadSource('src/lib/matchStats.js')
  const data = buildHeatmapData(grid, 5)
  assert.equal(data.yLabels.length, 7)
  assert.equal(data.xLabels.length, 4)
  assert.equal(data.datasets[0].data.length, 28)
  assert.deepEqual(data.datasets[0].data[3], {
    x: '18:00-24:00', y: '周0', games: 6, wins: 4, losses: 2, winRate: 4 / 6, sampleSufficient: true,
    backgroundColor: 'hsl(145 45% 28%)',
  })
  assert.equal(data.datasets[0].data[0].sampleSufficient, false)
  assert.equal(data.datasets[0].data[0].backgroundColor, '#1b2230')
  assert.match(heatmapTooltipText({ raw: data.datasets[0].data[3] }, 5), /胜率 66\.7%[\s\S]*6 场[\s\S]*4 胜 2 负/)
  assert.match(heatmapTooltipText({ raw: data.datasets[0].data[0] }, 5), /样本不足[\s\S]*至少 5 场/)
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

test('page renders controls, section labels, summary cards and accessible chart fallbacks', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  globalThis.window = { lol: {} }
  const matchStats = loadSource('src/lib/matchStats.js')

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('/lib/matchStats.js')) return matchStats
    return originalLoad.call(this, request, parent, isMain)
  }
  let MatchStatsPage
  let html
  try {
    MatchStatsPage = loadSource('src/pages/MatchStatsPage.jsx', 'jsx').default
    const stats = { summary: { games: 10, wins: 6, losses: 4, winRate: 0.6 }, modes: [], teammates: [], timeGrid: grid, recommendation: grid.cells[3] }
    html = renderToStaticMarkup(React.createElement(MatchStatsPage, { api: { matchStatsLoad: async () => ({ ok: true, data: stats }) } }))
  } finally { Module._load = originalLoad }
  for (const text of ['战绩统计', '全部', '经典', '排位', '匹配', '大乱斗', '300', '500', '750', '1000', '刷新', '有效对局', '胜场', '败场', '胜率', '7×4 时段热力图', '模式胜率', '组队胜率', '同队场次', '推荐时段']) {
    assert.ok(html.includes(text), `missing ${text}`)
  }
})

test('page clears previous stats when filter and manual refresh requests start', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'MatchStatsPage.jsx'), 'utf8')

  const requestStarts = source.match(/setStatus\('loading'\)[\s\S]*?loadMatchStatsData\(/g) || []
  assert.equal(requestStarts.length, 2)
  for (const requestStart of requestStarts) assert.match(requestStart, /setData\(null\)/)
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
  assert.match(source, /<MatchStatsPage[\s\S]*?visible=\{tab === 'stats'\}/)
})

test('match IPC registers through the main handle wrapper and forwards Task 2 options', async () => {
  const { registerMatchStatsIpc } = require('../electron/match-stats-ipc')
  const calls = []
  let handler
  const handle = (channel, fn) => {
    assert.equal(channel, 'matches:load')
    handler = async (_event, ...args) => {
      try { return { ok: true, data: await fn(...args) } } catch (error) {
        return { ok: false, error: error.message, code: error.code, status: 0 }
      }
    }
  }
  const data = { summary: { games: 3 } }
  registerMatchStatsIpc(handle, { loadMatchStats: async (options) => { calls.push(options); return data } })
  assert.deepEqual(await handler({}, { mode: 'aram', count: 750, force: true }), { ok: true, data })
  assert.deepEqual(calls, [{ mode: 'aram', count: 750, force: true }])
  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8')
  assert.match(mainSource, /registerMatchStatsIpc\(handle\)/)
})

test('IPC handler wraps loader errors instead of rejecting', async () => {
  const { registerMatchStatsIpc } = require('../electron/match-stats-ipc')
  let handler
  const handle = (channel, fn) => {
    assert.equal(channel, 'matches:load')
    handler = async (_event, ...args) => {
      try { return { ok: true, data: await fn(...args) } } catch (error) {
        return { ok: false, error: error.message, code: error.code, status: 0 }
      }
    }
  }
  registerMatchStatsIpc(handle, { loadMatchStats: async () => { throw Object.assign(new Error('未检测到客户端'), { code: 'NO_CLIENT' }) } })
  assert.deepEqual(await handler({}, {}), { ok: false, error: '未检测到客户端', code: 'NO_CLIENT', status: 0 })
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
