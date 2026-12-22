// 客户端页面（房间 / 匹配 / BP / 结算）的前端展示辅助函数（纯函数，便于单测）。

export const CLIENT_LOAD_OPTIONS = [50, 100, 200, 500, 1000]
export const CLIENT_DEFAULT_LOAD = 50

export const MODE_GROUPS = [
  { key: 'sr', name: '召唤师峡谷', en: "SUMMONER'S RIFT", badge: '5v5', desc: '五人一队，在核心竞技模式中战胜对手并摧毁敌方水晶枢纽。' },
  { key: 'aram', name: '极地大乱斗', en: 'ARAM', badge: '5v5', desc: '随机英雄，单线团战，节奏更快。' },
  { key: 'arena', name: '斗魂竞技场', en: 'ARENA', badge: '2v2v2v2', desc: '双人小队多轮对决，用强化符文搭配出最强组合。' },
  { key: 'tft', name: '云顶之弈', en: 'TEAMFIGHT TACTICS', badge: '8 人', desc: '招兵买马、组合羁绊，最后站着的人获胜。' },
]

export const ROLE_LABELS = {
  top: '上单',
  jungle: '打野',
  mid: '中单',
  bottom: '下路',
  utility: '辅助',
}

export const ROLE_KEYS = ['top', 'jungle', 'mid', 'bottom', 'utility']

const ROLE_ALIASES = {
  top: 'top',
  jungle: 'jungle',
  jg: 'jungle',
  mid: 'mid',
  middle: 'mid',
  bottom: 'bottom',
  bot: 'bottom',
  adc: 'bottom',
  utility: 'utility',
  support: 'utility',
  sup: 'utility',
}

export function normalizeRoleKey(value) {
  const raw = String(value || '').trim().toLowerCase()
  return ROLE_ALIASES[raw] || ''
}

export function roleLabelOf(key) {
  return ROLE_LABELS[normalizeRoleKey(key)] || ''
}

let iconAssets = null

export function setIconAssets(assets) {
  iconAssets = assets && typeof assets === 'object' ? assets : null
}

export function championIconUrl(id) {
  const n = Number(id) || 0
  if (!n) return ''
  const hit = iconAssets && iconAssets.champions && iconAssets.champions[n]
  if (hit && hit.icon) return String(hit.icon)
  return `lcu://lol-game-data/assets/v1/champion-icons/${n}.png`
}

export function championSplashUrl(id) {
  const n = Number(id) || 0
  if (!n) return ''
  const hit = iconAssets && iconAssets.champions && iconAssets.champions[n]
  if (hit && hit.splash) return String(hit.splash)
  return `lcu://lol-game-data/assets/v1/champion-splashes/${n}/${n * 1000}.jpg`
}

export function pctText(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  const pct = num > 0 && num <= 1 ? num * 100 : num
  return `${Math.round(pct)}%`
}

export function profileIconUrl(iconId) {
  const n = Number(iconId) || 0
  if (!n) return ''
  const hit = iconAssets && iconAssets.profileIcons && iconAssets.profileIcons[n]
  if (hit) return String(hit)
  return `lcu://lol-game-data/assets/v1/profile-icons/${n}.jpg`
}

export function formatClock(totalSeconds) {
  const total = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function remainingSeconds(deadlineAt, now = Date.now()) {
  if (!deadlineAt) return 0
  return Math.max(0, Math.ceil((Number(deadlineAt) - now) / 1000))
}

export function stageOf(state) {
  if (!state || !state.connected) return 'disconnected'
  const phase = String(state.phase || '')
  if (phase === 'ReadyCheck') return 'found'
  if (phase === 'ChampSelect') return 'bp'
  if (phase === 'Matchmaking') return 'searching'
  if (phase === 'WaitingForStats' || phase === 'PreEndOfGame' || phase === 'EndOfGame') return 'result'
  if (phase === 'InProgress' || phase === 'Reconnect' || phase === 'GameStart') return 'ingame'
  return 'lobby'
}

export function currentQueue(state) {
  if (!state) return null
  const queues = Array.isArray(state.queues) ? state.queues : []
  const lobby = state.lobby || {}
  if (lobby.exists && lobby.queueId) {
    return queues.find((q) => Number(q.queueId) === Number(lobby.queueId)) || {
      key: lobby.queueKey || String(lobby.queueId),
      queueId: lobby.queueId,
      name: lobby.queueName || `队列 ${lobby.queueId}`,
      mode: '',
      detail: '',
      estimate: '',
    }
  }
  if (state.champSelect && state.champSelect.queueId) {
    return queues.find((q) => Number(q.queueId) === Number(state.champSelect.queueId)) || {
      key: String(state.champSelect.queueId),
      queueId: state.champSelect.queueId,
      name: `队列 ${state.champSelect.queueId}`,
      mode: '',
      detail: '',
      estimate: '',
    }
  }
  return null
}

export function partyReadySummary(lobby) {
  const members = Array.isArray(lobby && lobby.members) ? lobby.members : []
  const ready = members.filter((m) => m.ready !== false).length
  return { ready, total: members.length, allReady: members.length > 0 && ready === members.length }
}

export function turnText(champSelect) {
  if (!champSelect || !champSelect.turn) return '等待选人开始'
  const turn = champSelect.turn
  if (!turn.active) return '等待其他玩家操作'
  if (turn.isLocal) return turn.type === 'ban' ? '轮到你禁用' : '轮到你选择'
  if (turn.side === 'ally') return turn.type === 'ban' ? '队友正在禁用' : '队友正在选择'
  return turn.type === 'ban' ? '敌方正在禁用' : '敌方正在选择'
}

export function timerRatio(timer) {
  if (!timer || !timer.totalMs || timer.isInfinite) return 0
  const ratio = Number(timer.leftMs) / Number(timer.totalMs)
  return Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0))
}

