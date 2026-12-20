import { formatSignedPercentPoints } from './deckFormat.js'
import { formatExtremeNumber, formatGameClock, formatRelativeTime, mapLabel, positionLabel, queueLabel } from './matchStats.js'

export const MODE_KEYS = ['normal', 'solo', 'flex', 'aram']

export const MODE_META = {
  all: { label: '全部', code: 'ALL', sub: '四模式合并', queue: '全部模式' },
  normal: { label: '匹配', code: 'NORMAL', sub: '普通 / 快速匹配', queue: '430 / 480' },
  solo: { label: '单排/双排', code: 'SOLO', sub: '排位单双', queue: '420' },
  flex: { label: '灵活组排', code: 'FLEX', sub: '排位灵活', queue: '440' },
  aram: { label: '大乱斗', code: 'ARAM', sub: '极地 / 海克斯', queue: '450 / 2400+' }
}

const SHANGHAI = 'Asia/Shanghai'
const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHANGHAI,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

function shanghaiParts(ms) {
  const ts = Number(ms)
  if (!Number.isFinite(ts) || ts <= 0) return null
  const parts = Object.fromEntries(partsFormatter.formatToParts(new Date(ts)).map((part) => [part.type, part.value]))
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute }
}

export function fmtDateDot(ms) {
  const p = shanghaiParts(ms)
  return p ? `${p.year}.${p.month}.${p.day}` : '—'
}

export function fmtMonthDay(ms) {
  const p = shanghaiParts(ms)
  return p ? `${p.month}.${p.day}` : '—'
}

export function fmtDateTime(ms) {
  const p = shanghaiParts(ms)
  return p ? `${p.month}-${p.day} ${p.hour}:${p.minute}` : '—'
}

export function fmtFullDateTime(ms) {
  const p = shanghaiParts(ms)
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : '—'
}

export function pct(rate, digits = 1) {
  return Number.isFinite(rate) ? `${(rate * 100).toFixed(digits)}%` : '—'
}

export function compareShort(value, digits = 1) {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) < 0.05) return '与基线持平'
  return `${value > 0 ? '高' : '低'} ${Math.abs(value).toFixed(digits)} 个百分点`
}

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const SLOT_LABELS = ['00:00-06:00', '06:00-12:00', '12:00-18:00', '18:00-24:00']

export function compareWinRateText(mineRate, theirRate, digits = 1) {
  if (!Number.isFinite(mineRate) || !Number.isFinite(theirRate)) return ''
  const diff = (mineRate - theirRate) * 100
  if (Math.abs(diff) < 0.05) return '与对方持平'
  return `${diff > 0 ? '高于' : '低于'}对方 ${Math.abs(diff).toFixed(digits)} 个百分点`
}

export function currentTimeSlot(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now)
  if (Number.isNaN(date.getTime())) return null
  const parts = Object.fromEntries(partsFormatter.formatToParts(date).map((part) => [part.type, part.value]))
  const year = Number(parts.year)
  const month = Number(parts.month)
  const day = Number(parts.day)
  const hour = Number(parts.hour)
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
  const timeBucket = Math.floor(hour / 6)
  return {
    weekday,
    weekdayLabel: WEEKDAY_LABELS[weekday],
    timeBucket,
    timeLabel: SLOT_LABELS[timeBucket],
    hour
  }
}

export function comparePoints(diff, digits = 1) {
  return formatSignedPercentPoints(diff, digits)
}

export function num(value, digits = 0) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : '—'
}

export function formatInt(value) {
  return Number(value || 0).toLocaleString('en-US')
}

export function formatGoldCompact(value) {
  const v = Number(value) || 0
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v))
}

export function formatDamageCompact(value) {
  return formatExtremeNumber(value, 10000)
}

