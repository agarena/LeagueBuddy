'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const SITE = path.join(ROOT, 'site')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const html = read('site/index.html')
const css = read('site/assets/css/site.css')
const js = read('site/assets/js/site.js')
const latest = JSON.parse(read('site/api/latest.json'))
const pkg = JSON.parse(read('package.json'))
const mb = (bytes) => (bytes / 1048576).toFixed(1)

function relExists(ref, baseDir) {
  const clean = decodeURIComponent(ref.split('?')[0].split('#')[0])
  return fs.existsSync(path.resolve(baseDir, clean))
}

function htmlAttrValues(source, attr) {
  const out = []
  const re = new RegExp(`\\b${attr}="([^"]+)"`, 'g')
  let m
  while ((m = re.exec(source))) out.push(m[1])
  return out
}

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0)
  }
  return 0
}

test('site release facts stay in sync with latest.json, package and local artifacts', () => {
  assert.ok(compareVersions(latest.version, pkg.version) <= 0, 'published site must not be newer than package')
  const zipName = decodeURIComponent(latest.downloadUrl.split('/').pop().split('?')[0])
  const fileNameMatch = new RegExp(`^LeagueBuddy-${escapeRe(latest.version)}-(\\d{4})(\\d{2})(\\d{2})(\\d{2})(\\d{2})-x64\\.zip$`).exec(zipName)
  assert.ok(fileNameMatch, 'main download filename carries YYYYMMDDHHMM build stamp')
  assert.ok(html.includes(`v${latest.version}`), 'hero/nav/footer version')
  assert.ok(html.includes(zipName), 'main download filename')
  assert.ok(html.includes(latest.sha256), 'SHA256')
  assert.ok(html.includes(latest.publishedAt.slice(0, 10)), 'publish date')
  assert.ok(html.includes(`${mb(latest.size)} MB`), 'main package size label')
  assert.ok(html.includes(`${mb(latest.models.size)} MB`), 'models package size label')
  assert.ok(js.includes("'开始下载 · LeagueBuddy'"), 'download toast label hook')
  assert.doesNotMatch(js, /LeagueBuddy v\d+\.\d+\.\d+/, 'download toast must read version from the page, not a hardcoded release')

  const modelsName = latest.models.downloadUrl.split('/').pop().split('?')[0]
  assert.ok(html.includes(`assets/downloads/${modelsName}`), 'models download filename')

  const betaBlock = /<div class="beta-entry"[\s\S]*?<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(html)
  const betaName = betaBlock ? decodeURIComponent(betaBlock[1].split('/').pop()) : null
  if (betaBlock) {
    assert.match(betaBlock[1], /^assets\/downloads\/LeagueBuddy-\d+\.\d+\.\d+-\d{12}-x64\.zip$/, 'beta download points to a timestamped package')
    assert.notEqual(betaName, zipName, 'beta package must not replace the stable main package')
    assert.ok(betaBlock[2].includes('下载内测版'), 'beta download button has clear label')
    assert.ok(betaBlock[1] !== `assets/downloads/${zipName}`, 'beta entry keeps stable download unchanged')
  }

  const downloads = path.join(SITE, 'assets/downloads')
  const zips = fs.readdirSync(downloads).filter((name) => name.endsWith('.zip'))
  const mainZips = zips.filter((name) => name !== modelsName)
  for (const name of mainZips) {
    assert.ok(name === zipName || name === betaName, `unexpected package in site downloads: ${name}`)
  }
  assert.ok(mainZips.includes(zipName), 'latest stable timestamped package stays in site downloads')
  const zipPath = path.join(downloads, zipName)
  if (fs.existsSync(zipPath)) {
    assert.equal(fs.statSync(zipPath).size, latest.size, 'zip byte size matches latest.json')
  }
  const betaPath = betaName ? path.join(downloads, betaName) : null
  if (betaPath && fs.existsSync(betaPath)) {
    assert.ok(betaBlock[2].includes(`${mb(fs.statSync(betaPath).size)} MB`), 'beta package size label matches zip')
  }
  const modelsPath = path.join(downloads, modelsName)
  if (fs.existsSync(modelsPath)) {
    assert.equal(fs.statSync(modelsPath).size, latest.models.size, 'models zip byte size matches latest.json')
  }
})

