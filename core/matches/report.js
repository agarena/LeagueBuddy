'use strict'

// 生涯报告（分享长图）数据聚合：把本地档案聚合成 8 幕章节所需的全部数据。
// 输入：本地 store（M1 归一化结构）；输出：纯数据 JSON，由 resources/report 模板渲染。
// 口径说明：
//   - 报告默认覆盖"库内全部有效对局"（排除 PvE/非匹配/我重开/我中断），与战绩面板默认口径一致；
//   - LP 类数字均来自 M1 相邻场推算（estimated），无种子覆盖时字段为 null，模板隐藏；
//   - 称号规则按优先级命中第一条，subtitle 中的 {n}/{p}/{c} 由模板用真实数据替换。

const { aggregateTimeGrid } = require('./time-buckets')
const { computeDuoStats } = require('./duo')

const ALL_GAMES = 1e9 // computeDuoStats / computeStatsFromStore 的 count 参数要求整数；1e9 视为"全库"

function effectiveTeam(game, participant) {
  return game.isCherrySubteam ? `S${participant.playerSubteamId}` : `T${participant.teamId}`
}

function fmtName(p) {
  return p.gameName ? `${p.gameName}#${p.tagLine || ''}` : p.puuid
}

function pct(wins, games) {
  return games ? wins / games : null
}

// 收集库内全部有效对局（同面板口径；count 不截断）
function collectBase(store, selfPuuid) {
  const all = Object.values(store.games)
    .filter((g) => g.kind === 'matched')
    .sort((a, b) => b.creation - a.creation)
  const base = []
  for (const game of all) {
    const rows = store.participants[String(game.gameId)] || []
    const self = rows.find((p) => p.puuid === selfPuuid)
    if (!self || game.kind !== 'matched') continue
    if (self.remake || self.abort) continue
    base.push({ game, self })
  }
  return base
}

function computeStreaks(baseAsc) {
  let best = 0
  let worst = 0
  let cur = 0
  for (const { self } of baseAsc) {
    if (self.win) cur = cur >= 0 ? cur + 1 : 1
    else cur = cur <= 0 ? cur - 1 : -1
    if (cur > best) best = cur
    if (cur < worst) worst = cur
  }
  return { bestStreak: best, worstStreak: -worst }
}

