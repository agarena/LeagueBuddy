'use strict'

// 一键导出全量对局数据为 JSON（供 AI 等外部工具做自定义分析）。
// puuid 缺省时导出"最近更新"的那个本地存储；默认输出到桌面。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const storeMod = require('./store')

const FIELD_NOTES = {
  games: {
    gameId: '对局唯一 ID',
    queueId: '队列 ID（420 单排 / 440 灵排 / 430 匹配 / 450 大乱斗 / 1700 斗魂竞技场等）',
    gameMode: '游戏模式（CLASSIC / ARAM / CHERRY / URF / ONEFORALL / ULTBOOK…）',
    creation: '对局开始时间（毫秒时间戳，UTC）',
    durationSec: '对局时长（秒）',
    isRanked: '是否排位（420/440）',
    kind: '对局类型：matched=常规对战 / pve=人机 PvE / other=其他（训练、自定义等）',
    selfLp: '本人排位 LP 推算：lpBefore/lpAfter/lpDelta（缺失=null，estimated=true 表示由种子推算）'
  },
  participants: {
    side: 'blue=蓝色方 / red=红色方（斗魂竞技场子队为 null）',
    position: '分路（TOP/JUNGLE/MIDDLE/BOTTOM/UTILITY，部分模式为 null）',
    perks: '符文：styles[].style 为主/副系 ID，selections 为各符文 ID',
    augments: '海克斯（斗魂竞技场/海克斯乱斗），空数组表示该模式无海克斯',
    result: 'win/loss/remake(重开)/abort(中断)',
    soloKills: '对线单杀次数（部分模式为 null）'
  }
}

function defaultOutputPath(puuid) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  const base = `leaguebuddy-matches-${puuuid8(puuid)}-${stamp}.json`
  const desktop = path.join(os.homedir(), 'Desktop')
  try {
    fs.accessSync(desktop)
    return path.join(desktop, base)
  } catch {
    return path.join(os.homedir(), base)
  }
}

function puuuid8(puuid) {
  return String(puuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'unknown'
}

function findLatestStore(dataDir) {
  const dir = dataDir || path.join(os.homedir(), '.leaguebuddy')
  let best = null
  let bestMtime = -1
  let entries = []
  try {
    entries = fs.readdirSync(dir)
  } catch {
    return null
  }
  for (const name of entries) {
    if (!/^lol-matches-.+\.json$/.test(name)) continue
    if (/^lol-matches-(mode|scan)-/.test(name)) continue
    const file = path.join(dir, name)
    try {
      const stat = fs.statSync(file)
      if (stat.mtimeMs > bestMtime) {
        bestMtime = stat.mtimeMs
        best = file
      }
    } catch {
      // 忽略无法读取的文件
    }
  }
  return best
}

async function exportMatchJson(options = {}) {
  // 未显式指定目录时跟随应用配置的档案目录（与同步/面板一致），而不是误落到 ~/.leaguebuddy
  const dataDir = options.dataDir || storeMod.getDataDir()
  let store = null
  let file = null
  if (options.puuid) {
    const loaded = storeMod.loadStore({ puuid: options.puuid, dataDir })
    store = loaded.store
    file = loaded.file
  } else {
    file = findLatestStore(dataDir)
    if (!file) throw Object.assign(new Error('本地还没有任何对局数据，请先同步'), { code: 'NO_STORE' })
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    store = raw
  }
  if (!store || !store.games || !Object.keys(store.games).length) {
    throw Object.assign(new Error('本地还没有任何对局数据，请先同步'), { code: 'EMPTY_STORE' })
  }

  const gameIds = Object.keys(store.games).sort((a, b) => store.games[b].creation - store.games[a].creation)
  const out = {
    meta: {
      app: 'LeagueBuddy',
      exportedAt: new Date().toISOString(),
      puuid: store.puuid,
      serverId: store.serverId,
      gameCount: gameIds.length,
      fieldNotes: FIELD_NOTES
    },
    games: gameIds.map((id) => store.games[id]),
    participants: gameIds.map((id) => ({ gameId: Number(id), players: store.participants[id] || [] }))
  }

  let outPath = options.outPath || ''
  if (!outPath) {
    const suggested = defaultOutputPath(store.puuid)
    if (typeof options.pickPath === 'function') {
      const picked = await options.pickPath({
        title: '导出对局 JSON',
        defaultPath: suggested,
        filters: [{ name: 'JSON 文件', extensions: ['json'] }]
      })
      if (!picked) return { canceled: true, gameCount: 0 }
      outPath = picked
      if (!path.extname(outPath)) outPath += '.json'
    } else {
      outPath = suggested
    }
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(out), 'utf8')
  return { outPath, gameCount: gameIds.length, bytes: fs.statSync(outPath).size, sourceFile: file }
}

module.exports = { exportMatchJson, findLatestStore, FIELD_NOTES }
