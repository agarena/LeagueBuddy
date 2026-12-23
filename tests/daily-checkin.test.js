'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

const {
  normalizeConfig,
  actionsForConfig,
  categorySelectionForConfig,
} = require('../core/auto-claim')
const { normalizeBenignTask } = require('../core/claim-center')

test('auto claim config persists categoryIds and selection only for enabled categories', () => {
  const cfg = normalizeConfig({
    enabled: true,
    actions: { signin: true, chest: false, missions: true, grants: true, events: false, shop: true },
    categoryIds: { grants: ['r1', 'r1', 'r2'], missions: [], events: ['e1'] },
  })
  assert.deepEqual(cfg.categoryIds.grants, ['r1', 'r2'])
  assert.deepEqual(cfg.categoryIds.missions, [])
  assert.deepEqual(cfg.categoryIds.events, [], '关闭的大类不保留小项')
  assert.deepEqual(categorySelectionForConfig(cfg), { grants: ['r1', 'r2'] })
  assert.deepEqual(actionsForConfig(cfg), ['signin', 'tiers', 'missions', 'grants', 'shop'])

  const allMode = normalizeConfig({ enabled: true, actions: { missions: true, grants: false, events: false }, categoryIds: {} })
  assert.deepEqual(allMode.categoryIds.missions, [])
  assert.deepEqual(categorySelectionForConfig(allMode), {}, '空数组表示整个大类全领')
})

test('benign claim results (limit reached / already claimed / insufficient balance) count as done', () => {
  const benign = [
    '商品A：已达兑换上限，无法兑换',
    '商品A：未兑换——余额不足（剩余 0，单价 100）',
    '今日已签，跳过（签到是幂等的）',
    '今日免费宝箱已领取过（服务端：今日已领取）',
    '商品A：当前没有可兑换数量',
    '没有可领取的档位（已领完或未解锁）',
  ]
  for (const summary of benign) {
    const normalized = normalizeBenignTask({ key: 'x', label: 'X', category: 'x', ok: false, summary })
    assert.equal(normalized.ok, true, summary)
    assert.equal(normalized.benign, true, summary)
  }
  const failed = normalizeBenignTask({ key: 'x', label: 'X', category: 'x', ok: false, summary: '请求超时' })
  assert.equal(failed.ok, false)
  assert.equal(failed.benign, undefined)
  const stillPending = normalizeBenignTask({ key: 'x', label: 'X', category: 'x', ok: false, summary: '客户端已接受请求，但任务仍显示待领取' })
  assert.equal(stillPending.ok, false)
})

test('每日签到：顶栏分体按钮、下拉配置、兑换清单、碎片与游戏内奖励', () => {
  const app = read('src/App.jsx')
  assert.match(app, /import DailyCheckin from '\.\/components\/claim\/DailyCheckin\.jsx'/)
  assert.match(app, /<DailyCheckinMemo api=\{api\} connected=\{connected\} notify=\{notify\} refreshToken=\{refreshToken\} openSignal=\{dailyOpenSignal\} \/>/)
  assert.equal(/key: 'poro'/.test(app), false)
  assert.equal(/key: 'plans'/.test(app), false, '独立方案页入口已移除')

  const daily = read('src/components/claim/DailyCheckin.jsx')
  for (const text of ['claimAutoRun', 'claimAutoSave', 'claimAutoGet', 'poroConfig', 'claimOverview', '当前碎片拥有情况', '赏金魄罗商店兑换', '游戏内奖励', '每日签到', 'GAME_CATEGORIES', 'summarizeRun']) {
    assert.ok(daily.includes(text), `DailyCheckin missing ${text}`)
  }
  for (const text of ['dc-backdrop', 'closePanel', 'onPointerDown={closePanel}']) {
    assert.ok(daily.includes(text), `DailyCheckin missing ${text}`)
  }
  assert.equal(daily.includes('dc-panel-close'), false, '面板不再保留关闭叉号')
  const css = read('src/styles/deck/shell.css')
  for (const selector of ['.dc-wrap', '.dc-split', '.dc-panel', '.dc-shop-row', '.dc-frag-row', '.dc-backdrop']) {
    assert.ok(css.includes(selector), `shell.css missing ${selector}`)
  }

  // 方案改为皮肤页弹窗
  const store = read('src/pages/StorePage.jsx')
  assert.match(store, /onOpenPlans/)
  assert.match(store, /方案/)
  assert.match(app, /plansOpen/)
  assert.match(app, /<PlanPage/)
  assert.match(app, /plans-modal-mask/)
  assert.match(read('src/styles/deck/pages.css'), /\.plans-modal\b/)
})

test('每日签到：大类全选与只选小项的配置切换逻辑', () => {
  const mod = loadBundled('src/lib/dailyCheckin.js')
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const base = mod.normalizeCheckinConfig({ actions: { signin: false, chest: false, grants: false, missions: false, events: false, shop: false } })

  const all = mod.toggleCategory(base, 'grants', items)
  assert.equal(all.actions.grants, true)
  assert.deepEqual(all.categoryIds.grants, [])
  let state = mod.categoryState(all, 'grants', items)
  assert.equal(state.all, true)
  assert.equal(state.checked, true)

  // 大类全选时取消一项 → 只领剩下的小项
  const partial = mod.toggleCategoryItem(all, 'grants', 'b', false, items)
  assert.equal(partial.actions.grants, true)
  assert.deepEqual(partial.categoryIds.grants, ['a', 'c'])
  state = mod.categoryState(partial, 'grants', items)
  assert.equal(state.all, false)
  assert.equal(state.indeterminate, true)
  assert.equal(state.selectedPresent, 2)

  // 只有小项勾选时，再次勾选大类恢复全选
  const backAll = mod.toggleCategory(partial, 'grants', items)
  assert.equal(backAll.actions.grants, true)
  assert.deepEqual(backAll.categoryIds.grants, [])

  // 全部小项取消后大类关闭
  const off = mod.toggleCategoryItem(partial, 'grants', 'a', false, items)
  const off2 = mod.toggleCategoryItem(off, 'grants', 'c', false, items)
  assert.equal(off2.actions.grants, false)
  assert.deepEqual(off2.categoryIds.grants, [])

  // 未勾选大类时单独勾小项 → 只领该项
  const one = mod.toggleCategoryItem(base, 'missions', 'b', true, items)
  assert.equal(one.actions.missions, true)
  assert.deepEqual(one.categoryIds.missions, ['b'])
})

test('每日签到按钮可渲染且默认禁用（未连接客户端）', () => {
  const DailyCheckin = loadBundled('src/components/claim/DailyCheckin.jsx').default
  const html = renderToStaticMarkup(React.createElement(DailyCheckin, { api: {}, connected: false, notify: () => {} }))
  assert.match(html, /每日签到/)
  assert.match(html, /dc-split/)
  assert.match(html, /dc-caret/)
  assert.match(html, /disabled=""/)
  assert.doesNotMatch(html, /dc-panel/)
})
