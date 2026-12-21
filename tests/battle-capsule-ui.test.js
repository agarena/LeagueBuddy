'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

function loadBundled(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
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

test('对局助手配置页：左侧实时预览 + 右侧配置列 + 保存并应用 + 喊话语音工作台', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'BattlePage.jsx'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'battle.css'), 'utf8')
  for (const text of ['对局助手配置', '实时预览', '匹配中', '选人展开', '对局中', '胶囊显示什么', '赛前自动流程', '预选与预搬', '喊话与语音', '数据口径', '默认加载局数', '保存并应用', '恢复默认', '喊话与语音工作台', 'CapsuleView']) {
    assert.ok(page.includes(text), `BattlePage missing ${text}`)
  }
  assert.match(page, /buildBattlePreview/)
  assert.match(page, /updateSettings\(/)
  assert.equal(page.includes('iframe'), false, '预览使用真实胶囊组件，不再嵌 iframe 静态演示')
  assert.equal(page.includes('bt-tabs'), false, '旧的分页签大拼盘已移除')
  assert.match(css, /\.btx-workspace\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) 410px/)
  assert.match(css, /\.btx-config-scroll\s*\{[\s\S]*?overflow-y: auto/)
  assert.match(css, /@media \(max-width: 760px\)/)
})

test('选人预览：敌方克制英雄用头像展示，加载局数联动「近 N 场」', () => {
  const { buildBattlePreview } = loadBundled('src/lib/battlePreview.js')
  const draft = previewDraft()
  const at50 = buildBattlePreview({ stage: 'select', limit: 50, draft })
  const html = renderCapsule({ preview: true, state: at50.state, panel: at50.panel, expanded: true, settings: at50.settings })
  assert.ok(html.includes('fl-root is-expanded is-preview'))
  assert.match(html, /class="fl-counter" title="吉格斯"><img[^>]+champion-icons\/115\.png/)
  assert.match(html, /class="fl-counter" title="提莫"><img[^>]+champion-icons\/17\.png/)
  assert.equal(html.includes('克制 吉格斯'), false, '克制英雄不再用文字列表')
  assert.equal(html.includes('fl-counter-label">克制</span>'), true)
  assert.ok(html.includes('>28胜</b>'))
  assert.ok(html.includes('>22负</b>'))
  assert.ok(html.includes('近 <b>50</b> 场'))
  assert.ok(html.includes('预选 打野 赫卡里姆 · 中路 阿狸/永恩 · 预搬 德莱厄斯'))

  const at20 = buildBattlePreview({ stage: 'select', limit: 20, draft })
  const html20 = renderCapsule({ preview: true, state: at20.state, panel: at20.panel, expanded: true, settings: at20.settings })
  assert.ok(html20.includes('近 <b>20</b> 场'))
  assert.ok(html20.includes('>11胜</b>'))
  assert.ok(html20.includes('>9负</b>'))
  assert.equal(html20.includes('>28胜</b>'), false)
})

test('对局中预览：收起显示时间/比分/KDA，展开显示双方 10 人与实时数据', () => {
  const { buildBattlePreview } = loadBundled('src/lib/battlePreview.js')
  const draft = previewDraft()
  const preview = buildBattlePreview({ stage: 'ingame', limit: 50, draft })
  const collapsed = renderCapsule({ preview: true, state: preview.state, panel: preview.panel, expanded: false, settings: preview.settings })
  assert.ok(collapsed.includes('对局中'))
  assert.ok(collapsed.includes('12:35'))
  assert.ok(collapsed.includes('3 : 5'))
  assert.ok(collapsed.includes('阿狸 3/1/6'))
  assert.equal(collapsed.includes('fl-gamerow'), false)

  const expanded = renderCapsule({ preview: true, state: preview.state, panel: preview.panel, expanded: true, settings: preview.settings })
  assert.equal((expanded.match(/<article class="fl-gamerow/g) || []).length, 10)
  for (const text of ['单双排位', '蓝方', '已进行 12:35', '剑吼西风', '翡翠 II', '28胜22负', '3/1/6', '142', 'DistanceR1', '大师 312', '4/1/2']) {
    assert.ok(expanded.includes(text), `对局中面板 missing ${text}`)
  }
})

test('关闭胶囊或对局中保留开关后，预览显示关闭态文案', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'BattlePage.jsx'), 'utf8')
  assert.match(source, /对局中胶囊已关闭/)
  assert.match(source, /桌面胶囊已关闭/)
  assert.match(source, /inGameCapsule !== false/)
  assert.match(source, /overlayEnabled !== false/)
})

