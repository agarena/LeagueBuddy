// 战绩卡（房间玩家卡 / BP 战绩查询 / 进入游戏历史板）要的统计量：由一份对局列表与统计结果派生。
// 只做整理与计算，不编数字：拿不到的字段为 null，界面显示「—」或「暂无记录」。
// 时段口径与战绩页一致：按北京时间每 6 小时一段。

export const TIME_SLOTS = [
  { startHour: 0, label: '00:00–06:00' },
  { startHour: 6, label: '06:00–12:00' },
  { startHour: 12, label: '12:00–18:00' },
  { startHour: 18, label: '18:00–24:00' },
]

export const RECENT_WINDOW = 20
export const CARD_RECENT_LIMIT = 8
export const TAG_SAMPLE_LIMIT = 8

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

// 北京时间的小时数（中国不实行夏令时，固定 UTC+8）
export function shanghaiHour(ts) {
  const n = Number(ts)
  if (!Number.isFinite(n)) return NaN
  return new Date(n + SHANGHAI_OFFSET_MS).getUTCHours()
}

export function timeSlotOf(ts) {
  const hour = shanghaiHour(ts)
  if (!Number.isFinite(hour)) return null
  return TIME_SLOTS.find((slot) => hour >= slot.startHour && hour < slot.startHour + 6) || TIME_SLOTS[TIME_SLOTS.length - 1]
}

export function currentTimeSlot(now = Date.now()) {
  return timeSlotOf(now) || TIME_SLOTS[0]
}

// 胜率统一成 0–100 的数字；接口可能给 0–1 也可能给 0–100，拿不到返回 null
export function toPercent(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  return num > 0 && num <= 1 ? Number((num * 100).toFixed(4)) : num
}

export function winRateOf(games, wins) {
  const g = Number(games) || 0
  const w = Number(wins) || 0
  return g > 0 ? (w * 100) / g : null
}

// 胜率配色：≥55 正色（青绿），<45 负向（红），其余中性；没有数据灰色
export function wrClass(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'wr-na'
  if (value >= 55) return 'wr-pos'
  if (value < 45) return 'wr-neg'
  return 'wr-mid'
}

export function pctText(value) {
  const num = toPercent(value)
  return num === null ? '—' : `${Math.round(num)}%`
}

export function pct1Text(value) {
  const num = toPercent(value)
  return num === null ? '—' : `${num.toFixed(1)}%`
}

// 当前连胜 / 连跪：从最近一场起连续同结果的场数；一场都没有返回 null
export function streakOf(games) {
  const list = Array.isArray(games) ? games : []
  if (!list.length) return null
  const first = list[0].win === true
  let n = 0
  for (const game of list) {
    if ((game.win === true) === first) n += 1
    else break
  }
  return { win: first, n }
}

// 近 N 场的单杀 / 视野分均值；一场带数据的对局都没有时返回 null
export function averageField(games, field, limit = TAG_SAMPLE_LIMIT) {
  let sum = 0
  let known = 0
  for (const game of (Array.isArray(games) ? games : []).slice(0, limit)) {
    const value = Number(game && game[field])
    if (!Number.isFinite(value)) continue
    sum += value
    known += 1
  }
  return known ? sum / known : null
}

const POSITION_NAMES = { TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }

// 分路键（top / jungle / mid / bottom / utility）统一成对局记录里的大写位置名
const KEY_TO_POSITION = { top: 'TOP', jungle: 'JUNGLE', mid: 'MIDDLE', middle: 'MIDDLE', bottom: 'BOTTOM', adc: 'BOTTOM', utility: 'UTILITY', support: 'UTILITY' }

export function positionKey(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (POSITION_NAMES[raw]) return raw
  return KEY_TO_POSITION[String(value || '').trim().toLowerCase()] || ''
}

export function positionLabel(value) {
  return POSITION_NAMES[positionKey(value)] || ''
}

function validGames(list) {
  return (Array.isArray(list) ? list : []).filter((game) => game && game.remake !== true && game.abort !== true)
}

function byMode(games, mode) {
  if (!mode || mode === 'all') return games
  return games.filter((game) => modeOfGame(game) === mode)
}

// 与 core/matches/duo.js 的 primaryModeOf 同口径：按队列号或玩法判定四档模式
export function modeOfGame(game) {
  const id = Number(game && game.queueId) || 0
  const gameMode = String(game && game.gameMode) || ''
  if (id === 420) return 'solo'
  if (id === 440) return 'flex'
  if (id === 430 || id === 480) return 'normal'
  if (id === 450 || id === 2400 || gameMode === 'ARAM' || gameMode === 'KIWI' || gameMode === 'KIWI_JADE') return 'aram'
  return ''
}

// 一个统计窗口：总场次、总胜率、指定范围内的对局
function windowOf(games) {
  const list = validGames(games)
  const wins = list.filter((game) => game.win === true).length
  return { games: list.length, wins, winRate: winRateOf(list.length, wins) }
}

