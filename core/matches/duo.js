'use strict'

// 内鬼分析口径引擎（统一以客户端好友列表为准）。
// 口径（与用户确认）：
//   好友 = 客户端好友列表（options.friendPuuids）中的玩家；非好友的同队路人不参与组队/单排/内鬼统计；
//   组队 = 我与好友 X 同队的场次；
//   我的单排（相对 X）= 我在场、X 完全不在场的场次（我与 C 组队也算我的单排）；
//   X 的单排 = X 在场、我完全不在场的场次（X 与 C 组队也算 X 的单排）；
//   同场但敌对相遇的局不计入两者。
// 范围：窗口 = [我最近 N 场(count)中最早一场, 库内最新对局]；下界随我的对局走，上界延伸到
// 数据最新处（朋友在我最后一场之后自己打的局也算最新证据），朋友统计均落在同一窗口内。
// 朋友榜：好友中与我组队 ≥ minDuosToList 场的才进榜（非好友不进榜）；self.alone = 好友都不在场的局。

const { RANKED_QUEUES } = require('./normalize')

const MODE_LABELS = {
  all: '全部',
  classic: '经典',
  ranked: '排位',
  normal: '匹配',
  solo: '单双',
  flex: '灵活',
  aram: '大乱斗',
  cherry: '斗魂竞技场',
  urf: '无限火力',
  oneforall: '克隆',
  ultbook: '终极魔典'
}

// 大乱斗家族：极地大乱斗(ARAM) 与本季新模式 KIWI（2400/2410/2450，嚎哭深渊）
const ARAM_GAME_MODES = new Set(['ARAM', 'KIWI', 'KIWI_JADE'])

// 面板的四档模式（默认顺序，也是近 7 天票数并列时的兜底顺序）
const PRIMARY_MODES = ['normal', 'solo', 'flex', 'aram']

function primaryModeOf(game) {
  if (game.queueId === 420) return 'solo'
  if (game.queueId === 440) return 'flex'
  if (game.queueId === 430 || game.queueId === 480) return 'normal'
  if (ARAM_GAME_MODES.has(game.gameMode) || game.queueId === 450) return 'aram'
  return null
}

function modeMatches(mode, game) {
  if (mode === 'all') return true
  if (mode === 'classic') return game.gameMode === 'CLASSIC'
  if (mode === 'ranked') return game.gameMode === 'CLASSIC' && RANKED_QUEUES.has(game.queueId)
  if (PRIMARY_MODES.includes(mode)) return primaryModeOf(game) === mode
  const byMode = { cherry: 'CHERRY', urf: 'URF', oneforall: 'ONEFORALL', ultbook: 'ULTBOOK' }
  return game.gameMode === byMode[mode]
}

function effectiveTeam(game, participant) {
  return game.isCherrySubteam ? `S${participant.playerSubteamId}` : `T${participant.teamId}`
}

function fmtName(p) {
  return p.gameName ? `${p.gameName}#${p.tagLine || ''}` : p.puuid
}

function pct(wins, games) {
  return games ? wins / games : null
}

function toFriendSet(input) {
  if (!input) return new Set()
  if (input instanceof Set) return new Set([...input].map(String).filter(Boolean))
  if (Array.isArray(input)) {
    return new Set(
      input
        .map((item) => (typeof item === 'string' ? item : item && item.puuid))
        .filter(Boolean)
        .map(String)
    )
  }
  return new Set()
}

