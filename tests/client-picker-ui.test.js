'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function load(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader: 'jsx', format: 'cjs', target: 'node18', jsx: 'automatic' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

test('多客户端候选项渲染成可点击列表并显示账号、PID 与端口', () => {
  const ClientPicker = load('src/components/ClientPicker.jsx').default
  const html = renderToStaticMarkup(React.createElement(ClientPicker, {
    clients: [
      { pid: 4001, port: 50001, region: 'HN1', summoner: { gameName: '一号', tagLine: '0001' } },
      { pid: 4002, port: 50002, region: 'HN1', summoner: null },
    ],
  }))
  assert.match(html, /检测到 2 个客户端/)
  assert.match(html, /一号#0001/)
  assert.match(html, /未登录 \/ 未知账号/)
  assert.match(html, /PID 4001/)
  assert.match(html, /端口 50002/)
  assert.equal((html.match(/class="nc-client"/g) || []).length, 2)
  assert.equal((html.match(/<button/g) || []).length, 2)
  const single = renderToStaticMarkup(React.createElement(ClientPicker, {
    clients: [{ pid: 4001, port: 50001, summoner: { gameName: '一号', tagLine: '0001' } }],
  }))
  assert.equal(single, '', '只有一个客户端时不渲染选择列表')
  const source = read('src/components/ClientPicker.jsx')
  assert.match(source, /lcuConnect/)
  assert.match(source, /item\.pid != null \? item\.pid : \{ port: item\.port \}/)
  assert.equal(/重新连接|重新检测|刷新连接|重连/.test(source), false)
})

test('未连接页与客户端页接入多客户端选择，并去掉重复的原因文案', () => {
  const notConnected = read('src/components/NotConnected.jsx')
  assert.match(notConnected, /import ClientPicker from '\.\/ClientPicker\.jsx'/)
  assert.match(notConnected, /status && status\.clients/)
  assert.match(notConnected, /multipleClients/)
  assert.match(notConnected, /<ClientPicker clients=\{clients\}/)
  assert.match(notConnected, /检测到多个英雄联盟客户端/)
  assert.match(notConnected, /status\.reason !== desc/, '同一句原因不再重复显示')
  const clientPage = read('src/pages/ClientPage.jsx')
  assert.match(clientPage, /import ClientPicker from '\.\.\/components\/ClientPicker\.jsx'/)
  assert.match(clientPage, /status && status\.clients/)
  assert.match(clientPage, /<ClientPicker clients=\{clients\} api=\{api\}/)
  assert.match(clientPage, /检测到多个英雄联盟客户端/)
  const css = read('src/styles/deck/components.css')
  for (const selector of ['.nc-clients', '.nc-client', '.nc-client-name', '.nc-client-meta', '.nc-client-err']) {
    assert.ok(css.includes(selector), `components.css missing ${selector}`)
  }
  const catalog = require('../core/error-catalog')
  const known = catalog.getKnownError('MULTIPLE_CLIENTS')
  assert.ok(known)
  assert.match(known.title, /多个/)
  assert.ok(known.solutions.some((text) => text.includes('点击')))
})