// 时段胜率：对局创建时间落在当前 6 小时段内的场次
export function timeSlotStats(games, slot = currentTimeSlot()) {
  const list = validGames(games).filter((game) => {
    const own = timeSlotOf(game.creation)
    return own && slot && own.startHour === slot.startHour
  })
  const wins = list.filter((game) => game.win === true).length
  return { games: list.length, wins, winRate: winRateOf(list.length, wins), label: slot ? slot.label : '' }
}

// 从统计接口返回的星期 × 时段表里，汇总出当前时段的场次与胜场（覆盖整个统计窗口，不只最近 50 场）
function timeSlotFromGrid(timeGrid, slot) {
  const cells = (timeGrid && Array.isArray(timeGrid.cells) ? timeGrid.cells : [])
    .filter((cell) => cell && slot && Number(cell.timeBucket) === slot.startHour / 6)
  const games = cells.reduce((sum, cell) => sum + (Number(cell.games) || 0), 0)
  const wins = cells.reduce((sum, cell) => sum + (Number(cell.wins) || 0), 0)
  return { games, wins, winRate: winRateOf(games, wins), label: slot ? slot.label : '' }
}

function laneRows(lanes) {
  return (Array.isArray(lanes) ? lanes : [])
    .map((lane) => ({
      key: String(lane.position || '').toLowerCase(),
      label: positionLabel(lane.position),
      games: Number(lane.games) || 0,
      wins: Number(lane.wins) || 0,
      winRate: toPercent(lane.winRate)
    }))
    .filter((lane) => lane.label && lane.games > 0)
}

// 从对局列表里按位置汇总分路（局内实时接口只给得到对局列表时用）
function laneRowsFromGames(games) {
  const map = new Map()
  for (const game of validGames(games)) {
    const label = positionLabel(game.position)
    if (!label) continue
    const key = positionKey(game.position).toLowerCase()
    const row = map.get(key) || { key, label, games: 0, wins: 0 }
    row.games += 1
    if (game.win === true) row.wins += 1
    map.set(key, row)
  }
  return [...map.values()]
    .map((row) => ({ ...row, winRate: winRateOf(row.games, row.wins) }))
    .sort((a, b) => b.games - a.games || (b.winRate || 0) - (a.winRate || 0))
}

function champRows(champions) {
  return (Array.isArray(champions) ? champions : [])
    .map((row) => ({
      championId: Number(row.championId) || 0,
      games: Number(row.games) || 0,
      wins: Number(row.wins) || 0,
      winRate: toPercent(row.winRate)
    }))
    .filter((row) => row.championId > 0 && row.games > 0)
    .sort((a, b) => b.games - a.games || (b.winRate || 0) - (a.winRate || 0))
}

function emptyCard(extra = {}) {
  return {
    scope: 'mode',
    mode: 'all',
    total: { games: 0, wins: 0, winRate: null },
    recent: { games: 0, wins: 0, winRate: null },
    timeSlot: { games: 0, wins: 0, winRate: null, label: '' },
    kda: null,
    streak: null,
    avgSoloKills: null,
    avgVisionScore: null,
    lanes: [],
    champs: [],
    recentGames: [],
    lastChampionId: 0,
    ...extra
  }
}

function finishCard(card, { mode, scope }) {
  const list = validGames(card.recentGames)
  card.recentGames = list.slice(0, CARD_RECENT_LIMIT)
  card.recent = windowOf(list.slice(0, RECENT_WINDOW))
  // 连胜 / 连跪按最近 20 场算，不受卡片展示行数限制（12 连胜就显示 12）
  card.streak = streakOf(list.slice(0, RECENT_WINDOW))
  card.avgSoloKills = averageField(list, 'soloKills')
  card.avgVisionScore = averageField(list, 'visionScore')
  card.mode = mode
  card.scope = scope
  const first = list[0]
  card.lastChampionId = Number(first && first.championId) || (card.champs[0] ? card.champs[0].championId : 0)
  card.hasData = card.total.games > 0 || card.recent.games > 0
  return card
}

