'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { normalizeSettings, mergeSettings, DEFAULT_SETTINGS } = require('../core/app-settings')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('外观主题设置：默认夜间模式，可切换日间模式并持久化', () => {
  assert.equal(DEFAULT_SETTINGS.theme, 'dark')
  assert.equal(normalizeSettings({}).theme, 'dark')
  assert.equal(normalizeSettings({ theme: 'light' }).theme, 'light')
  assert.equal(normalizeSettings({ theme: 'dark' }).theme, 'dark')
  assert.equal(normalizeSettings({ theme: 'bogus' }).theme, 'dark')
  assert.equal(mergeSettings(DEFAULT_SETTINGS, { theme: 'light' }).theme, 'light')
  const light = mergeSettings({ ...DEFAULT_SETTINGS, theme: 'light' }, { inGameSend: { channel: 'all' } })
  assert.equal(light.theme, 'light', '改其它设置不会把主题冲掉')
  assert.equal(mergeSettings(light, { theme: 'dark' }).theme, 'dark')
})

test('日间模式：主题工具、启动首帧、顶栏切换与设置页入口齐全', () => {
  const theme = read('src/lib/theme.js')
  assert.ok(theme.includes("THEME_STORAGE_KEY = 'lb-theme'"))
  assert.ok(theme.includes('export function applyTheme'))
  assert.ok(theme.includes("document.documentElement.dataset.theme = 'light'"))

  const main = read('src/main.jsx')
  assert.ok(main.includes('applyTheme(readInitialTheme(), { persist: false })'))

  const app = read('src/App.jsx')
  assert.ok(app.includes('toggleTheme'))
  assert.ok(app.includes("updateSettings({ theme: theme === 'light' ? 'dark' : 'light' })"))
  assert.ok(app.includes('IconSun') && app.includes('IconMoon'))

  const settingsPage = read('src/pages/SettingsPage.jsx')
  assert.ok(settingsPage.includes('外观主题'))
  assert.ok(settingsPage.includes("updateSettings({ theme: 'light' })"))
  assert.ok(settingsPage.includes("updateSettings({ theme: 'dark' })"))

  const css = read('src/styles/deck/light.css')
  assert.ok(css.includes("html[data-theme='light'] body"))
  assert.ok(css.includes('invert(1) hue-rotate(180deg)'))
  assert.ok(css.includes("html[data-theme='light'] body img"))
  assert.ok(css.includes('.lb-bg img'))
  assert.ok(read('src/styles/deck/index.css').includes("@import './light.css';"))
  assert.ok(read('src/styles/deck/index.css').trim().endsWith("@import './light.css';"), 'light.css 必须在最后加载')

  const client = read('src/lib/settings.js')
  assert.ok(client.includes("theme: 'dark'"))
  assert.ok(client.includes("next.theme = patch.theme === 'light' ? 'light' : 'dark'"))
})

test('设置抽屉承接对局增强卡片：自动化开关、事件规则、紧急录制与应急工具都可从界面触达', () => {
  const settingsPage = read('src/pages/SettingsPage.jsx')
  assert.ok(settingsPage.includes("import GameplayCards from '../components/settings/GameplayCards.jsx'"))
  assert.ok(settingsPage.includes('<GameplayCards api={api} settings={settings} updateSettings={updateSettings} />'))

  const cards = read('src/components/settings/GameplayCards.jsx')
  assert.ok(cards.includes("import EventRulesEditor from '../EventRulesEditor.jsx'"))
  assert.ok(cards.includes("import '../../styles/battle.css'"), '规则编辑器依赖的对局页样式必须随组件加载')
  for (const text of [
    '赛前与结算自动化开关',
    'autoAccept', 'autoStartMatchmaking', 'autoReturnToLobby', 'autoHonor', 'autoReconnect',
    '局内事件提醒（个性化规则）', '保存事件规则', '恢复默认规则',
    '五杀 / 死亡紧急录制', 'onPentakill', 'onDeath', 'durationSec', '打开片段文件夹',
    '进行时应急工具', 'playAgain', 'lobby:leave', 'champSelect:dodge',
  ]) {
    assert.ok(cards.includes(text), `GameplayCards missing ${text}`)
  }
  assert.ok(read('src/styles/battle.css').includes('.battle-page.btx-embed'), '嵌入设置抽屉的样式存在')
})