export function sampleLevelOf(games) {
  if (games >= 100) return { key: 'ok', label: '样本充足', short: '充足' }
  if (games >= 20) return { key: 'mid', label: '可参考', short: '可参考' }
  if (games > 0) return { key: 'low', label: '极小样本', short: '极小' }
  return { key: 'empty', label: '无样本', short: '无' }
}

export function modeTabSummary(overview = {}, modeKey = 'all') {
  if (modeKey === 'all') {
    const games = Object.values(overview || {}).reduce((sum, row) => sum + (Number(row && row.games) || 0), 0)
    return { games, level: sampleLevelOf(games) }
  }
  const games = Number(overview && overview[modeKey] && overview[modeKey].games) || 0
  return { games, level: sampleLevelOf(games) }
}

export function wilson(wins, games, z = 1.96) {
  if (!games || games <= 0) return null
  const p = wins / games
  const denom = 1 + (z * z) / games
  const center = p + (z * z) / (2 * games)
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * games)) / games)
  return { low: Math.max(0, (center - margin) / denom), high: Math.min(1, (center + margin) / denom) }
}

function summarize(list) {
  const games = list.length
  const wins = list.filter((game) => game.win).length
  return { games, wins, losses: games - wins, winRate: games ? wins / games : null }
}

export function computeStreak(games) {
  if (!Array.isArray(games) || !games.length) return null
  const firstWin = !!games[0].win
  let count = 1
  for (let i = 1; i < games.length; i += 1) {
    if (!!games[i].win !== firstWin) break
    count += 1
  }
  return { type: firstWin ? 'win' : 'loss', count }
}

export function buildRolling(games, baseline) {
  const list = Array.isArray(games) ? games : []
  const total = list.length
  if (total < 20) {
    const chronological = list.slice().reverse()
    return {
      mode: 'dots',
      total,
      windowSize: 0,
      points: [],
      dots: chronological.map((game, index) => ({
        index,
        win: !!game.win,
        championId: game.championId,
        creation: game.creation
      }))
    }
  }
  const windowSize = total >= 60 ? 20 : 10
  const source = list.slice(0, Math.min(total, 60)).reverse()
  const points = []
  for (let i = windowSize - 1; i < source.length; i += 1) {
    const windowGames = source.slice(i - windowSize + 1, i + 1)
    const wins = windowGames.filter((game) => game.win).length
    points.push({
      index: points.length,
      games: windowSize,
      wins,
      losses: windowSize - wins,
      winRate: wins / windowSize,
      creation: source[i].creation,
      fromCreation: source[i - windowSize + 1].creation
    })
  }
  const rates = points.map((point) => point.winRate)
  const domainMin = Math.min(...rates, baseline, 0.5)
  const domainMax = Math.max(...rates, baseline, 0.5)
  const lo = Math.max(0, Math.floor((domainMin - 0.08) * 10) * 10)
  let hi = Math.min(100, Math.ceil((domainMax + 0.08) * 10) * 10)
  if (hi - lo < 20) hi = Math.min(100, lo + 20)
  return {
    mode: 'line',
    total,
    windowSize,
    sourceGames: source.length,
    points,
    domain: { lo: lo / 100, hi: hi / 100, low: domainMin, high: domainMax }
  }
}

export function shortSlotLabel(bucket) {
  const start = String(bucket.startHour ?? Number(String(bucket.label || '').slice(0, 2)) ?? 0).padStart(2, '0')
  const end = String(bucket.endHour ?? Number(String(bucket.label || '').slice(6, 8)) ?? 0).padStart(2, '0')
  return `${start}–${end}`
}

export function bucketPartLabel(bucket) {
  const hour = Number(bucket.startHour) || 0
  if (hour < 6) return '凌晨'
  if (hour < 12) return '上午'
  if (hour < 18) return '下午'
  return '夜间'
}

