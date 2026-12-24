'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const DECK = path.join(ROOT, 'src/styles/deck')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const readDeck = (name) => fs.readFileSync(path.join(DECK, name), 'utf8')
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

const FONT_DECL = /(^|[;{\s])font(?:-family|-size|-weight)?\s*:/m

function parseHex(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
}

// 与 light.css 的 invert(1) hue-rotate(180deg) 同口径的近似计算，用来核对日间模式对比度
function applyLightFilter(rgb) {
  const a = Math.PI
  const c = Math.cos(a)
  const s = Math.sin(a)
  const m = [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ]
  const [r, g, b] = rgb.map((v) => (255 - v) / 255)
  return [
    m[0] * r + m[1] * g + m[2] * b,
    m[3] * r + m[4] * g + m[5] * b,
    m[6] * r + m[7] * g + m[8] * b,
  ].map((v) => Math.max(0, Math.min(255, Math.round(v * 255))))
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const n = v / 255
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a, b) {
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('第二轮打磨不写任何字体声明，也不硬编码主色', () => {
  for (const name of ['polish.css', 'light.css', 'ai-control.css', 'ai-rules.css']) {
    const css = stripComments(readDeck(name))
    assert.doesNotMatch(css, FONT_DECL, `${name} 不应声明字体相关属性`)
    assert.doesNotMatch(css, /#4fe3c1|#e8b86a|#ff6f6b/i, `${name} 不应硬编码主色`)
    assert.doesNotMatch(css, /rgba\(\s*79,\s*227,\s*193/, `${name} 青绿应通过 --cd-teal-* 令牌引用`)
    assert.doesNotMatch(css, /rgba\(\s*232,\s*184,\s*106/, `${name} 琥珀应通过 --cd-amber-* 令牌引用`)
    assert.doesNotMatch(css, /rgba\(\s*255,\s*111,\s*107/, `${name} 珊瑚应通过 --cd-red-* 令牌引用`)
    assert.doesNotMatch(css, /scrollbar-width:\s*thin/, `${name} 不使用 thin 滚动条`)
  }
})

test('日间模式：对比度令牌、卡片阴影、滚动条与 AI 控件有对应覆盖', () => {
  const css = stripComments(readDeck('light.css'))
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--cd-red:\s*#[0-9a-f]{6}/is)
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--cd-red-soft:\s*rgba\(/is)
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--cd-red-line:\s*rgba\(/is)
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--cd-dim:\s*#[0-9a-f]{6}/is)
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--cd-shadow-card:/is)
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--cd-shadow-pop:/is)
  assert.match(css, /html\[data-theme='light'\]\s*\{[^}]*--shadow:/is)
  assert.match(css, /html\[data-theme='light'\]::-webkit-scrollbar-track/)
  assert.match(css, /html\[data-theme='light'\]::-webkit-scrollbar-thumb/)
  assert.match(css, /html\[data-theme='light'\]\s*\.ai-gate-toggle\.is-off/)
  assert.match(css, /html\[data-theme='light'\]\s*\.cd-drawer/)
  assert.match(css, /html\[data-theme='light'\]\s*\.cd-modal/)
  assert.match(css, /html\[data-theme='light'\]\s*\.toast/)
  // 保留原有反色基线与图片还原规则
  assert.match(css, /html\[data-theme='light'\] body\s*\{[^}]*filter:\s*invert\(1\) hue-rotate\(180deg\)/s)
  assert.match(css, /html\[data-theme='light'\] body img/)
})

test('日间模式关键文字令牌反色后仍满足小字对比度', () => {
  const css = stripComments(readDeck('light.css'))
  const pick = (name) => {
    const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
    assert.ok(m, `light.css 缺少 ${name}`)
    return parseHex(m[1])
  }
  const panel = applyLightFilter([11, 20, 29])
  const surface = applyLightFilter([15, 24, 34])
  const red = applyLightFilter(pick('--cd-red'))
  const dim = applyLightFilter(pick('--cd-dim'))
  for (const bg of [panel, surface]) {
    assert.ok(contrast(red, bg) >= 4.5, `日间 --cd-red 对比度不足：${contrast(red, bg).toFixed(2)}`)
    assert.ok(contrast(dim, bg) >= 4.5, `日间 --cd-dim 对比度不足：${contrast(dim, bg).toFixed(2)}`)
  }
})

test('第二轮统一层：卡片过渡、悬停、聚焦与空态规则存在', () => {
  const css = stripComments(readDeck('polish.css'))
  assert.match(css, /\.card,[\s\S]*?transition:\s*border-color 0\.16s var\(--cd-ease\)/)
  for (const selector of [
    '.loot-card:hover',
    '.poro-card:hover',
    '.ban-card:hover',
    '.plan-side:hover',
    '.ai-rules-action-empty',
    '.skin-advisor-input',
    '.lb-search:focus-within',
    '.lb-mode-search:focus-within',
    '.lb-mode-select:focus-visible',
    '.lb-mode-field select:focus-visible',
    '.lb-mode-field input:focus-visible',
  ]) {
    assert.ok(css.includes(selector), `polish.css missing ${selector}`)
  }
  assert.match(css, /\.skin-advisor-input\s*\{[^}]*transition:/s)
  assert.match(css, /\.ai-rules-action-empty\s*\{[^}]*text-align:\s*center/s)
  assert.match(css, /\.lb-search:focus-within,[\s\S]*?box-shadow:\s*0 0 0 2px rgb\(var\(--cd-hx-gold-rgb\) \/ 28%\)/)
  assert.match(css, /\.card\s*\{[^}]*min-width:\s*0/s)
})

test('AI 护栏控件：聚焦环、按压与悬停反馈统一', () => {
  const css = stripComments(readDeck('ai-control.css'))
  assert.match(css, /\.ai-gate-btn:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--cd-teal\)/s)
  assert.match(css, /\.ai-gate-btn:active:not\(:disabled\)\s*\{[^}]*transform:\s*translateY\(1px\)/s)
  assert.match(css, /\.ai-gate-toggle\.is-on:hover:not\(:disabled\)\s*\{[^}]*border-color:\s*var\(--cd-teal\)/s)
  assert.match(css, /\.ai-gate-toggle\.is-off:hover:not\(:disabled\)\s*\{[^}]*border-color:\s*var\(--cd-teal-line\)/s)
  assert.match(css, /\.ai-gate-btn\s*\{[^}]*min-width:\s*0/s)
  assert.match(css, /\.ai-gate-btn > span\s*\{[^}]*text-overflow:\s*ellipsis/s)
  assert.match(css, /@media \(max-width: 1080px\)[\s\S]*?\.ai-gate-toggle\s*\{[^}]*padding:\s*0 9px/s)
})

test('AI 规则设置：窄屏、长文本、禁用态与区块标题统一', () => {
  const css = stripComments(readDeck('ai-rules.css'))
  assert.match(css, /\.ai-rules-refresh\s*\{[^}]*min-height:\s*28px/s)
  assert.match(css, /\.ai-rules-section-head\s*\{[^}]*flex-wrap:\s*wrap/s)
  assert.match(css, /\.ai-rules-action-row\s*\{[^}]*overflow-wrap:\s*anywhere/s)
  assert.match(css, /\.ai-rules-action-list\s*\{[^}]*overflow-x:\s*hidden/s)
  assert.match(css, /\.ai-rules-field\s*\{[^}]*min-width:\s*0/s)
  assert.match(css, /\.ai-rules \.input:disabled,[\s\S]*?\.ai-rules \.select:disabled/)
  const jsx = read('src/components/AiRulesPanel.jsx')
  const titles = jsx.match(/className="ai-rules-section-title cd-fw-strong"/g) || []
  assert.ok(titles.length >= 5, 'AiRulesPanel 区块标题应统一带 cd-fw-strong')
  assert.doesNotMatch(jsx, /fontWeight|font-weight/, '组件不写内联字体声明')
})

test('index.css 引入顺序：polish 在 AI 样式与日间模式之前，light.css 最后', () => {
  const index = readDeck('index.css')
  const at = (name) => index.indexOf(`@import './${name}';`)
  for (const name of ['polish.css', 'ai-control.css', 'ai-rules.css', 'light.css']) {
    assert.ok(at(name) >= 0, `index.css 缺少 ${name}`)
    assert.equal(index.split(`@import './${name}';`).length - 1, 1, `${name} 只引入一次`)
  }
  assert.ok(at('polish.css') > at('draft.css'), 'polish.css 必须在页面样式之后')
  assert.ok(at('polish.css') < at('ai-control.css'), 'polish.css 必须在 ai-control.css 之前')
  assert.ok(at('ai-control.css') < at('ai-rules.css'), 'ai-control.css 必须在 ai-rules.css 之前')
  assert.ok(at('ai-rules.css') < at('light.css'), 'ai-rules.css 必须在 light.css 之前')
  assert.ok(index.trim().endsWith("@import './light.css';"), 'light.css 仍然最后加载')
})
