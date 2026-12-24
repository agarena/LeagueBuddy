'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

test('AiRulesPanel 包含各区块文案、默认配置与操作入口', () => {
  const src = read('src/components/AiRulesPanel.jsx')
  for (const text of [
    'AI 规则与习惯',
    'AI 自动操作总开关在顶栏（关闭即停止）；这里只管规则与偏好。',
    '自动开局',
    '启用自动开局',
    '好友 ID 列表',
    '有人未接受回大厅后自动重开',
    '选人自动配置',
    '自动选英雄',
    '自动配召唤师技能',
    '自动配符文',
    '自动配出装',
    '教练建议',
    '我的习惯',
    '闪现位置',
    '符文页 ID',
    '出装方案 ID',
    '局内提醒',
    '打野抓人提醒',
    '装备领先提醒阈值',
    '重复提醒步长',
    '冷却秒数',
    '保存',
    '恢复默认',
    '备份当前配置',
    '从最近备份恢复',
    '最近操作记录',
    '暂无自动操作记录',
  ]) {
    assert.ok(src.includes(text), `AiRulesPanel 缺少文案：${text}`)
  }
  assert.match(src, /flashSlot:\s*'F'/)
  assert.match(src, /flashSlot === 'D' \? 'D' : 'F'/)
  assert.match(src, /0 表示自动/)
  assert.match(src, /recentActions/)
  assert.match(src, /MAX_ACTIONS\s*=\s*10/)
  assert.match(src, /成功/)
  assert.match(src, /失败/)
})

test('AiRulesPanel 调用约定 api，并对缺失接口做兜底', () => {
  const src = read('src/components/AiRulesPanel.jsx')
  for (const method of [
    'aiConfigGet',
    'aiConfigSave',
    'aiConfigReset',
    'aiConfigBackup',
    'aiConfigRestore',
    'aiGateGet',
  ]) {
    assert.ok(src.includes(`client.${method}`), `AiRulesPanel 未调用 ${method}`)
  }
  assert.match(src, /typeof client\.aiConfigGet === 'function'/)
  assert.match(src, /typeof client\.aiConfigSave === 'function'/)
  assert.match(src, /typeof client\.aiConfigReset === 'function'/)
  assert.match(src, /typeof client\.aiConfigBackup === 'function'/)
  assert.match(src, /typeof client\.aiConfigRestore === 'function'/)
  assert.match(src, /typeof client\.aiGateGet === 'function'/)
  assert.match(src, /window\.lol/)
  assert.match(src, /aiConfigRestore\('latest'\)/)
  assert.match(src, /const disabled = !canGet \|\| !!busy/)
})

test('ai-rules.css 不写字体声明，只引用已定义的 --cd-* 令牌', () => {
  const css = stripComments(read('src/styles/deck/ai-rules.css'))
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
    assert.ok(defined.has(m[1]), `ai-rules.css 引用了未定义的令牌 ${m[1]}`)
  }
})

test('index.css 在 polish.css 之后、light.css 之前引入 ai-rules.css', () => {
  const index = read('src/styles/deck/index.css')
  const aiRulesAt = index.indexOf("@import './ai-rules.css';")
  assert.ok(aiRulesAt >= 0, 'index.css 缺少 ai-rules.css 引入')
  assert.ok(aiRulesAt > index.indexOf("@import './polish.css';"), 'ai-rules.css 应在 polish.css 之后')
  assert.ok(aiRulesAt < index.indexOf("@import './light.css';"), 'ai-rules.css 应在 light.css 之前')
  assert.ok(index.trim().endsWith("@import './light.css';"), 'light.css 仍然最后加载')
  assert.equal(index.match(/@import '\.\/ai-rules\.css';/g).length, 1, 'ai-rules.css 只引入一次')
})

test('SettingsPage 引入并挂载 AiRulesPanel', () => {
  const src = read('src/pages/SettingsPage.jsx')
  assert.match(src, /import AiRulesPanel from '\.\.\/components\/AiRulesPanel\.jsx'/)
  assert.equal(src.match(/<AiRulesPanel\b/g).length, 1, 'SettingsPage 只应挂载一个 AiRulesPanel')
  assert.match(src, /<AiRulesPanel api=\{api\} \/>/)
  assert.ok(src.includes('className="pane"'))
  assert.ok(src.includes('className="card"'))
})

test('mock.js 提供配置相关 mock，默认值与统一配置一致', () => {
  const src = read('src/mock.js')
  for (const method of [
    'aiConfigGet:',
    'aiConfigSave:',
    'aiConfigReset:',
    'aiConfigBackup:',
    'aiConfigRestore:',
  ]) {
    assert.ok(src.includes(method), `mock.js 缺少 ${method}`)
  }
  for (const fragment of [
    'flashSlot: \'F\'',
    'runePageId: 0',
    'itemSetId: 0',
    'preferredChampions: { all: [] }',
    'restartOnDecline: true',
    'autoPick: true',
    'autoSummonerSpells: true',
    'autoRunes: true',
    'autoItemSet: true',
    'coachAdvice: true',
    'jungleGankReminder: true',
    'equipmentLeadThreshold: 1500',
    'equipmentLeadRepeatStep: 1500',
    'cooldownSec: 60',
  ]) {
    assert.ok(src.includes(fragment), `mock.js 默认配置缺少 ${fragment}`)
  }
  assert.match(src, /aiConfigBackup: async \(\) => \{[\s\S]*?return \{ ok: true, data: \{ name \} \}/)
  assert.match(src, /aiConfigRestore: async \(nameOrLatest\) =>/)
})