export function buildTime(stats, total, baseline) {
  const grid = stats?.timeGrid || { cells: [], timeBuckets: [], weekdays: [] }
  const cell0 = grid.cells || []
  const weekdays = grid.weekdays || []
  const cellMap = new Map(cell0.map((cell) => [`${cell.weekday}:${cell.timeBucket}`, cell]))

  const bucketTotals = (grid.timeBuckets || []).map((bucket) => {
    let games = 0
    let wins = 0
    for (const day of weekdays) {
      const cell = cellMap.get(`${day.index}:${bucket.index}`)
      if (!cell) continue
      games += cell.games || 0
      wins += cell.wins || 0
    }
    return {
      ...bucket,
      games,
      wins,
      losses: games - wins,
      winRate: games ? wins / games : null,
      share: total ? games / total : 0,
      delta: games ? (wins / games - baseline) * 100 : null
    }
  })
  const activeBuckets = bucketTotals.filter((bucket) => bucket.games > 0)

  const enrichedCells = []
  for (const cell of cell0) {
    const winRate = cell.games ? cell.wins / cell.games : null
    enrichedCells.push({
      ...cell,
      winRate,
      delta: winRate == null ? null : (winRate - baseline) * 100,
      sufficient: cell.games >= 5,
      ci: cell.games ? wilson(cell.wins, cell.games) : null
    })
  }
  const enrichedMap = new Map(enrichedCells.map((cell) => [`${cell.weekday}:${cell.timeBucket}`, cell]))
  const matrix = weekdays.map((day) => ({
    ...day,
    weekend: day.index >= 5,
    cells: activeBuckets.map((bucket) => {
      const cell = enrichedMap.get(`${day.index}:${bucket.index}`)
      return cell || {
        weekday: day.index,
        weekdayLabel: day.label,
        timeBucket: bucket.index,
        timeLabel: bucket.label,
        games: 0,
        wins: 0,
        losses: 0,
        winRate: null,
        delta: null,
        sufficient: false,
        ci: null
      }
    })
  }))
  const sufficientCellCount = enrichedCells.filter((cell) => cell.games >= 5 && activeBuckets.some((b) => b.index === cell.timeBucket)).length
  const strongMatrix = total >= 60 && sufficientCellCount >= 8
  const candidatePool = strongMatrix
    ? enrichedCells
        .filter((cell) => cell.games >= 15 && activeBuckets.some((bucket) => bucket.index === cell.timeBucket))
        .map((cell) => ({ ...cell, ci: cell.ci || wilson(cell.wins, cell.games) }))
        .sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.weekday - b.weekday || a.timeBucket - b.timeBucket)
    : []
  const best = candidatePool[0] || null
  const candidate = best
    ? { ...best, ciLow: best.ci ? best.ci.low : null, ciHigh: best.ci ? best.ci.high : null, confident: !!(best.ci && best.ci.low > baseline) }
    : null
  const busiestBucket = activeBuckets.slice().sort((a, b) => b.games - a.games || a.index - b.index)[0] || null
  const bestBucket = activeBuckets
    .filter((bucket) => bucket.games >= 15 && bucket.winRate != null)
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.index - b.index)[0] || null
  return {
    strongMatrix,
    weekdays,
    activeBuckets,
    bucketTotals: activeBuckets,
    columns: activeBuckets.length,
    matrix,
    candidate,
    sufficientCellCount,
    busiestBucket,
    bestBucket
  }
}

export function buildTimeTotals(time, baseline = 0) {
  let grandGames = 0
  let grandWins = 0
  const rowTotals = (time?.matrix || []).map((row) => {
    let games = 0
    let wins = 0
    for (const cell of row.cells || []) {
      games += Number(cell.games) || 0
      wins += Number(cell.wins) || 0
    }
    grandGames += games
    grandWins += wins
    const winRate = games ? wins / games : null
    return {
      weekday: row.index,
      label: row.label,
      weekend: !!row.weekend,
      games,
      wins,
      losses: games - wins,
      winRate,
      delta: winRate == null ? null : (winRate - baseline) * 100,
      sufficient: games >= 5
    }
  })
  const winRate = grandGames ? grandWins / grandGames : null
  return {
    rowTotals,
    grand: {
      games: grandGames,
      wins: grandWins,
      losses: grandGames - grandWins,
      winRate,
      delta: winRate == null ? null : (winRate - baseline) * 100,
      sufficient: grandGames >= 5
    }
  }
}

