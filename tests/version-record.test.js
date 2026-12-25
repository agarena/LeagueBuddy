'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
}

function parseVersionTable(md) {
  const section = md.split('## 当前版本状态')[1] || ''
  const table = section.split('\n## ')[0]
  const get = (label) => {
    const m = new RegExp(`\\|\\s*${label}[^|]*\\|\\s*([^\\n]+?)\\s*\\|`).exec(table)
    return m ? m[1].trim() : ''
  }
  const localRow = get('本地最新版本')
  const localArtifactRow = get('本地测试版产物')
  const publicRow = get('对外发布版')
  const onlineRow = get('线上安装包')
  return {
    localVersion: (/^\*\*([^*]+)\*\*/.exec(localRow) || [])[1] || '',
    publicVersion: (/^\*\*([^*]+)\*\*/.exec(publicRow) || [])[1] || '',
    localArtifactRow,
    publicRow,
    onlineRow,
  }
}

test('AGENTS.md version table stays in sync with package.json and site/api/latest.json', () => {
  const pkg = JSON.parse(read('package.json'))
  const latest = JSON.parse(read('site/api/latest.json'))
  const table = parseVersionTable(read('AGENTS.md'))

  assert.equal(table.localVersion, pkg.version, 'AGENTS local version must equal package.json')
  assert.equal(table.publicVersion, latest.version, 'AGENTS public version must equal site/api/latest.json')
  const hasZip = table.localArtifactRow.includes(`LeagueBuddy-${pkg.version}-`)
  const fastSynced = table.localArtifactRow.includes('快速同步') && table.localArtifactRow.includes(`已更新为 ${pkg.version}`)
  assert.ok(hasZip || fastSynced, 'local artifact row must mention current version (zip or fast sync)')

  const zipName = path.posix.basename(String(latest.downloadUrl || '').split('?')[0])
  assert.ok(table.onlineRow.includes(zipName), 'online package row must mention current zip')
  assert.ok(table.onlineRow.includes(`${latest.size.toLocaleString('en-US')} B`), 'online package row size must match')
  assert.ok(table.onlineRow.includes(latest.sha256), 'online package row SHA256 must match')
  const latestEntry = new RegExp(`LeagueBuddy-${latest.version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d{12}-x64\\.zip`)
  assert.match(zipName, latestEntry)
  assert.match(String(latest.downloadUrl), /sharecode=2SLFJLFSPC/)
})

test('local version references in README, docs, demo and mock stay in sync', () => {
  const pkg = JSON.parse(read('package.json'))
  const version = pkg.version
  assert.ok(read('README.md').includes(`v${version}`), 'README version')
  assert.ok(read('docs/使用说明.txt').includes(`LeagueBuddy ${version}`), 'docs version')
  const demo = JSON.parse(read('demo/demo-data.json'))
  assert.equal(demo.info.version, version)
  const mock = read('src/mock.js')
  assert.ok(mock.includes(`version: '${version}'`), 'mock info version')
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
})
