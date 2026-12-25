// 阿卡丽原版对局玩家卡（PlayerInfoCard）的前端纯计算逻辑：
// 标签顺序与阈值、KDA 四分位离群（IQR）、当前模式常用英雄、战绩列表配色与结果文案。
// 纯函数、零外部依赖，方便在 Node 测试中直接验证。

export const RANKED_MEDALS = {
  IRON: './ranked-icons/iron.png',
  BRONZE: './ranked-icons/bronze.png',
  SILVER: './ranked-icons/silver.png',
  GOLD: './ranked-icons/gold.png',
  PLATINUM: './ranked-icons/platinum.png',
  EMERALD: './ranked-icons/emerald.png',
  DIAMOND: './ranked-icons/diamond.png',
  MASTER: './ranked-icons/master.png',
  GRANDMASTER: './ranked-icons/grandmaster.png',
  CHALLENGER: './ranked-icons/challenger.png',
}

// 阿卡丽深色模式小队边框 / 名字色与「小队 X」标签实底色
export const PREMADE_COLORS = {
  A: { fg: '#48e5db', border: 'rgba(72, 229, 219, 0.82)', tagBg: '#48e5db', tagFg: '#000000' },
  B: { fg: '#628aff', border: 'rgba(98, 138, 255, 0.82)', tagBg: '#628aff', tagFg: '#000000' },
  C: { fg: '#d4de17', border: 'rgba(212, 222, 23, 0.82)', tagBg: '#d4de17', tagFg: '#000000' },
  D: { fg: '#2eda3e', border: 'rgba(46, 218, 62, 0.82)', tagBg: '#2eda3e', tagFg: '#000000' },
  E: { fg: '#ff9f1c', border: 'rgba(255, 159, 28, 0.82)', tagBg: '#ff9f1c', tagFg: '#000000' },
  F: { fg: '#da4e2e', border: 'rgba(218, 78, 46, 0.82)', tagBg: '#da4e2e', tagFg: '#ffffff' },
  G: { fg: '#bc2ebc', border: 'rgba(188, 46, 188, 0.82)', tagBg: '#bc2ebc', tagFg: '#ffffff' },
  H: { fg: '#fa4e80', border: 'rgba(250, 78, 128, 0.82)', tagBg: '#fa4e80', tagFg: '#000000' },
  I: { fg: '#0b3d91', border: 'rgba(11, 61, 145, 0.82)', tagBg: '#0b3d91', tagFg: '#ffffff' },
  J: { fg: '#7f0000', border: 'rgba(127, 0, 0, 0.82)', tagBg: '#7f0000', tagFg: '#ffffff' },
  K: { fg: '#8b4513', border: 'rgba(139, 69, 19, 0.82)', tagBg: '#8b4513', tagFg: '#ffffff' },
  L: { fg: '#555555', border: 'rgba(85, 85, 85, 0.82)', tagBg: '#555555', tagFg: '#ffffff' },
}

const IQR_THRESHOLD = 0.65
const KILL_DAMAGE_EFFICIENCY_LOW = 0.65
const KILL_DAMAGE_EFFICIENCY_HIGH = 1.35

export const AKARI_LOAD_COUNT = 50

function percentile(sortedNumbers, p) {
  if (!sortedNumbers.length) return 0
  const index = p * (sortedNumbers.length - 1)
  const lower = Math.floor(index)
  const fraction = index - lower
  if (lower === sortedNumbers.length - 1) return sortedNumbers[lower]
  return sortedNumbers[lower] + fraction * (sortedNumbers[lower + 1] - sortedNumbers[lower])
}

export function truncateTailingZeros(num, precision = 1) {
  return Number(num).toFixed(precision).replace(/\.?0+$/, '')
}

