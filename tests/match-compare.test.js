'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync, buildSync } = require('esbuild')

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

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
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', external: ['react', 'react/jsx-runtime', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('currentTimeSlot maps Shanghai weekday/hour to the time matrix and compareWinRateText is readable', () => {
  const deck = loadBundled('src/lib/matchDeck.js')
  const slot = deck.currentTimeSlot(new Date('2026-12-20T12:30:00+08:00'))
  assert.deepEqual(
    { weekday: slot.weekday, weekdayLabel: slot.weekdayLabel, timeBucket: slot.timeBucket, timeLabel: slot.timeLabel },
    { weekday: 6, weekdayLabel: '周日', timeBucket: 2, timeLabel: '12:00-18:00' }
  )
  const early = deck.currentTimeSlot(new Date('2026-12-21T05:30:00+08:00'))
  assert.equal(early.weekday, 0)
  assert.equal(early.timeBucket, 0)
  const late = deck.currentTimeSlot(new Date('2026-12-21T23:10:00+08:00'))
  assert.equal(late.weekday, 0)
  assert.equal(late.timeBucket, 3)
  assert.equal(deck.compareWinRateText(0.55, 0.52), '高于对方 3.0 个百分点')
  assert.equal(deck.compareWinRateText(0.5, 0.52), '低于对方 2.0 个百分点')
  assert.equal(deck.compareWinRateText(0.5, 0.5), '与对方持平')
})

test('time matrix marks the current weekday + bucket cell once with the 当前 badge', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const deck = loadBundled('src/lib/matchDeck.js')
  const TimePanel = loadBundled('src/components/match/TimePanel.jsx').default
  const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((label, index) => ({ index, label }))
  const buckets = [
    { index: 0, label: '00:00-06:00', startHour: 0, endHour: 6 },
    { index: 1, label: '06:00-12:00', startHour: 6, endHour: 12 },
    { index: 2, label: '12:00-18:00', startHour: 12, endHour: 18 },
    { index: 3, label: '18:00-24:00', startHour: 18, endHour: 24 },
  ]
  const cells = []
  for (const day of weekdays) {
    for (const bucket of buckets) {
      cells.push({ weekday: day.index, weekdayLabel: day.label, timeBucket: bucket.index, timeLabel: bucket.label, games: 1, wins: 1, losses: 0, winRate: 1 })
    }
  }
  const stats = { timeGrid: { timeZone: 'Asia/Shanghai', weekdays, timeBuckets: buckets, cells } }
  const total = cells.length
  const time = deck.buildTime(stats, total, 1)
  const now = new Date('2026-12-20T12:30:00+08:00')
  const html = renderToStaticMarkup(React.createElement(TimePanel, {
    dash: { time, baseline: 1, total },
    mode: 'all',
    now,
  }))
  assert.equal((html.match(/class="rd-cell-current"/g) || []).length, 1, '当前时段标记只出现一次')
  assert.match(html, /aria-label="周日 12:00-18:00，1 场，胜率 100\.0%（当前时段）"/)
  assert.match(html, /当前 周日 12:00-18:00/)
})