export function friendRows(friends, lobby) {
  const members = Array.isArray(lobby && lobby.members) ? lobby.members : []
  const inLobby = new Set(members.map((m) => (m.puuid ? `p:${m.puuid}` : `s:${m.summonerId}`)))
  return (Array.isArray(friends) ? friends : []).map((f) => ({
    ...f,
    inLobby: inLobby.has(f.puuid ? `p:${f.puuid}` : `s:${f.summonerId}`),
  }))
}

export function filterChampions(champions, { query = '', role = 'all', roleMap = null } = {}) {
  const list = Array.isArray(champions) ? champions : []
  const q = String(query || '').trim().toLowerCase()
  const roleKey = role === 'all' ? '' : normalizeRoleKey(role)
  return list.filter((champ) => {
    if (q) {
      const hay = `${champ.name || ''} ${champ.title || ''} ${champ.alias || ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    if (roleKey) {
      const mapped = roleMap && roleMap[champ.id] ? roleMap[champ.id] : []
      const roles = mapped.length ? mapped : (Array.isArray(champ.roles) ? champ.roles.map(normalizeRoleKey).filter(Boolean) : [])
      if (!roles.includes(roleKey)) return false
    }
    return true
  })
}

export function buildOpggRoleMap(data) {
  const map = {}
  const list = data && Array.isArray(data.list) ? data.list : []
  for (const entry of list) {
    const id = Number(entry && entry.championId) || 0
    if (!id) continue
    const rows = (Array.isArray(entry.positions) ? entry.positions : [])
      .slice()
      .sort((a, b) => (Number(b.roleRate) || 0) - (Number(a.roleRate) || 0) || (Number(b.play) || 0) - (Number(a.play) || 0))
    const roles = []
    for (const row of rows) {
      const key = normalizeRoleKey(row && row.role)
      if (key && !roles.includes(key)) roles.push(key)
      if (roles.length >= 3) break
    }
    if (roles.length) map[id] = roles
  }
  return map
}

export function buildChampionPool(collection, assets) {
  const byId = new Map()
  const collectionChampions = collection && Array.isArray(collection.champions) ? collection.champions : []
  for (const champ of collectionChampions) {
    const id = Number(champ && champ.id) || 0
    if (!id) continue
    byId.set(id, {
      id,
      name: String(champ.name || ''),
      alias: String(champ.alias || ''),
      roles: Array.isArray(champ.roles) ? champ.roles.map(normalizeRoleKey).filter(Boolean) : [],
      owned: champ.owned !== false,
    })
  }
  const assetChampions = assets && assets.champions && typeof assets.champions === 'object' ? assets.champions : null
  if (assetChampions) {
    for (const [idKey, entry] of Object.entries(assetChampions)) {
      const id = Number(idKey) || 0
      if (!id || !entry || !entry.name) continue
      const prev = byId.get(id)
      if (prev) {
        if (!prev.name) prev.name = String(entry.name)
        if (!prev.alias && entry.alias) prev.alias = String(entry.alias)
      } else {
        byId.set(id, { id, name: String(entry.name), alias: String(entry.alias || ''), roles: [], owned: true })
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

export function draftActionKey(action) {
  if (!action) return ''
  return `${action.id}:${action.type}:${action.championId || 0}`
}
