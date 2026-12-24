
const HIDDEN_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const hiddenCodeCache = new Map()
function hiddenNameCode(seed = '') {
  const key = String(seed || '')
  if (!key) return `玩家${Array.from({ length: 4 }, () => HIDDEN_CODE_CHARS[Math.floor(Math.random() * HIDDEN_CODE_CHARS.length)]).join('')}`
  if (!hiddenCodeCache.has(key)) hiddenCodeCache.set(key, `玩家${Array.from({ length: 4 }, () => HIDDEN_CODE_CHARS[Math.floor(Math.random() * HIDDEN_CODE_CHARS.length)]).join('')}`)
  return hiddenCodeCache.get(key)
}

export const MATCH_MODES = [
  ['normal', '匹配'],
  ['solo', '单双'],
  ['flex', '灵活'],
  ['aram', '大乱斗'],
]

export const MATCH_MODE_OPTIONS = [
  ['all', '全部'],
  ...MATCH_MODES,
]

// 面板与同步统一按可抓取的最大样本量 1000 场
export const MATCH_SAMPLE_COUNT = 1000

// 查看他人公开战绩：默认先读最近 50 场，再按需加载更多，最多 1000 场
export const PLAYER_DEFAULT_LOAD = 50
export const PLAYER_LOAD_OPTIONS = [10, 20, 50, 100, 200, 500, 1000]

// 按最近 7 天对局数给出的顺序重排四档模式；缺失/不全时用默认顺序兜底
export function orderMatchModes(modeOrder) {
  if (!Array.isArray(modeOrder) || !modeOrder.length) return MATCH_MODES
  const rank = new Map(modeOrder.map((value, index) => [value, index]))
  return [...MATCH_MODES].sort((a, b) => (rank.get(a[0]) ?? 99) - (rank.get(b[0]) ?? 99))
}

export function formatPercent(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—'
}

function slotColor(winRate, sufficient) {
  if (!sufficient) return '#1b2230'

  if (winRate < 0.5) return `hsl(0, 55%, ${22 + winRate * 18}%)`
  if (winRate > 0.5) return `hsl(145, 45%, ${22 + (winRate - 0.5) * 36}%)`
  return '#343b49'
}

export const HEATMAP_DAY_MODES = [
  ['all', '不区分周几'],
  ['workweek', '工作日 / 周末'],
]

function heatmapDayGroups(dayMode) {
  if (dayMode === 'workweek') {
    return [
      { label: '周一至周五', weekdays: [0, 1, 2, 3, 4] },
      { label: '周六周日', weekdays: [5, 6] },
    ]
  }
  return [{ label: '每天', weekdays: [0, 1, 2, 3, 4, 5, 6] }]
}

export function buildHeatmapData(grid, minimumSample = 5, dayMode = 'all') {
  const buckets = grid?.timeBuckets || []
  const bySlot = new Map()
  for (const cell of grid?.cells || []) bySlot.set(`${cell.weekday}:${cell.timeBucket}`, cell)
  const groups = heatmapDayGroups(dayMode)
  const data = []
  for (const group of groups) {
    for (const bucket of buckets) {
      let games = 0
      let wins = 0
      let losses = 0
      for (const weekday of group.weekdays) {
        const cell = bySlot.get(`${weekday}:${bucket.index}`)
        if (!cell) continue
        games += cell.games || 0
        wins += cell.wins || 0
        losses += cell.losses || 0
      }
      const winRate = games ? wins / games : 0
      const sufficient = games >= minimumSample
      data.push({
        x: bucket.label,
        y: group.label,
        games,
        wins,
        losses,
        winRate: games ? winRate : null,
        sampleSufficient: sufficient,
        backgroundColor: games ? slotColor(winRate, sufficient) : '#1b2230',
      })
    }
  }
  return {
    xLabels: buckets.map((bucket) => bucket.label),
    yLabels: groups.map((group) => group.label),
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
    return `样本不足：暂时没有达到至少 ${minimumSample} 场的时段，暂不推荐；可同步更多对局或更换模式。`
  }
  return `推荐时段：${recommendation.weekdayLabel} ${recommendation.timeLabel}，胜率 ${formatPercent(recommendation.winRate)}（${recommendation.games} 场，${recommendation.wins} 胜 ${recommendation.losses} 负）。`
}

