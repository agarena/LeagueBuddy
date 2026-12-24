'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

function load(filename) {
  const full = path.join(ROOT, filename)
  const { code } = transformSync(fs.readFileSync(full, 'utf8'), {
    loader: full.endsWith('.jsx') ? 'jsx' : 'js',
    format: 'cjs',
    target: 'node18',
    jsx: 'automatic',
  })
  const loaded = new Module(full, module)
  loaded.filename = full
  loaded.paths = Module._nodeModulePaths(path.dirname(full))
  loaded._compile(code, full)
  return loaded.exports
}

test('AiActionLog 包含标题、能力映射、按钮、空状态与内联确认', () => {
  const src = read('src/components/AiActionLog.jsx')
  for (const text of [
    'AI 自动操作记录',
    '开始匹配',
    '接受对局',
    '锁定英雄',
    '设置召唤师技能',
    '设置符文',
    '设置出装',
    '成功',
    '失败',
    '暂无自动操作记录',
    '刷新',
    '清空',
    '确认清空',
    '取消',
  ]) {
    assert.ok(src.includes(text), `AiActionLog 缺少文案：${text}`)
  }
  for (const capability of [
    'lobby.startMatchmaking',
    'ready.accept',
    'champSelect.lockIn',
    'champSelect.setSummonerSpells',
    'champSelect.setRunes',
    'champSelect.setItemSet',
  ]) {
    assert.ok(src.includes(`'${capability}'`), `AiActionLog 缺少能力映射：${capability}`)
  }
  assert.match(src, /const LIMIT = 30/)
  assert.match(src, /ruleId \|\| '—'/)
  assert.match(src, /confirmClear/)
  assert.doesNotMatch(src, /window\.confirm\(/)
})

test('AiActionLog 调用约定 api，并对缺失接口做兜底', () => {
  const src = read('src/components/AiActionLog.jsx')
  assert.ok(src.includes('client.aiRecentActions(LIMIT)'))
  assert.ok(src.includes('client.aiClearActions()'))
  assert.ok(src.includes('client.aiGateGet()'))
  assert.match(src, /typeof client\.aiRecentActions === 'function'/)
  assert.match(src, /typeof client\.aiClearActions === 'function'/)
  assert.match(src, /typeof client\.aiGateGet === 'function'/)
  assert.match(src, /data\.recentActions/)
  assert.match(src, /window\.lol/)
  assert.match(src, /读取自动操作记录失败/)
  assert.match(src, /当前版本未接入操作记录接口/)
})

test('AiActionLog 在 api 缺失时仍可渲染并禁用按钮、显示提示', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const AiActionLog = load('src/components/AiActionLog.jsx').default
  const html = renderToStaticMarkup(React.createElement(AiActionLog, { api: {} }))
  assert.ok(html.includes('AI 自动操作记录'))
  assert.ok(html.includes('暂无自动操作记录'))
  assert.ok(html.includes('刷新'))
  assert.ok(html.includes('清空'))
  assert.ok(html.includes('当前版本未接入操作记录接口'))
  assert.match(html, /<button[^>]*disabled=""[^>]*>[\s\S]*?刷新/)
  assert.match(html, /<button[^>]*disabled=""[^>]*>[\s\S]*?清空/)
})

test('ai-actions.css 不写字体声明，只引用已定义的 --cd-* 令牌', () => {
  const css = stripComments(read('src/styles/deck/ai-actions.css'))
  assert.doesNotMatch(css, /(^|[;{\s])font-family\s*:/m)
  assert.doesNotMatch(css, /(^|[;{\s])font-size\s*:/m)
  assert.doesNotMatch(css, /(^|[;{\s])font-weight\s*:/m)
  assert.doesNotMatch(css, /(^|[;{\s])font\s*:/m)
  assert.match(css, /var\(--cd-teal\)/)
  assert.match(css, /var\(--cd-line-soft\)/)

  const defined = new Set()
  for (const file of ['src/styles/deck/tokens.css', 'src/styles/deck/polish.css']) {
    for (const m of read(file).matchAll(/(--cd-[a-z0-9-]+)\s*:/g)) defined.add(m[1])
  }
  for (const m of css.matchAll(/var\((--cd-[a-z0-9-]+)/g)) {
    assert.ok(defined.has(m[1]), `ai-actions.css 引用了未定义的令牌 ${m[1]}`)
  }
})

test('index.css 在 ai-rules.css 之后、light.css 之前引入 ai-actions.css', () => {
  const index = read('src/styles/deck/index.css')
  const at = index.indexOf("@import './ai-actions.css';")
  assert.ok(at >= 0, 'index.css 缺少 ai-actions.css 引入')
  assert.ok(at > index.indexOf("@import './ai-rules.css';"), 'ai-actions.css 应在 ai-rules.css 之后')
  assert.ok(at < index.indexOf("@import './light.css';"), 'ai-actions.css 应在 light.css 之前')
  assert.ok(index.trim().endsWith("@import './light.css';"), 'light.css 仍然最后加载')
  assert.equal(index.match(/@import '\.\/ai-actions\.css';/g).length, 1, 'ai-actions.css 只引入一次')
})

test('SettingsPage 引入并挂载 AiActionLog', () => {
  const src = read('src/pages/SettingsPage.jsx')
  assert.match(src, /import AiActionLog from '\.\.\/components\/AiActionLog\.jsx'/)
  assert.equal(src.match(/<AiActionLog\b/g).length, 1, 'SettingsPage 只应挂载一个 AiActionLog')
  assert.match(src, /<AiActionLog api=\{api\} \/>/)
})

test('mock.js 提供 aiRecentActions / aiClearActions mock 且行为正确', async () => {
  const src = read('src/mock.js')
  assert.ok(src.includes('aiRecentActions:'))
  assert.ok(src.includes('aiClearActions:'))
  const { mockApi } = load('src/mock.js')
  assert.equal(typeof mockApi.aiRecentActions, 'function')
  assert.equal(typeof mockApi.aiClearActions, 'function')

  const all = await mockApi.aiRecentActions(30)
  assert.equal(all.ok, true)
  assert.ok(Array.isArray(all.data))
  assert.ok(all.data.length >= 2)
  for (const item of all.data) {
    assert.ok('at' in item && 'capability' in item && 'params' in item && 'ok' in item && 'error' in item && 'ruleId' in item)
  }

  const limited = await mockApi.aiRecentActions(1)
  assert.equal(limited.data.length, 1)
  limited.data[0].capability = 'mutated'
  const again = await mockApi.aiRecentActions(30)
  assert.notEqual(again.data[0].capability, 'mutated', 'aiRecentActions 应返回副本')

  const cleared = await mockApi.aiClearActions()
  assert.equal(cleared.ok, true)
  assert.deepEqual(cleared.data.recentActions, [])
  const after = await mockApi.aiRecentActions(30)
  assert.deepEqual(after.data, [])
})
