'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

function loadBundled(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({
    entryPoints: [filename],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    external: ['react', 'react-dom'],
    write: false,
    logLevel: 'silent',
  })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

function renderCapsule(props) {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const CapsuleView = loadBundled('src/float/CapsuleView.jsx').default
  return renderToStaticMarkup(React.createElement(CapsuleView, props))
}

function previewDraft(overrides = {}) {
  return {
    defaultLoadCount: 50,
    champSelect: {
      overlayEnabled: true, showTeammates: true, showEnemies: true, showSide: true,
      showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true, sendSideHint: false,
    },
    autoPickBan: { enabled: true, mode: 'show-and-lock-in', pickDelayMs: 0, banDelayMs: 0, picks: { mid: [103, 777], jungle: [120] }, bans: [122] },
    automation: { autoAccept: true, autoStartMatchmaking: true, autoReturnToLobby: false },
    inGameSend: { tauntEnabled: false },
    voiceInput: { hotkeyEnabled: true, hotkey: 'CapsLock' },
    ...overrides,
  }
}

test('分路槽位：按上野中下辅固定顺序排好，手动拖动优先并可交换', () => {
  const { buildLaneSlots, laneOfAlly, laneOfEnemy, LANES } = loadBundled('src/float/CapsuleView.jsx')
  assert.deepEqual(LANES.map((lane) => lane.label), ['上路', '打野', '中路', '下路', '辅助'])

  const myTeam = [
    { puuid: 'self', assignedPosition: 'MIDDLE' },
    { puuid: 'ad', sample: { positions: [{ position: 'BOTTOM', share: 0.9 }] } },
    { puuid: 'jg', assignedPosition: 'JUNGLE' },
    { puuid: 'sup', assignedPosition: 'UTILITY' },
    { puuid: 'top', assignedPosition: 'TOP' },
  ]
  const slots = buildLaneSlots(myTeam, 'ally', {})
  assert.equal(slots.top.member.puuid, 'top')
  assert.equal(slots.jungle.member.puuid, 'jg')
  assert.equal(slots.mid.member.puuid, 'self')
  assert.equal(slots.bottom.member.puuid, 'ad')
  assert.equal(slots.utility.member.puuid, 'sup')

  const swapped = buildLaneSlots(myTeam, 'ally', { top: 'mid', self: 'top' })
  assert.equal(swapped.top.member.puuid, 'self')
  assert.equal(swapped.mid.member.puuid, 'top')
  assert.equal(swapped.jungle.member.puuid, 'jg')

  const enemies = [
    { puuid: 'e1', opgg: { roles: [{ role: 'ADC' }] } },
    { puuid: 'e2', opgg: { roles: [{ role: 'SUPPORT' }] } },
    { puuid: 'e3', opgg: { roles: [] } },
  ]
  const enemySlots = buildLaneSlots(enemies, 'enemy', {})
  assert.equal(enemySlots.bottom.member.puuid, 'e1')
  assert.equal(enemySlots.utility.member.puuid, 'e2')
  assert.equal(enemySlots.top.member.puuid, 'e3')
  assert.equal(laneOfAlly({ assignedPosition: 'TOP' }), 'top')
  assert.equal(laneOfEnemy({ opgg: { roles: [{ role: 'MID' }] } }), 'mid')
})

test('小胶囊 + 下方独立面板：双方按 5 条分路对齐，支持拖动调整对位', () => {
  const { buildBattlePreview } = loadBundled('src/lib/battlePreview.js')
  const draft = previewDraft()
  const select = buildBattlePreview({ stage: 'select', limit: 50, draft })
  const collapsed = renderCapsule({ preview: true, state: select.state, panel: select.panel, expanded: false, settings: select.settings })
  assert.ok(collapsed.includes('fl-pill'))
  assert.equal(collapsed.includes('fl-panel'), false, '收起时只有小胶囊，不渲染面板')
  assert.equal(collapsed.includes('预选 打野'), false, '胶囊里不再塞一长串预选摘要')

  const expanded = renderCapsule({ preview: true, state: select.state, panel: select.panel, expanded: true, settings: select.settings })
  assert.ok(expanded.includes('class="fl-panel"'))
  assert.ok(expanded.includes('class="fl-board"'))
  assert.equal((expanded.match(/class="fl-lane"/g) || []).length, 5)
  assert.equal((expanded.match(/class="fl-lane-tag"/g) || []).length, 5)
  const laneTags = [...expanded.matchAll(/class="fl-lane-tag"[^>]*>([^<]+)</g)].map((m) => m[1])
  assert.deepEqual(laneTags, ['上路', '打野', '中路', '下路', '辅助'])
  assert.equal((expanded.match(/class="fl-drag-wrap"/g) || []).length, 10, '双方 10 张卡都可以拖动换位')
  assert.ok(expanded.includes('draggable="true"'))
  assert.ok(expanded.includes('预选 打野 赫卡里姆 · 中路 阿狸/永恩 · 预搬 德莱厄斯'), '预选摘要移到展开面板的顶部')

  const ingame = buildBattlePreview({ stage: 'ingame', limit: 50, draft })
  const gameHtml = renderCapsule({ preview: true, state: ingame.state, panel: ingame.panel, expanded: true, settings: ingame.settings })
  assert.equal((gameHtml.match(/<article class="fl-gamerow/g) || []).length, 10)
  const lanes = [...gameHtml.matchAll(/<div class="fl-lane" data-lane="([^"]+)">([\s\S]*?)<\/div><\/div>/g)]
  assert.deepEqual(lanes.map((m) => m[1]), ['top', 'jungle', 'mid', 'bottom', 'utility'])
  assert.ok(gameHtml.includes('拖动卡片可调整分路对位'))
})

test('对局配置页：荧光绿开关、秒为单位、搜索勾选多选与拖动排序、去掉重复保存', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'BattlePage.jsx'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'battle.css'), 'utf8')
  const picker = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'ChampionPicker.jsx'), 'utf8')
  const capsuleCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'float', 'capsule.css'), 'utf8')

  assert.equal(page.includes('<i>ms</i>'), false, '界面不再出现毫秒单位')
  assert.equal(page.includes('毫秒'), false)
  assert.ok(page.includes('<i>秒</i>'))
  assert.ok(page.includes('SecondsInput'))
  assert.ok(page.includes('ChampionPicker'))
  assert.equal(page.includes('每路最多 3 个'), false)
  assert.equal(page.includes('最多 3 个'), false)
  assert.equal(page.includes('btx-config-footer'), false, '底部不再重复放第二个保存按钮')
  assert.equal((page.match(/onClick={save}/g) || []).length, 1, '保存按钮只保留顶部一处')

  assert.match(css, /\.btx-switch input:checked \+ i\s*\{[\s\S]*?#49f59b/)
  assert.match(css, /\.btx-switch input:checked \+ i::after\s*\{[\s\S]*?left: 22px/)
  assert.match(css, /\.cp-option\s*\{/)
  assert.match(css, /\.btx-pick-lane\s*\{/)
  assert.match(capsuleCss, /\.fl-pill\s*\{[\s\S]*?width: fit-content/)
  assert.match(capsuleCss, /\.fl-panel\s*\{[\s\S]*?margin-top: 8px/)
  assert.match(capsuleCss, /\.fl-lane\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) 38px minmax\(0, 1fr\)/)

  for (const text of ['type="checkbox"', 'draggable', '搜索英雄名字', '数量不限', 'is-over']) {
    assert.ok(picker.includes(text), `ChampionPicker missing ${text}`)
  }
})

test('预选/预搬不限数量，并按优先级跳过已被抢或被搬的英雄', () => {
  const { normalizeSettings } = require('../core/app-settings')
  const cfg = normalizeSettings({ autoPickBan: { picks: { mid: [103, 777, 238, 91, 103] }, bans: [122, 35, 24, 246] } })
  assert.deepEqual(cfg.autoPickBan.picks.mid, [103, 777, 238, 91])
  assert.deepEqual(cfg.autoPickBan.bans, [122, 35, 24, 246])

  const { planAutoPickBan } = require('../core/in-game/auto-pick-ban')
  const session = {
    localPlayerCellId: 1,
    myTeam: [{ cellId: 1, puuid: 'self', team: 1, assignedPosition: 'top' }],
    actions: [[
      { id: 1, actorCellId: 2, type: 'ban', championId: 266, completed: true, isInProgress: false },
      { id: 2, actorCellId: 1, type: 'pick', championId: 0, completed: false, isInProgress: true },
    ]],
  }
  const plan = planAutoPickBan({
    session,
    config: { enabled: true, mode: 'show-and-lock-in', pickDelayMs: 0, picks: { top: [266, 103, 777] }, bans: [] },
    now: 1000,
  })
  assert.equal(plan.kind, 'show-pick')
  assert.equal(plan.body.championId, 103, '第一顺位被搬后自动用第二顺位')
})