export function getStatsMessage({ status, error, summary } = {}) {
  if (status === 'loading') return '正在加载战绩统计…'
  if (status === 'error') return `战绩加载失败：${error || '未知错误'}`
  if (status === 'success' && !summary?.games) {
    // 空库由「本地还没有战绩数据」引导块承接，不再叠一条“暂无战绩”
    if (summary?.storedCount === 0) return ''
    return '暂无战绩：当前模式没有可统计的有效对局，请切换模式或同步更多对局。'
  }
  return ''
}

export async function loadMatchStatsData(api, { mode = 'all', count = 300, force = false } = {}) {
  const response = await api.matchStatsLoad({ mode, count, force })
  if (!response?.ok) throw new Error(response?.error || '战绩加载失败')
  return response.data
}

// ---------- M2：本地数据源 + 素材 + 对局明细 ----------

export const QUEUE_LABELS = {
  420: '排位赛 单排/双排',
  440: '灵活排位',
  450: '极地大乱斗',
  900: '无限火力',
  1020: '克隆大作战',
  430: '普通匹配',
  480: '快速匹配',
  2400: '海克斯大乱斗',
  2410: '海克斯大乱斗',
  2450: '海克斯大乱斗',
  1700: '斗魂竞技场',
  830: '人机 · 入门',
  840: '人机 · 新手',
  850: '人机 · 普通',
}

export const POSITION_LABELS = {
  TOP: '上路',
  JUNGLE: '打野',
  MIDDLE: '中路',
  BOTTOM: '下路',
  UTILITY: '辅助',
}

export function queueLabel(queueId) {
  return QUEUE_LABELS[queueId] || (queueId != null ? `队列 ${queueId}` : '')
}

export function positionLabel(position) {
  return position && POSITION_LABELS[position] ? POSITION_LABELS[position] : ''
}

export function championIconUrl(id) {
  if (!id) return null
  return `lcu://lol-game-data/assets/v1/champion-icons/${id}.png`
}

export function profileIconUrl(id) {
  const value = Number(id) || 0
  if (!value) return null
  return `lcu://lol-game-data/assets/v1/profile-icons/${value}.jpg`
}

// 头像：素材接口提供了可用的头像地址（演示模式走 CDN）时优先使用，否则走本地 lcu:// 资产协议
export function profileIconUrls(id, assets) {
  const value = Number(id) || 0
  if (!value) return []
  if (assets && assets.profileIcons) {
    const mapped = assets.profileIcons[value]
    return mapped ? [mapped] : []
  }
  if (!assets) return []
  return [profileIconUrl(value)]
}

export function itemIconUrl(id) {
  if (!id) return null
  return `lcu://lol-game-data/assets/v1/item-icons/${id}.png`
}

// 装备图标候选：优先 LCU items.json 里自带的 iconPath，再回退固定路径
export function itemIconUrls(itemId, itemsMap) {
  if (!itemId) return []
  // 素材尚未加载时不提前拼本地资产地址，避免首屏无效请求；加载后再按候选链回退
  if (!itemsMap) return []
  const urls = []
  const mapped = itemsMap[itemId] && itemsMap[itemId].icon
  if (mapped) urls.push(mapped)
  urls.push(`lcu://lol-game-data/assets/v1/items/${itemId}.png`)
  urls.push(itemIconUrl(itemId))
  return [...new Set(urls.filter(Boolean))]
}

