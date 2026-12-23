'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const playerSearch = require('../core/matches/player-search')
const matchStore = require('../core/matches/store')

const CONN = { port: 2032, token: 't', riotClientPort: 1854, riotClientAuthToken: 'rt' }
const PUUID = '54f3d361-156e-580e-9def-e9eb8cd48903'

test('classifyPlayerQuery：区分 PUUID、精确、模糊与无效输入', () => {
  assert.equal(playerSearch.classifyPlayerQuery('').type, 'invalid')
  assert.equal(playerSearch.classifyPlayerQuery('   ').type, 'invalid')
  assert.equal(playerSearch.classifyPlayerQuery('名字#').type, 'invalid')
  assert.equal(playerSearch.classifyPlayerQuery('#123').type, 'invalid')
  assert.equal(playerSearch.classifyPlayerQuery(PUUID).type, 'puuid')
  const exact = playerSearch.classifyPlayerQuery(' 剑吼西風#76566 ')
  assert.deepEqual({ type: exact.type, gameName: exact.gameName, tagLine: exact.tagLine }, { type: 'exact', gameName: '剑吼西風', tagLine: '76566' })
  assert.equal(playerSearch.classifyPlayerQuery('剑吼').type, 'fuzzy')
})

test('searchPlayers：精确搜索通过 LCU 名字#标签接口查找', async () => {
  const calls = []
  const result = await playerSearch.searchPlayers({ query: '123#87166' }, {
    getConnection: async () => CONN,
    request: async (conn, apiPath) => {
      calls.push(apiPath)
      return {
        status: 200,
        json: { puuid: PUUID, gameName: '123', tagLine: '87166', summonerLevel: 214, profileIconId: 29, privacy: 'PUBLIC' },
      }
    },
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0], `/lol-summoner/v1/summoners?name=${encodeURIComponent('123#87166')}`)
  assert.equal(result.type, 'exact')
  assert.deepEqual(result.results[0], {
    puuid: PUUID,
    gameName: '123',
    tagLine: '87166',
    profileIconId: 29,
    level: 214,
    privacy: 'PUBLIC',
  })
})

test('searchPlayers：PUUID 直接查询', async () => {
  const calls = []
  const result = await playerSearch.searchPlayers({ query: PUUID }, {
    getConnection: async () => CONN,
    request: async (conn, apiPath) => {
      calls.push(apiPath)
      return { status: 200, json: { puuid: PUUID, gameName: '123', tagLine: '87166', summonerLevel: 10, profileIconId: 1 } }
    },
  })
  assert.equal(calls[0], `/lol-summoner/v2/summoners/puuid/${PUUID}`)
  assert.equal(result.type, 'puuid')
  assert.equal(result.results.length, 1)
  assert.equal(result.results[0].gameName, '123')
})

test('searchPlayers：模糊搜索用 Riot Client 别名列表并补 summoner 信息', async () => {
  const aliases = [
    { alias: { game_name: '123', tag_line: '00520' }, puuid: 'p-1' },
    { alias: { game_name: '123', tag_line: '87166' }, puuid: PUUID },
    { alias: { game_name: '123', tag_line: '87166' }, puuid: PUUID },
  ]
  const aliasCalls = []
  const result = await playerSearch.searchPlayers({ query: '123', limit: 10 }, {
    getConnection: async () => CONN,
    request: async (conn, apiPath) => {
      if (apiPath.includes('/puuid/p-1')) return { status: 200, json: { puuid: 'p-1', gameName: '123', tagLine: '00520', summonerLevel: 30, profileIconId: 2 } }
      return { status: 200, json: { puuid: PUUID, gameName: '123', tagLine: '87166', summonerLevel: 214, profileIconId: 29, privacy: 'PUBLIC' } }
    },
    requestRiotAliases: async (conn, gameName) => {
      aliasCalls.push(gameName)
      return aliases
    },
  })
  assert.deepEqual(aliasCalls, ['123'])
  assert.equal(result.type, 'fuzzy')
  assert.equal(result.results.length, 2)
  assert.equal(result.results[0].puuid, 'p-1')
  assert.equal(result.results[1].level, 214)
  assert.equal(result.results[1].privacy, 'PUBLIC')
})

test('searchPlayers：没有 Riot Client 凭据时退回本机已知玩家搜索', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-player-search-'))
  matchStore.configure({ dataDir: dir })
  const store = matchStore.createEmptyStore({ puuid: 'self' })
  store.games['1'] = { gameId: 1, creation: 1 }
  store.participants['1'] = [
    { puuid: 'p-known', gameName: '剑吼西風', tagLine: '76566', profileIconId: 7, summonerLevel: 99 },
    { puuid: 'p-other', gameName: '别人', tagLine: '11111', profileIconId: 0, summonerLevel: 1 },
  ]
  matchStore.saveStore(store, { dir })
  const result = await playerSearch.searchPlayers({ query: '剑吼' }, {
    getConnection: async () => ({ port: 2032, token: 't' }),
    request: async () => ({ status: 0 }),
  })
  assert.equal(result.type, 'fuzzy')
  assert.equal(result.fallback, true)
  assert.equal(result.results.length, 1)
  assert.equal(result.results[0].puuid, 'p-known')
  assert.match(result.note, /本机已知玩家/)
})

test('战绩页接入按 ID 搜索入口与 IPC', () => {
  const root = path.join(__dirname, '..')
  const page = fs.readFileSync(path.join(root, 'src/pages/MatchStatsPage.jsx'), 'utf8')
  for (const text of ['searchPlayer', 'loadPlayerSearch', '按 ID 查玩家：名字#标签 / 名字（模糊） / PUUID', '玩家搜索结果']) {
    assert.ok(page.includes(text), `MatchStatsPage missing ${text}`)
  }
  // 搜索框放在顶栏右上角：作为 MatchViewSwitcher 的 rightSlot 渲染进 rd-viewbar-side
  assert.match(page, /const playerSearchBox = \(/)
  assert.match(page, /rightSlot=\{playerSearchBox\}/)
  const switcherSrc = fs.readFileSync(path.join(root, 'src/components/match/MatchViewSwitcher.jsx'), 'utf8')
  assert.match(switcherSrc, /rightSlot = null/)
  assert.match(switcherSrc, /\{rightSlot\}/)
  const matchCss = fs.readFileSync(path.join(root, 'src/styles/deck/matches.css'), 'utf8')
  assert.match(matchCss, /\.rd-viewbar-side \.rd-player-search-wrap/)
  assert.match(matchCss, /\.rd-viewbar-side \.rd-player-results \{[^}]*right: 0/)
  const preload = fs.readFileSync(path.join(root, 'electron/preload.js'), 'utf8')
  assert.ok(preload.includes('matchPlayerSearch'))
  const ipc = fs.readFileSync(path.join(root, 'electron/match-stats-ipc.js'), 'utf8')
  assert.ok(ipc.includes('matches:player:search'))
  const core = fs.readFileSync(path.join(root, 'core/index.js'), 'utf8')
  assert.ok(core.includes('matchesPlayerSearch'))
})