// 来源一：统计接口（本机归档 / 玩家公开战绩）。stats 里已有整个统计窗口的总胜率、分路、英雄、
// 星期 × 时段表；scope 为 'mode' 时用当前模式的数据，stats.mode 为 all 或传入 allStats 时表示全部模式。
export function cardFromStats(stats, { mode = 'all', scope = 'mode', allStats = null, now = Date.now() } = {}) {
  const data = stats && !stats.__failed ? stats : null
  if (!data) return null
  const useAll = scope === 'all'
  const slot = currentTimeSlot(now)
  let source = useAll && allStats ? allStats : data
  if (useAll && !allStats && String(source.mode || '') !== 'all') {
    // 没有单独加载全部模式时：总胜率用接口自带的各模式汇总，其余只基于全部模式的最近对局
    const modes = Object.values(data.modeOverview || {}).filter((item) => item && typeof item === 'object')
    source = {
      mode: 'all',
      summary: {
        games: modes.reduce((sum, item) => sum + (Number(item.games) || 0), 0),
        wins: modes.reduce((sum, item) => sum + (Number(item.wins) || 0), 0)
      },
      recentGames: Array.isArray(data.recentGamesAll) ? data.recentGamesAll : [],
      overview: null,
      lanes: null,
      champions: null,
      timeGrid: null
    }
  }
  const sourceIsAll = String(source.mode || '') === 'all'
  const summary = source.summary && typeof source.summary === 'object' ? source.summary : null
  const overview = source.overview && typeof source.overview === 'object' ? source.overview : null
  const games = Array.isArray(source.recentGames) ? source.recentGames : []
  const scoped = sourceIsAll ? games : byMode(games, mode)
  const kda = overview && Number(overview.avgKda) > 0 ? Number(overview.avgKda) : null
  const card = emptyCard({
    timeSlot: source.timeGrid ? timeSlotFromGrid(source.timeGrid, slot) : timeSlotStats(scoped, slot),
    kda,
    lanes: laneRows(source.lanes),
    champs: champRows(source.champions).slice(0, 5),
    recentGames: scoped
  })
  if (summary) {
    card.total = { games: Number(summary.games) || 0, wins: Number(summary.wins) || 0, winRate: winRateOf(summary.games, summary.wins) }
  }
  // 接口没带分路汇总（旧缓存或只返回了概览）时，用最近的对局列表补一份；这份数据只覆盖这些对局
  if (!card.lanes.length) card.lanes = laneRowsFromGames(scoped)
  if (!card.champs.length) {
    const byChampion = new Map()
    for (const game of scoped) {
      const id = Number(game.championId) || 0
      if (!id) continue
      const row = byChampion.get(id) || { championId: id, games: 0, wins: 0 }
      row.games += 1
      if (game.win === true) row.wins += 1
      byChampion.set(id, row)
    }
    card.champs = champRows([...byChampion.values()]).slice(0, 5)
  }
  card.sampleLimited = !sourceIsAll && scoped.length < games.length
  return finishCard(card, { mode, scope: useAll ? 'all' : 'mode' })
}

// 来源二：局内实时接口的玩家近期战绩（每人最多 20 场）。没有整个窗口的统计，
// 所有数字都只基于这份列表，样本量跟着场次显示。
export function cardFromLiveHistory(history, { mode = 'all', now = Date.now() } = {}) {
  const data = history && typeof history === 'object' ? history : null
  if (!data) return null
  const list = validGames(Array.isArray(data.recent) ? data.recent : []).slice().sort((a, b) => (Number(b.creation) || 0) - (Number(a.creation) || 0))
  const scoped = mode && mode !== 'all' ? byMode(list, mode) : list
  const used = scoped.length ? scoped : list
  const slot = currentTimeSlot(now)
  const card = emptyCard({
    total: { ...windowOf(used), winRate: data.winRate != null && used === list ? toPercent(data.winRate) : windowOf(used).winRate },
    timeSlot: timeSlotStats(used, slot),
    kda: Number(data.avgKda) > 0 && used === list ? Number(data.avgKda) : null,
    lanes: laneRowsFromGames(used),
    champs: champRows(data.champions).slice(0, 5),
    recentGames: used
  })
  if (card.kda === null) {
    const kills = used.reduce((s, g) => s + (Number(g.kills) || 0), 0)
    const deaths = used.reduce((s, g) => s + (Number(g.deaths) || 0), 0)
    const assists = used.reduce((s, g) => s + (Number(g.assists) || 0), 0)
    card.kda = used.length ? (kills + assists) / Math.max(1, deaths) : null
  }
  card.sampleLimited = true
  card.historySource = data.source || ''
  return finishCard(card, { mode, scope: scoped.length ? 'mode' : 'all' })
}

// 一支队伍的汇总：按场数加权的总胜率与平均 KDA（没有战绩的人不计入）
export function teamSummaryOf(cards) {
  const list = (Array.isArray(cards) ? cards : cards ? [cards] : []).filter(Boolean)
  const totalGames = list.reduce((sum, card) => sum + (Number(card.total && card.total.games) || 0), 0)
  const weighted = list.reduce((sum, card) => sum + (Number(card.total && card.total.winRate) || 0) * (Number(card.total && card.total.games) || 0), 0)
  const kdas = list.map((card) => Number(card.kda)).filter((n) => Number.isFinite(n) && n > 0)
  return {
    winRate: totalGames ? weighted / totalGames : null,
    kda: kdas.length ? kdas.reduce((a, b) => a + b, 0) / kdas.length : null
  }
}

export function fmtGameTime(ts) {
  const n = Number(ts)
  if (!Number.isFinite(n)) return ''
  const d = new Date(n + SHANGHAI_OFFSET_MS)
  const p = (v) => String(v).padStart(2, '0')
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

export function relativeTime(ts, now = Date.now()) {
  const n = Number(ts)
  if (!Number.isFinite(n)) return ''
  const diff = Math.max(0, now - n)
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < hour) return `${Math.max(1, Math.floor(diff / minute))} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`
  const d = new Date(n)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function kdaText(game) {
  if (!game) return ''
  return `${Number(game.kills) || 0}/${Number(game.deaths) || 0}/${Number(game.assists) || 0}`
}

export function fmtGold(value) {
  const n = Number(value) || 0
  return Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n))
}
