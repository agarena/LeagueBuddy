'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

const data = loadBundled('src/client/draft/opggData.js')
const opgg = require('../core/in-game/opgg-kr')
const { createClientService } = require('../electron/client-service')

test('OP.GG 整理：榜单行按模式解析（单双排 / 大乱斗 / 海克斯大乱斗）', () => {
  const ranked = data.buildListRows('ranked', {
    data: [{
      id: 103,
      average_stats: { play: 45014, win_rate: 0.5125, pick_rate: 0.0957, tier_data: { tier: 1, rank: 11 } },
      positions: [{ name: 'MID', stats: { play: 43587, win_rate: 0.5118, pick_rate: 0.0924, role_rate: 0.96, tier_data: { tier: 1, rank: 3 } }, counters: [{ champion_id: 50, play: 44, win: 18 }] }],
    }],
  })
  assert.equal(ranked.length, 1)
  assert.equal(ranked[0].tier, 1)
  assert.equal(ranked[0].rank, 11, '全部位置用平均数据的排名')
  assert.equal(ranked[0].position, 'mid')
  assert.equal(ranked[0].counters[0].championId, 50)

  const aram = data.buildListRows('aram', {
    data: [{ id: 86, average_stats: { play: 12837, win_rate: 0.509, pick_rate: 0.054, ban_rate: null, tier_data: { tier: 2, rank: 63 } }, positions: null }],
  })
  assert.equal(aram[0].tier, 2)
  assert.equal(aram[0].rank, 63)
  assert.equal(aram[0].pickRate, 0.054)

  const mayhem = data.buildListRows('aram_mayhem', {
    data: [{ champion_id: 4, id: 4, tier: 1, rank: 1 }, { champion_id: 25, id: 25, tier: 1, rank: 2 }],
  })
  assert.deepEqual(mayhem.map((row) => [row.id, row.tier, row.rank]), [[4, 1, 1], [25, 1, 2]])

  assert.equal(data.buildListRows('ranked', { error: 'bad' }), null, '异常结构返回 null 让界面提示重试')
})

test('OP.GG 整理：平衡性调整、强化符文品质与排序', () => {
  const balance = data.buildBalanceAdjustments({ damage_dealt: 110, damage_taken: 105, cooldown_reduction: 0, tenacity: 0, healing: 100 })
  assert.deepEqual(balance.map((row) => [row.label, row.text, row.effect]), [
    ['造成伤害', '+10%', 'buff'],
    ['承受伤害', '+5%', 'nerf'],
  ])

  const meta = new Map([
    [3049, { id: 3049, name: '灵魂虹吸', rarity: 1, smallIcon: 'a.png' }],
    [1353, { id: 1353, name: '更万用的瞄准镜', rarity: 4, smallIcon: 'b.png' }],
    [3263, { id: 3263, name: '升级：无尽之刃', rarity: 8, smallIcon: 'c.png' }],
  ])
  const augs = data.buildAugmentRows({
    data: [
      { id: 3049, tier: 0, performance: 97.51, popular: 4.81 },
      { id: 1353, tier: 1, performance: 85.37, popular: 4.14 },
      { id: 3263, tier: 2, performance: 80.1, popular: 1.2 },
    ],
  }, meta, null)
  assert.deepEqual(augs.map((row) => [row.name, row.rarity, row.grade]), [
    ['灵魂虹吸', 'kSilver', 'S'],
    ['更万用的瞄准镜', 'kGold', 'A'],
    ['升级：无尽之刃', 'kPrismatic', 'B'],
  ])
  assert.deepEqual(data.sortAugments(augs, 'performance').map((row) => row.id), [3049, 1353, 3263])
  assert.deepEqual(data.sortAugments(augs, 'popular').map((row) => row.id), [3049, 1353, 3263])
  assert.equal(data.buildAugmentRows(null, meta, null), null)
})

