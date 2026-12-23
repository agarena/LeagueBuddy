'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('战绩视图切换复用缓存，不重复读本地对局库', () => {
  const page = read('src/pages/MatchStatsPage.jsx')
  assert.match(page, /selfCacheRef = useRef\(new Map\(\)\)/)
  assert.match(page, /const cacheKey = `\$\{version\}\|\$\{mode\}\|\$\{statsCount\}`/)
  assert.match(page, /if \(cached\) \{/)
  assert.match(page, /selfCacheRef\.current\.set\(cacheKey, \{ stats: statsResult, games, teammates: teammatesResult \}\)/)
  assert.match(page, /后台预取详细战绩默认场数/)
  // 查看他人时缓存键不再按视图区分，切视图不再整页重新加载
  assert.match(page, /const dataKey = `\$\{target\}\|\$\{mode\}`/)
  const css = read('src/styles/deck/matches.css')
  assert.equal(/will-change:\s*transform,\s*opacity/.test(css), false, '避免整页合成层导致切换卡顿')
})

test('详细战绩收窄居中，单场展开面板使用 Command Deck 风格', () => {
  const css = read('src/styles/deck/matches.css')
  assert.match(css, /\.rd-archive-shell \{[\s\S]*?max-width: 1320px;[\s\S]*?margin: 0 auto;/)
  for (const selector of ['.rd-page .mg-detail', '.rd-page .mg-teams', '.rd-page .mg-team-head', '.rd-page .mg-team .mg-player', '.rd-page .mg-player-stats']) {
    assert.ok(css.includes(selector), `matches.css missing ${selector}`)
  }
  const detail = read('src/components/MatchGameDetail.jsx')
  assert.match(detail, /className="mg-teams"/)
  assert.match(detail, /className="mg-team-body"/)
})