function buildChampions(base, maxChampions) {
  const byChampion = new Map()
  for (const { self } of base) {
    const championId = Number(self.championId)
    if (!Number.isFinite(championId) || championId <= 0) continue
    const row = byChampion.get(championId) || { championId, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 }
    row.games += 1
    if (self.win) row.wins += 1
    row.kills += Number(self.kills) || 0
    row.deaths += Number(self.deaths) || 0
    row.assists += Number(self.assists) || 0
    byChampion.set(championId, row)
  }
  return [...byChampion.values()]
    .map((row) => ({
      ...row,
      winRate: pct(row.wins, row.games),
      kda: row.deaths > 0 ? (row.kills + row.assists) / row.deaths : row.kills + row.assists
    }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate)
    .slice(0, maxChampions)
}

// 高光时刻：每局按最高优先级取一个类型，再按类型权重排序
function buildHighlights(base, maxHighlights) {
  const scored = []
  for (const { game, self } of base) {
    const kdaRatio = (Number(self.kills) || 0) / Math.max(1, Number(self.deaths) || 1)
    const damage = Number(self.damageDealt) || 0
    let entry = null
    if ((Number(self.pentaKills) || 0) > 0) {
      entry = { type: 'penta', weight: 1000, score: self.pentaKills }
    } else if ((Number(self.quadraKills) || 0) > 0) {
      entry = { type: 'quadra', weight: 900, score: self.quadraKills }
    } else if (self.kills >= 10 && kdaRatio >= 5) {
      entry = { type: 'kda', weight: 800, score: kdaRatio }
    } else if (damage >= 25000) {
      entry = { type: 'damage', weight: 700, score: damage }
    } else if (self.kills >= 12) {
      entry = { type: 'carry', weight: 600, score: self.kills }
    }
    if (!entry) continue
    scored.push({
      type: entry.type,
      score: entry.score,
      weight: entry.weight,
      gameId: game.gameId,
      creation: game.creation,
      durationSec: game.durationSec,
      queueId: game.queueId,
      isRanked: game.isRanked === true,
      championId: self.championId,
      position: self.position || null,
      side: self.side || null,
      kills: self.kills,
      deaths: self.deaths,
      assists: self.assists,
      kda: self.kda,
      cs: self.cs,
      damageDealt: self.damageDealt,
      goldEarned: self.goldEarned,
      items: self.items,
      win: self.win === true,
      result: self.result
    })
  }
  scored.sort((a, b) => b.weight - a.weight || b.score - a.score || b.creation - a.creation)
  return scored.slice(0, maxHighlights)
}

// 敌对相遇统计（"最怕遇到的人"）：与我对局中分属敌方的玩家
function buildRivals(store, selfPuuid, base, minEncounters) {
  const byPuuid = new Map()
  for (const { game, self } of base) {
    const myTeam = effectiveTeam(game, self)
    for (const p of store.participants[String(game.gameId)] || []) {
      if (p.puuid === selfPuuid) continue
      if (p.remake || p.abort) continue
      if (effectiveTeam(game, p) === myTeam) continue
      const row = byPuuid.get(p.puuid) || {
        puuid: p.puuid,
        gameName: p.gameName || '',
        tagLine: p.tagLine || '',
        games: 0,
        wins: 0,
        losses: 0
      }
      row.games += 1
      if (self.win) row.wins += 1
      else row.losses += 1
      byPuuid.set(p.puuid, row)
    }
  }
  return [...byPuuid.values()]
    .filter((row) => row.games >= minEncounters)
    .map((row) => ({
      ...row,
      name: row.gameName ? `${row.gameName}#${row.tagLine || ''}` : row.puuid,
      winRate: pct(row.wins, row.games)
    }))
    .sort((a, b) => b.games - a.games || (a.winRate ?? 1) - (b.winRate ?? 1))
    .slice(0, 3)
}

// 年度称号：按优先级命中第一条。subtitle 中的占位符由模板替换：
//   {n}=数字 {p}=百分比 {c}=本命英雄名
function pickTitle(ctx) {
  const { numbers, nightShare, duo, profile } = ctx
  const traitor = (duo.friends || []).find((f) => f.verdict === 'traitor' && f.duoGames >= 20)
  const mvp = (duo.friends || []).find((f) => f.verdict === 'mvp')
  const rules = [
    {
      key: 'penta',
      when: numbers.pentas >= 1,
      title: '五杀收藏家',
      subtitle: '这一年，{n} 次五杀响彻峡谷——敌人听到的最后一个声音。'
    },
    {
      key: 'streak',
      when: numbers.bestStreak >= 8,
      title: '连胜引擎',
      subtitle: '最长 {n} 连胜，那段时间没人能在你面前推塔。'
    },
    {
      key: 'night',
      when: nightShare && nightShare.share >= 0.35 && nightShare.winRate != null && numbers.winRate != null && nightShare.winRate >= numbers.winRate,
      title: '峡谷夜行者',
      subtitle: '{p} 的战斗发生在深夜，夜越深，你越强。'
    },
    {
      key: 'traitor',
      when: !!traitor,
      title: '内鬼受害者',
      subtitle: '组队 {p} 的"好兄弟"，单排时才露出真面目——数据不会说谎。'
    },
    {
      key: 'lonewolf',
      when: numbers.aloneWinRate != null && numbers.aloneWinRate >= 0.55 && numbers.aloneGames >= 20,
      title: '独狼战神',
      subtitle: '没有朋友在场时，你依然赢下 {p} 的对局。'
    },
    {
      key: 'partner',
      when: !!mvp,
      title: '人生赢家',
      subtitle: '和 TA 组队，你的胜率直接起飞——请继续抱着这条大腿。'
    },
    {
      key: 'signature',
      when: profile.signatureGames != null && numbers.games > 0 && profile.signatureGames / numbers.games >= 0.3,
      title: '一招鲜',
      subtitle: '{c} 陪你打了 {n} 局——专一的人运气不会太差。'
    },
    {
      key: 'solid',
      when: numbers.winRate != null && numbers.winRate >= 0.5,
      title: '胜率玩家',
      subtitle: '{p} 的胜率稳稳站在 50% 之上，稳中带皮。'
    }
  ]
  for (const rule of rules) {
    if (rule.when) return { key: rule.key, title: rule.title, subtitle: rule.subtitle }
  }
  return {
    key: 'chill',
    title: '快乐峡谷人',
    subtitle: '胜负只是数字，快乐才是这一年的主线。'
  }
}

function buildReportData(store, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  if (!selfPuuid) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  const maxChampions = Number.isInteger(options.maxChampions) ? options.maxChampions : 10
  const maxHighlights = Number.isInteger(options.maxHighlights) ? options.maxHighlights : 3

  const base = collectBase(store, selfPuuid)
  const games = base.length
  const wins = base.filter(({ self }) => self.win).length
  const baseAsc = [...base].sort((a, b) => a.game.creation - b.game.creation)

  let kills = 0
  let deaths = 0
  let assists = 0
  let pentas = 0
  let quadras = 0
  let lpPeak = null
  let lpNet = 0
  let lpNetKnown = 0
  let peakDamage = 0
  for (const { game, self } of base) {
    kills += Number(self.kills) || 0
    deaths += Number(self.deaths) || 0
    assists += Number(self.assists) || 0
    pentas += Number(self.pentaKills) || 0
    quadras += Number(self.quadraKills) || 0
    peakDamage = Math.max(peakDamage, Number(self.damageDealt) || 0)
    if (game.selfLp && Number.isFinite(game.selfLp.lpAfter)) {
      lpPeak = lpPeak == null ? game.selfLp.lpAfter : Math.max(lpPeak, game.selfLp.lpAfter)
    }
    if (game.selfLp && Number.isFinite(game.selfLp.lpDelta)) {
      lpNet += game.selfLp.lpDelta
      lpNetKnown += 1
    }
  }

  const champions = buildChampions(base, maxChampions)
  const signature = champions[0] || null

  const timeGrid = aggregateTimeGrid(baseAsc.map(({ game, self }) => ({ gameCreation: game.creation, win: self.win })))
  let bestCell = null
  let lateGames = 0
  let lateWins = 0
  for (const cell of timeGrid.cells) {
    if (cell.games > 0 && (!bestCell || cell.games > bestCell.games)) bestCell = cell
    if (cell.timeBucket === 3) {
      lateGames += cell.games
      lateWins += cell.wins
    }
  }
  const nightShare = lateGames
    ? { games: lateGames, share: lateGames / games, winRate: lateWins / lateGames }
    : null

  const duo = computeDuoStats(store, { count: ALL_GAMES, selfPuuid, friendPuuids: options.friendPuuids || [] })
  const aloneGames = duo.self.aloneGames
  const numbers = {
    games,
    wins,
    losses: games - wins,
    winRate: pct(wins, games),
    kills,
    deaths,
    assists,
    kda: deaths > 0 ? (kills + assists) / deaths : kills + assists,
    pentas,
    quadras,
    ...computeStreaks(baseAsc),
    lpPeak,
    lpPeakKnown: lpPeak != null,
    lpNet: lpNetKnown ? lpNet : null,
    lpNetKnown,
    peakDamage,
    aloneGames,
    aloneWinRate: duo.self.aloneWinRate
  }

  const firstCreation = baseAsc.length ? baseAsc[0].game.creation : null
  const lastCreation = baseAsc.length ? baseAsc[baseAsc.length - 1].game.creation : null
  const spanDays = firstCreation && lastCreation ? Math.max(1, Math.round((lastCreation - firstCreation) / 86400000)) : 0

  const data = {
    version: 1,
    generatedAt: new Date().toISOString(),
    puuid: selfPuuid,
    serverId: store.serverId,
    season: { first: firstCreation, last: lastCreation, spanDays, storedGames: Object.keys(store.games).length },
    profile: {
      // 名字取最近一场非空行（真实库存里可能有改名/空名局）
      ...(function () {
        const named = base.find(({ self }) => self.gameName) || base[0] || { self: {} }
        return { gameName: named.self.gameName || '', tagLine: named.self.tagLine || '' }
      })(),
      signatureChampionId: signature ? signature.championId : null,
      signatureGames: signature ? signature.games : null,
      signatureWinRate: signature ? signature.winRate : null,
      signatureKda: signature ? signature.kda : null
    },
    numbers,
    timeGrid,
    bestCell: bestCell ? { weekday: bestCell.weekday, timeBucket: bestCell.timeBucket, weekdayLabel: bestCell.weekdayLabel, timeLabel: bestCell.timeLabel, games: bestCell.games, winRate: bestCell.winRate } : null,
    nightShare,
    champions,
    highlights: buildHighlights(base, maxHighlights),
    duo,
    rivals: buildRivals(store, selfPuuid, base, 3),
    partners: (function () {
      // 常驻搭档：同队场次最多的 3 位（与内鬼榜互补，路人队友也计）
      const byPuuid = new Map()
      for (const { game, self } of base) {
        const myTeam = effectiveTeam(game, self)
        for (const p of store.participants[String(game.gameId)] || []) {
          if (p.puuid === selfPuuid) continue
          if (p.remake || p.abort) continue
          if (effectiveTeam(game, p) !== myTeam) continue
          const row = byPuuid.get(p.puuid) || {
            puuid: p.puuid,
            gameName: p.gameName || '',
            tagLine: p.tagLine || '',
            games: 0,
            wins: 0
          }
          row.games += 1
          if (self.win) row.wins += 1
          byPuuid.set(p.puuid, row)
        }
      }
      return [...byPuuid.values()]
        .map((row) => ({ ...row, name: row.gameName ? `${row.gameName}#${row.tagLine || ''}` : row.puuid, winRate: pct(row.wins, row.games) }))
        .sort((a, b) => b.games - a.games || (b.winRate || 0) - (a.winRate || 0))
        .slice(0, 3)
    })()
  }
  data.title = pickTitle({ numbers, nightShare, duo, profile: data.profile })
  if (options.hideNames) maskReportNames(data)
  return data
}

const REPORT_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomReportCode() {
  let code = ''
  for (let i = 0; i < 4; i += 1) code += REPORT_CODE_CHARS[Math.floor(Math.random() * REPORT_CODE_CHARS.length)]
  return `玩家${code}`
}

function maskRows(list) {
  if (!Array.isArray(list)) return
  const codes = new Map()
  const codeFor = (row) => {
    const key = [row.gameName, row.tagLine, row.name, row.puuid].filter((v) => v != null && v !== '').join('|')
    if (!codes.has(key)) codes.set(key, randomReportCode())
    return codes.get(key)
  }
  for (const row of list) {
    if (!row || typeof row !== 'object') continue
    const code = codeFor(row)
    if ('name' in row) row.name = code
    if ('gameName' in row) row.gameName = code
    if ('tagLine' in row) row.tagLine = ''
  }
}

// 分享长图隐藏召唤师名称：档案主人、组队好友、常驻搭档、常遇对手统一打码。
function maskReportNames(data) {
  if (!data || typeof data !== 'object') return data
  if (data.profile) {
    data.profile.gameName = randomReportCode()
    data.profile.tagLine = ''
  }
  if (data.duo) maskRows(data.duo.friends)
  maskRows(data.partners)
  maskRows(data.rivals)
  return data
}

module.exports = { buildReportData, maskReportNames }
