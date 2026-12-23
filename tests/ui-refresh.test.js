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
  assert.match(app, /onOpenSkins=\{\(pid\) => \{ setPlanFilter\(pid\); setTab\('skins'\) \}\}/)
})

test('顶栏新增统一刷新按钮，各页面移除单独刷新入口并响应 refreshToken', () => {
  const app = read('src/App.jsx')
  assert.match(app, /cd-refresh-all/)
  assert.match(app, /title="刷新全部数据"/)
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
