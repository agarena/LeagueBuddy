'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('切页签时隐藏页面不跟着重渲染（页面 memo + 稳定回调）', () => {
  const app = read('src/App.jsx')
  for (const name of ['ClientPageMemo', 'SkinsPageMemo', 'LootPageMemo', 'MatchStatsPageMemo', 'BanQueryPageMemo', 'BlueEssencePageMemo', 'DailyCheckinMemo']) {
    assert.ok(app.includes(`const ${name}`), `App missing ${name}`)
    assert.ok(app.includes(`<${name}`), `App not rendering ${name}`)
  }
  assert.match(app, /const handleRefreshAll = useCallback/)
  assert.match(app, /const handleElevate = useCallback/)
  assert.match(app, /const onAutoSwitch = useCallback/)
  assert.match(app, /const handleOpenPlans = useCallback/)
  assert.match(app, /const openSkinsFromPlan = useCallback/)
})

test('切回页面不重复拉数据：客户端素材/好友、蓝色精粹、收藏、战绩自动同步都有节流', () => {
  const client = read('src/pages/ClientPage.jsx')
  assert.match(client, /assetsAtRef/)
  assert.match(client, /friendsAtRef/)
  assert.match(client, /now - assetsAtRef\.current > 300000/)
  assert.match(client, /now - friendsAtRef\.current > 300000/)

  const be = read('src/pages/BlueEssencePage.jsx')
  assert.match(be, /fetchedAtRef/)
  assert.match(be, /Date\.now\(\) - fetchedAtRef\.current > 60000/)

  const ban = read('src/pages/BanQueryPage.jsx')
  assert.match(ban, /favoritesAtRef/)
  assert.match(ban, /Date\.now\(\) - favoritesAtRef\.current > 60000/)
  assert.match(ban, /favoritesBusyRef/)

  // 手动刷新绕过 TTL：客户端素材/好友与封号收藏都监听 refreshToken 强制重读
  const app = read('src/App.jsx')
  assert.match(app, /<ClientPageMemo[\s\S]*?refreshToken=\{refreshToken\}/)
  assert.match(app, /<BanQueryPageMemo[^>]*refreshToken=\{refreshToken\}/)
  assert.match(client, /const force = refreshToken !== refreshTokenRef\.current/)
  assert.match(client, /assetsBusyRef/)
  assert.match(client, /friendsBusyRef/)
  assert.match(ban, /if \(!refreshToken\) return/)
  assert.match(ban, /favoritesAtRef\.current = 0/)
  assert.match(be, /loadingRef/)

  const stats = read('src/pages/MatchStatsPage.jsx')
  assert.match(stats, /lastAutoSyncRef/)
  assert.match(stats, /Date\.now\(\) - lastAutoSyncRef\.current < 5 \* 60 \* 1000/)
})

test('展开单场战绩只重绘对应卡片', () => {
  const card = read('src/components/MatchListCard.jsx')
  assert.match(card, /export default memo\(MatchListCard\)/)
  assert.match(card, /onToggle\(row\.gameId\)/)
  const page = read('src/pages/MatchStatsPage.jsx')
  assert.match(page, /const EMPTY_DETAIL_STATE = \{ loading: false, error: '' \}/)
  assert.match(page, /onToggle=\{toggleGame\}/)
  assert.match(page, /onRetryDetail=\{retryDetail\}/)
  assert.equal(/onToggle=\{\(\) => toggleGame\(row\.gameId\)\}/.test(page), false)
})

test('滚动条监听不再每帧遍历整棵命中栈；低配模式关闭毛玻璃和装饰动画', () => {
  const hover = read('src/lib/scrollbarHover.js')
  assert.match(hover, /doc\.elementFromPoint/)
  assert.match(hover, /el\.parentElement/)
  const app = read('src/App.jsx')
  assert.match(app, /classList\.toggle\('low-spec', low\)/)
  const base = read('src/styles/deck/base.css')
  assert.match(base, /\.low-spec \.lb-glass/)
  assert.match(base, /backdrop-filter: none !important/)
  const flow = read('src/styles/deck/flow.css')
  assert.match(flow, /\.lb-glass \{[^}]*backdrop-filter: blur\(6px\)/)
})