export function buildTopTimeSlots(time, { limit = 3, minGames = 15, baseline = 0 } = {}) {
  const list = []
  for (const row of time?.matrix || []) {
    for (const cell of row.cells || []) {
      if (!cell || (Number(cell.games) || 0) < minGames) continue
      const winRate = Number.isFinite(cell.winRate)
        ? cell.winRate
        : cell.games
          ? cell.wins / cell.games
          : null
      if (winRate == null) continue
      const weekdayLabel = cell.weekdayLabel || row.label || ''
      list.push({
        key: `${row.index}:${cell.timeBucket}`,
        weekday: row.index,
        weekdayLabel,
        weekend: !!row.weekend,
        timeBucket: cell.timeBucket,
        timeLabel: cell.timeLabel,
        shortLabel: `${weekdayLabel} · ${String(cell.timeLabel || '').replace('-', '–')}`,
        games: Number(cell.games) || 0,
        wins: Number(cell.wins) || 0,
        losses: Number(cell.losses) || 0,
        winRate,
        delta: (winRate - baseline) * 100,
        ci: cell.ci || null
      })
    }
  }
  return list
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.weekday - b.weekday || a.timeBucket - b.timeBucket)
    .slice(0, limit)
    .map((item, index) => ({ ...item, rank: index + 1 }))
}

// M3 右侧 INSPECTOR 的条件分析模型：
// 优先显示悬停/聚焦单元格的读数，其次显示候选时段，最后给出低样本/无候选提示。
export function buildTimeInspectorModel({ time, total = 0, baseline = 0, hovered = null } = {}) {
  if (hovered) {
    const slot = `${hovered.weekdayLabel || ''} · ${String(hovered.timeLabel || '').replace('-', '–')}`
    if (!hovered.games) {
      return {
        kind: 'cell-empty',
        slot,
        headline: '暂无对局',
        headlineTone: 'empty',
        deltaChip: null,
        deltaTone: '',
        tag: null,
        facts: [],
        copy: '该时段在当前模式没有记录。'
      }
    }
    const facts = [
      { label: '样本', value: `${hovered.games} 场` },
      { label: '战绩', value: `${hovered.wins} 胜 ${hovered.losses} 负` },
      { label: '95% 区间', value: hovered.ci ? `${pct(hovered.ci.low)}–${pct(hovered.ci.high)}` : '—' }
    ]
    let copy
    if (!hovered.sufficient) copy = '样本不足 5 场，不参与胜率判断，仅展示原始计数。'
    else if (hovered.games < 15) copy = `样本 ${hovered.games} 场，波动较大，建议与其他时段合并观察。`
    else if (Math.abs(hovered.delta) < 0.05) copy = `与个人基线 ${pct(baseline)} 基本持平。`
    else copy = `较个人基线 ${pct(baseline)} ${hovered.delta > 0 ? '高' : '低'} ${Math.abs(hovered.delta).toFixed(1)} 个百分点。`
    return {
      kind: 'cell',
      slot,
      headline: pct(hovered.winRate),
      headlineTone: hovered.winRate >= baseline ? 'up' : 'down',
      deltaChip: compareShort(hovered.delta),
      deltaTone: hovered.delta >= 0 ? 'up' : 'down',
      tag: null,
      facts,
      copy
    }
  }
  if (time?.candidate) {
    const candidate = time.candidate
    const confident = !!candidate.confident
    return {
      kind: 'candidate',
      slot: `${candidate.weekdayLabel || ''} · ${String(candidate.timeLabel || '').replace('-', '–')}`,
      headline: pct(candidate.winRate),
      headlineTone: candidate.winRate >= baseline ? 'up' : 'down',
      deltaChip: null,
      deltaTone: '',
      tag: { label: confident ? '相对稳定优势' : '偏高 · 样本有限', solid: confident },
      facts: [
        { label: '样本', value: `${candidate.games} 场` },
        { label: '战绩', value: `${candidate.wins} 胜 ${candidate.losses} 负` },
        { label: '95% 区间', value: candidate.ciLow != null ? `${pct(candidate.ciLow)}–${pct(candidate.ciHigh)}` : '—' }
      ],
      copy: confident
        ? `区间下界高于个人基线 ${pct(baseline)}，可作为优先开黑时段参考。`
        : `较个人基线 ${pct(baseline)} ${Number(candidate.delta) >= 0 ? '高' : '低'} ${Math.abs(Number(candidate.delta) || 0).toFixed(1)} 个百分点，但 95% 区间与基线仍有重叠，仅作探索性提示。`
    }
  }
  return {
    kind: 'empty',
    slot: '时段洞察',
    headline: '暂无足够样本',
    headlineTone: 'empty',
    deltaChip: null,
    deltaTone: '',
    tag: null,
    facts: [],
    copy: time?.strongMatrix
      ? '当前没有单格样本达到 15 场，暂不给出时段倾向。'
      : `当前模式只有 ${total} 场，按星期拆分后单格样本不足 5 场；继续积累对局后会给出更稳的时段判断。`
  }
}