test('设置默认值包含对局中胶囊与发送建议开关', () => {
  const core = require('../core/app-settings')
  const client = loadBundled('src/lib/settings.js')
  for (const settings of [core.normalizeSettings({}), client.DEFAULT_APP_SETTINGS]) {
    assert.equal(settings.champSelect.inGameCapsule, true)
    assert.equal(settings.champSelect.suggestButton, true)
    assert.equal(settings.voiceInput.hotkeyEnabled, true)
  }
  const off = core.normalizeSettings({ champSelect: { inGameCapsule: false, suggestButton: false } })
  assert.equal(off.champSelect.inGameCapsule, false)
  assert.equal(off.champSelect.suggestButton, false)
})

test('匹配中预览：展开显示队伍成员的近期战绩、常用位置与常用英雄', () => {
  const { buildBattlePreview } = loadBundled('src/lib/battlePreview.js')
  const draft = previewDraft()
  const preview = buildBattlePreview({ stage: 'match', limit: 50, draft })
  assert.equal(preview.panel.stage, 'lobby')
  const collapsed = renderCapsule({ preview: true, state: preview.state, panel: preview.panel, expanded: false, settings: preview.settings })
  assert.ok(collapsed.includes('匹配中'))
  assert.equal(collapsed.includes('fl-panel'), false)
  const expanded = renderCapsule({ preview: true, state: preview.state, panel: preview.panel, expanded: true, settings: preview.settings })
  assert.equal((expanded.match(/<article class="fl-lobby-row/g) || []).length, 2)
  for (const text of ['匹配中 · 单双排位', '队伍 <b>2</b> 人', '其余队友进入选人后显示', '剑吼西风', '玫瑰与海', '翡翠 II', '钻石 IV', '28胜</b><b class="down">22负', '中路 84% · 辅助 16%', '下路 90% · 辅助 10%', '近 <b>50</b> 场', '<b>5.1</b>', '<b>4.3</b>', '场均 KDA', '10场']) {
    assert.ok(expanded.includes(text), `匹配中面板 missing ${text}`)
  }
  const at20 = buildBattlePreview({ stage: 'match', limit: 20, draft })
  const html20 = renderCapsule({ preview: true, state: at20.state, panel: at20.panel, expanded: true, settings: at20.settings })
  assert.ok(html20.includes('近 <b>20</b> 场'))
  assert.ok(html20.includes('>11胜</b>'))
  assert.equal(html20.includes('近 <b>50</b> 场'), false)
})

test('选人预览：卡片带亮出英雄头像与玩家昵称，组队用边框颜色和标签区分', () => {
  const { buildBattlePreview } = loadBundled('src/lib/battlePreview.js')
  const draft = previewDraft()
  const select = buildBattlePreview({ stage: 'select', limit: 50, draft })
  const html = renderCapsule({ preview: true, state: select.state, panel: select.panel, expanded: true, settings: select.settings })
  assert.ok(html.includes('fl-mate-ava is-locked'))
  assert.ok(html.includes('fl-mate-ava is-hover'))
  assert.match(html, /class="fl-mate-ava is-locked"[^>]*><img[^>]+champion-icons\/103\.png/)
  assert.match(html, /class="fl-mate-ava is-locked"[^>]*><img[^>]+champion-icons\/120\.png/)
  for (const name of ['剑吼西风', '玫瑰与海', '夜航船', '十四行诗', '一拳开天门']) {
    assert.ok(html.includes(`class="fl-player-name" title="${name}">${name}</div>`), `选人卡片 missing 玩家昵称 ${name}`)
  }
  assert.equal((html.match(/fl-mate[^"]*is-party-1/g) || []).length, 2, '自己与队友两人同队用同一种边框颜色')
  assert.equal((html.match(/fl-mate[^"]*is-party-2/g) || []).length, 2, '另一组疑似组队用另一种边框颜色')
  assert.equal((html.match(/class="fl-party-tag is-g1"/g) || []).length, 4, '我方一组 + 敌方一组')
  assert.equal((html.match(/class="fl-party-tag is-g2"/g) || []).length, 2)
  assert.equal(html.includes('共同小队') || html.includes('同小队开黑'), true)
  assert.ok(html.includes('fl-enemy-sample'), '敌方卡片显示近期战绩')
  assert.ok(html.includes('KDA 6.1'))
  assert.ok(html.includes('30胜20负'))
  assert.equal((html.match(/fl-enemy is-party-1/g) || []).length, 2, '敌方疑似组队也用同色边框标记')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'float', 'capsule.css'), 'utf8')
  assert.match(css, /\.fl-mate\.is-party-1[^{]*\{[\s\S]*?--fl-party:/)
  assert.match(css, /\.fl-mate\[class\*="is-party-"\]\s*\{[\s\S]*?outline:/)
  assert.match(css, /\.fl-enemy\[class\*="is-party-"\]\s*\{[\s\S]*?outline:/)
})