test('OP.GG 整理：海克斯大乱斗详情汇总、出装方案与符文/技能应用参数', () => {
  const detail = data.buildDetail({
    mode: 'aram_mayhem',
    championId: 412,
    listRow: { id: 412, tier: 2, rank: 35 },
    position: '',
    json: {
      data: {
        summary: {
          id: 412,
          average_stats: { play: 20003, win_rate: 0.4918, pick_rate: 0.0847, ban_rate: null, kda: 3.4, tier: 3, rank: 60 },
          positions: null,
        },
        summoner_spells: [{ ids: [4, 32], win: 144, play: 305, pick_rate: 0.8543 }],
        runes: [{ primary_page_id: 8400, primary_rune_ids: [8439, 8463, 8473, 8451], secondary_page_id: 8000, secondary_rune_ids: [8009, 9105], stat_mod_ids: [5007, 5001, 5001], play: 4020, win: 1948, pick_rate: 0.447 }],
        skill_masteries: [{ ids: ['Q', 'E', 'W'], play: 196, win: 104, pick_rate: 0.6877, builds: [{ order: ['Q', 'W', 'E', 'Q', 'Q', 'R'], play: 144, win: 80, pick_rate: 0.7347 }] }],
        starter_items: [{ ids: [1011, 2003, 2003], play: 77, win: 32, pick_rate: 0.3008 }],
        boots: [{ ids: [3111], play: 7029, win: 3487, pick_rate: 0.7201 }],
        core_items: [{ ids: [3070, 3084, 3121], play: 452, win: 201, pick_rate: 0.0882 }],
        last_items: [{ ids: [3084], play: 1029, win: 477, pick_rate: 0.6972 }],
        counters: [{ champion_id: 22, play: 300, win: 160 }],
      },
      meta: { version: '16.24' },
    },
    augmentsJson: { data: [{ id: 3049, tier: 0, performance: 97.51, popular: 4.81 }] },
    augmentMeta: new Map([[3049, { id: 3049, name: '灵魂虹吸', rarity: 1 }]]),
    balanceRow: { champion_id: 412, damage_taken: 105 },
    assets: null,
  })
  assert.equal(detail.summary.tier, 2, '海克斯梯队来自 tiers 榜单')
  assert.equal(detail.summary.rank, 35)
  assert.equal(detail.summary.winRate, 0.4918)
  assert.equal(detail.balance[0].label, '承受伤害')
  assert.equal(detail.augments[0].name, '灵魂虹吸')
  assert.equal(detail.spells[0].pickRate, 0.8543)
  assert.equal(detail.skillMasteries[0].builds[0].order.length, 6)
  assert.equal(detail.items.core[0].ids.length, 3)

  const set = data.buildItemSetPayload(detail, 412, '锤石', { mode: 'aram_mayhem', position: '' })
  assert.equal(set.title, '[OP.GG] 锤石 - 海克斯大乱斗')
  assert.deepEqual(set.blocks.map((block) => block.type), [
    '初始装备 #1 | 出场率 30.08%',
    '鞋子 (按出场率排序)',
    '核心装备 #1 | 出场率 8.82%',
    '装备 (按出场率排序)',
  ])
  assert.deepEqual(set.blocks[0].items, [{ id: '1011', count: 1 }, { id: '2003', count: 1 }, { id: '2003', count: 1 }])

  const rune = data.applyRuneParams(detail.runes[0])
  assert.equal(rune.type, 'champSelect:applyRunePage')
  assert.equal(rune.primaryStyleId, 8400)
  assert.deepEqual(rune.selectedPerkIds, [8439, 8463, 8473, 8451, 8009, 9105, 5007, 5001, 5001])
  const spell = data.applySpellParams(detail.spells[0])
  assert.deepEqual(spell, { type: 'champSelect:setSummonerSpells', spell1Id: 4, spell2Id: 32 })
})

