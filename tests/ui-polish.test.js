'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const DECK_DIR = path.join(ROOT, 'src', 'styles', 'deck')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const readDeck = (name) => fs.readFileSync(path.join(DECK_DIR, name), 'utf8')
const deckFiles = fs.readdirSync(DECK_DIR).filter((name) => name.endsWith('.css'))

test('P2 统一层：polish.css 接在页面样式之后、日间模式之前', () => {
  const index = readDeck('index.css')
  assert.match(index, /@import '\.\/polish\.css';/)
  const polishAt = index.indexOf("@import './polish.css';")
  assert.ok(polishAt > index.indexOf("@import './draft.css';"), 'polish.css 必须在页面样式之后加载')
  assert.ok(polishAt < index.indexOf("@import './light.css';"), 'polish.css 必须在 light.css 之前加载')
  assert.ok(index.trim().endsWith("@import './light.css';"), 'light.css 仍然最后加载')
})

test('P2 统一层不写字体声明，也不硬编码主色', () => {
  const css = readDeck('polish.css')
  assert.doesNotMatch(css, /(^|[;{\s])font-family\s*:/m)
  assert.doesNotMatch(css, /(^|[;{\s])font-size\s*:/m)
  assert.doesNotMatch(css, /(^|[;{\s])font-weight\s*:/m)
  assert.doesNotMatch(css, /(^|[;{\s])font\s*:/m)
  assert.doesNotMatch(css, /#4fe3c1|#e8b86a|#ff6f6b/i, '统一层不应重复硬编码主色')
  assert.doesNotMatch(css, /rgba\(\s*79,\s*227,\s*193/, '青绿应通过 --cd-teal-* 令牌引用')
  assert.doesNotMatch(css, /rgba\(\s*232,\s*184,\s*106/, '琥珀应通过 --cd-amber-* 令牌引用')
  assert.doesNotMatch(css, /rgba\(\s*255,\s*111,\s*107/, '珊瑚应通过 --cd-red-* 令牌引用')
  assert.doesNotMatch(css, /scrollbar-width:\s*thin/, '不使用 thin 滚动条')
  assert.match(css, /var\(--cd-teal\)/)
  assert.match(css, /var\(--cd-line\)/)
})

test('P2 统一层提供卡片、弹层、空态与控件反馈的共享规则', () => {
  const css = readDeck('polish.css')
  for (const selector of [
    '.card', '.cd-panel', '.cd-scope-head', '.cd-kpi', '.act-card', '.poro-card',
    '.ban-card', '.claim-card', '.loot-card', '.cd-wallet-pop', '.cd-refresh-pop',
    '.dc-panel', '.rd-player-results', '.empty', '.cd-state', '.chat-empty',
    '.ban-empty', '.btn', '.cd-seg-btn', '.status-table tbody tr:hover',
    '.lb-pcard:focus-visible', '.dc-check input:focus-visible + span',
    '::-webkit-scrollbar-track',
  ]) {
    assert.ok(css.includes(selector), `polish.css missing ${selector}`)
  }
  assert.match(css, /--cd-radius-md:\s*4px/)
  assert.match(css, /--cd-radius-lg:\s*6px/)
  assert.match(css, /@keyframes cd-pop-in/)
  assert.match(css, /:active:not\(:disabled\)/)
  assert.match(css, /--cd-transition:/)
})

test('所有 deck 样式引用的 --cd-* 令牌都有定义', () => {
  const defined = new Set()
  for (const m of readDeck('tokens.css').matchAll(/(--cd-[a-z0-9-]+)\s*:/g)) defined.add(m[1])
  for (const m of readDeck('polish.css').matchAll(/(--cd-[a-z0-9-]+)\s*:/g)) defined.add(m[1])
  for (const file of deckFiles) {
    const css = readDeck(file)
    for (const m of css.matchAll(/var\((--cd-[a-z0-9-]+)/g)) {
      assert.ok(defined.has(m[1]), `${file} 引用了未定义的令牌 ${m[1]}`)
    }
  }
  assert.equal(readDeck('matches.css').includes('--cd-gold'), false, '战绩页不再引用不存在的 --cd-gold')
})

test('主要页面的补漏类与设置页细节已存在', () => {
  const room = readDeck('room.css')
  for (const selector of ['.lb-pcard-nodata', '.lb-pcard-recent', '.lb-team-note']) {
    assert.ok(room.includes(selector), `room.css missing ${selector}`)
  }
  const shell = readDeck('shell.css')
  for (const selector of ['.dc-wrap', '.dc-split', '.dc-panel', '.dc-check-row', '.dc-shop-row']) {
    assert.ok(shell.includes(selector), `shell.css missing ${selector}`)
  }
  const polish = readDeck('polish.css')
  for (const selector of ['.dc-split:hover', '.dc-wrap.is-open .dc-split', '.pane', '.switch input:focus-visible + .track']) {
    assert.ok(polish.includes(selector), `polish.css missing ${selector}`)
  }
  const settings = read('src/pages/SettingsPage.jsx')
  assert.ok(settings.includes('className="pane"'))
  assert.ok(settings.includes('className="card"'))
})
