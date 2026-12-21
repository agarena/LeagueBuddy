'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

function loadBundled(relativePath, extra = {}) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({
    entryPoints: [filename],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    jsx: 'automatic',
    loader: { '.css': 'empty', ...(extra.loader || {}) },
    external: ['react', 'react-dom'],
    write: false,
    logLevel: 'silent',
  })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('海克斯规则分组：组合风险 / 组合推荐 / 单件相关', () => {
  const { classifyFacts, factEntityKeys, verdictTone, formatGameTime } = loadBundled('src/lib/hextechAssistant.js')
  const facts = [
    { uid: 'a', verdict: '联动生效', needs_review: false, matched_count: 2, upload_date: '2026-12-01', t_start: 1, entities: [{ type: 'champion', role: 'subject', id_key: 'champion:2', name: '奥拉夫' }] },
    { uid: 'b', verdict: 'bug', needs_review: false, matched_count: 2, upload_date: '2026-12-02', t_start: 2, entities: [] },
    { uid: 'c', verdict: '机制说明', needs_review: true, matched_count: 2, upload_date: '2026-12-03', t_start: 3, entities: [] },
    { uid: 'd', verdict: '不触发', needs_review: false, matched_count: 1, upload_date: '2026-12-04', t_start: 4, entities: [] },
    { uid: 'e', verdict: '条件生效', needs_review: false, matched_count: 2, upload_date: '2026-12-05', t_start: 5, entities: [] },
  ]
  const grouped = classifyFacts(facts)
  assert.deepEqual(grouped.risks.map((f) => f.uid), ['b', 'c'], 'bug 优先，待核实组合也算风险')
  assert.deepEqual(grouped.recommends.map((f) => f.uid), ['a', 'e'])
  assert.deepEqual(grouped.singles.map((f) => f.uid), ['d'])
  assert.equal(verdictTone('bug'), 'bad')
  assert.equal(verdictTone('联动生效'), 'good')
  assert.deepEqual([...factEntityKeys({ entities: [{ id_key: 'champion:2', role: 'subject' }, { id_key: 'hextech:1', role: 'context' }] })], ['champion:2'])
  assert.equal(formatGameTime(433), '07:13')
})

test('海克斯大乱斗 mock：局内状态、查询、搜索、海克斯注入', async () => {
  const { mockApi } = loadBundled('src/mock.js')
  const live = await mockApi.knowledgeLiveState()
  assert.equal(live.ok, true)
  assert.equal(live.data.inScope, true)
  assert.equal(live.data.self.championName, '菲兹')
  const bug = live.data.rules.find((f) => f.uid === 'a969c72041992c8b')
  assert.ok(bug, '菲兹 + 全屏身法 命中 bug 规则')
  assert.equal(bug.matched_count, 2)

  const query = await mockApi.knowledgeQuery({ championId: 105, augmentIds: [1019] })
  assert.ok(query.data.facts.every((f) => f.matched_count >= 1))
  const empty = await mockApi.knowledgeQuery({})
  assert.equal(empty.data.total, 0)

  const searched = await mockApi.knowledgeSearch({ query: '奥拉夫 拯救', limit: 5 })
  assert.ok(searched.data.total >= 1)
  assert.ok(searched.data.facts[0].claim.includes('拯救'))
  const bugOnly = await mockApi.knowledgeSearch({ verdict: 'bug' })
  assert.ok(bugOnly.data.facts.length >= 1)
  assert.ok(bugOnly.data.facts.every((f) => f.verdict === 'bug'))
  const all = await mockApi.knowledgeSearch({})
  assert.equal(all.data.total, 24)

  const entities = await mockApi.knowledgeSearchEntities({ query: '拯救', type: 'hextech' })
  assert.equal(entities.data.entities.hextech[0].id, 3039)
  const champions = await mockApi.knowledgeSearchEntities({ query: '诺手', type: 'champion' })
  assert.equal(champions.data.entities.champions[0].name, '德莱厄斯')

  const listener = []
  const off = mockApi.onKnowledgeLive((state) => listener.push(state))
  const set = await mockApi.knowledgeSetAugments(['拯救'])
  assert.deepEqual(set.data.augmentIds, [3039])
  assert.equal(listener.length, 1)
  assert.ok(set.data.state.rules.some((f) => f.uid === '50d1447842cd5d31'), '奥拉夫 + 拯救 规则进入候选')
  off()
  await mockApi.knowledgeSetAugments([1019])
})

test('对局页新增「海克斯大乱斗」模式，默认仍是对局助手配置', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'BattlePage.jsx'), 'utf8')
  const comp = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'HextechAssistant.jsx'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'hextech.css'), 'utf8')
  assert.match(page, /import HextechAssistant from '\.\/HextechAssistant\.jsx'/)
  assert.ok(page.includes('对局助手</button>'))
  assert.ok(page.includes('海克斯大乱斗</button>'))
  assert.ok(page.includes("mode === 'hextech' ? <HextechAssistant"))
  for (const text of ['海克斯大乱斗助手', '本局配置', '现在要注意的', '推荐给你', '单件相关', '搜索全部攻略', '海克斯速选', '知识库小档案']) {
    assert.ok(comp.includes(text), `HextechAssistant missing ${text}`)
  }
  for (const api of ['knowledgeMeta', 'knowledgeLiveState', 'onKnowledgeLive', 'knowledgeQuery', 'knowledgeSearch', 'knowledgeSearchEntities', 'knowledgeSetAugments']) {
    assert.ok(comp.includes(api), `HextechAssistant missing ${api}`)
  }
  assert.equal(/通知|notify|Notification/.test(comp), false, '不额外做系统通知，只在页面里展示')
  assert.match(css, /\.hx-grid\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) 348px/)
  assert.match(css, /@media \(max-width: 1180px\)/)
  assert.match(css, /@media \(max-width: 760px\)/)
})

test('海克斯大乱斗助手：无接口时也能渲染出页面骨架', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const HextechAssistant = loadBundled('src/pages/HextechAssistant.jsx', { loader: { '.json': 'json' } }).default
  const html = renderToStaticMarkup(React.createElement(HextechAssistant, { visible: true }))
  assert.ok(html.includes('海克斯大乱斗助手'))
  assert.ok(html.includes('本局配置'))
  assert.ok(html.includes('搜索全部攻略'))
  assert.ok(html.includes('海克斯速选'))
})
