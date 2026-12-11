
export const MATCH_MODES = [
  ['all', '全部'],
  ['classic', '经典'],
  ['ranked', '排位'],
  ['normal', '匹配'],
  ['aram', '大乱斗'],
  ['cherry', '斗魂竞技场'],
  ['urf', '无限火力'],
  ['oneforall', '克隆'],
  ['ultbook', '终极魔典'],
]

export const SAMPLE_COUNTS = [300, 500, 750, 1000]

export function formatPercent(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—'
}

function slotColor(winRate, sufficient) {
  if (!sufficient) return '#1b2230'

  if (winRate < 0.5) return `hsl(0 55% ${22 + winRate * 18}%)`
  if (winRate > 0.5) return `hsl(145 45% ${22 + (winRate - 0.5) * 36}%)`
  return '#343b49'
}

export function buildHeatmapData(grid, minimumSample = 5) {
  const cells = grid?.cells || []
  const data = cells.map((cell) => {
    const sufficient = cell.games >= minimumSample
    return {
      x: cell.timeLabel,
      y: cell.weekdayLabel,
      games: cell.games,
      wins: cell.wins,
      losses: cell.losses,
      winRate: cell.games ? cell.winRate : null,
      sampleSufficient: sufficient,
      backgroundColor: cell.games ? slotColor(cell.winRate, sufficient) : '#1b2230',
    }
  })
  return {
    xLabels: (grid?.timeBuckets || []).map((bucket) => bucket.label),
    yLabels: (grid?.weekdays || []).map((day) => day.label),
    datasets: [{ label: '对局胜率', data }],
  }
}

export function getHeatmapTooltip(context) {
  const cell = context?.raw || {}
  const minimumSample = context?.minimumSample ?? context?.chart?.$minimumSample ?? 5
  const title = `${cell.y || ''} ${cell.x || ''}`
  if (!cell.games) return [title, '样本不足：该时段暂无对局', `至少 ${minimumSample} 场才用于推荐`]
  const sample = cell.sampleSufficient ? '' : `（样本不足，至少 ${minimumSample} 场）`
  return [title, `胜率 ${formatPercent(cell.winRate)}${sample}`, `${cell.games} 场 · ${cell.wins} 胜 ${cell.losses} 负`]
}

export function buildModeChartData(modes = [], minimumSample = 5) {
  const entries = modes.map((mode) => ({
    label: mode.label || mode.mode,
    winRate: Number(((mode.winRate || 0) * 100).toFixed(1)),
    games: mode.games,
    sampleSufficient: mode.games >= minimumSample,
  }))
  return {
    labels: entries.map((mode) => mode.label),
    datasets: [
      {
        label: '胜率 (%)',
        data: entries.map((mode) => ({ ...mode, x: mode.label, y: mode.winRate })),
        backgroundColor: entries.map((mode) => mode.sampleSufficient ? 'rgba(201, 162, 39, 0.75)' : 'rgba(201, 162, 39, 0.25)'),        yAxisID: 'y',
      },
      {
        label: '场次',
        data: entries.map((mode) => ({ ...mode, x: mode.label, y: mode.games })),
        backgroundColor: entries.map((mode) => mode.sampleSufficient ? 'rgba(88, 126, 182, 0.45)' : 'rgba(88, 126, 182, 0.15)'),
        yAxisID: 'y1',
      },
    ],
  }
}

export function getModeTooltip(context, minimumSample = 5) {
  const mode = context?.raw || {}
  const sample = mode.sampleSufficient ? '' : `（样本不足，至少 ${minimumSample} 场）`
  const value = context?.datasetIndex === 1 ? `${mode.y} 场` : `${Number(mode.y).toFixed(1)}%`
  return [`${mode.label || ''}${sample}`, `${context?.dataset?.label || ''}：${value}`]
}

export function sortTeammates(rows = [], sortBy = 'winRate', minimumSample = 5) {
  return [...rows].sort((a, b) => {
    const sampleOrder = Number(b.games >= minimumSample) - Number(a.games >= minimumSample)
    if (sampleOrder) return sampleOrder
    if (sortBy === 'games') return b.games - a.games || b.winRate - a.winRate || String(a.gameName).localeCompare(String(b.gameName))
    return b.winRate - a.winRate || b.games - a.games || String(a.gameName).localeCompare(String(b.gameName)) || String(a.puuid).localeCompare(String(b.puuid))
  })
}

export function buildTeammateRows(rows = [], minimumSample = 5, sortBy = 'winRate') {
  return sortTeammates(rows.map((row) => ({
    ...row,
    name: row.gameName ? `${row.gameName}#${row.tagLine || ''}` : row.puuid,
    sampleSufficient: row.games >= minimumSample,
    minimumSample,
  })), sortBy, minimumSample)
}

export function getRecommendationCopy(recommendation, minimumSample = 5) {
  if (!recommendation?.eligible) {
    return `样本不足：暂时没有达到至少 ${minimumSample} 场的时段，暂不推荐；可增加样本量或更换模式。`
  }
  return `推荐时段：${recommendation.weekdayLabel} ${recommendation.timeLabel}，胜率 ${formatPercent(recommendation.winRate)}（${recommendation.games} 场，${recommendation.wins} 胜 ${recommendation.losses} 负）。`
}

export function getStatsMessage({ status, error, summary } = {}) {
  if (status === 'loading') return '正在加载战绩统计…'
  if (status === 'error') return `战绩加载失败：${error || '未知错误'}`
  if (status === 'success' && !summary?.games) return '暂无战绩：当前模式没有可统计的有效对局，请切换模式或增加样本量。'
  return ''
}

export async function loadMatchStatsData(api, { mode = 'all', count = 300, force = false } = {}) {
  const response = await api.matchStatsLoad({ mode, count, force })
  if (!response?.ok) throw new Error(response?.error || '战绩加载失败')
  return response.data
}
