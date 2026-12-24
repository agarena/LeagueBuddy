'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const DECK = path.join(ROOT, 'src/styles/deck')

function readDeck(name) {
  return fs.readFileSync(path.join(DECK, name), 'utf8')
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

test('字体栈以微软雅黑 UI 优先并统一回退顺序', () => {
  const tokens = stripComments(readDeck('tokens.css'))
  const match = /--cd-sans:\s*([^;]+);/.exec(tokens)
  assert.ok(match, 'tokens.css 缺少 --cd-sans')
  const stack = match[1].split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
  assert.equal(stack[0], 'Microsoft YaHei UI')
  assert.equal(stack[1], 'Microsoft YaHei')
  assert.ok(stack.includes('PingFang SC'))
  assert.equal(stack[stack.length - 1], 'sans-serif')
  assert.ok(stack.indexOf('Microsoft YaHei UI') < stack.indexOf('Segoe UI'), '中文字体必须排在 Segoe UI 之前')
})

test('字重只保留 400 / 700 两档，tokens/base/typography 不出现 500/600 声明', () => {
  const tokens = stripComments(readDeck('tokens.css'))
  assert.match(tokens, /--cd-fw-regular:\s*400;/)
  assert.match(tokens, /--cd-fw-strong:\s*700;/)
  for (const name of ['tokens.css', 'base.css', 'typography.css']) {
    const css = stripComments(readDeck(name))
    const bad = css.match(/font-weight:\s*(500|600)\b/g)
    assert.equal(bad, null, `${name} 仍存在中间字重声明：${bad && bad.join(', ')}`)
  }
  const base = stripComments(readDeck('base.css'))
  assert.match(base, /\.btn\s*\{[^}]*font-weight:\s*var\(--cd-fw-strong\)/s)
})

test('字号一律整数像素：令牌与 base/typography 不出现小数 px', () => {
  const tokens = stripComments(readDeck('tokens.css'))
  const sizeTokens = tokens.match(/--cd-fs-[a-z0-9-]+:\s*[^;]+;/g) || []
  assert.ok(sizeTokens.length >= 8, 'tokens.css 字号阶梯缺失')
  for (const decl of sizeTokens) {
    assert.match(decl, /:\s*\d+px;/, `字号令牌必须是整数 px：${decl}`)
  }
  for (const name of ['base.css', 'typography.css']) {
    const css = stripComments(readDeck(name))
    const decimal = css.match(/font-size:\s*\d*\.\d+px/g)
    assert.equal(decimal, null, `${name} 存在小数像素字号：${decimal && decimal.join(', ')}`)
  }
})

test('全站样式不出现小数像素字号与 500/600 中间字重', () => {
  const files = fs.readdirSync(DECK).filter((name) => name.endsWith('.css')).map((name) => path.join(DECK, name))
  files.push(path.join(ROOT, 'src/styles.css'), path.join(ROOT, 'src/float/capsule.css'))
  for (const file of files) {
    const css = stripComments(fs.readFileSync(file, 'utf8'))
    const rel = path.relative(ROOT, file).replace(/\\/g, '/')
    const decimal = css.match(/font-size:\s*\d*\.\d+px/g)
    assert.equal(decimal, null, `${rel} 存在小数像素字号：${decimal && decimal.join(', ')}`)
    const midWeight = css.match(/font(?:-weight)?:\s*(500|550|600|650)\b/g)
    assert.equal(midWeight, null, `${rel} 存在中间字重声明：${midWeight && midWeight.join(', ')}`)
  }
})

test('typography.css 经 base.css 顶部引入并落在入口链上', () => {
  const index = readDeck('index.css')
  assert.match(index, /@import '\.\/base\.css';/)
  assert.match(index, /@import '\.\/tokens\.css';/)
  const base = readDeck('base.css')
  const firstStatement = stripComments(base).trim().split('\n')[0].trim()
  assert.equal(firstStatement, "@import './typography.css';", 'base.css 第一条语句必须是引入 typography.css')
  const typography = stripComments(readDeck('typography.css'))
  assert.match(typography, /body\s*\{[^}]*font-family:\s*var\(--cd-sans\)/s)
  assert.match(typography, /body\s*\{[^}]*font-size:\s*var\(--cd-fs-2\)/s)
  assert.match(typography, /body\s*\{[^}]*font-weight:\s*var\(--cd-fw-regular\)/s)
  assert.match(typography, /body\s*\{[^}]*font-synthesis-weight:\s*none/s)
  assert.match(typography, /body\s*\{[^}]*-webkit-font-smoothing:\s*auto/s)
  assert.match(typography, /-webkit-text-size-adjust:\s*100%/)
})

test('toast 不再用 translateX(-50%) 居中，避免半像素位移让文字发虚', () => {
  const base = stripComments(readDeck('base.css'))
  assert.doesNotMatch(base, /translateX\(-50%\)/)
  assert.match(base, /\.toast\s*\{[^}]*margin:\s*0 auto;/s)
  assert.match(base, /\.toast\s*\{[^}]*width:\s*fit-content;/s)
})