// 与阿卡丽 getOngoingGamePanelKdaOutliers 一致：至少 5 名玩家有分析数据才按 IQR 判离群
export function kdaOutliersOf(entriesByPuuid, threshold = IQR_THRESHOLD) {
  const items = []
  for (const [puuid, entry] of Object.entries(entriesByPuuid || {})) {
    const kda = Number(entry && entry.analysis && entry.analysis.summary && entry.analysis.summary.avgKda)
    if (puuid && entry && entry.analysis && Number.isFinite(kda)) items.push({ puuid, kda })
  }
  if (items.length < 5) return {}
  const sorted = items.map((it) => it.kda).sort((a, b) => a - b)
  const q1 = percentile(sorted, 0.25)
  const q3 = percentile(sorted, 0.75)
  const iqr = q3 - q1
  const lowerBound = q1 - threshold * iqr
  const upperBound = q3 + threshold * iqr
  const out = {}
  for (const it of items) {
    if (it.kda < lowerBound) out[it.puuid] = 'below'
    else if (it.kda > upperBound) out[it.puuid] = 'over'
  }
  return out
}

// 当前模式常用英雄：默认 recent 按该模式场次数倒序取前 9 个
export function championUsageOf(analysis, maxCount = 9) {
  if (!analysis || !analysis.champions) return []
  return Object.values(analysis.champions)
    .filter((c) => c && Number(c.championId) > 0 && c.winLoss && c.winLoss.all && c.winLoss.all.count > 0)
    .sort((a, b) => b.winLoss.all.count - a.winLoss.all.count)
    .slice(0, maxCount)
    .map((c) => ({
      id: Number(c.championId),
      games: Number(c.winLoss.all.count) || 0,
      winRate: Number(c.winLoss.all.winRate) || 0,
    }))
}

// 标签按阿卡丽 PLAYER_CARD_TAGS 顺序输出（省略依赖外部标记库或时间线 DETAILS 的项；视野分开启以对齐截图）
export function buildCardTags({ analysis, isSelf = false, squadLetter = '', privacy = '' } = {}) {
  const tags = []
  const push = (id, text, bg, color, title) => tags.push({ id, text, bg, color, title })

  if (isSelf) push('self', '自己', '#37246c', '#ffffff', '')

  const premade = PREMADE_COLORS[squadLetter]
  if (premade) {
    push('premade-team', `小队 ${squadLetter}`, premade.tagBg, premade.tagFg, `这些玩家是预组队玩家，标记为小队 ${squadLetter}`)
  }

  if (analysis) {
    const all = (analysis.winLoss && analysis.winLoss.all) || {}
    const summary = analysis.summary || {}
    const count = Number(analysis.count) || 0
    const wrCount = Number(all.count) || 0
    const winRate = Number(all.winRate)

    if (wrCount >= 16 && winRate >= 0.85) {
      push('high-win-rate', '极高胜率', '#7e2c85', '#ffffff', `该玩家的胜率高到不可置信。在近期 ${wrCount} 场的对局中，赢了 ${all.wins || 0} 场`)
    }
  }

  if (privacy === 'PRIVATE') {
    push('privacy', '生涯隐藏', '#870808', '#ffffff', '该玩家设置了生涯为隐藏。这意味着他人无法查看该玩家的个人主页，包括战绩、成就点数等。另外，也不能观战该玩家')
  }

  if (analysis) {
    const all = (analysis.winLoss && analysis.winLoss.all) || {}
    const summary = analysis.summary || {}
    const count = Number(analysis.count) || 0
    if (Number(all.winningStreak) >= 3) {
      push('winning-streak', `${all.winningStreak} 连胜`, '#18571c', '#ffffff', `截止到现在，该玩家 ${all.winningStreak} 连胜，很棒`)
    }
    if (Number(all.losingStreak) >= 3) {
      push('losing-streak', `${all.losingStreak} 连败`, '#893b3b', '#ffffff', `截止到现在，该玩家 ${all.losingStreak} 连败`)
    }

    const avgSoloKills = Number(summary.avgSoloKills)
    if (summary.avgSoloKills != null && Number.isFinite(avgSoloKills) && avgSoloKills !== 0) {
      push('solo-kills', `${avgSoloKills.toFixed(1)} 单杀`, '#9019a8', '#ffffff', `在近期 ${count} 场游戏中，该玩家场均单杀 ${avgSoloKills.toFixed(2)} 次`)
    }

    if (summary.avgVisionScore != null && Number.isFinite(Number(summary.avgVisionScore))) {
      const avgVision = Number(summary.avgVisionScore)
      push('average-vision-score', `视野分 ${truncateTailingZeros(avgVision)}`, '#2451a6', '#ffffff', `该玩家平均每局视野得分 ${avgVision.toFixed(3)} 分`)
    }

    if (summary.avgKillDamageEfficiency != null && Number.isFinite(Number(summary.avgKillDamageEfficiency))) {
      const kde = Number(summary.avgKillDamageEfficiency)
      if (kde > KILL_DAMAGE_EFFICIENCY_HIGH) {
        push('kde-high', 'K 头', '#04614b', '#ffffff', `在最近的 ${count} 场对局中，该玩家的平均击杀伤害比率为 ${(kde * 100).toFixed(2)}%，以较少的队伍伤害换取了较多的击杀数`)
      } else if (kde < KILL_DAMAGE_EFFICIENCY_LOW) {
        push('kde-low', '打工', '#04614b', '#ffffff', `在最近的 ${count} 场对局中，该玩家的平均击杀伤害比率为 ${(kde * 100).toFixed(2)}%，以较多的队伍伤害换取了较少的击杀数`)
      }
    }
  }

  return tags
}

