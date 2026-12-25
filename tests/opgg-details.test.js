'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const opgg = require('../core/in-game/opgg-kr')

function sampleRanked() {
  const chosenOrder = ['W', 'Q', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E']
  return {
    data: {
      summary: {
        id: 103,
        average_stats: { play: 45014, win_rate: 0.5125, pick_rate: 0.0957, ban_rate: 0.0182, kda: 2.576, tier: 1, rank: 11 },
        positions: [
          {
            name: 'MID',
            stats: { play: 43587, win_rate: 0.511873, pick_rate: 0.0924288, ban_rate: 0.0182195, kda: 2.590038, tier_data: { tier: 1, rank: 3 } },
            counters: [{ champion_id: 50, play: 44, win: 18 }, { champion_id: 136, play: 121, win: 53 }],
          },
          {
            name: 'TOP',
            stats: { play: 1000, win_rate: 0.5, pick_rate: 0.01, kda: 2.1, tier_data: { tier: 4, rank: 40 } },
            counters: [{ champion_id: 86, play: 10, win: 5 }],
          },
        ],
      },
      summoner_spells: [
        { ids: [4, 14], win: 495, play: 983, pick_rate: 0.6523 },
        { ids: [4, 12], win: 248, play: 501, pick_rate: 0.3324 },
      ],
      core_items: [{ ids: [3118, 4645, 3157], play: 2327, win: 1261, pick_rate: 0.2024 }],
      boots: [{ ids: [3020], play: 17356, win: 9195, pick_rate: 0.5966 }],
      starter_items: [{ ids: [1056, 2003, 2003], play: 1091, win: 526, pick_rate: 0.99 }],
      last_items: [{ ids: [3118], play: 3571, win: 1831, pick_rate: 0.7377 }],
      runes: [{
        id: 8112, primary_page_id: 8100, primary_rune_ids: [8112, 8139, 8140, 8106],
        secondary_page_id: 8200, secondary_rune_ids: [8210, 8226], stat_mod_ids: [5005, 5008, 5001],
        play: 11849, win: 5990, pick_rate: 0.48,
      }],
      skills: [{ order: chosenOrder, play: 696, win: 397, pick_rate: 0.617 }],
      skill_masteries: [{
        ids: ['W', 'Q', 'E'], play: 1085, win: 633, pick_rate: 0.9619,
        builds: [{ order: chosenOrder, play: 696, win: 397, pick_rate: 0.6415 }],
      }],
      counters: [{ champion_id: 517, play: 1610, win: 841 }],
    },
    meta: { version: '16.24' },
  }
}

function sampleAram() {
  return {
    data: {
      summary: {
        id: 103,
        average_stats: { play: 18871, win_rate: 0.50008, pick_rate: 0.100985, ban_rate: null, kda: 3.453992, tier: 3, rank: 87 },
        positions: null,
      },
      summoner_spells: [{ ids: [4, 32], win: 6000, play: 12000, pick_rate: 0.65 }],
      core_items: [{ ids: [6655, 4645], play: 800, win: 430, pick_rate: 0.1 }],
      boots: [],
      starter_items: [{ ids: [1056, 2003], play: 200, win: 110, pick_rate: 0.5 }],
      last_items: [{ ids: [3089], play: 900, win: 470, pick_rate: 0.6 }],
      runes: [],
      skills: [],
      skill_masteries: [],
      counters: [{ champion_id: 22, play: 300, win: 160 }],
    },
    meta: { version: '16.24' },
  }
}

test('OP.GG 详情归一化：按分路取统计/对位，技能符文与出装转成紧凑结构', () => {
  const mid = opgg.normalizeChampionDetails(sampleRanked(), { championId: 103, mode: 'ranked', position: 'mid', role: 'mid' })
  assert.equal(mid.summary.tier, 'T1')
  assert.equal(mid.summary.tierNum, 1)
  assert.equal(mid.summary.rank, 3)
  assert.equal(mid.summary.winRate, 0.5119)
  assert.equal(mid.summary.kda, 2.59)
  assert.equal(mid.counters.length, 2)
  assert.equal(mid.counters[0].championId, 50)
  assert.equal(mid.counters[0].winRate, 0.4091)
  assert.deepEqual(mid.spells[0].ids, [4, 14])
  assert.equal(mid.spells[0].pickRate, 0.6523)
  assert.equal(mid.spells[0].winRate, 0.5036)
  assert.deepEqual(mid.runes[0].primaryRuneIds, [8112, 8139, 8140, 8106])
  assert.equal(mid.runes[0].pickRate, 0.48)
  assert.deepEqual(mid.skills[0].order.slice(0, 4), ['W', 'Q', 'E', 'Q'])
  assert.deepEqual(mid.skillMasteries[0].ids, ['W', 'Q', 'E'])
  assert.equal(mid.skillMasteries[0].builds[0].order.length, 15)
  assert.deepEqual(mid.items.core[0].ids, [3118, 4645, 3157])
  assert.equal(mid.items.boots[0].pickRate, 0.5966)
  assert.equal(mid.version, '16.24')

  // 指定上单时取 TOP 分路数据
  const top = opgg.normalizeChampionDetails(sampleRanked(), { championId: 103, mode: 'ranked', position: 'top', role: 'top' })
  assert.equal(top.summary.tier, 'T4')
  assert.equal(top.counters[0].championId, 86)

  // 大乱斗：positions 为 null 时使用 average_stats 与详情 counters
  const aram = opgg.normalizeChampionDetails(sampleAram(), { championId: 103, mode: 'aram', position: 'none', role: 'aram' })
  assert.equal(aram.summary.tier, 'T3')
  assert.equal(aram.summary.tierNum, 3)
  assert.equal(aram.summary.banRate, null)
  assert.equal(aram.summary.kda, 3.454)
  assert.equal(aram.counters[0].championId, 22)
  assert.deepEqual(aram.spells[0].ids, [4, 32])

  assert.equal(opgg.normalizeChampionDetails(null), null)
  assert.equal(opgg.normalizeChampionDetails({ data: {} }), null)
})

test('OP.GG 详情读取：分路映射、缓存复用、强制刷新与失败回退缓存', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-opgg-detail-'))
  opgg.configure({ dataDir: dir })
  opgg.clearMemory()
  try {
    const urls = []
    let fail = false
    const requestJson = async (url) => {
      urls.push(url)
      if (fail) throw new Error('network down')
      if (url.includes('/champions/aram/103/none')) return sampleAram()
      if (url.endsWith('/champions/ranked/103/adc')) return sampleRanked()
      if (url.endsWith('/champions/ranked/103/mid')) return sampleRanked()
      if (url.endsWith('/champions/ranked')) return { data: [{ id: 103, positions: [{ name: 'MID', stats: { play: 100, win_rate: 0.5, pick_rate: 0.1, role_rate: 0.9, tier_data: { tier: 2 } }, counters: [] }] }] }
      throw new Error('unexpected ' + url)
    }
    let clock = 1000
    const now = () => clock

    const mid = await opgg.getChampionDetails({ championId: 103, mode: 'ranked', role: 'mid', requestJson, now })
    assert.equal(mid.position, 'mid')
    assert.equal(mid.role, 'mid')
    assert.equal(mid.summary.tier, 'T1')
    assert.equal(mid.stale, false)
    assert.ok(urls[0].endsWith('/api/kr/champions/ranked/103/mid'))

    // 内存缓存：相同请求不再发网络
    const before = urls.length
    const cached = await opgg.getChampionDetails({ championId: 103, mode: 'ranked', role: 'mid', requestJson, now })
    assert.equal(urls.length, before)
    assert.equal(cached.summary.tier, 'T1')

    // 下路映射成 adc；大乱斗固定 none
    await opgg.getChampionDetails({ championId: 103, mode: 'ranked', role: 'bottom', requestJson, now })
    assert.ok(urls.some((url) => url.endsWith('/champions/ranked/103/adc')))
    const aram = await opgg.getChampionDetails({ championId: 103, mode: 'aram', requestJson, now })
    assert.equal(aram.position, 'none')
    assert.equal(aram.summary.tier, 'T3')
    assert.ok(urls.some((url) => url.includes('/champions/aram/103/none')))

    // 不指定分路时用列表里最常用分路（MID → mid）
    const auto = await opgg.getChampionDetails({ championId: 103, mode: 'ranked', rawRole: '', requestJson, now })
    assert.equal(auto.position, 'mid')

    // 强制刷新会重新请求
    const countBeforeForce = urls.length
    await opgg.getChampionDetails({ championId: 103, mode: 'ranked', role: 'mid', force: true, requestJson, now })
    assert.equal(urls.length, countBeforeForce + 1)

    // 清空内存后从磁盘缓存命中
    opgg.clearMemory()
    const diskCount = urls.length
    const fromDisk = await opgg.getChampionDetails({ championId: 103, mode: 'ranked', role: 'mid', requestJson, now })
    assert.equal(urls.length, diskCount)
    assert.equal(fromDisk.summary.tier, 'T1')

    // 网络失败时退回缓存并标记 stale
    clock += 13 * 60 * 60 * 1000
    fail = true
    const stale = await opgg.getChampionDetails({ championId: 103, mode: 'ranked', role: 'mid', requestJson, now })
    assert.equal(stale.stale, true)
    assert.equal(stale.summary.tier, 'T1')
    assert.match(stale.error, /network down/)

    // 完全没有缓存时返回空结构
    const empty = await opgg.getChampionDetails({ championId: 999, mode: 'ranked', role: 'mid', requestJson, now })
    assert.equal(empty.summary, null)
    assert.equal(empty.stale, true)
    assert.deepEqual(empty.items, { starter: [], boots: [], core: [], last: [] })

    const missing = await opgg.getChampionDetails({ championId: 0, requestJson, now })
    assert.match(missing.error, /缺少英雄/)
  } finally {
    opgg.clearMemory()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('OP.GG 详情已接通主进程、preload 与演示接口', () => {
  const root = path.resolve(__dirname, '..')
  const main = fs.readFileSync(path.join(root, 'electron/main.js'), 'utf8')
  const preload = fs.readFileSync(path.join(root, 'electron/preload.js'), 'utf8')
  const mock = fs.readFileSync(path.join(root, 'src/mock.js'), 'utf8')
  const tab = fs.readFileSync(path.join(root, 'src/client/draft/OpggTab.jsx'), 'utf8')
  const tabData = fs.readFileSync(path.join(root, 'src/client/draft/opggData.js'), 'utf8')
  assert.ok(main.includes("handle('client:opggDetail'"))
  assert.ok(main.includes('getChampionDetails'))
  assert.ok(preload.includes('clientOpggDetail'))
  assert.ok(mock.includes('clientOpggDetail'))
  assert.ok(tab.includes('opggGet'))
  assert.ok(tabData.includes('opggRequest'))
  assert.ok(tab.includes('aram_mayhem'))
  const opggIpc = fs.readFileSync(path.join(root, 'electron/opgg-ipc.js'), 'utf8')
  assert.ok(opggIpc.includes("handle('opgg:request'"))
  assert.ok(preload.includes('opggRequest'))
})