test('viewing others adds self comparison to M1 win rate and M2 trend, plus current-slot marker in M3', () => {
  const page = read('src/pages/MatchStatsPage.jsx')
  const metrics = read('src/components/match/MetricsPanel.jsx')
  const trend = read('src/components/match/TrendPanel.jsx')
  const time = read('src/components/match/TimePanel.jsx')
  const css = read('src/styles/deck/matches.css')

  assert.match(page, /const \[selfCompare, setSelfCompare\] = useState\(null\)/)
  assert.match(page, /loadLocalStats\(client, \{ mode, count: MATCH_SAMPLE_COUNT \}\)/)
  assert.match(page, /loadGameList\(client, \{ mode, count: MATCH_SAMPLE_COUNT \}\)/)
  assert.match(page, /const selfCompareDash = useMemo/)
  assert.match(page, /<MetricsPanel dash=\{dash\} compare=\{selfCompareDash\} \/>/)
  assert.match(page, /<TrendPanel dash=\{dash\} compare=\{selfCompareDash\} \/>/)

  assert.match(metrics, /export default function MetricsPanel\(\{ dash, compare = null \}\)/)
  assert.match(metrics, /rd-compare-chip is-me/)
  assert.match(metrics, /rd-winbar-me/)
  assert.match(metrics, /rd-submetric-me/)
  assert.match(metrics, /compareWinRateText\(mine\.baseline, baseline\)/)

  assert.match(trend, /export default function TrendPanel\(\{ dash, compare = null \}\)/)
  assert.match(trend, /rd-compare-strip/)
  assert.match(trend, /rd-chart-line-me/)
  assert.match(trend, /rd-chart-base-me/)
  assert.match(trend, /rd-compare-me/)
  assert.match(trend, /rd-chart-tip-me/)

  assert.match(time, /currentTimeSlot/)
  assert.match(time, /isCurrent/)
  assert.match(time, /rd-cell-current/)
  assert.match(css, /\.rd-cell-current\s*\{/)
  assert.match(css, /\.rd-winbar-me\s*\{/)
  assert.match(css, /\.rd-chart-line-me\s*\{/)
  assert.match(css, /\.rd-compare-strip\s*\{/)
})

test('M1 and M2 render self comparison only when a compare dashboard is supplied', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const MetricsPanel = loadBundled('src/components/match/MetricsPanel.jsx').default
  const TrendPanel = loadBundled('src/components/match/TrendPanel.jsx').default

  const metricsDash = { baseline: 0.5, summary: { wins: 5, losses: 5 }, total: 10, kdaRatio: 2, avgKp: 0.5, avgDamageShare: 0.2 }
  const metricsCompare = { total: 10, baseline: 0.6, kdaRatio: 3, avgKp: 0.7, avgDamageShare: 0.25 }
  const metricsPlain = renderToStaticMarkup(React.createElement(MetricsPanel, { dash: metricsDash }))
  assert.equal(metricsPlain.includes('rd-compare-chip'), false)
  assert.equal(metricsPlain.includes('rd-winbar-me'), false)
  const metricsCompared = renderToStaticMarkup(React.createElement(MetricsPanel, { dash: metricsDash, compare: metricsCompare }))
  assert.match(metricsCompared, /rd-compare-chip is-me/)
  assert.match(metricsCompared, /我 <b>60\.0%<\/b>/)
  assert.match(metricsCompared, /高于对方 10\.0 个百分点/)
  assert.match(metricsCompared, /class="rd-winbar-me"/)
  assert.match(metricsCompared, /class="rd-submetric-me"/)

  const mkRolling = (rate) => ({
    mode: 'line',
    windowSize: 10,
    total: 30,
    points: [
      { index: 0, games: 10, wins: Math.round(rate * 10), losses: 10 - Math.round(rate * 10), winRate: rate, creation: 2000, fromCreation: 1000 },
      { index: 1, games: 10, wins: Math.round(rate * 10), losses: 10 - Math.round(rate * 10), winRate: rate, creation: 3000, fromCreation: 2000 },
    ],
    domain: { lo: 0.4, hi: 0.7 },
  })
  const trendDash = {
    rolling: mkRolling(0.5),
    baseline: 0.5,
    recent10: { games: 10, wins: 5, losses: 5, winRate: 0.5 },
    recent20: { games: 20, wins: 10, losses: 10, winRate: 0.5 },
    prev20: null,
    streak: { type: 'win', count: 2 },
    total: 30,
  }
  const trendCompare = {
    rolling: mkRolling(0.6),
    baseline: 0.6,
    recent10: { games: 10, wins: 6, losses: 4, winRate: 0.6 },
    recent20: { games: 20, wins: 12, losses: 8, winRate: 0.6 },
    prev20: null,
    streak: { type: 'loss', count: 1 },
    total: 30,
  }
  const trendPlain = renderToStaticMarkup(React.createElement(TrendPanel, { dash: trendDash }))
  assert.equal(trendPlain.includes('rd-compare-strip'), false)
  assert.equal(trendPlain.includes('rd-chart-line-me'), false)
  const trendCompared = renderToStaticMarkup(React.createElement(TrendPanel, { dash: trendDash, compare: trendCompare }))
  assert.match(trendCompared, /rd-compare-strip/)
  assert.match(trendCompared, /对比我的情况/)
  assert.match(trendCompared, /我 <b>60\.0%<\/b>/)
  assert.match(trendCompared, /高于对方 10\.0 个百分点/)
  assert.match(trendCompared, /class="rd-chart-line-me"/)
  assert.match(trendCompared, /class="rd-chart-base-me"/)
  assert.match(trendCompared, /我基线 60\.0%/)
  assert.match(trendCompared, /我 6 胜 4 负 · 60\.0%/)
  assert.match(trendCompared, /我 1 连败/)
})