test('local docs, mock data and repository links use the same version and URL', () => {
  const guide = read('docs/使用说明.txt')
  assert.match(guide, new RegExp(`^LeagueBuddy ${pkg.version.replace(/\./g, '\\.')} · 便携版`))
  const releaseGuide = path.join(ROOT, 'release/current/LeagueBuddy/使用说明.txt')
  if (fs.existsSync(releaseGuide)) {
    const releaseText = fs.readFileSync(releaseGuide, 'utf8')
    if (releaseText !== guide) {
      const m = /^LeagueBuddy ([0-9]+[.][0-9]+[.][0-9]+) · 便携版/.exec(releaseText)
      assert.ok(m, 'release guide carries a version line')
      assert.ok(compareVersions(m[1], pkg.version) <= 0, 'release guide must not be newer than docs')
    }
  }
  assert.equal(JSON.parse(read('demo/demo-data.json')).info.version, pkg.version)
  assert.ok(read('src/mock.js').includes(`version: '${pkg.version}'`))
  const zipName = decodeURIComponent(latest.downloadUrl.split('/').pop().split('?')[0])
  assert.ok(read('README.md').includes(`v${pkg.version}`))
  if (compareVersions(pkg.version, latest.version) === 0) assert.ok(read('README.md').includes(zipName))
  assert.ok(read('README.md').includes('github.com/agarena/LeagueBuddy'))
  assert.ok(read('src/App.jsx').includes('https://github.com/agarena/LeagueBuddy/releases/latest'))
  assert.ok(!read('src/App.jsx').includes('agarena/lol-skin-planner'))
})

