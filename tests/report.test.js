'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { buildReportData } = require('../core/matches/report')

const SELF = 'self-puuid'
const B = 'friend-b'
const C = 'friend-c'
const E = 'rival-e'

let seq = 0
function row(puuid, { win = true, championId = 22, kills = 5, deaths = 2, assists = 8, teamId = 100, pentaKills = 0, quadraKills = 0, damage = 15000, remake = false, abort = false, position = 'MIDDLE', gameName = '', tagLine = 'CN1' } = {}) {
  seq += 1
  return {
    puuid,
    participantId: seq,
    gameName,
    tagLine,
    teamId,
    side: teamId === 100 ? 'blue' : 'red',
    playerSubteamId: 0,
    championId,
    position,
    level: 18,
    kills, deaths, assists,
    kda: (kills + assists) / Math.max(1, deaths),
    killParticipation: 0.5,
    cs: 200,
    goldEarned: 12000,
    goldSpent: 11000,
    damageDealt: damage,
    damageDealtPhysical: 8000, damageDealtMagic: 4000, damageDealtTrue: 500,
    damageTaken: 12000, damageTakenPhysical: 8000, damageTakenMagic: 3000, damageTakenTrue: 500,
    damageToTowers: 1000,
    totalHeal: 1000, healAndShield: 0, ccSeconds: 10,
    visionScore: 20,
    items: [3006, null, null, null, null, null, null],
    spells: [4, 12],
    perks: { statPerks: null, styles: [] },
    augments: [],
    doubleKills: 0, tripleKills: 0, quadraKills, pentaKills,
    soloKills: 0,
    isSurrender: false,
    remake,
    abort,
    result: remake ? 'remake' : abort ? 'abort' : win ? 'win' : 'loss',
    win: !remake && !abort && win,
  }
}

// 一局：我方 5 人（第 1 位是 SELF 或指定），敌方 5 人
function gameEntry(store, creation, { queueId = 420, selfWin = true, selfOverride = {}, mine = [], foes = [], selfLp = null, duration = 1800 } = {}) {
  seq += 1
  const gameId = 8000000 + seq
  const game = {
    gameId,
    queueId,
    gameMode: queueId === 450 ? 'ARAM' : 'CLASSIC',
    gameType: 'MATCHED_GAME',
    mapId: 11,
    gameVersion: '16.1.1',
    creation,
    durationSec: duration,
    endOfGameResult: 'GameComplete',
    mutators: null,
    isCherrySubteam: false,
    isRanked: queueId === 420 || queueId === 440,
    kind: 'matched',
    selfLp,
  }
  const mineP = [SELF, ...mine].slice(0, 5)
  const foesP = foes.slice(0, 5)
  const rows = [row(SELF, { win: selfWin, teamId: 100, ...selfOverride })]
  for (const p of mineP.slice(1)) rows.push(row(p, { win: selfWin, teamId: 100 }))
  for (const p of foesP) rows.push(row(p, { win: !selfWin, teamId: 200 }))
  while (rows.length < 10) rows.push(row('filler-' + seq + '-' + rows.length, { win: rows.length < 5 ? selfWin : !selfWin, teamId: rows.length < 5 ? 100 : 200 }))
  rows.forEach((r, i) => { r.participantId = i + 1 })
  store.games[String(gameId)] = game
  store.participants[String(gameId)] = rows
  return gameId
}

function emptyStore() {
  return { version: 1, puuid: SELF, serverId: 'TENCENT_HN1', updatedAt: 0, games: {}, participants: {}, lpSamples: [] }
}

const NIGHT = Date.UTC(2026, 5, 1, 10, 0, 0) // 北京 18 点 → 夜桶
const DAY = Date.UTC(2026, 5, 1, 2, 0, 0)    // 北京 10 点 → 06-12 桶

test('report：年度数字、连胜连跪与 LP 推算', () => {
  const store = emptyStore()
  const wins = [true, true, true, false, false, true]
  wins.forEach((w, i) => {
    gameEntry(store, DAY + i * 86400000, {
      selfWin: w,
      selfLp: { lpBefore: i === 0 ? null : 900 + i * 10, lpAfter: 900 + (i + 1) * 10, lpDelta: i === 0 ? null : 10, estimated: true },
      selfOverride: w ? { kills: 8, deaths: 2, assists: 10 } : { kills: 2, deaths: 8, assists: 3 },
    })
  })
  const data = buildReportData(store)
  assert.equal(data.numbers.games, 6)
  assert.equal(data.numbers.wins, 4)
  assert.equal(data.numbers.bestStreak, 3)
  assert.equal(data.numbers.worstStreak, 2)
  assert.equal(data.numbers.lpPeak, 960)
  assert.equal(data.numbers.lpNet, 50)
  assert.equal(data.numbers.lpNetKnown, 5)
  assert.equal(data.season.spanDays, 5)
  assert.equal(data.profile.gameName, '')
})

test('report：高光按类型优先级且一局只出现一次', () => {
  const store = emptyStore()
  // 一局同时五杀 + 高伤害 → 只按 penta 收录
  gameEntry(store, NIGHT, { selfWin: true, selfOverride: { pentaKills: 1, kills: 18, deaths: 4, assists: 7, damage: 41000, gameName: '夜航星', tagLine: 'CN1' } })
  // 四杀局
  gameEntry(store, DAY + 86400000, { selfWin: true, selfOverride: { quadraKills: 1, kills: 12, deaths: 3, assists: 5 } })
  // 高 KDA 局
  gameEntry(store, DAY + 2 * 86400000, { selfWin: true, selfOverride: { kills: 10, deaths: 1, assists: 8, damage: 18000 } })
  const data = buildReportData(store)
  assert.deepEqual(data.highlights.map((h) => h.type), ['penta', 'quadra', 'kda'])
  assert.equal(data.numbers.pentas, 1)
  assert.equal(data.title.key, 'penta')
  assert.equal(data.profile.gameName, '夜航星')
})

