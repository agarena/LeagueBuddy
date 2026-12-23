'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('总览页使用 Command Deck KPI 与收藏缺口结构，并保留全部原有流程', () => {
  const source = read('src/pages/OverviewPage.jsx')
  for (const text of ['皮肤收藏率', '英雄覆盖', '零皮肤英雄', '高阶缺口', '收藏缺口', '常玩英雄', 'AI 选皮肤顾问', 'ov-kpis', 'cd-panel', 'AnalysisModal', 'onAnalyze', 'window.lol.importPlan', 'window.lol.skinParse', 'onOpenSkins']) {
    assert.ok(source.includes(text), `OverviewPage missing ${text}`)
  }
  assert.match(source, /ChampIconRow/)
  assert.match(source, /FavCard/)
  assert.match(source, /handleImage/)
  assert.match(source, /import LoadingState from '\.\.\/components\/LoadingState\.jsx'/)
  assert.match(source, /if \(status && status\.connected\) \{\s*return <LoadingState/)
  assert.match(source, /setParsing\(true\)\s*\n\s*setImgNote\(''\)/)
})

test('战绩同步完成横幅不重复提示，进页签自动增量同步并串联队友刷新', () => {
  const scope = read('src/components/match/ScopeBar.jsx')
  assert.match(scope, /四模式独立窗口已更新/)
  assert.match(scope, /本模式 \$\{windowInfo\.count\}\/\$\{windowInfo\.limit\} 场/)
  assert.equal(/describeSyncStage\(syncBusy \? syncProgress : \{ stage: 'done' \}\)/.test(scope), false)
  const page = read('src/pages/MatchStatsPage.jsx')
  assert.match(page, /if \(!visible \|\| switching \|\| status !== 'success' \|\| !teammatesDoc/)
  assert.match(page, /teammatesDoc\.mode !== mode/)
  assert.match(page, /\[visible, switching, status, mode, version, teammatesDoc, client, runTeammateSync, soloState\.busy\]/)
  assert.match(page, /runSync\(\{ auto: true \}\)/, '进入页签自动触发增量同步')
  assert.match(page, /if \(!visible \|\| !connected \|\| !client \|\| typeof client\.matchSync !== 'function'\)/)
  assert.match(page, /setSyncProgress\(\{ stage: 'teammates'/, '主同步完成后广播队友刷新阶段')
  assert.match(page, /await runTeammateSync\(manual\)/, '手动刷新同时刷新常驻队友单排数据')
})

test('未连接引导使用 Command Deck 面板并正确渲染强调文案', () => {
  const source = read('src/components/NotConnected.jsx')
  assert.equal(source.includes('**'), false, '不能把 markdown 星号当文案显示')
  for (const text of ['nc-card', 'nc-head', 'nc-step-num', 'nc-step-text', '<b>大厅界面</b>', '<b>自动连接</b>', '启动 WeGame', '选择 WeGame 位置', 'cd-eyebrow']) {
    assert.ok(source.includes(text), `NotConnected missing ${text}`)
  }
  assert.match(source, /const initialConnecting = !status/)
  assert.match(source, /正在连接客户端…/)
  assert.equal(source.includes('刷新连接'), false, '不能出现手动刷新连接按钮')
  assert.equal(source.includes('重新连接'), false, '不能出现手动重新连接按钮')
  assert.equal(source.includes('重新检测'), false, '不能出现手动重新检测入口')
  const app = read('src/App.jsx')
  assert.match(app, /statusRef\.current = next/)
  assert.match(app, /onLcuStatus/)
  assert.match(app, /if \(!next \|\| !next\.connected\) \{[\s\S]*?setCollection\(null\)[\s\S]*?setUsageData\(null\)/, '断开时清空过期界面数据')
  assert.match(app, /if \(!statusRef\.current \|\| !statusRef\.current\.connected\) return/, '断开后丢弃过期拉取结果')
  const css = read('src/styles/deck/components.css')
  assert.match(css, /\.nc-card\s*\{/)
  assert.match(css, /\.nc-card \.nc-btn\s*\{/)
})

test('活动页保留刷新与点击跳转并新增免费/低价筛选状态', () => {
  const source = read('src/pages/ActivityPage.jsx')
  for (const text of ['const [filter, setFilter]', 'shownItems', 'act-filters', 'openExternal', 'activities(!!force)', '重试']) {
    assert.ok(source.includes(text), `ActivityPage missing ${text}`)
  }
  assert.match(source, /filter === 'all' \? items : items\.filter/)
})

test('领取页覆盖每日领取、游戏内奖励、赏金魄罗任务与商店批量购买，并使用独立样式表', () => {
  const source = read('src/pages/ClaimPage.jsx')
  for (const text of ['claimOverview', 'claimRun', '喜庆魄罗的礼物', '商城每日免费宝箱', '赏金魄罗任务', '赏金魄罗商店', '全选可买', '批量购买选中', 'ShopConfirmDialog', 'AutoExchangeDialog', 'ResultDialog', '保存为启动自动兑换', 'claim-auto-row', 'claim-tasks-strip', 'claim-game-side']) {
    assert.ok(source.includes(text), `ClaimPage missing ${text}`)
  }
  const css = read('src/styles/deck/claim.css')
  for (const selector of ['.claim-page', '.claim-top-grid', '.claim-shop-layout', '.claim-shop-side', '.claim-task-strip-list', '.claim-modal', '.claim-auto-card', '@media (max-width: 620px)']) {
    assert.ok(css.includes(selector), `claim.css missing ${selector}`)
  }
  const auto = read('src/components/claim/AutoClaimPanel.jsx')
  for (const text of ['启动时自动领取', 'claimAutoGet', 'claimAutoSave', 'claimAutoRun', 'onClaimAutoResult', '立即执行一次']) {
    assert.ok(auto.includes(text), `AutoClaimPanel missing ${text}`)
  }
  const app = read('src/App.jsx')
  assert.equal(/key: 'poro'/.test(app), false, '独立领取页已移除')
  assert.equal(/<ClaimPage/.test(app), false, '独立领取页已移除')
  assert.match(app, /<DailyCheckinMemo api=\{api\}/, '顶栏每日签到入口')
  assert.match(app, /onNavigate/)
  const settings = read('src/pages/SettingsPage.jsx')
  assert.match(settings, /<AutoClaimPanel api=\{api\} \/>/)
})

test('方案 / 聊天 / 蓝色精粹页面保留原业务入口并统一页面壳样式', () => {
  const plan = read('src/pages/PlanPage.jsx')
  const chat = read('src/pages/ChatPage.jsx')
  const be = read('src/pages/BlueEssencePage.jsx')
  const beChroma = read('src/components/BlueEssenceSkinCard.jsx')
  for (const text of ['listPlans', 'savePlan', 'deletePlan', 'sharePlan', 'importPlan', 'setEditMode', 'selectable={!!selectable}', 'ScorePopover']) {
    assert.ok(plan.includes(text), `PlanPage missing ${text}`)
  }
  for (const text of ['chatPresetsLoad', 'chatPresetsSave', 'chatSend', 'chatStop', 'VoicePanel']) {
    assert.ok(chat.includes(text), `ChatPage missing ${text}`)
  }
  for (const text of ['beCatalog', 'bePurchasePreview', 'bePurchaseStart', 'bePurchaseStop', 'BlueEssenceSkinCard', 'be-chroma-drawer', 'store-page', 'PageHead']) {
    assert.ok(be.includes(text) || beChroma.includes(text), `BlueEssence missing ${text}`)
  }
  const css = read('src/styles/deck/pages.css')
  for (const selector of ['.plan-page', '.chat-page', '.chat-layout', '.be-cart-panel', '.be-bottom-cart']) {
    assert.ok(css.includes(selector), `pages.css missing ${selector}`)
  }
})

test('界面文案不出现 pp，统一使用“个百分点”', () => {
  const elo = read('src/pages/EloLabPage.jsx')
  assert.match(elo, /个百分点/)
  assert.equal(/（pp）|\}pp|CI（pp）/.test(elo), false)
  const matchUi = [
    'src/pages/MatchStatsPage.jsx',
    'src/components/match/ScopeBar.jsx',
    'src/components/match/MetricsPanel.jsx',
    'src/components/match/TrendPanel.jsx',
    'src/components/match/TimePanel.jsx',
    'src/components/match/ChampionPanel.jsx',
    'src/components/match/TeammatesPanel.jsx',
    'src/components/match/MatchLogPanel.jsx',
    'src/lib/matchDeck.js',
    'src/lib/deckFormat.js'
  ].map(read).join('\n')
  assert.equal(/\bpp\b/.test(matchUi.replace(/replace\(\/pp\$\/, ''\)/g, '')), false)
})
