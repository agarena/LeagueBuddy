'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('总览页已从顶栏隐藏，AI 选皮肤顾问输入框迁到皮肤页右上角', () => {
  const app = read('src/App.jsx')
  assert.equal(app.includes("key: 'overview'"), false, '顶栏不再有总览页签')
  assert.equal(app.includes("label: '总览'"), false)
  assert.equal(app.includes('OverviewPage'), false, '总览页不再挂载')
  assert.equal(app.includes("tab === 'overview'"), false)
  assert.ok(app.includes("{ key: 'skins', label: '皮肤' }"))
  assert.match(app, /TABS\.some\(\(x\) => x\.key === INIT_TAB\) \? INIT_TAB : 'client'/, '默认页签回落到客户端页')

  const store = read('src/pages/StorePage.jsx')
  assert.ok(store.includes("import SkinAdvisorBox from '../components/SkinAdvisorBox.jsx'"))
  assert.ok(store.includes('<SkinAdvisorBox'))
  assert.ok(store.includes('variant="compact"'))
  assert.ok(store.indexOf('SkinAdvisorBox') < store.indexOf('actions={') + 200, '顾问输入框在 PageHead 右上角 actions 区')
  const advisor = read('src/components/SkinAdvisorBox.jsx')
  for (const text of ['AI 选皮肤顾问', 'skin-advisor-compact', 'skin-advisor-input', 'skin-advisor-send', 'skinParse', 'importPlan', 'AnalysisModal', 'onAnalyze', 'onOpenSkins']) {
    assert.ok(advisor.includes(text), `SkinAdvisorBox missing ${text}`)
  }
  assert.match(app, /onOpenSkins=\{openSkinsFromPlan\}/)
  assert.match(app, /const openSkinsFromPlan = useCallback\(\(pid\) => \{/)
})

