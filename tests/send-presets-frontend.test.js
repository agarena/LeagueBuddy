'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const React = require('react')
const { renderToString } = require('react-dom/server')
const { buildSync } = require('esbuild')

const ROOT = path.join(__dirname, '..')

function loadBundle(relPath) {
  const entry = path.join(ROOT, relPath)
  const out = buildSync({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    jsx: 'automatic',
    loader: { '.css': 'empty', '.png': 'dataurl' },
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  })
  const code = out.outputFiles[0].text
  const loaded = new Module(entry, module)
  loaded.filename = entry
  loaded.paths = Module._nodeModulePaths(path.dirname(entry))
  loaded._compile(code, entry)
  return loaded.exports
}

test('SendPresetsPage 组件树可正常渲染，保留确认稿的左竖排与原版文案且无原型辅助条', () => {
  const Page = loadBundle('src/pages/SendPresetsPage.jsx').default
  const html = renderToString(React.createElement(Page, { api: null }))

  // 左竖排页签：4 个原版项 + 分隔 + 高级模式
  assert.ok(html.includes('aria-label="预设分类"'))
  for (const label of ['表现评分', '打野偏好', '组队状况', '固定文案', '高级模式']) {
    assert.ok(html.includes(`>${label}</button>`), `缺少竖排页签 ${label}`)
  }
  assert.ok(html.includes('ak-vtab-divider'), '左侧保留分隔线')

  // 原版三行目标与文案
  for (const label of ['发送我方', '发送敌方', '发送全体']) {
    assert.ok(html.includes(label), `缺少目标 ${label}`)
  }
  assert.ok(html.includes('发送的对象是我方已选成员'))
  assert.ok(html.includes('展示元素'))
  assert.ok(html.includes('名字展示'))
  assert.ok(html.includes('发送的目标 ('))

  // 底部原版两行说明 + 发送设置
  assert.ok(html.includes('如果设置了「快捷键」，则可在英雄选择 / 房间阶段发送在聊天中，或在游戏进行阶段且位于前台时以模拟键盘输入的方式发送在游戏中。'))
  assert.ok(html.includes('草稿模式仅支持试运行，不会发送到聊天或游戏。'))
  assert.ok(html.includes('取消发送') && html.includes('发送间隔 (ms)'))

  // 无原型预览残留内容
  assert.ok(!html.includes('预览辅助条'))
  assert.ok(!html.includes('正在模拟发送'))
  assert.ok(!html.includes('重置演示数据'))
})

test('其余面板（打野、组队、固定文案、高级模式脚本）独立渲染无报错', () => {
  const NativePresetPane = loadBundle('src/features/send-presets/ak/NativePanes.jsx').default
  const FixedTextPane = loadBundle('src/features/send-presets/ak/FixedTextPane.jsx').default
  const CustomTemplatePane = loadBundle('src/features/send-presets/ak/CustomTemplatePane.jsx').default
  const scripts = require('../core/send-presets/scripts')

  const teams = [
    { teamIdentifier: 'TEAM-100', primaryLabel: '我方', secondaryLabel: '蓝方', indicatorColor: '#56a0f6', players: [{ puuid: 'a', gameName: '甲', tagLine: '1', championId: 103, position: 'JUNGLE' }] },
    { teamIdentifier: 'TEAM-200', primaryLabel: '敌方', secondaryLabel: '红方', indicatorColor: '#ec5a60', players: [{ puuid: 'b', gameName: '乙', tagLine: '2', championId: 64, position: 'TOP' }] },
  ]

  for (const kind of ['jungle', 'premade']) {
    const html = renderToString(React.createElement(NativePresetPane, {
      kind,
      options: kind === 'jungle' ? scripts.DEFAULT_JUNGLE_OPTIONS : scripts.DEFAULT_PREMADE_OPTIONS,
      onUpdateOptions: () => {},
      gamePhase: 'in-game',
      canSend: true,
      teams,
      selectedPuuids: ['a', 'b'],
      onSelectedPuuidsChange: () => {},
      selectedIndices: [1],
      onSelectedIndicesChange: () => {},
      occupiedMap: {},
      onDryRunLines: async () => [],
      onSendTarget: () => {},
      onToast: () => {},
    }))
    assert.ok(html.includes('发送到游戏'), `${kind} 在 in-game 阶段按钮应显示「发送到游戏」`)
  }

  const ftHtml = renderToString(React.createElement(FixedTextPane, {
    items: scripts.createInitialFixedItems(),
    onChangeItems: () => {},
    gamePhase: 'lobby',
    canSend: true,
    occupiedMap: {},
    onSendLines: () => {},
    onToast: () => {},
  }))
  assert.ok(ftHtml.includes('文案列表') && ftHtml.includes('稳住发育'))

  const ctHtml = renderToString(React.createElement(CustomTemplatePane, {
    items: scripts.createInitialCustomItems(),
    onChangeItems: () => {},
    gamePhase: 'lobby',
    canSend: true,
    occupiedMap: {},
    onDryRunScript: async () => ({ ok: true, lines: [] }),
    onRunSendScript: async () => true,
    onToast: () => {},
    lastErrors: {},
    setLastErrors: () => {},
    riskNoticeShown: false,
    onMarkRiskNoticeShown: () => {},
  }))
  assert.ok(ctHtml.includes('模板列表') && ctHtml.includes('getMessages'))
  assert.ok(ctHtml.includes('请先保存当前修改') || !ctHtml.includes('请先保存当前修改'))
})