export function championOf(assets, championId) {
  const meta = assets?.champions?.[championId]
  return {
    name: meta?.name || `英雄 ${championId}`,
    icon: meta?.icon || `lcu://lol-game-data/assets/v1/champion-icons/${championId}.png`
  }
}

export function buildChampions(rows, assets, total, baseline) {
  const list = (rows || []).map((row) => {
    const meta = assets?.champions?.[row.championId]
    const winRate = Number.isFinite(row.winRate) ? row.winRate : row.games ? row.wins / row.games : null
    return {
      ...row,
      name: meta?.name || `英雄 ${row.championId}`,
      icon: meta?.icon || (assets ? `lcu://lol-game-data/assets/v1/champion-icons/${row.championId}.png` : ''),
      share: total ? row.games / total : 0,
      winRate,
      delta: winRate == null ? null : (winRate - baseline) * 100,
      qualified: row.games >= 5,
      sampleLevel: row.games >= 20 ? 'stable' : row.games >= 5 ? 'limited' : 'low',
      ci: row.games ? wilson(row.wins, row.games) : null
    }
  })
  const qualified = list.filter((row) => row.qualified).sort((a, b) => b.games - a.games || b.winRate - a.winRate || a.championId - b.championId)
  const unqualified = list.filter((row) => !row.qualified)
  const byGames = list.slice().sort((a, b) => b.games - a.games || b.winRate - a.winRate)
  const top5Share = total ? byGames.slice(0, 5).reduce((sum, row) => sum + row.games, 0) / total : 0
  return {
    all: list,
    qualified,
    unqualifiedCount: unqualified.length,
    unqualifiedGames: unqualified.reduce((sum, row) => sum + row.games, 0),
    top5Share,
    totalChampions: list.length
  }
}

const SAMPLE_STATE_LABEL = {
  pending: '单排数据待同步',
  unavailable: '单排数据不可用',
  insufficient: '单排样本不足',
  ready: '样本可用'
}