test('顶栏新增统一刷新按钮，各页面移除单独刷新入口并响应 refreshToken', () => {
  const app = read('src/App.jsx')
  assert.match(app, /cd-refresh-all/)
  assert.match(app, /title="刷新全部数据/)
  assert.match(app, /refreshEverything/)
  assert.match(app, /setRefreshToken\(\(value\) => value \+ 1\)/)
  assert.match(app, /refreshAll\(true\)/)
  assert.ok((app.match(/refreshToken=\{refreshToken\}/g) || []).length >= 6, '各数据页都收到 refreshToken')
  const refreshUsages = app.match(/IconRefresh size=\{15\}/g) || []
  assert.equal(refreshUsages.length, 1, '顶栏只保留一个全局刷新按钮')
  assert.equal(app.includes('title="刷新数据"'), false, '旧的顶栏刷新按钮已移走')
  const shell = read('src/styles/deck/shell.css')
  assert.match(shell, /\.cd-icon-btn\.cd-refresh-all/)
  const skinsCss = read('src/styles/deck/skins.css')
  assert.match(skinsCss, /\.skin-advisor-compact/)
  assert.match(skinsCss, /\.skin-advisor-input/)

  const store = read('src/pages/StorePage.jsx')
  assert.equal(store.includes('同步藏品'), false)
  assert.match(store, /refreshToken = 0/)
  assert.match(store, /if \(!refreshToken\) return/)
  assert.match(store, /setReloadTick\(\(n\) => n \+ 1\)/)

  const loot = read('src/pages/LootPage.jsx')
  assert.match(loot, /refreshToken = 0/)
  assert.match(loot, /if \(!refreshToken\) return/)
  assert.equal(/> 刷新</.test(loot), false, '战利品页头不再有刷新按钮')

  const claim = read('src/pages/ClaimPage.jsx')
  assert.match(claim, /refreshToken = 0/)
  assert.match(claim, /refreshGame\(''\)/)
  assert.equal(claim.includes('可单独刷新'), false)
  assert.equal(claim.includes('IconRefresh'), false)

  const be = read('src/pages/BlueEssencePage.jsx')
  assert.match(be, /refreshToken = 0/)
  assert.equal(be.includes('刷新商城'), false)
  assert.equal(be.includes('IconRefresh'), false)

  const scope = read('src/components/match/ScopeBar.jsx')
  assert.equal(scope.includes('同步战绩'), false)
  assert.equal(scope.includes('立即同步'), false)
  assert.match(scope, /点顶栏「刷新」/)
  const stats = read('src/pages/MatchStatsPage.jsx')
  assert.match(stats, /refreshToken = 0/)
  assert.match(stats, /runSync\(\{ manual: true \}\)/)

  const plan = read('src/pages/PlanPage.jsx')
  assert.match(plan, /refreshToken = 0/)
  const activity = read('src/pages/ActivityPage.jsx')
  assert.match(activity, /refreshToken = 0/)
  assert.equal(activity.includes('act-refresh'), false)
  const claim2 = read('src/pages/ClaimPage.jsx')
  assert.ok(claim2.includes('<ActivityPage refreshToken={refreshToken} />'))
})

test('战绩页顶部范围面板隐藏，导出 JSON / 分享图 / Elo 实验室入口屏蔽，各数据源上报刷新状态', () => {
  const stats = read('src/pages/MatchStatsPage.jsx')
  assert.equal(stats.includes('ScopeBar'), false, '不再渲染范围面板 / 导出 / 分享 / Elo 按钮')
  assert.equal(stats.includes('renderScope'), false)
  assert.equal(stats.includes('EloLabPage'), false, 'Elo 实验室入口已屏蔽')
  assert.equal(stats.includes('showElo'), false)
  assert.ok(fs.existsSync(path.join(ROOT, 'src/components/match/ScopeBar.jsx')), 'ScopeBar 文件保留待后续清理')
  assert.ok(fs.existsSync(path.join(ROOT, 'src/pages/EloLabPage.jsx')), 'EloLabPage 文件保留待后续清理')
  assert.match(stats, /reportRefresh\('stats'/)

  const app = read('src/App.jsx')
  for (const text of ['REFRESH_SOURCES', 'formatRefreshTime', 'subscribeRefresh', 'getRefreshSnapshot', 'cd-refresh-pop', "reportRefresh('collection'"]) {
    assert.ok(app.includes(text), `App missing ${text}`)
  }
  const shell = read('src/styles/deck/shell.css')
  assert.match(shell, /\.cd-refresh-pop/)
  assert.match(shell, /\.cd-refresh-wrap:hover \.cd-refresh-pop/)

  assert.ok(read('src/pages/StorePage.jsx').includes("reportRefresh('skins'"))
  assert.ok(read('src/pages/LootPage.jsx').includes("reportRefresh('loot'"))
  assert.ok(read('src/pages/ClaimPage.jsx').includes("reportRefresh('claim'"))
  assert.ok(read('src/pages/BlueEssencePage.jsx').includes("reportRefresh('blueEssence'"))
  assert.ok(read('src/pages/PlanPage.jsx').includes("reportRefresh('plans'"))

  const agents = read('AGENTS.md')
  assert.ok(agents.includes('已屏蔽 / 暂缓功能'))
  for (const text of ['导出 JSON', '生成分享图', 'Elo 实验室', '封号查询']) {
    assert.ok(agents.includes(text), `AGENTS.md 记录缺少 ${text}`)
  }
})

test('刷新状态工具：上报、订阅、频率清单与时间格式化', () => {
  const { transformSync } = require('esbuild')
  const Module = require('node:module')
  const full = path.join(ROOT, 'src/lib/refreshStatus.js')
  const { code } = transformSync(fs.readFileSync(full, 'utf8'), { loader: 'js', format: 'cjs', target: 'node18' })
  const loaded = new Module(full, module)
  loaded.filename = full
  loaded.paths = Module._nodeModulePaths(path.dirname(full))
  loaded._compile(code, full)
  const mod = loaded.exports

  assert.deepEqual(mod.REFRESH_SOURCES.map((s) => s.key), ['collection', 'skins', 'loot', 'claim', 'blueEssence', 'stats', 'plans'])
  for (const source of mod.REFRESH_SOURCES) {
    assert.ok(source.label && source.frequency, '每项都有名称和刷新频率')
  }
  const seen = []
  const off = mod.subscribeRefresh((entry, snapshot) => seen.push({ entry, snapshot }))
  mod.reportRefresh('loot', { ok: true, note: '12 项战利品' })
  mod.reportRefresh('stats', { ok: false, note: '同步失败' })
  off()
  mod.reportRefresh('plans', { ok: true, note: '3 个方案' })
  assert.equal(seen.length, 2)
  assert.equal(seen[0].entry.source, 'loot')
  assert.equal(seen[0].snapshot.loot.note, '12 项战利品')
  assert.equal(seen[1].snapshot.stats.ok, false)
  const snapshot = mod.getRefreshSnapshot()
  assert.equal(snapshot.plans.note, '3 个方案')
  assert.equal(snapshot.loot.ok, true)
  assert.equal(typeof snapshot.loot.at, 'number')

  const now = new Date(2026, 11, 23, 15, 30, 0).getTime()
  const today = new Date(2026, 11, 23, 9, 5, 7).getTime()
  const other = new Date(2026, 11, 22, 23, 59, 59).getTime()
  assert.equal(mod.formatRefreshTime(today, now), '今天 09:05:07')
  assert.equal(mod.formatRefreshTime(other, now), '12-22 23:59:59')
  assert.equal(mod.formatRefreshTime(0, now), '从未刷新')
})