test('OP.GG 榜单：大乱斗用平均数据合成位置，海克斯用 tiers 榜单并补胜率', async () => {
  const aram = opgg.normalizeEntry({ id: 86, average_stats: { play: 12837, win_rate: 0.509, pick_rate: 0.054, tier_data: { tier: 2, rank: 63 } }, positions: null })
  assert.equal(aram.positions.length, 1)
  assert.equal(aram.positions[0].role, 'ARAM')
  assert.equal(aram.positions[0].tier, 'T2')
  assert.equal(aram.positions[0].rank, 63)

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opgg-mayhem-'))
  try {
    opgg.clearMemory()
    opgg.configure({ dataDir: dir })
    const calls = []
    const requestJson = async (url) => {
      calls.push(url)
      if (url.includes('/api/contents/tiers')) return { data: [{ champion_id: 4, id: 4, tier: 1, rank: 1 }] }
      if (url.includes('/champions/aram?tier=all')) return { data: [{ id: 4, average_stats: { play: 12000, win_rate: 0.55, pick_rate: 0.06, tier_data: { tier: 2, rank: 9 } }, positions: null }] }
      throw new Error('unexpected ' + url)
    }
    const res = await opgg.getModeData('aram_mayhem', { dataDir: dir, requestJson, now: () => 1000, ttlMs: 10 })
    assert.equal(res.mode, 'aram_mayhem')
    assert.equal(res.list.length, 1)
    const pos = res.list[0].positions[0]
    assert.equal(pos.role, 'ARAM_MAYHEM')
    assert.equal(pos.tier, 'T1')
    assert.equal(pos.rank, 1)
    assert.equal(pos.winRate, 0.55, '用大乱斗平均数据补胜率')
    assert.equal(pos.play, 12000)
    assert.ok(calls.some((url) => url.includes('/api/contents/tiers?type=aram_mayhem')))
    assert.ok(calls.some((url) => url.includes('/api/kr/champions/aram?tier=all')))

    const detailCalls = []
    const detail = await opgg.getChampionDetails({
      championId: 412,
      mode: 'aram_mayhem',
      dataDir: dir,
      now: () => 1000,
      ttlMs: 10,
      requestJson: async (url) => {
        detailCalls.push(url)
        return { data: { summary: { id: 412, average_stats: { play: 20003, win_rate: 0.49, tier_data: { tier: 2, rank: 35 } }, positions: null }, counters: [] }, meta: { version: '16.24' } }
      },
    })
    assert.ok(detailCalls[0].includes('/api/kr/champions/aram/412/none'), '海克斯详情复用大乱斗详情接口')
    assert.equal(detail.summary.winRate, 0.49)
  } finally {
    opgg.clearMemory()
    opgg.configure({ dataDir: path.join(os.tmpdir(), 'leaguebuddy-opgg') })
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeService(handler) {
  const calls = []
  const request = async (_conn, apiPath, opts = {}) => {
    calls.push({ method: opts.method || 'GET', path: apiPath, body: opts.body || null })
    const hit = handler(apiPath, opts)
    if (hit) return hit
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 100, puuid: 'p-self', gameName: '测试', tagLine: '0001' } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'ChampSelect' }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [] }
    if (apiPath === '/lol-chat/v1/friends') return { status: 200, json: [] }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false, log: () => {} })
  return { service, calls }
}