test('changelog page renders site and app blocks and matches the current release', () => {
  const cl = read('site/changelog.html')
  assert.ok(html.includes('changelog.html'), 'index links to changelog page')
  assert.ok(cl.includes(`v${latest.version}`), 'changelog shows current version')
  assert.ok(cl.includes(`Release v${latest.version}`), 'changelog release heading')
  assert.ok(cl.includes('网站更新'), 'site update label')
  assert.ok(cl.includes('安装包更新'), 'app update label')
  const currentEntry = new RegExp(`<article[^>]*data-version="${escapeRe(latest.version)}"[\\s\\S]*?</article>`).exec(cl)
  assert.ok(currentEntry, 'current release entry exists')
  const siteBlock = /<section class="cl-block[^"]*" data-update-type="site">[\s\S]*?<\/section>/.exec(currentEntry[0])
  const appBlock = /<section class="cl-block[^"]*" data-update-type="app">[\s\S]*?<\/section>/.exec(currentEntry[0])
  assert.ok(siteBlock && siteBlock[0].includes('<li>'), 'site update block has items')
  assert.ok(appBlock && appBlock[0].includes('<li>'), 'app update block has items')
  assert.match(siteBlock[0], /下载页|安装包|SHA256/, 'site block records download page release')
  assert.match(appBlock[0], /战绩/, 'app block records match page update')
  assert.match(appBlock[0], /战利品|领取/, 'app block records loot/claim updates')
  assert.match(cl, /未拥有原皮肤[\s\S]*炫彩[\s\S]*蓝色精粹购买/, 'changelog keeps chroma purchase fix record')
  assert.match(cl, /Release v1\.0\.0/, 'historical 1.0.0 entry is kept')

  const refs = htmlAttrValues(cl, 'src').concat(
    Array.from(cl.matchAll(/<link\b[^>]*\bhref="([^"]+)"/gi), (m) => m[1])
  ).filter((ref) => !/^https?:\/\//i.test(ref))
  for (const ref of refs) assert.ok(relExists(ref, SITE), `changelog missing resource: ${ref}`)
  assert.doesNotMatch(cl, /<iframe\b|type="module"|\bfetch\s*\(|XMLHttpRequest/i)
  for (const href of htmlAttrValues(cl, 'href').filter((h) => /^https?:\/\//i.test(h))) {
    assert.match(href, /^https:\/\/github\.com\/agarena\/LeagueBuddy(?:\/|$)/, `unexpected outbound link: ${href}`)
  }
  const cssText = read('site/assets/css/site.css')
  assert.ok(cssText.includes('.cl-block'), 'changelog styles present')
})

test('brand and legacy placeholders are gone from the new page', () => {
  for (const banned of ['皮肤决策助手', 'lol-skin-planner', 'B 站', '稍后补充', 'demo/index.html']) {
    assert.ok(!html.includes(banned), `unexpected legacy string: ${banned}`)
  }
  assert.ok(!fs.existsSync(path.join(SITE, 'styles.css')))
  assert.ok(!fs.existsSync(path.join(SITE, 'app.js')))
})

test('site is self-contained: no remote resources, no module scripts, no iframes or network APIs', () => {
  const resourceRefs = htmlAttrValues(html, 'src').concat(htmlAttrValues(html, 'poster'))
  for (const m of html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/gi)) resourceRefs.push(m[1])
  assert.ok(resourceRefs.length >= 6)
  for (const ref of resourceRefs) {
    assert.doesNotMatch(ref, /^(?:https?:)?\/\//i, `remote resource: ${ref}`)
    assert.ok(relExists(ref, SITE), `missing resource: ${ref}`)
  }

  const cssUrls = Array.from(css.matchAll(/url\(["']?([^"')]+)["']?\)/g), (m) => m[1])
  assert.equal(cssUrls.length, 3, 'three self-hosted font faces present')
  for (const ref of cssUrls) {
    assert.doesNotMatch(ref, /^(?:https?:)?\/\//i, `remote CSS url: ${ref}`)
    assert.ok(relExists(ref, path.join(SITE, 'assets/css')), `missing CSS asset: ${ref}`)
  }
  assert.doesNotMatch(css, /@import\b|https?:\/\//i)
  assert.doesNotMatch(js, /\bfetch\s*\(|XMLHttpRequest|import\s*\(|\bimport\s+[\w{*]|sendBeacon/)
  assert.doesNotMatch(html, /<iframe\b|type="module"|\bfetch\s*\(|XMLHttpRequest/i)

  const anchors = htmlAttrValues(html, 'href').filter((h) => /^https?:\/\//i.test(h))
  const outboundAllowlist = [
    'https://github.com/agarena/LeagueBuddy',
    'https://github.com/LeagueAkari/LeagueAkari',
    'https://gitee.com/Hanxven/LeagueAkari',
    'https://gametool.huya.com/',
    'https://www.wegame.com.cn/'
  ]
  for (const href of anchors) {
    assert.ok(outboundAllowlist.some((prefix) => href.startsWith(prefix)), `unexpected outbound link: ${href}`)
  }
})

test('internal anchors resolve and interactive hooks exist', () => {
  const anchorHrefs = Array.from(html.matchAll(/<a\b[^>]*\bhref="#([^"]+)"/g), (m) => m[1])
  for (const id of anchorHrefs) assert.ok(html.includes(`id="${id}"`), `missing anchor target: #${id}`)
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), (m) => m[1])
  assert.equal(new Set(ids).size, ids.length, 'no duplicate ids')
  for (const id of ['main', 'siteHead', 'mobileMenu', 'soundBtn', 'toast', 'shelfStatus', 'shelfGrid', 'demoVideo', 'videoFrame', 'copySha', 'shaText']) {
    assert.ok(ids.includes(id), `missing id: ${id}`)
  }
  for (const hook of ['data-video-play', 'data-video-label', 'data-seek', 'data-download', 'data-filter']) {
    assert.ok(html.includes(hook), `missing hook: ${hook}`)
  }
})

test('semantic structure and accessibility attributes are present', () => {
  assert.match(html, /<html lang="zh-CN"/)
  assert.equal((html.match(/<h1\b/g) || []).length, 1)
  assert.match(html, /class="skip-link" href="#main"/)
  assert.match(html, /<main id="main">/)
  assert.match(html, /<header class="site-head"/)
  assert.match(html, /<footer class="site-foot">/)
  assert.doesNotMatch(html, /<img\b(?![^>]*\balt=)[^>]*>/)
  assert.doesNotMatch(html, /<button\b(?![^>]*\btype=)[^>]*>/)
  for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
    assert.match(m[0], /rel="noopener noreferrer"/)
  }
  const tabs = Array.from(html.matchAll(/role="tab"/g)).length
  const panels = Array.from(html.matchAll(/role="tabpanel"/g)).length
  const selected = Array.from(html.matchAll(/aria-selected="true"/g)).length
  assert.equal(tabs, 4)
  assert.equal(panels, 4)
  assert.equal(selected, 1)
  assert.equal((html.match(/<details\b/g) || []).length >= 7, true, 'FAQ and compare details')
  assert.match(html, /<video id="demoVideo" controls playsinline preload="none" poster="assets\/demo-poster\.webp"/)
  assert.match(html, /<source src="assets\/demo\.mp4" type="video\/mp4">/)
})

test('demo filter data matches the declared button counts', () => {
  const cards = Array.from(html.matchAll(/<li class="shelf-card" data-tags="([^"]*)">/g), (m) => m[1].split(/\s+/).filter(Boolean))
  assert.equal(cards.length, 8)
  const count = (tag) => cards.filter((tags) => tags.includes(tag)).length
  const buttons = { all: 8, sale: count('sale'), owned: count('owned'), limited: count('limited') }
  assert.deepEqual(buttons, { all: 8, sale: 4, owned: 3, limited: 2 })
  for (const [filter, n] of Object.entries(buttons)) {
    const re = new RegExp(`data-filter="${filter}"[^>]*>[^<]*<span>${n}</span>`)
    assert.match(html, re, `button count for ${filter}`)
  }
  const visibleText = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  for (const label of ['全部 8', '限时折扣 4', '已拥有 3', '限时销售 2']) {
    assert.ok(visibleText.includes(label), `filter label ${label}`)
  }
})

test('assets, licenses and size budgets stay in place', () => {
  const audio = ['click.mp3', 'select.mp3', 'confirm.mp3', 'launch.mp3']
  for (const file of audio) {
    const full = path.join(SITE, 'assets/audio', file)
    assert.ok(fs.existsSync(full), `missing audio ${file}`)
    assert.ok(fs.statSync(full).size > 200)
    assert.ok(js.includes(`assets/audio/${file}`), `audio not mapped in JS: ${file}`)
  }
  assert.ok(fs.existsSync(path.join(SITE, 'assets/audio/LICENSE.txt')))
  assert.ok(fs.existsSync(path.join(SITE, 'assets/audio/README.md')))
  for (const file of ['noto-sans-sc-subset.woff2', 'barlow-condensed-700.woff2', 'barlow-condensed-800.woff2', 'OFL.txt', 'README.md']) {
    assert.ok(fs.existsSync(path.join(SITE, 'assets/fonts', file)), `missing font asset ${file}`)
  }
  assert.ok(fs.existsSync(path.join(SITE, 'assets/media/compare-dialog.webp')))
  assert.ok(fs.existsSync(path.join(SITE, 'assets/og-cover.jpg')))
  const fontBytes = ['noto-sans-sc-subset.woff2', 'barlow-condensed-700.woff2', 'barlow-condensed-800.woff2']
    .reduce((sum, f) => sum + fs.statSync(path.join(SITE, 'assets/fonts', f)).size, 0)
  assert.ok(Buffer.byteLength(html) < 60 * 1024, 'html budget')
  assert.ok(Buffer.byteLength(css) < 72 * 1024, 'css budget')
  assert.ok(Buffer.byteLength(js) < 20 * 1024, 'js budget')
  assert.ok(fontBytes < 300 * 1024, 'font budget')
  assert.ok(fs.statSync(path.join(SITE, 'assets/demo.mp4')).size < 12 * 1024 * 1024, 'demo video budget')
})