test('report：内鬼判定与称号联动（duo 口径）', () => {
  const store = emptyStore()
  // B 与我组队 25 场（60%），B 的单排 10 场（40%）→ delta +20% → verdict mvp
  for (let i = 0; i < 25; i += 1) {
    gameEntry(store, DAY - i * 86400000, { selfWin: i % 5 < 3, mine: [B] })
  }
  // B 的单排 10 场：我不在场（B win 4/10）；creation 落在我的窗口内（我最早一场为 DAY-24d）
  for (let i = 0; i < 10; i += 1) {
    const gameId = 9900000 + i
    const win = i < 4
    store.games[String(gameId)] = { gameId, queueId: 420, gameMode: 'CLASSIC', gameType: 'MATCHED_GAME', mapId: 11, gameVersion: '16.1.1', creation: DAY - 20 * 86400000 - i * 3600000, durationSec: 1800, endOfGameResult: 'GameComplete', mutators: null, isCherrySubteam: false, isRanked: true, kind: 'matched', selfLp: null }
    store.participants[String(gameId)] = [row(B, { win, teamId: 100, gameName: '峡谷摆渡人', tagLine: 'CN1' }), ...Array.from({ length: 9 }, (_, k) => row('solo-' + i + '-' + k, { win, teamId: k < 4 ? 100 : 200 }))]
  }
  const data = buildReportData(store, { friendPuuids: [B] })
  const friendB = data.duo.friends.find((f) => f.puuid === B)
  assert.equal(friendB.duoGames, 25)
  assert.equal(friendB.soloGames, 10)
  assert.equal(friendB.verdict, 'mvp')
  assert.equal(data.title.key, 'partner')
})

test('report：敌对相遇统计与常驻搭档', () => {
  const store = emptyStore()
  // E 敌对相遇 6 场，我只赢 1 场（16.7%）
  for (let i = 0; i < 6; i += 1) {
    gameEntry(store, DAY - i * 86400000, { selfWin: i === 0, foes: [E] })
  }
  // C 同队 4 场全胜
  for (let i = 0; i < 4; i += 1) {
    gameEntry(store, DAY - 10 * 86400000 - i * 86400000, { selfWin: true, mine: [C] })
  }
  const data = buildReportData(store)
  assert.equal(data.rivals.length, 1)
  assert.equal(data.rivals[0].puuid, E)
  assert.equal(data.rivals[0].games, 6)
  assert.ok(Math.abs(data.rivals[0].winRate - 1 / 6) < 1e-9)
  const partnerC = data.partners.find((p) => p.puuid === C)
  assert.equal(partnerC.games, 4)
  assert.equal(partnerC.winRate, 1)
})

test('report：夜行者称号规则与空库兜底', () => {
  const store = emptyStore()
  // 夜间 5 场全胜、白天 5 场全败 → 夜行者（share 0.5 且夜间胜率高于整体）
  for (let i = 0; i < 5; i += 1) gameEntry(store, NIGHT + i * 3600000, { selfWin: true })
  for (let i = 0; i < 5; i += 1) gameEntry(store, DAY + i * 3600000, { selfWin: false })
  const data = buildReportData(store)
  assert.equal(data.title.key, 'night')
  assert.ok(Math.abs(data.nightShare.share - 0.5) < 1e-9)
  assert.equal(data.nightShare.winRate, 1)

  const empty = buildReportData(emptyStore())
  assert.equal(empty.numbers.games, 0)
  assert.equal(empty.title.key, 'chill')
  assert.deepEqual(empty.champions, [])
  assert.deepEqual(empty.highlights, [])
})

test('report：hideNames 隐藏档案主人、好友、搭档与对手的召唤师名', () => {
  const store = emptyStore()
  gameEntry(store, DAY, { selfWin: true, selfOverride: { gameName: '夜航星', tagLine: 'CN1' } })
  for (let i = 0; i < 3; i += 1) {
    gameEntry(store, DAY - (i + 1) * 86400000, { selfWin: true, mine: [B], foes: [E] })
  }
  const shown = buildReportData(store, { friendPuuids: [B] })
  assert.equal(shown.profile.gameName, '夜航星')
  assert.ok(shown.partners.length > 0)
  assert.ok(shown.rivals.length > 0)
  const hidden = buildReportData(store, { friendPuuids: [B], hideNames: true })
  assert.match(hidden.profile.gameName, /^玩家[A-Z2-9]{4}$/)
  assert.equal(hidden.profile.tagLine, '')
  assert.ok(hidden.duo.friends.length > 0)
  for (const f of hidden.duo.friends) {
    assert.match(f.name, /^玩家[A-Z2-9]{4}$/)
    assert.equal(f.gameName, f.name)
    assert.equal(f.tagLine, '')
  }
  for (const p of [...hidden.partners, ...hidden.rivals]) {
    assert.match(p.name, /^玩家[A-Z2-9]{4}$/)
    assert.equal(p.gameName, p.name)
    assert.equal(p.tagLine, '')
  }
  assert.ok(hidden.champions.every((c) => typeof c.name !== 'string' || !/^玩家[A-Z2-9]{4}$/.test(c.name)), '英雄名称不受影响')
  assert.equal(hidden.duo.self.aloneWinRate, shown.duo.self.aloneWinRate, '非名字统计不受影响')
})

test('core CommonJS entry exports matchesReportData', () => {
  assert.equal(typeof require('../core').matchesReportData, 'function')
})
