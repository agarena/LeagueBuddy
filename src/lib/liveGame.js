import {
  championIconUrl,
  formatGameDay,
  formatRelativeTime,
  getChampionName,
  positionLabel,
  queueLabel,
} from './matchStats.js'

export const LIVE_STAGE_LABELS = {
  disconnected: '未连接客户端',
  idle: '大厅空闲',
  lobby: '大厅 / 匹配中',
  'champ-select': '英雄选择',
  'in-game': '对局中',
}

export function liveStageLabel(data) {
  if (!data) return '准备中'
  const stage = data.stage
  const phase = data.phase || ''
  if (stage === 'disconnected') return '未连接客户端'
  if (stage === 'lobby') {
    if (phase === 'Matchmaking') return '正在匹配中'
    if (phase === 'ReadyCheck') return '已找到对局，等待确认'
    return '大厅等候中'
  }
  if (stage === 'champ-select') return '英雄选择中'
  if (stage === 'in-game') {
    if (phase === 'GameStart') return '对局即将开始'
    if (phase === 'WaitingForStats' || phase === 'PreEndOfGame' || phase === 'EndOfGame') return '对局结算中'
    if (phase === 'Reconnect') return '正在重连对局'
    return '对局进行中'
  }
  if (phase === 'Matchmaking') return '正在匹配中'
  if (phase === 'ReadyCheck') return '已找到对局，等待确认'
  return '当前没有进行中的对局'
}

export function liveStageTone(data) {
  if (!data) return 'idle'
  if (data.stage === 'in-game' || data.stage === 'champ-select') return 'live'
  if (data.stage === 'lobby') return 'wait'
  return 'idle'
}

export function liveEmptyCopy(data) {
  if (!data) return { title: '正在读取当前对局', hint: '连接客户端后会自动显示大厅、选人与对局中的双方阵容。' }
  if (data.stage === 'disconnected') {
    return { title: '客户端未连接', hint: '请先启动英雄联盟客户端并登录到大厅；连接建立后这里会自动刷新当前对局。' }
  }
  if (data.stage === 'lobby') {
    return {
      title: data.phase === 'Matchmaking' ? '正在匹配中' : data.phase === 'ReadyCheck' ? '已找到对局' : '大厅等候中',
      hint: data.phase === 'Matchmaking' || data.phase === 'ReadyCheck'
        ? '进入英雄选择后会自动显示双方阵容与玩家近期战绩。'
        : '当前大厅还没有可显示的玩家；开始匹配并进入选人后，这里会自动切换到双方阵容。'
    }
  }
  return {
    title: '当前没有进行中的对局',
    hint: '当客户端进入大厅、英雄选择或对局中时，这里会自动显示双方玩家、段位、近期胜率与常用英雄，无需手动刷新。'
  }
}

export function playerDisplayName(player) {
  if (!player) return '未知玩家'
  if (player.hidden) return '隐藏玩家'
  if (player.gameName) return `${player.gameName}${player.tagLine ? `#${player.tagLine}` : ''}`
  if (player.name && player.tagLine) return `${player.name}#${player.tagLine}`
  if (player.summoner && player.summoner.displayName) return player.summoner.displayName
  return player.displayName || '未知玩家'
}

export function championMeta(assets, championId) {
  const id = Number(championId) || 0
  if (!id) return { id: 0, name: '未选择英雄', icon: null }
  const entry = assets && assets.champions && assets.champions[id]
  return {
    id,
    name: (entry && entry.name) || getChampionName(assets, id) || `英雄 ${id}`,
    icon: (entry && entry.icon) || championIconUrl(id),
  }
}

export function historyChampions(history, assets, limit = 5) {
  if (!history || !Array.isArray(history.champions)) return []
  return history.champions.slice(0, limit).map((row) => {
    const meta = championMeta(assets, row.championId)
    return {
      ...row,
      name: meta.name,
      icon: meta.icon,
      winRate: Number.isFinite(row.winRate) ? row.winRate : row.games ? row.wins / row.games : null,
      tone: row.games && row.wins / row.games >= 0.5 ? 'up' : 'down',
    }
  })
}

export function recentMatchRows(history, assets, limit = 6) {
  if (!history || !Array.isArray(history.recent)) return []
  return history.recent.slice(0, limit).map((row, index) => {
    const meta = championMeta(assets, row.championId)
    const result = row.result || (row.win ? 'win' : 'loss')
    const resultLabel = result === 'remake' ? '重开' : result === 'abort' ? '中断' : row.win ? '胜' : '负'
    return {
      key: `${row.gameId || 'g'}-${index}`,
      gameId: row.gameId,
      championId: row.championId,
      name: meta.name,
      icon: meta.icon,
      queue: queueLabel(row.queueId) || row.gameMode || '对局',
      time: formatGameDay(row.creation),
      relative: formatRelativeTime(row.creation),
      result,
      resultLabel,
      win: row.win === true,
      neutral: result === 'remake' || result === 'abort',
      kda: `${row.kills ?? 0} / ${row.deaths ?? 0} / ${row.assists ?? 0}`,
      kdaShort: `${row.kills ?? 0}/${row.deaths ?? 0}/${row.assists ?? 0}`,
      position: row.position ? positionLabel(row.position) : '',
    }
  })
}

export function playerRankRows(player) {
  const ranked = (player && player.ranked) || {}
  return [
    { key: 'solo', label: '单双', text: ranked.solo && ranked.solo.text ? ranked.solo.text : '未定级', tier: ranked.solo ? ranked.solo.tier : '', empty: !ranked.solo },
    { key: 'flex', label: '灵活', text: ranked.flex && ranked.flex.text ? ranked.flex.text : '未定级', tier: ranked.flex ? ranked.flex.tier : '', empty: !ranked.flex },
  ]
}

export function playerPositionText(player, history) {
  const main = history && history.mainPosition
  const current = player && player.position
  const parts = []
  if (current) parts.push(`本局 ${positionLabel(current) || current}`)
  if (main) parts.push(`常玩 ${positionLabel(main) || main}`)
  if (!parts.length) return ''
  return parts.join(' · ')
}

export function formatClockTime(ms) {
  const ts = Number(ms)
  if (!Number.isFinite(ts) || ts <= 0) return '—'
  const date = new Date(ts)
  const p = (value) => String(value).padStart(2, '0')
  return `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
}

export function historyCountLabel(history) {
  if (!history) return '近期战绩加载中…'
  if (history.error && !history.count) return '近期战绩无法加载'
  if (!history.count) return '近期没有对局记录'
  return `近期 ${history.count} 场 · ${history.wins} 胜 ${history.losses} 负`
}

export function teamWinRateTone(winRate) {
  if (!Number.isFinite(winRate)) return 'flat'
  if (winRate >= 0.5) return 'up'
  return 'down'
}
