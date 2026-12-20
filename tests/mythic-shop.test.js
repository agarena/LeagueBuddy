'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { localizeSectionTitle } = require('../core/mythicshop')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('mythic shop section titles are localized', () => {
  assert.equal(localizeSectionTitle('Mythic Shop: featured'), '神话商店 · 精选')
  assert.equal(localizeSectionTitle('Mythic Shop: biweekly'), '神话商店 · 双周轮换')
  assert.equal(localizeSectionTitle('Mythic Shop: WEEKLY'), '神话商店 · 每周轮换')
  assert.equal(localizeSectionTitle('Mythic Shop: daily'), '神话商店 · 每日轮换')
  assert.equal(localizeSectionTitle('Mythic Shop: 本周轮换'), '神话商店 · 本周轮换')
})

test('mythic shop fetches fresh data in parallel with gzip and local champion names', () => {
  const source = read('core/mythicshop.js')
  assert.match(source, /Accept-Encoding/)
  assert.match(source, /gunzipSync/)
  assert.match(source, /Promise\.all\(\[shopPromise, catPromise, ownedPromise\]\)/)
  assert.match(source, /championLabel:/)
  assert.match(source, /aliasMapOf/)
  assert.match(source, /catalog\.load\(conn, \{ force: true \}\)/)
  assert.equal(source.includes('lol-mythic-shop.json'), false, '不再读取本地旧缓存')
  assert.equal(source.includes('readCache'), false)

  const page = read('src/pages/StorePage.jsx')
  assert.match(page, /正在从外部数据源实时拉取神话商店/)
  assert.match(page, /itemshop\.gg/)
  assert.match(page, /不使用旧缓存数据/)
  assert.match(page, /it\.championLabel/)
  assert.match(page, /重新实时拉取/)
  assert.equal(page.includes("sec.title.replace('Mythic Shop: '"), false)

  const css = read('src/styles.css')
  assert.match(css, /\.mythic-loading/)
})
