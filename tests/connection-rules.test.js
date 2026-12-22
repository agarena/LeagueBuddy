'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(jsx?|tsx?)$/.test(entry.name)) out.push(full)
  }
  return out
}

test('所有界面都不提供手动重连 / 刷新连接按钮，连接状态由后台自动恢复', () => {
  const files = [
    path.join(ROOT, 'src', 'App.jsx'),
    ...walk(path.join(ROOT, 'src', 'pages')),
    ...walk(path.join(ROOT, 'src', 'components')),
    ...walk(path.join(ROOT, 'src', 'float')),
  ]
  const hits = []
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8')
    const blocks = source.match(/<button\b[\s\S]*?<\/button>/g) || []
    for (const block of blocks) {
      if (/重新连接|重新检测|刷新连接|重连/.test(block)) {
        hits.push(`${path.relative(ROOT, file)}: ${block.replace(/\s+/g, ' ').slice(0, 140)}`)
      }
    }
  }
  assert.deepEqual(hits, [], `界面按钮里不能出现手动重连入口：\n${hits.join('\n')}`)

  const client = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'ClientPage.jsx'), 'utf8')
  assert.ok(client.includes('程序会在后台自动检测客户端，启动并登录完成后这里会自动就绪'), '未连接画面应提示后台自动检测')
  assert.equal(/重新检测|重新连接|刷新连接/.test(client), false, 'ClientPage 不能出现手动重连字样')
  const notConnected = fs.readFileSync(path.join(ROOT, 'src', 'components', 'NotConnected.jsx'), 'utf8')
  assert.equal(/重新检测|重新连接|刷新连接/.test(notConnected), false, 'NotConnected 不能出现手动重连字样')
})
