'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function load(filename) {
  const full = path.join(ROOT, filename)
  const { code } = transformSync(fs.readFileSync(full, 'utf8'), { loader: 'js', format: 'cjs', target: 'node18' })
  const mod = new Module(full, module)
  mod.filename = full
  mod.paths = Module._nodeModulePaths(path.dirname(full))
  mod._compile(code, full)
  return mod.exports
}

test('deck formatters use 个百分点 for differences and never emit pp', () => {
  const { formatSignedPercentPoints, formatDeltaText, modeWindowStatus } = load('src/lib/deckFormat.js')
  assert.equal(formatSignedPercentPoints(0.012), '+1.2 个百分点')
  assert.equal(formatSignedPercentPoints(-0.01), '−1.0 个百分点')
  assert.equal(formatSignedPercentPoints(0), '0.0 个百分点')
  assert.equal(formatDeltaText(0.025).text, '+2.5 个百分点')
  assert.equal(formatDeltaText(-0.025).direction, 'down')
  assert.doesNotMatch(formatDeltaText(0.5).text, /\bpp\b/)
  assert.match(modeWindowStatus(1000).label, /1000 场已满/)
  assert.match(modeWindowStatus(42).label, /42\/1000/)
})

test('Command Deck shell keeps drag region and all currencies', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8')
  const shellCss = fs.readFileSync(path.join(ROOT, 'src/styles/deck/shell.css'), 'utf8')
  assert.match(app, /cd-topbar/)
  assert.match(app, /cd-nav-item/)
  assert.match(app, /cd-account-eye/)
  assert.match(app, /cd-win-controls/)
  assert.doesNotMatch(app, /className="topbar cd-topbar"/)
  assert.doesNotMatch(app, /nav-btn/)
  assert.match(app, /蓝色精粹/)
  assert.match(app, /橙色精粹/)
  assert.match(app, /神话精萃/)
  assert.match(app, /essence-group/)
  assert.match(app, /nav-scroll/)
  assert.match(shellCss, /-webkit-app-region:\s*drag/)
  assert.match(shellCss, /-webkit-app-region:\s*no-drag/)
  assert.match(shellCss, /\.cd-nav-item\.is-active::before/)
  assert.match(shellCss, /\.cd-nav-item\.is-active::after/)
  assert.match(shellCss, /\.cd-wallet \.rp\b/)
  assert.match(shellCss, /\.cd-wallet \.essence-group\b/)
})

test('Command Deck toast overrides fixed top so it stays a compact bottom toast', () => {
  const base = fs.readFileSync(path.join(ROOT, 'src/styles/deck/base.css'), 'utf8')
  assert.match(base, /\.toast\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*28px;/)
  assert.match(base, /max-width:\s*min\(560px, 90vw\)/)
})

test('Command Deck tokens define required signal colors and reduced motion fallback', () => {
  const tokens = fs.readFileSync(path.join(ROOT, 'src/styles/deck/tokens.css'), 'utf8')
  assert.match(tokens, /--cd-teal:\s*#4fe3c1/i)
  assert.match(tokens, /prefers-reduced-motion:\s*reduce/)
  assert.match(tokens, /--cd-amber:/)
  assert.match(tokens, /--cd-red:/)
})