function computeDuoStats(store, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  if (!selfPuuid) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  const friendSet = toFriendSet(options.friendPuuids || options.friends)
  const mode = options.mode == null || options.mode === '' ? 'all' : String(options.mode).toLowerCase()
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : 50
  const since = options.since != null ? Number(options.since) : null
  const until = options.until != null ? Number(options.until) : null
  const threshold = Number.isFinite(options.threshold) ? options.threshold : 0.08
  const minDuoGames = Number.isInteger(options.minDuoGames) && options.minDuoGames > 0 ? options.minDuoGames : 20
  const minSoloGames = Number.isInteger(options.minSoloGames) && options.minSoloGames > 0 ? options.minSoloGames : 5
  const minDuosToList = Number.isInteger(options.minDuosToList) && options.minDuosToList > 0 ? options.minDuosToList : 2

  // 1. 我的有效对局（按模式/时间过滤，排除我重开/中断的局）
  const myGames = []
  for (const game of Object.values(store.games)) {
    if (game.kind !== 'matched') continue
    if (!modeMatches(mode, game)) continue
    if (since != null && game.creation < since) continue
    if (until != null && game.creation > until) continue
    const self = (store.participants[String(game.gameId)] || []).find((p) => p.puuid === selfPuuid)
    if (!self) continue
    if (self.remake || self.abort) continue
    myGames.push({ game, self })
  }
  myGames.sort((a, b) => b.game.creation - a.game.creation)

  const base = myGames.slice(0, count)
  if (!base.length) {
    return {
      selfPuuid,
      mode,
      count,
      window: null,
      self: { games: 0, wins: 0, losses: 0, winRate: null, aloneGames: 0, aloneWinRate: null, lpDeltaSum: null },
      friends: [],
      config: { threshold, minDuoGames, minSoloGames, minDuosToList }
    }
  }
  const windowStart = base[base.length - 1].game.creation
  const windowEnd = base[0].game.creation

  // 2. 窗口内全部有效对局（含我不在场的），供朋友单排统计
  //    上界 = max(我最近一场, 库内最新对局)：朋友可能在我最后一场之后还打了单排
  let latestGameCreation = windowEnd
  for (const game of Object.values(store.games)) {
    if (game.kind !== 'matched') continue
    if (!modeMatches(mode, game)) continue
    if (game.creation > latestGameCreation) latestGameCreation = game.creation
  }
  const windowGames = []
  for (const game of Object.values(store.games)) {
    if (game.kind !== 'matched') continue
    if (!modeMatches(mode, game)) continue
    if (game.creation < windowStart || game.creation > latestGameCreation) continue
    windowGames.push(game)
  }

  const rowsOf = (game) => store.participants[String(game.gameId)] || []
  const findP = (game, puuid) => rowsOf(game).find((p) => p.puuid === puuid)

  // 3. 我的整体 / 完全单人（窗口内没有任何"朋友榜成员"在场）
  const selfStat = (predicate) => {
    let games = 0
    let wins = 0
    let lpSum = 0
    let lpKnown = 0
    for (const { game, self } of base) {
      if (predicate && !predicate(game, self)) continue
      games += 1
      if (self.win) wins += 1
      if (game.selfLp && Number.isFinite(game.selfLp.lpDelta)) {
        lpSum += game.selfLp.lpDelta
        lpKnown += 1
      }
    }
    return { games, wins, losses: games - wins, winRate: pct(wins, games), lpDeltaSum: lpKnown ? lpSum : null, lpKnown }
  }
  const selfOverall = selfStat(null)

  // 4. 逐好友组队统计（只有客户端好友列表内、且同队过的好友才是候选；非好友路人不参与）
  const friendPuuids = new Set()
  for (const { game, self } of base) {
    const myTeam = effectiveTeam(game, self)
    for (const p of rowsOf(game)) {
      if (p.puuid === selfPuuid) continue
      if (!friendSet.has(String(p.puuid))) continue
      if (effectiveTeam(game, p) === myTeam) friendPuuids.add(p.puuid)
    }
  }

  const duoOf = new Map()
  for (const friendPuuid of friendPuuids) {
    const st = { duoGames: 0, duoWins: 0, duoLpSum: 0, duoLpKnown: 0, nameRow: null, myWithoutGames: 0, myWithoutWins: 0 }
    for (const { game, self } of base) {
      const rows = rowsOf(game)
      const friend = rows.find((p) => p.puuid === friendPuuid)
      if (!friend) {
        st.myWithoutGames += 1
        if (self.win) st.myWithoutWins += 1
        continue
      }
      if (friend.remake || friend.abort) continue
      if (!st.nameRow) st.nameRow = friend
      if (effectiveTeam(game, friend) !== effectiveTeam(game, self)) continue // 敌对相遇不计组队
      st.duoGames += 1
      if (self.win) st.duoWins += 1
      if (game.selfLp && Number.isFinite(game.selfLp.lpDelta)) {
        st.duoLpSum += game.selfLp.lpDelta
        st.duoLpKnown += 1
      }
    }
    duoOf.set(friendPuuid, st)
  }

  // 朋友榜：组队 ≥ minDuosToList 才进榜（路人队友不进榜）；self.alone 只看榜内成员
  const listedPuuids = new Set(
    [...duoOf.entries()].filter(([, st]) => st.duoGames >= minDuosToList).map(([puuid]) => puuid)
  )
  const selfAlone = selfStat((game) => {
    return !rowsOf(game).some((p) => p.puuid !== selfPuuid && friendSet.has(String(p.puuid)))
  })

  // 5. 榜内朋友的单排统计与判定
  const friends = []
  for (const [friendPuuid, st] of duoOf) {
    if (!listedPuuids.has(friendPuuid)) continue
    const nameRow = st.nameRow

    // X 的单排：X 在场、我不在场的窗口内对局
    let soloGames = 0
    let soloWins = 0
    for (const game of windowGames) {
      if (findP(game, selfPuuid)) continue
      const friend = findP(game, friendPuuid)
      if (!friend) continue
      if (friend.remake || friend.abort) continue
      soloGames += 1
      if (friend.win) soloWins += 1
    }

    const duoWinRate = pct(st.duoWins, st.duoGames)
    const soloWinRate = pct(soloWins, soloGames)
    const sufficient = st.duoGames >= minDuoGames && soloGames >= minSoloGames && duoWinRate != null && soloWinRate != null
    const delta = sufficient ? duoWinRate - soloWinRate : null
    let verdict = 'insufficient'
    if (sufficient) {
      if (delta <= -threshold) verdict = 'traitor'
      else if (delta >= threshold) verdict = 'mvp'
      else verdict = 'normal'
    }

    friends.push({
      puuid: friendPuuid,
      gameName: nameRow ? nameRow.gameName : '',
      tagLine: nameRow ? nameRow.tagLine : '',
      name: nameRow ? fmtName(nameRow) : friendPuuid,
      duoGames: st.duoGames,
      duoWins: st.duoWins,
      duoLosses: st.duoGames - st.duoWins,
      duoWinRate,
      duoLpDeltaSum: st.duoLpKnown ? st.duoLpSum : null,
      duoLpKnown: st.duoLpKnown,
      soloGames,
      soloWins,
      soloLosses: soloGames - soloWins,
      soloWinRate,
      // 我相对 X 的单排：我在场、X 完全不在场的局（与 X 敌对相遇的局 X 在场，不计入）
      myWithoutGames: st.myWithoutGames,
      myWithoutWins: st.myWithoutWins,
      myWithoutWinRate: pct(st.myWithoutWins, st.myWithoutGames),
      delta,
      verdict
    })
  }
  friends.sort((a, b) => b.duoGames - a.duoGames || (b.duoWinRate || 0) - (a.duoWinRate || 0))

  return {
    selfPuuid,
    mode,
    modeLabel: MODE_LABELS[mode] || mode,
    count,
    window: { start: windowStart, end: latestGameCreation },
    self: {
      games: selfOverall.games,
      wins: selfOverall.wins,
      losses: selfOverall.losses,
      winRate: selfOverall.winRate,
      aloneGames: selfAlone.games,
      aloneWinRate: selfAlone.winRate,
      lpDeltaSum: selfOverall.lpDeltaSum,
      lpKnown: selfOverall.lpKnown
    },
    friends,
    config: { threshold, minDuoGames, minSoloGames, minDuosToList }
  }
}

module.exports = { computeDuoStats, modeMatches, primaryModeOf, PRIMARY_MODES, MODE_LABELS, ARAM_GAME_MODES }