export function formatGameClock(durationSec) {
  const total = Math.max(0, Math.round(Number(durationSec) || 0))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function formatGameDay(creationMs) {
  if (!Number.isFinite(Number(creationMs))) return '—'
  const date = new Date(Number(creationMs))
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const day = 864e5
  const hhmm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const diff = startOfToday - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  if (diff === 0) return `今天 ${hhmm}`
  if (diff === day) return `昨天 ${hhmm}`
  const sameYear = date.getFullYear() === now.getFullYear()
  const md = `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return sameYear ? `${md} ${hhmm}` : `${date.getFullYear()}-${md} ${hhmm}`
}

export function formatRelativeTime(creationMs, now = Date.now()) {
  const ts = Number(creationMs)
  if (!Number.isFinite(ts)) return '—'
  const diff = Math.max(0, now - ts)
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff > 3 * day) {
    const d = new Date(ts)
    const p = (v) => String(v).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }
  if (diff < minute) return '几秒前'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  return `${Math.floor(diff / day)} 天前`
}

const compactZhFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, notation: 'compact', compactDisplay: 'short' })

export function formatExtremeNumber(value, threshold = 10000000) {
  const num = Number(value) || 0
  if (Math.abs(num) < threshold) return num.toLocaleString('en-US')
  return compactZhFormatter.format(num)
}

const MAP_LABELS = {
  11: '召唤师峡谷',
  12: '嚎哭深渊',
  30: '斗魂竞技场',
}

export function mapLabel(mapId, gameMode) {
  if (gameMode === 'KIWI' || gameMode === 'KIWI_JADE') return '屠夫之桥'
  return MAP_LABELS[mapId] || (mapId != null ? `地图 ${mapId}` : '')
}

export function formatKdaRow(row) {
  if (!row) return '—'
  const kda = Number(row.kda)
  const ratio = Number.isFinite(kda) && row.deaths > 0 ? kda.toFixed(1) : Number.isFinite(kda) ? String(kda) : null
  return ratio ? `${row.kills}/${row.deaths}/${row.assists} (${ratio})` : `${row.kills}/${row.deaths}/${row.assists}`
}

// 图标素材：assets（LCU 静态数据）优先，缺失时走本地协议路径；
// 两者都没有时组件层降级为中性占位（不使用文字占位）
export function resolveAssetIcon(entry) {
  return entry && entry.icon ? entry.icon : null
}

export function getChampionName(assets, championId) {
  const entry = assets && assets.champions && assets.champions[championId]
  return entry && entry.name ? entry.name : ''
}

// 英雄榜柱状图（按场次取前 N，双轴：胜率 + 场次，样式与模式胜率一致）
export function buildChampionChartData(champions = [], nameOf, minimumSample = 5, topN = 10) {
  const entries = champions.slice(0, topN).map((row) => ({
    championId: row.championId,
    label: (nameOf && nameOf(row.championId)) || `英雄 ${row.championId}`,
    winRate: Number(((row.winRate || 0) * 100).toFixed(1)),
    games: row.games,
    kda: row.kda,
    sampleSufficient: row.games >= minimumSample,
  }))
  return {
    labels: entries.map((entry) => entry.label),
    datasets: [
      {
        label: '胜率 (%)',
        data: entries.map((entry) => ({ ...entry, x: entry.label, y: entry.winRate })),
        backgroundColor: entries.map((entry) => entry.sampleSufficient ? 'rgba(201, 162, 39, 0.75)' : 'rgba(201, 162, 39, 0.25)'),
        yAxisID: 'y',
      },
      {
        label: '场次',
        data: entries.map((entry) => ({ ...entry, x: entry.label, y: entry.games })),
        backgroundColor: entries.map((entry) => entry.sampleSufficient ? 'rgba(88, 126, 182, 0.45)' : 'rgba(88, 126, 182, 0.15)'),
        yAxisID: 'y1',
      },
    ],
  }
}

export function getChampionTooltip(context) {
  const champ = context?.raw || {}
  const sample = champ.sampleSufficient ? '' : `（样本不足）`
  const value = context?.datasetIndex === 1 ? `${champ.y} 场` : `${Number(champ.y).toFixed(1)}%`
  const kda = Number.isFinite(champ.kda) ? ` · 场均 KDA ${champ.kda.toFixed(1)}` : ''
  return [`${champ.label || ''}${sample}`, `${context?.dataset?.label || ''}：${value}${kda}`]
}

let assetsPromise = null

export function loadGameAssets(api) {
  if (!assetsPromise) {
    assetsPromise = Promise.resolve()
      .then(() => api.matchAssets())
      .then((response) => {
        const data = response && response.ok ? response.data : null
        if (!data || !data.champions || !Object.keys(data.champions).length) {
          // 未连接客户端/接口失败时不缓存空结果，连接后可重试
          assetsPromise = null
          return null
        }
        return data
      })
      .catch(() => { assetsPromise = null; return null })
  }
  return assetsPromise
}

export async function loadLocalStats(api, { mode = 'all', count = 300 } = {}) {
  const response = await api.matchLocal({ mode, count })
  if (!response?.ok) throw new Error(response?.error || '本地战绩读取失败')
  return response.data
}

export async function loadGameList(api, { mode = 'all', count = 300 } = {}) {
  const response = await api.matchGames({ mode, count })
  if (!response?.ok) throw new Error(response?.error || '对局列表读取失败')
  return response.data
}

// 带一次性自愈重试的加载编排：首次失败（如冷启动瞬时竞态、档案原子写窗口）静默重试，
// 仍失败才把最后一次错误抛给调用方。isCancelled 供 effect 清理后短路，避免竞态写入。
export async function loadStatsWithRetry(loadOnce, { retries = 1, delayMs = 600, isCancelled = () => false } = {}) {
  let lastErr = null
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))
    if (isCancelled()) throw lastErr || new Error('cancelled')
    try {
      return await loadOnce()
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr
}

export async function loadGameDetail(api, gameId) {
  const response = await api.matchGameDetail({ gameId })
  if (!response?.ok) throw new Error(response?.error || '对局详情读取失败')
  return response.data
}

export async function loadPlayerStats(api, { puuid, mode = 'all', count = PLAYER_DEFAULT_LOAD, force = false, refresh = false } = {}) {
  const payload = { puuid, mode, count }
  if (force) payload.force = true
  if (refresh) payload.refresh = true
  const response = await api.matchPlayerStats(payload)
  if (!response?.ok) throw new Error(response?.error || '玩家公开战绩读取失败')
  return response.data
}

export async function loadPlayerGames(api, { puuid, mode = 'all', count = PLAYER_DEFAULT_LOAD, viewerPuuid = null } = {}) {
  const response = await api.matchPlayerGames({ puuid, mode, count, viewerPuuid })
  if (!response?.ok) throw new Error(response?.error || '玩家对局列表读取失败')
  return response.data
}

// 队伍合体：当前房间成员一起组队的战绩（只统计本人参加过的对局）
export async function loadTeamSynergy(api, { puuids = [], mode = 'all', count = 1000 } = {}) {
  if (!api || typeof api.matchTeamSynergy !== 'function') return null
  const response = await api.matchTeamSynergy({ puuids, mode, count })
  if (!response?.ok) throw new Error(response?.error || '队伍合体战绩读取失败')
  return response.data
}

export async function loadPlayerGameDetail(api, { puuid, gameId, count = PLAYER_DEFAULT_LOAD } = {}) {
  const response = await api.matchPlayerGameDetail({ puuid, gameId, count })
  if (!response?.ok) throw new Error(response?.error || '玩家对局详情读取失败')
  return response.data
}

// 自己最近结束的一局（服务器战绩，不限模式）。minCreationMs 之前开局的不算；返回 { found, offline, game, participants }
export async function loadSelfRecentGame(api, { puuid, minCreationMs = 0, count = 20 } = {}) {
  const response = await api.matchSelfRecentGame({ puuid, minCreationMs, count })
  if (!response?.ok) throw new Error(response?.error || '服务器战绩读取失败')
  return response.data
}

export async function loadPlayerSearch(api, { query, limit } = {}) {
  if (!api || typeof api.matchPlayerSearch !== 'function') throw new Error('当前版本不支持按 ID 搜索')
  const response = await api.matchPlayerSearch({ query, limit })
  if (!response?.ok) throw new Error(response?.error || '玩家搜索失败')
  return response.data
}

export async function loadPlayerProfile(api, { puuid } = {}) {
  if (!api || typeof api.matchPlayerProfile !== 'function') return null
  const response = await api.matchPlayerProfile({ puuid })
  if (!response?.ok) throw new Error(response?.error || '玩家资料读取失败')
  return response.data
}

export async function loadPlayerHistory(api, { puuid } = {}) {
  if (!api || typeof api.matchPlayerHistory !== 'function') return null
  const response = await api.matchPlayerHistory({ puuid })
  if (!response?.ok) throw new Error(response?.error || '历史同场读取失败')
  return response.data
}

export async function loadPlayerSummoners(api, { puuids = [] } = {}) {
  if (!api || typeof api.matchPlayerSummoners !== 'function' || !puuids.length) return null
  const response = await api.matchPlayerSummoners({ puuids })
  if (!response?.ok) return null
  return response.data
}

export async function loadTeammates(api, { mode = 'solo' } = {}) {
  if (!api || typeof api.matchTeammates !== 'function') return null
  const response = await api.matchTeammates({ mode })
  if (!response?.ok) throw new Error(response?.error || '常驻队友读取失败')
  return response.data
}

export async function syncTeammates(api, { mode = 'solo', force = false } = {}) {
  if (!api || typeof api.matchTeammatesSync !== 'function') return null
  const response = await api.matchTeammatesSync({ mode, force: !!force })
  if (!response?.ok) {
    const error = new Error(response?.error || '队友单排数据同步失败')
    error.code = response?.code || ''
    throw error
  }
  return response.data
}

export async function loadLiveGame(api, options = {}) {
  if (!api || typeof api.matchLive !== 'function') return null
  const response = await api.matchLive(options || {})
  if (!response?.ok) throw new Error(response?.error || '当前对局读取失败')
  return response.data
}

export function describeAutoSync(progress) {
  if (!progress) return ''
  if (progress.stage === 'auto-sync-start') return '检测到对局结束，正在自动刷新战绩…'
  if (progress.stage === 'auto-sync-done') {
    const result = progress.result || {}
    const added = Number(result.added) || 0
    const updated = Number(result.updated) || 0
    return `对局已结束，战绩已自动刷新：新增 ${added} 场${updated ? ` · 更新 ${updated} 场` : ''}`
  }
  if (progress.stage === 'auto-sync-error') return `自动刷新失败：${progress.error || '未知错误'}`
  if (progress.stage === 'auto-sync-skip') {
    return progress.skipReason === 'cooldown' ? '刚刚已刷新过，已跳过重复同步' : '已有同步在进行，完成后会自动显示最新战绩'
  }
  return ''
}

export async function syncMatchStore(api, { count = 1000 } = {}) {
  const response = await api.matchSync({ count })
  if (!response?.ok) {
    const error = new Error(response?.error || '同步失败')
    error.code = response?.code || ''
    throw error
  }
  return response.data
}

const SYNC_MODE_LABELS = { normal: '匹配', solo: '单排/双排', flex: '灵活组排', aram: '大乱斗' }

export function describeSyncResult(result) {
  if (!result) return ''
  const perMode = result.modes
    ? Object.values(result.modes).map((item) => `${SYNC_MODE_LABELS[item.mode] || item.mode} ${item.stored} 场`).join(' · ')
    : ''
  const failed = result.errors && result.errors.length
    ? ` · 部分模式失败：${result.errors.map((item) => `${SYNC_MODE_LABELS[item.mode] || item.mode} ${item.message || item.code || ''}`).join('；')}`
    : ''
  const historyNote = result.scanExhausted
    ? ' · 源端全局历史（约 1000 场）已按模式归档'
    : (result.partial ? ' · 历史窗口继续补足中' : '')
  const delta = `新增 ${result.added || 0} 场${result.updated ? ` · 更新 ${result.updated} 场` : ''}`
  return `同步完成：${delta} · 四模式窗口 ${perMode || `${result.stored} 场`}${historyNote}${failed}`
}

export function describeSyncStage(progress, showName = true) {
  if (!progress) return '准备同步…'
  const modeLabel = SYNC_MODE_LABELS[progress.mode] || progress.mode || ''
  if (progress.stage === 'connect') return '正在连接客户端…'
  if (progress.stage === 'mode-start') return `正在同步${modeLabel}窗口…`
  if (progress.stage === 'scan') {
    if (progress.phase === 'head') {
      return progress.requests
        ? `正在增量同步最新对局（已扫描 ${progress.scanned ?? 0} 条记录，确认已追上缓存）…`
        : '正在增量同步最新对局…'
    }
    const counts = progress.modeCounts
      ? Object.entries(progress.modeCounts)
          .map(([key, value]) => `${SYNC_MODE_LABELS[key] || key} ${value}`)
          .join(' · ')
      : ''
    return `正在补足各模式独立窗口${counts ? `（${counts}）` : ''}…`
  }
  if (progress.stage === 'teammates') {
    const p = progress.teammate || {}
    const teammateName = p.name ? (showName ? p.name : hiddenNameCode(p.puuid || p.name)) : ''
    if (p.stage === 'teammate-start') return `正在刷新常驻队友单排数据：${teammateName || '队友'}…`
    if (p.stage === 'teammate-done') return `${teammateName || '常驻队友'} 单排数据已更新`
    if (p.stage === 'teammates-start') {
      return p.total ? `准备刷新 ${p.total} 名常驻队友的单排数据（缓存跳过 ${p.skipped ?? 0} 名）…` : '正在核对常驻队友单排缓存…'
    }
    if (p.stage === 'teammates-done') return `常驻队友数据已同步（刷新 ${p.fetched ?? 0} 名，失败 ${p.failed ?? 0} 名）`
    return '正在刷新常驻队友单排数据…'
  }
  if (progress.stage === 'mode-done') return `${modeLabel}完成：窗口 ${progress.stored} 场（新增 ${progress.added}，更新 ${progress.updated}）`
  if (progress.stage === 'mode-error') return `${modeLabel}同步失败：${progress.error || '未知错误'}`
  if (progress.stage === 'fetch') return `${modeLabel ? `${modeLabel}：` : ''}已拉取有效对局 ${progress.fetched ?? 0} 场`
  if (progress.stage === 'done') return '同步完成'
  return '同步中…'
}

export function describeExcluded(excluded = {}) {
  const parts = []
  if (excluded.pve) parts.push(`人机 ${excluded.pve}`)
  if (excluded.nonMatched) parts.push(`自定义/其他 ${excluded.nonMatched}`)
  if (excluded.remake) parts.push(`重开 ${excluded.remake}`)
  if (excluded.abort) parts.push(`中断 ${excluded.abort}`)
  if (excluded.queue) parts.push(`队列筛选 ${excluded.queue}`)
  if (excluded.mode) parts.push(`模式筛选 ${excluded.mode}`)
  if (excluded.missingSelf) parts.push(`无本人记录 ${excluded.missingSelf}`)
  return parts.length ? `已排除：${parts.join(' · ')}` : ''
}