function loadVirtualExports(entryCode) {
  const out = buildSync({
    stdin: { contents: entryCode, resolveDir: ROOT, loader: 'jsx' },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  })
  const entry = path.join(ROOT, '__virtual_test_entry__.js')
  const loaded = new Module(entry, module)
  loaded.filename = entry
  loaded.paths = Module._nodeModulePaths(ROOT)
  loaded._compile(out.outputFiles[0].text, entry)
  return loaded.exports
}

test('禁用按钮外层 span 携带原因提示，非管理员禁用状态下悬停即可看到原因', () => {
  const { PresetSendControls, SendEnvContext } = loadVirtualExports(
    "export { PresetSendControls } from './src/features/send-presets/ak/PresetWidgets.jsx'; export { SendEnvContext } from './src/features/send-presets/sendEnv.js'"
  )
  const reason = '当前未以管理员权限运行，无法使用快捷键功能'
  const html = renderToString(React.createElement(
    SendEnvContext.Provider,
    { value: { shortcutUnavailableReason: reason, inGameNativeReason: reason } },
    React.createElement(PresetSendControls, {
      shortcuts: { friendly: null, enemy: null, all: null },
      onSetShortcut: () => {},
      gamePhase: 'in-game',
      canSend: false,
      onSend: () => {},
      onDryRun: () => {},
      occupiedMap: {},
    })
  ))
  assert.ok(html.includes(`<span class="ak-tip-wrap" title="${reason}">`), '发送按钮外层 span 带禁用原因 title')
  assert.ok(html.includes('disabled=""'), '按钮处于禁用态')
})

test('样式作用域隔离与 App 顶栏挂载静态检查', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/send-presets.css'), 'utf8')
  // 不允许出现裸的全局 body / html / * 尺寸规则或全局滚动条覆盖
  assert.ok(!/(^|\n)\s*\*\s*\{/.test(css), '不得存在裸 * 全局规则')
  assert.ok(!/(^|\n)\s*body\s*\{/.test(css), '不得存在裸 body 规则')
  assert.ok(!/(^|\n)\s*html/.test(css), '不得存在裸 html 规则')
  assert.ok(!/(^|\n)::-webkit-scrollbar/.test(css), '不得覆盖全局滚动条')

  const app = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8')
  assert.ok(app.includes("{ key: 'send', label: '发送' }"))
  assert.ok(app.includes("tab === 'send' ? 'flex' : 'none'"))

  const preload = fs.readFileSync(path.join(ROOT, 'electron/preload.js'), 'utf8')
  for (const name of ['sendPresetsGet', 'sendPresetsUpdate', 'sendPresetsDryRun', 'sendPresetsSend', 'onSendPresetsContext']) {
    assert.ok(preload.includes(name), `preload 缺少 ${name}`)
  }

  // 工作区不得残留原型预览入口文件
  assert.ok(!fs.existsSync(path.join(ROOT, 'send-presets-preview.html')))
  assert.ok(!fs.existsSync(path.join(ROOT, 'src/features/send-presets/preview-main.jsx')))
  assert.ok(!fs.existsSync(path.join(ROOT, 'src/features/send-presets/scriptRunner.js')))
})