const FALLBACK_QUEUE_NAMES = {
  420: '排位赛 单排/双排',
  440: '灵活排位',
  430: '普通匹配',
  480: '快速匹配',
  450: '极地大乱斗',
  2400: '海克斯大乱斗',
  2410: '海克斯大乱斗 巅峰赛',
  2450: '海克斯大乱斗 经典模式版',
  1700: '斗魂竞技场',
  900: '无限火力',
}

export function queueNameOf(queueId, queueInfo) {
  const id = Number(queueId) || 0
  const hit = queueInfo && queueInfo[id]
  if (hit && hit.name) return hit.name
  return FALLBACK_QUEUE_NAMES[id] || (id ? `队列 ${id}` : '对局')
}

export function formatMatchTime(ts) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return '--:--'
  const d = new Date(n)
  const p = (v) => String(v).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function matchRowView(game, queueInfo) {
  const g = game || {}
  const winResult = g.winResult || (g.remake ? 'remake' : (g.abort ? 'abort' : (g.win ? 'win' : 'loss')))
  const isPractice = g.gameMode === 'PRACTICETOOL'
  const isNeutral = isPractice || winResult === 'abort' || winResult === 'remake'
  const theme = isNeutral ? 'neutral' : (winResult === 'win' ? 'win' : 'loss')
  let resultText = winResult === 'win' ? '胜' : '负'
  if (isPractice) resultText = '-'
  else if (winResult === 'abort') resultText = '终'
  else if (winResult === 'remake') resultText = '重'
  else if (g.gameMode === 'CHERRY') resultText = Number(g.subteamPlacement) > 0 ? `第${g.subteamPlacement}` : '?'

  const mode = queueNameOf(g.queueId, queueInfo)
  const time = formatMatchTime(g.creation)
  const kda = `${Number(g.kills) || 0} / ${Number(g.deaths) || 0} / ${Number(g.assists) || 0}`
  return {
    modeName: mode,
    timeText: time,
    resultText,
    theme,
    kdaText: kda,
    title: `${mode} · ${time} · ${resultText} · KDA ${Number(g.kills) || 0}/${Number(g.deaths) || 0}/${Number(g.assists) || 0}`,
  }
}

// 队伍表头胜率 / KDA：由当前模式 analysis 汇总（按场次加权）
export function teamSummaryFromEntries(entries) {
  let games = 0
  let wins = 0
  let kdaWeighted = 0
  let kdaWeight = 0
  for (const entry of Array.isArray(entries) ? entries : []) {
    const a = entry && entry.analysis
    if (!a || !a.winLoss || !a.winLoss.all) continue
    const count = Number(a.winLoss.all.count) || 0
    if (count <= 0) continue
    games += count
    wins += Number(a.winLoss.all.wins) || 0
    const kda = Number(a.summary && a.summary.avgKda)
    if (Number.isFinite(kda)) {
      kdaWeighted += kda * count
      kdaWeight += count
    }
  }
  return { winRate: games ? wins / games : null, kda: kdaWeight ? kdaWeighted / kdaWeight : null }
}