test('OP.GG 应用：符文配法写入/覆盖客户端符文页并切换当前页', async () => {
  const existing = makeService((apiPath, opts) => {
    if (apiPath === '/lol-perks/v1/pages' && !opts.method) return { status: 200, json: [{ id: 7, name: 'LeagueBuddy OP.GG', isDeletable: true }, { id: 8, name: '别的页', isDeletable: true }] }
    if (apiPath === '/lol-perks/v1/pages/7' && opts.method === 'PUT') return { status: 200, json: { id: 7, name: 'LeagueBuddy OP.GG' } }
    if (apiPath === '/lol-perks/v1/currentpage' && opts.method === 'PUT') return { status: 204, json: null }
    return null
  })
  try {
    existing.service.start()
    await existing.service.tick()
    const res = await existing.service.runAction({ type: 'champSelect:applyRunePage', pageName: 'LeagueBuddy OP.GG', primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: [8112, 8139, 8140, 8106, 8210, 8226, 5005, 5008, 5001] })
    assert.equal(res.ok, true)
    assert.equal(res.pageId, 7)
    const put = existing.calls.find((c) => c.method === 'PUT' && c.path === '/lol-perks/v1/pages/7')
    assert.ok(put, '同名符文页用 PUT 覆盖')
    assert.equal(put.body.name, 'LeagueBuddy OP.GG')
    assert.equal(put.body.selectedPerkIds.length, 9)
    const current = existing.calls.find((c) => c.method === 'PUT' && c.path === '/lol-perks/v1/currentpage')
    assert.deepEqual(current.body, { id: 7 })
  } finally {
    existing.service.stop()
  }

  const fresh = makeService((apiPath, opts) => {
    if (apiPath === '/lol-perks/v1/pages' && !opts.method) return { status: 200, json: [] }
    if (apiPath === '/lol-perks/v1/pages' && opts.method === 'POST') return { status: 200, json: { id: 99, name: 'LeagueBuddy OP.GG' } }
    if (apiPath === '/lol-perks/v1/currentpage' && opts.method === 'PUT') return { status: 204, json: null }
    return null
  })
  try {
    fresh.service.start()
    await fresh.service.tick()
    const res = await fresh.service.runAction({ type: 'champSelect:applyRunePage', primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: [8112, 8139, 8140, 8106, 8210, 8226, 5005, 5008, 5001] })
    assert.equal(res.ok, true)
    assert.equal(res.pageId, 99)
    const post = fresh.calls.find((c) => c.method === 'POST' && c.path === '/lol-perks/v1/pages')
    assert.ok(post, '没有同名页时新建')
    assert.equal(post.body.name, 'LeagueBuddy OP.GG')
    assert.equal(post.body.current, true)
  } finally {
    fresh.service.stop()
  }

  const fallback = makeService((apiPath, opts) => {
    if (apiPath === '/lol-perks/v1/pages' && !opts.method) return { status: 200, json: [{ id: 3, name: '默认页', isDeletable: true }] }
    if (apiPath === '/lol-perks/v1/pages' && opts.method === 'POST') return { status: 500, json: null }
    if (apiPath === '/lol-perks/v1/pages/3' && opts.method === 'PUT') return { status: 200, json: { id: 3 } }
    if (apiPath === '/lol-perks/v1/currentpage' && opts.method === 'PUT') return { status: 204, json: null }
    return null
  })
  try {
    fallback.service.start()
    await fallback.service.tick()
    const res = await fallback.service.runAction({ type: 'champSelect:applyRunePage', primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: [8112, 8139, 8140, 8106, 8210, 8226, 5005, 5008, 5001] })
    assert.equal(res.ok, true)
    assert.equal(res.pageId, 3, '新建失败时覆盖第一个可编辑页')
  } finally {
    fallback.service.stop()
  }
})

test('OP.GG 应用：导入当前装备方案写入客户端 Recommended 目录', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-itemsets-'))
  const { service } = makeService((apiPath) => {
    if (apiPath === '/data-store/v1/install-dir') return { status: 200, json: dir }
    return null
  })
  try {
    service.start()
    await service.tick()
    const blocks = [{ type: '初始装备', items: [{ id: '1011', count: 1 }, { id: '2003', count: 1 }] }, { type: '核心装备', items: [{ id: '3070', count: 1 }] }]
    const res = await service.runAction({ type: 'champSelect:applyItemSet', championId: 412, title: '[OP.GG] 锤石 - 海克斯大乱斗', blocks })
    assert.equal(res.ok, true)
    const outDir = path.join(dir, 'Config', 'Global', 'Recommended')
    const files = fs.readdirSync(outDir).filter((name) => name.startsWith('lbopgg-'))
    assert.equal(files.length, 1, '写入一个 lbopgg- 装备方案文件')
    const saved = JSON.parse(fs.readFileSync(path.join(outDir, files[0]), 'utf8'))
    assert.equal(saved.title, '[OP.GG] 锤石 - 海克斯大乱斗')
    assert.equal(saved.type, 'global')
    assert.equal(saved.uid, files[0].replace(/\.json$/, ''))
    assert.deepEqual(saved.blocks.map((b) => b.type), ['初始装备', '核心装备'])
    assert.deepEqual(saved.blocks[0].items, [{ id: '1011', count: 1 }, { id: '2003', count: 1 }])

    const again = await service.runAction({ type: 'champSelect:applyItemSet', championId: 412, title: '[OP.GG] 锤石 - 海克斯大乱斗', blocks })
    assert.equal(again.ok, true)
    assert.equal(fs.readdirSync(outDir).filter((name) => name.startsWith('lbopgg-')).length, 1, '再次导入时清掉旧的 lbopgg- 文件')

    const empty = await service.runAction({ type: 'champSelect:applyItemSet', championId: 412, title: '空方案', blocks: [] })
    assert.equal(empty.ok, false)
  } finally {
    service.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
