'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

test('滚动条悬停变宽：统一轨道宽度、悬停类名与全局监听已接入', () => {
  const main = fs.readFileSync(path.join(ROOT, 'src', 'main.jsx'), 'utf8')
  assert.match(main, /import '\.\/styles\/scrollbar\.css'/)
  assert.match(main, /installScrollbarHover\(\)/)
  const css = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'scrollbar.css'), 'utf8')
  assert.match(css, /::-webkit-scrollbar\s*\{[\s\S]*width:\s*12px !important/)
  assert.match(css, /border:\s*3px solid transparent !important/)
  assert.match(css, /\.is-scrollbar-hover::-webkit-scrollbar-thumb/)
  assert.match(css, /border-width:\s*1px !important/)
  const js = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'scrollbarHover.js'), 'utf8')
  assert.match(js, /elementsFromPoint/)
  assert.match(js, /is-scrollbar-hover/)
  assert.match(js, /addEventListener\('pointermove'/)
  const styleFiles = [
    'src/styles.css',
    'src/styles/battle.css',
    'src/styles/hextech.css',
    'src/styles/deck/loot.css',
    'src/styles/deck/room.css',
    'src/styles/deck/flow.css',
    'src/styles/deck/draft.css',
  ]
  for (const file of styleFiles) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8')
    assert.doesNotMatch(text, /scrollbar-width:\s*thin/, `${file} 不应再使用 thin 滚动条（会覆盖悬停样式）`)
  }
})
