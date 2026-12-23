// 投降投票手动记录：历史投降率统计 + 按同意人数从低到高标记未投降。

export function surrenderRateFromStats(stats) {
  const games = Array.isArray(stats && stats.recentGames) ? stats.recentGames : []
  const valid = games.filter((game) => game && game.result !== 'remake' && game.result !== 'abort')
  const surrenders = valid.filter((game) => game.isSurrender === true).length
  const total = valid.length
  return {
    games: total,
    surrenders,
    rate: total > 0 ? surrenders / total : null,
  }
}

export function computeSurrenderMarks(players = [], agreedCount = null) {
  const list = (Array.isArray(players) ? players : []).map((player, index) => ({
    ...player,
    rate: player && player.rate != null && Number.isFinite(Number(player.rate)) ? Number(player.rate) : null,
    _index: index,
  }))
  const sorted = list.slice().sort((a, b) => {
    const ra = a.rate == null ? Infinity : a.rate
    const rb = b.rate == null ? Infinity : b.rate
    if (ra !== rb) return ra - rb
    return a._index - b._index
  })
  const n = agreedCount == null || agreedCount === ''
    ? null
    : Math.max(0, Math.min(5, Math.round(Number(agreedCount))))
  const total = sorted.length
  const notCount = n == null ? 0 : Math.max(0, total - n)
  return sorted.map((player, index) => {
    const { _index, ...rest } = player
    return {
      ...rest,
      marked: n == null ? '' : (index < notCount ? 'not_surrender' : 'agree'),
    }
  })
}
