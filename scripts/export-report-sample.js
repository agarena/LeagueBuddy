'use strict'

// 生涯报告样例导出：构造确定性本地档案（无客户端依赖）→ core 聚合 → 离屏渲染 → PNG。
// 运行：npx electron scripts/export-report-sample.js
// 输出：docs/生涯报告样例.png

const { app } = require('electron')
app.disableHardwareAcceleration() // 离屏渲染走软件光栅，避免无窗口会话的 GPU 进程噪音
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const core = require('../core')
const matchStore = require('../core/matches/store')
const { exportReportPng } = require('../electron/report-exporter')

function mulberry32(seed) {
  let a = seed
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SELF = 'sample-self-puuid-01'
const FRIEND_B = 'sample-friend-b' // 黄金搭档：组队强
const FRIEND_C = 'sample-friend-c' // 内鬼：单排强于组队
const FRIEND_D = 'sample-friend-d'
const RIVAL_E = 'sample-rival-e'   // 最怕遇到的人
const RIVAL_F = 'sample-rival-f'
const NAMES = {
  [SELF]: { gameName: '夜航星', tagLine: 'CN1' },
  [FRIEND_B]: { gameName: '峡谷摆渡人', tagLine: 'CN1' },
  [FRIEND_C]: { gameName: '奶茶三分甜', tagLine: 'CN2' },
  [FRIEND_D]: { gameName: '上单不夜城', tagLine: 'CN1' },
  [RIVAL_E]: { gameName: '对面打野真的很强', tagLine: 'CN3' },
  [RIVAL_F]: { gameName: '中路线权收割机', tagLine: 'CN1' },
}
const FILLER_NAMES = ['月下无限连', '静止的霍乱', '不打野的打野', '闪现交个朋友', '一分钟六十刀', '泉水指挥官', '峡谷观光团', '理由-up', '银河邮递员', '风暴降生龙妈']
const CHAMP_POOL = [266, 103, 99, 69, 136, 64, 55, 238, 7, 254, 412, 350]
const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const ITEM_POOL = [6630, 6631, 6632, 3153, 3036, 3020, 3142, 6672, 6673, 3006, 3157, 3089]
const SPELL_POOL = [[4, 12], [4, 14], [4, 3], [4, 11], [4, 6], [4, 7]]

function participantRow(rand, puuid, { teamId, win, championId, kind }) {
  const kills = Math.max(0, Math.round(2 + rand() * 8))
  const deaths = Math.max(0, Math.round(1 + rand() * 6))
  const assists = Math.max(0, Math.round(1 + rand() * 14))
  const items = [0, 1, 2, 3, 4, 5].map(() => ITEM_POOL[Math.floor(rand() * ITEM_POOL.length)])
  items.push(null)
  const spells = SPELL_POOL[Math.floor(rand() * SPELL_POOL.length)]
  return {
    puuid,
    participantId: 0,
    gameName: NAMES[puuid] ? NAMES[puuid].gameName : FILLER_NAMES[Math.floor(rand() * FILLER_NAMES.length)],
    tagLine: NAMES[puuid] ? NAMES[puuid].tagLine : 'CN' + (1 + Math.floor(rand() * 3)),
    teamId,
    side: teamId === 100 ? 'blue' : 'red',
    playerSubteamId: 0,
    championId,
    position: POSITIONS[Math.floor(rand() * POSITIONS.length)],
    level: 8 + Math.floor(rand() * 10),
    kills, deaths, assists,
    kda: (kills + assists) / Math.max(1, deaths),
    killParticipation: 0.4 + rand() * 0.4,
    cs: Math.round(120 + rand() * 200),
    goldEarned: 9000 + Math.round(rand() * 9000),
    goldSpent: 8500 + Math.round(rand() * 9000),
    damageDealt: 12000 + Math.round(rand() * 22000),
    damageDealtPhysical: 8000, damageDealtMagic: 3000, damageDealtTrue: 800,
    damageTaken: 12000, damageTakenPhysical: 9000, damageTakenMagic: 2600, damageTakenTrue: 400,
    damageToTowers: 1200, totalHeal: 2400, healAndShield: 0, ccSeconds: 8 + rand() * 20,
    visionScore: 10 + Math.round(rand() * 40),
    items,
    spells,
    perks: { statPerks: null, styles: [] },
    augments: [],
    doubleKills: rand() < 0.2 ? 1 : 0,
    tripleKills: 0, quadraKills: 0, pentaKills: 0,
    soloKills: Math.round(rand() * 3),
    isSurrender: false,
    remake: false,
    abort: false,
    result: win ? 'win' : 'loss',
    win,
  }
}

// 时段分布：夜间（北京 18-24 点 = UTC 10-16 点）占约 4 成
function creationFor(rand, dayStart) {
  const roll = rand()
  const hourUtc = roll < 0.4 ? 10 + rand() * 5.9 : roll < 0.6 ? 2 + rand() * 3.9 : roll < 0.8 ? 8 + rand() * 1.9 : 0 + rand() * 1.9
  return Math.round(dayStart + hourUtc * 3600000)
}

function makeSampleStore() {
  const rand = mulberry32(20261215)
  const store = {
    version: matchStore.STORE_VERSION,
    puuid: SELF,
    serverId: 'TENCENT_HN1',
    updatedAt: 0,
    games: {},
    participants: {},
    lpSamples: [
      { t: Date.UTC(2026, 2, 1), queueKey: 'RANKED_SOLO_5x5', lp: 782, tier: 'GOLD', division: 'I' },
    ],
  }
  const friendBCopy = [] // B 组队局序号
  let dayStart = Date.UTC(2026, 2, 8, 0, 0, 0)
  let lp = 782
  let rankedIndex = 0

  for (let i = 0; i < 86; i += 1) {
    dayStart += (2 + Math.floor(rand() * 2.4)) * 86400000
    const isRanked = rand() < 0.68
    const isAram = !isRanked && rand() < 0.35
    const queueId = isRanked ? 420 : isAram ? 450 : 430
    const gameMode = isAram ? 'ARAM' : 'CLASSIC'
    const creation = creationFor(rand, dayStart)
    const night = (() => {
      // 北京时间小时 = UTC + 8；18-24 点记夜间
      const bjHour = (new Date(creation).getUTCHours() + 8) % 24
      return bjHour >= 18 || bjHour < 6
    })()

    // 胜负安排：B 在场 85%、C 在场 48%、夜间排位加成、其余 54%
    const bHere = i % 3 === 0 && i < 84
    const cHere = i % 3.5 < 1 && i > 2 && i < 80
    const dHere = i % 7 === 3
    let win
    if (bHere) win = rand() < 0.85
    else if (cHere) win = rand() < 0.48
    else if (night && isRanked) win = rand() < 0.63
    else win = rand() < 0.54
    if (i >= 60 && i <= 68) win = true // 9 连胜剧情
    if (i === 69) win = false

    // 五杀局：第 50 局夜间排位大胜
    const pentaGame = i === 50
    if (pentaGame) win = true

    const gameId = 910000000 + i
    const game = {
      gameId,
      queueId,
      gameMode,
      gameType: 'MATCHED_GAME',
      mapId: 11,
      gameVersion: '16.1.1',
      creation,
      durationSec: 1080 + Math.round(rand() * 1500),
      endOfGameResult: 'GameComplete',
      mutators: null,
      isCherrySubteam: false,
      isRanked,
      kind: 'matched',
      selfLp: null,
    }
    if (isRanked) {
      rankedIndex += 1
      const delta = win ? 15 + Math.round(rand() * 4) : -(12 + Math.round(rand() * 4))
      const before = lp
      lp = Math.max(0, lp + delta)
      game.selfLp = rankedIndex === 1
        ? { lpBefore: null, lpAfter: lp, lpDelta: null, estimated: true }
        : { lpBefore: before, lpAfter: lp, lpDelta: lp - before, estimated: true }
    }

    // 双方 10 人
    const mine = [SELF, ...(bHere ? [FRIEND_B] : []), ...(cHere ? [FRIEND_C] : []), ...(dHere ? [FRIEND_D] : [])]
    while (mine.length < 5) mine.push('filler-' + i + '-' + mine.length)
    const foes = []
    if (i % 11 === 5) foes.push(RIVAL_E)
    if (i % 13 === 8) foes.push(RIVAL_F)
    while (foes.length < 5) foes.push('filler-' + i + '-e' + foes.length)

    const sigChampion = CHAMP_POOL[i % 3 === 0 ? 0 : Math.floor(rand() * 3)]
    const selfRow = participantRow(rand, SELF, { teamId: 100, win, championId: sigChampion, kind: gameMode })
    if (pentaGame) {
      selfRow.pentaKills = 1
      selfRow.kills = 18
      selfRow.deaths = 4
      selfRow.assists = 7
      selfRow.kda = (18 + 7) / 4
      selfRow.damageDealt = 41300
      selfRow.items = [6630, 6631, 3020, 3153, 3036, null, null]
    }
    const rows = [selfRow]
    for (const puuid of mine.slice(1)) rows.push(participantRow(rand, puuid, { teamId: 100, win, championId: CHAMP_POOL[Math.floor(rand() * CHAMP_POOL.length)] }))
    for (const puuid of foes) rows.push(participantRow(rand, puuid, { teamId: 200, win: !win, championId: CHAMP_POOL[Math.floor(rand() * CHAMP_POOL.length)] }))
    rows.forEach((row, idx) => { row.participantId = idx + 1 })

    store.games[String(gameId)] = game
    store.participants[String(gameId)] = rows
    if (bHere) friendBCopy.push(gameId)
  }
  return { store, friendBCopy }
}

app.whenReady().then(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaguebuddy-report-sample-'))
  try {
    core.matchesConfigure({ dataDir })
    const { store } = makeSampleStore()
    matchStore.saveStore(store, { file: matchStore.fileFor(store.puuid) })
    const data = await core.matchesReportData({ puuid: SELF })
    const outPath = path.resolve(__dirname, '..', 'docs', '生涯报告样例.png')
    const result = await exportReportPng({ data, outPath })
    console.log('[report] exported ' + result.outPath + ' ' + result.width + 'x' + result.height)
    console.log('[report] title=' + data.title.title + ' games=' + data.numbers.games + ' winRate=' + (data.numbers.winRate * 100).toFixed(1) + '%')
    app.quit()
  } catch (error) {
    console.error('[report] failed:', error)
    fs.rmSync(dataDir, { recursive: true, force: true })
    app.exit(1)
  }
})