export function buildTeammates(teammatesView, baseline) {
  const rows = (teammatesView?.teammates || []).map((row) => ({
    ...row,
    name: row.name || row.gameName || String(row.puuid || '').slice(0, 8),
    displayName: row.gameName ? `${row.gameName}${row.tagLine ? `#${row.tagLine}` : ''}` : row.name || String(row.puuid || '').slice(0, 8),
    share: row.duoGames && teammatesView?.window?.count ? row.duoGames / teammatesView.window.count : 0,
    duoDelta: row.duoWinRate != null ? (row.duoWinRate - baseline) : null,
    sampleLabel: SAMPLE_STATE_LABEL[row.sampleState] || '样本不足'
  }))
  return {
    all: rows,
    qualifiedCount: rows.length,
    excludedCount: teammatesView?.excludedCount || 0,
    friendCount: teammatesView?.friendsCount ?? teammatesView?.friendCount ?? 0,
    friendsSource: teammatesView?.friendsSource || 'none',
    friendsStale: !!teammatesView?.friendsStale,
    friendsFetchedAt: teammatesView?.friendsFetchedAt || 0,
    minDuoGames: teammatesView?.minDuoGames || 5,
    totalPlayers: rows.length + (teammatesView?.excludedCount || 0)
  }
}

export function buildDashboard({ stats, gamesDoc, teammatesView, assets }) {
  const games = gamesDoc?.games || []
  const summary = stats?.summary || {}
  const total = Number(summary.games) || games.length
  const baseline = Number.isFinite(summary.winRate) ? summary.winRate : total ? (Number(summary.wins) || 0) / total : 0
  const sum = games.reduce((acc, game) => {
    acc.kills += Number(game.kills) || 0
    acc.deaths += Number(game.deaths) || 0
    acc.assists += Number(game.assists) || 0
    acc.kp += Number(game.killParticipation) || 0
    acc.kpKnown += Number.isFinite(Number(game.killParticipation)) && game.killParticipation != null ? 1 : 0
    acc.damageShare += Number(game.damageShare) || 0
    acc.damageShareKnown += Number.isFinite(Number(game.damageShare)) && game.damageShare != null ? 1 : 0
    return acc
  }, { kills: 0, deaths: 0, assists: 0, kp: 0, kpKnown: 0, damageShare: 0, damageShareKnown: 0 })
  const kdaRatio = Number.isFinite(Number(summary.kda)) ? Number(summary.kda) : (sum.kills + sum.assists) / Math.max(1, sum.deaths)
  const avgKp = Number.isFinite(Number(summary.killParticipation)) ? Number(summary.killParticipation) : (sum.kpKnown ? sum.kp / sum.kpKnown : null)
  const avgDamageShare = Number.isFinite(Number(summary.damageShare)) ? Number(summary.damageShare) : (sum.damageShareKnown ? sum.damageShare / sum.damageShareKnown : null)
  const recent10 = summarize(games.slice(0, Math.min(10, games.length)))
  const recent20 = total >= 20 ? summarize(games.slice(0, 20)) : null
  const prev20 = total >= 40 ? summarize(games.slice(20, 40)) : null
  const streak = computeStreak(games)
  const rolling = buildRolling(games, baseline)
  const time = buildTime(stats, total, baseline)
  const champions = buildChampions(stats?.champions || [], assets, total, baseline)
  const teammates = buildTeammates(teammatesView, baseline)
  const creationList = games.map((game) => Number(game.creation)).filter(Number.isFinite)
  const rangeStart = stats?.window?.start || (creationList.length ? Math.min(...creationList) : null)
  const rangeEnd = stats?.window?.end || (creationList.length ? Math.max(...creationList) : null)
  return {
    meta: { puuid: stats?.puuid || null, window: stats?.window || null, modeOverview: stats?.modeOverview || {} },
    stats,
    gamesAll: games,
    mode: stats?.mode,
    summary,
    total,
    baseline,
    sampleLevel: sampleLevelOf(total),
    kdaRatio,
    avgKp,
    avgDamageShare,
    recent10,
    recent20,
    prev20,
    streak,
    rolling,
    time,
    champions,
    teammates,
    rangeStart,
    rangeEnd,
    latest: rangeEnd
  }
}

export { formatExtremeNumber, formatGameClock, formatRelativeTime, mapLabel, positionLabel, queueLabel }
