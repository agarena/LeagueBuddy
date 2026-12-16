'use strict'

// 排位 LP 推算：官方接口不提供"每局 LP 变化"，本模块基于 LP 种子采样推算。
// 每次同步时通过 LCU /lol-ranked/v1/current-ranked-stats 采样当前 LP（按队列）。
// 对某局排位：
//   lpAfter = 该局结束后、且与该局之间无同队列排位局的最近种子 LP；
//   lpBefore = 该局开始前、且与该局之间无同队列排位局的最近种子 LP；
//   两者都已知时才有 lpDelta。随着软件多次运行积累种子，近期对局会逐步补全。

const { rankedGamesWithSelf } = require('./normalize')

const QUEUE_KEY_TO_QUEUE_ID = {
  RANKED_SOLO_5x5: 420,
  RANKED_FLEX_SR: 440
}
const QUEUE_ID_TO_KEY = { 420: 'RANKED_SOLO_5x5', 440: 'RANKED_FLEX_SR' }

// 从 LCU 拉取当前段位/胜点种子（两种排位队列都尝试）
// 注意：/lol-ranked/v1/current-ranked-stats 无参数，返回当前登录玩家的排位数据；
// 传 query puuid 会 400（真机实测），多账号场景靠"同步前已登录该账号"保证。
async function fetchRankedSeeds(conn, request, { puuid, now } = {}) {
  void puuid
  const seeds = {}
  try {
    const res = await request(conn, '/lol-ranked/v1/current-ranked-stats', { timeout: 8000 })
    const json = res && res.json
    const queueMap = json && json.queueMap
    const t = now == null ? Date.now() : now
    for (const [queueKey, queueId] of Object.entries(QUEUE_KEY_TO_QUEUE_ID)) {
      const entry = queueMap && queueMap[queueKey]
      const lp = entry && Number(entry.leaguePoints)
      if (Number.isFinite(lp)) {
        seeds[queueKey] = { t, queueKey, queueId, lp, tier: entry.tier || null, division: entry.rank || entry.division || null }
      }
    }
  } catch {
    // 拉取失败不阻断同步；种子积累是渐进的
  }
  return seeds
}

// 将种子应用到所有排位对局的 selfLp 字段
function applyLpSeeds(store, selfPuuid) {
  const ranked = rankedGamesWithSelf(store, selfPuuid)
  if (!ranked.length) return 0
  const gamesByQueue = new Map()
  for (const { game } of ranked) {
    const key = QUEUE_ID_TO_KEY[game.queueId]
    if (!key) continue
    if (!gamesByQueue.has(key)) gamesByQueue.set(key, [])
    gamesByQueue.get(key).push(game)
  }
  let assigned = 0
  for (const [queueKey, games] of gamesByQueue) {
    games.sort((a, b) => a.creation - b.creation) // 时间升序
    const samples = store.lpSamples.filter((s) => s.queueKey === queueKey)
    for (const game of games) {
      const start = game.creation
      const end = game.creation + (game.durationSec || 0) * 1000
      const gameId = String(game.gameId)
      game.selfLp = null

      const later = samples.filter((s) => s.t >= end)
      const earlier = samples.filter((s) => s.t < start)

      let lpAfter = null
      for (const s of later) {
        const blocked = games.some((h) => {
          const hEnd = h.creation + (h.durationSec || 0) * 1000
          return h !== game && hEnd > end && hEnd <= s.t
        })
        if (!blocked) {
          lpAfter = s.lp
          break
        }
      }

      let lpBefore = null
      for (let i = earlier.length - 1; i >= 0; i--) {
        const s = earlier[i]
        const blocked = games.some((h) => {
          const hEnd = h.creation + (h.durationSec || 0) * 1000
          return h !== game && hEnd > s.t && hEnd <= start
        })
        if (!blocked) {
          lpBefore = s.lp
          break
        }
      }

      if (lpAfter != null || lpBefore != null) {
        game.selfLp = {
          lpBefore,
          lpAfter,
          lpDelta: lpBefore != null && lpAfter != null ? lpAfter - lpBefore : null,
          estimated: true
        }
        assigned += 1
      }
    }
  }
  return assigned
}

module.exports = {
  QUEUE_KEY_TO_QUEUE_ID,
  QUEUE_ID_TO_KEY,
  fetchRankedSeeds,
  applyLpSeeds
}
