// 客户端页面（房间 / 匹配 / BP / 结算）的前端展示辅助函数（纯函数，便于单测）。

export const CLIENT_LOAD_OPTIONS = [50, 100, 200, 500, 1000]
export const CLIENT_DEFAULT_LOAD = 50

export const QUEUE_CATEGORIES = [
  { key: 'pvp', name: '玩家对战', en: 'PVP', desc: '与真人玩家对战：匹配、排位、大乱斗与轮换模式' },
  { key: 'ai', name: '人机对战', en: 'CO-OP VS AI', desc: '和其他玩家一起对抗电脑，练习英雄与配合' },
  { key: 'training', name: '训练', en: 'TRAINING', desc: '新手教程与训练模式' },
  { key: 'custom', name: '自定义', en: 'CUSTOM', desc: '创建自定义对局或加入其他人的自定义房间' },
]

export const MODE_GROUPS = [
  { key: 'sr', category: 'pvp', name: '召唤师峡谷', en: "SUMMONER'S RIFT", badge: '5v5', desc: '五人一队，在核心竞技模式中战胜对手并摧毁敌方水晶枢纽。' },
  { key: 'classic', category: 'pvp', name: '经典召唤师峡谷', en: 'CLASSIC RIFT', badge: '5v5', desc: '来自《英雄联盟》初期的经典召唤师峡谷玩法，体验最初的设计。' },
  { key: 'aram', category: 'pvp', name: '极地大乱斗', en: 'ARAM', badge: '5v5', desc: '随机英雄，单线团战，节奏更快。' },
  { key: 'arena', category: 'pvp', name: '斗魂竞技场', en: 'ARENA', badge: '3x6', desc: '多支小队轮番激战，用强化符文搭配出最强组合。' },
  { key: 'tft', category: 'pvp', name: '云顶之弈', en: 'TEAMFIGHT TACTICS', badge: '8 人', desc: '招兵买马、组合羁绊，最后站着的人获胜。' },
  { key: 'other', category: 'pvp', name: '更多模式', en: 'ROTATION', badge: '轮换', desc: '客户端当前开放的限时与轮换模式。' },
  { key: 'ai-sr', category: 'ai', name: '召唤师峡谷', en: 'CO-OP VS AI', badge: '5v5', desc: '与其他玩家一起对抗人工智能组成的队伍，练习英雄与配合。' },
  { key: 'ai-classic', category: 'ai', name: '经典模式', en: 'CLASSIC VS AI', badge: '5v5', desc: '在经典召唤师峡谷玩法中组队与机器人进行 5v5 对战。' },
  { key: 'ai-aram', category: 'ai', name: '极地大乱斗', en: 'ARAM VS AI', badge: '5v5', desc: '极地大乱斗人机对战。' },
  { key: 'ai-other', category: 'ai', name: '更多模式', en: 'MORE', badge: '轮换', desc: '客户端当前开放的其他类人机模式。' },
  { key: 'training', category: 'training', name: '训练', en: 'TRAINING', badge: '', desc: '新手教程与训练模式，用来熟悉操作和练习英雄。' },
]

export const CUSTOM_PRESETS = [
  { key: 'sr-blind', queueId: 3100, name: '召唤师峡谷 5v5 自选', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '经典召唤师峡谷，10 人自选模式' },
  { key: 'sr-draft', queueId: 3110, name: '召唤师峡谷 5v5 征召', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 2, maxParty: 10, desc: '带禁用与轮选顺序的 5v5 对战' },
  { key: 'sr-1v1', queueId: 3100, name: '召唤师峡谷 1v1 自选', gameMode: 'CLASSIC', mapId: 11, teamSize: 1, mutatorsId: 1, maxParty: 2, desc: '单挑练习，2 人房' },
  { key: 'aram', queueId: 3200, name: '嚎哭深渊 5v5 大乱斗', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '极地大乱斗，随机英雄单线团战' },
  { key: 'aram-draft', queueId: 3210, name: '嚎哭深渊 5v5 征召', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 2, maxParty: 10, desc: '极地大乱斗征召模式' },
  { key: 'hex-aram', queueId: 3270, name: '海克斯大乱斗 5v5', gameMode: 'KIWI', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '海克斯大乱斗自定义' },
  { key: 'practice', queueId: 3140, name: '训练模式', gameMode: 'PRACTICETOOL', mapId: 11, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '训练模式房间，可以拉好友一起练习英雄、技能与连招' },
]

// 大乱斗备选席：按阿卡丽（League Akari）的规则判断某个英雄现在能不能换
// 先看客户端给的可选列表；BAN_PICK 阶段只能换系统发给自己的牌，FINALIZATION 阶段可以换整个备选池
export function benchAvailability(champSelect, championId) {
  const cs = champSelect || {}
  const id = Number(championId) || 0
  const pickable = (Array.isArray(cs.pickableChampionIds) ? cs.pickableChampionIds : []).map((n) => Number(n) || 0).filter(Boolean)
  if (pickable.length && !pickable.includes(id)) return 'locked'
  const timerPhase = (cs.timer && cs.timer.phase) || ''
  const allowSubset = cs.allowSubsetChampionPicks === true
  const subset = (Array.isArray(cs.subsetChampionList) ? cs.subsetChampionList : []).map((n) => Number(n) || 0).filter(Boolean)
  const canUse = timerPhase === 'FINALIZATION' || (allowSubset && timerPhase === 'BAN_PICK')
  if (!canUse) return 'waiting'
  if (timerPhase === 'BAN_PICK' && allowSubset && subset.length && !subset.includes(id)) return 'waiting'
  return 'available'
}

// 大乱斗 BP 的两步：先系统发牌选一个（立即锁定），再在混合备选池里直接换英雄
export function aramBenchView(champSelect) {
  const cs = champSelect || {}
  const allowSubset = cs.allowSubsetChampionPicks === true
  const subset = (Array.isArray(cs.subsetChampionList) ? cs.subsetChampionList : []).map((n) => Number(n) || 0).filter(Boolean)
  const bench = (Array.isArray(cs.benchChampions) ? cs.benchChampions : [])
    .map((item) => Number(item && item.championId) || 0)
    .filter(Boolean)
  const actions = Array.isArray(cs.actions) ? cs.actions : []
  const localAction = cs.localAction || actions.find((a) => a && a.isLocal && a.isInProgress && (a.type === 'ban' || a.type === 'pick')) || null
  const pendingPick = allowSubset && localAction && localAction.type === 'pick' && !localAction.completed ? localAction : null
  const currentId = Number(cs.currentChampion || (cs.localMember && cs.localMember.championId)) || 0
  if (pendingPick) {
    if (subset.length) {
      return { mode: 'pick', ids: subset, actionId: pendingPick.id, currentId, hint: '系统给你发了这些英雄，点一个直接锁定' }
    }
    return { mode: 'pick-any', ids: [], actionId: pendingPick.id, currentId, hint: '没读到系统发牌列表，从英雄池里点一个直接锁定' }
  }
  if (cs.benchEnabled === true) {
    return {
      mode: 'swap',
      ids: bench.filter((id) => id !== currentId),
      actionId: 0,
      currentId,
      hint: bench.length ? '点备选池里的英雄直接切换（和队友放上来的英雄混在一起）' : '备选池暂无英雄',
    }
  }
  return { mode: 'none', ids: [], actionId: 0, currentId, hint: '等待系统分配英雄…' }
}

export const STATS_MODE_LABELS = {
  all: '全部模式',
  normal: '匹配',
  solo: '单排/双排',
  flex: '灵活排位',
  aram: '大乱斗',
}

// 房间角色卡按大厅当前模式取对应本地/SGP 归档（本地只归档 单双/灵活/匹配/大乱斗 四个模式）
export function statsModeForQueue(queue) {
  const id = Number(queue && queue.queueId) || 0
  const group = String(queue && queue.group || '')
  if (id === 420) return 'solo'
  if (id === 440) return 'flex'
  if (id === 430 || id === 480) return 'normal'
  if (id === 450 || id === 2400 || group === 'aram') return 'aram'
  return 'all'
}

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
  if (hit && hit.latestSkin && hit.latestSkin.splash) return String(hit.latestSkin.splash)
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

// 客户端没有真实房间时，界面仍然停留在房间页，只保留自己的虚拟座位。
export function buildVirtualLobby(summoner) {
  const self = summoner || {}
  const displayName = self.displayName || [self.gameName, self.tagLine ? `#${self.tagLine}` : ''].join('') || '召唤师'
  return {
    exists: true,
    virtual: true,
    lobbyId: 'virtual-lobby',
    partyId: 'virtual-party',
    queueId: 0,
    queueKey: '',
    queueName: '',
    isCustom: false,
    maxLobbySize: 5,
    isLeader: true,
    canStartActivity: false,
    localReady: true,
    invitations: [],
    members: [{
      summonerId: self.summonerId || 0,
      puuid: self.puuid || '',
      name: displayName,
      gameName: self.gameName || '',
      tagLine: self.tagLine || '',
      level: self.level || 0,
      iconId: self.iconId || self.profileIconId || 0,
      isSelf: true,
      isLeader: true,
      ready: true,
      allowedStartActivity: true,
      teamId: 0,
      position: '',
    }],
  }
}

export function needsModeSwitchConfirm({ lobby, members }) {
  return !!(lobby && lobby.exists && !lobby.virtual && Array.isArray(members) && members.length > 1)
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
    }
  }
  if (state.champSelect && state.champSelect.queueId) {
    return queues.find((q) => Number(q.queueId) === Number(state.champSelect.queueId)) || {
      key: String(state.champSelect.queueId),
      queueId: state.champSelect.queueId,
      name: `队列 ${state.champSelect.queueId}`,
      mode: '',
      detail: '',
    }
  }
  return null
}

// 队列允许的组队人数：优先用客户端返回的 allowablePremadeSizes，没有时按 1 到最大人数
export function premadeSizesOf(queue) {
  const list = queue && Array.isArray(queue.premadeSizes) ? queue.premadeSizes.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0) : []
  if (list.length) return list.slice().sort((a, b) => a - b)
  const max = Math.max(1, Number(queue && queue.maxParty) || 1)
  return Array.from({ length: max }, (_, i) => i + 1)
}

// 可组队人数的展示文案：连续区间写成 1–5，不连续的逐个列出
export function premadeText(sizes) {
  const list = (Array.isArray(sizes) ? sizes : []).slice().sort((a, b) => a - b)
  if (!list.length) return ''
  if (list.length === 1) return list[0] === 1 ? '单人' : `${list[0]} 人`
  const contiguous = list.every((n, i) => i === 0 || n === list[i - 1] + 1)
  return contiguous ? `1–${list[list.length - 1]} 人` : `${list.join(' / ')} 人`
}

// 当前队伍人数不能排这个队列时返回原因（用于按钮禁用与提示），可以排时返回空串
export function premadeBlockReason(queue, size) {
  const n = Number(size) || 0
  if (!queue || n <= 0) return ''
  const sizes = premadeSizesOf(queue)
  if (sizes.includes(n)) return ''
  if (sizes.length === 1) return `该模式只能 ${sizes[0]} 人`
  if (Number(queue.queueId) === 440) return '灵活排位不能 4 人排队'
  return `当前队伍 ${n} 人，该模式支持 ${premadeText(sizes)}`
}

export function partyReadySummary(lobby) {
  const members = Array.isArray(lobby && lobby.members) ? lobby.members : []
  const ready = members.filter((m) => m.ready !== false).length
  return { ready, total: members.length, allReady: members.length > 0 && ready === members.length }
}

export function turnText(champSelect) {
  if (!champSelect || !champSelect.turn) return '等待选人开始'
  if (champSelect.isPlanningPhase || (champSelect.timer && champSelect.timer.phase === 'PLANNING')) return '准备阶段 · 可预选英雄'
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

// 英雄池兜底过滤：经典/Jade 变体（60000–62000、Jade_ 别名）与正常英雄同名，直接剔除
function isClassicPoolChampion(id, alias) {
  const n = Number(id) || 0
  if (n >= 60000 && n < 62000) return true
  if (/^Jade_/i.test(String(alias || ''))) return true
  return false
}

export function buildChampionPool(collection, assets) {
  const byId = new Map()
  const nameToId = new Map()
  const collectionChampions = collection && Array.isArray(collection.champions) ? collection.champions : []
  for (const champ of collectionChampions) {
    const id = Number(champ && champ.id) || 0
    if (!id) continue
    const name = String(champ.name || '')
    const alias = String(champ.alias || '')
    if (isClassicPoolChampion(id, alias)) continue
    if (byId.has(id)) continue
    if (name && nameToId.has(name)) {
      // 同名去重：优先保留已拥有（collection）的条目，否则保留先出现的
      const prevId = nameToId.get(name)
      const prev = byId.get(prevId)
      const owned = champ.owned !== false
      if (!prev || prev.owned || !owned) continue
      byId.delete(prevId)
    }
    byId.set(id, {
      id,
      name,
      alias,
      roles: Array.isArray(champ.roles) ? champ.roles.map(normalizeRoleKey).filter(Boolean) : [],
      owned: champ.owned !== false,
    })
    if (name) nameToId.set(name, id)
  }
  const assetChampions = assets && assets.champions && typeof assets.champions === 'object' ? assets.champions : null
  if (assetChampions) {
    for (const [idKey, entry] of Object.entries(assetChampions)) {
      const id = Number(idKey) || 0
      if (!id || !entry || !entry.name) continue
      const alias = String(entry.alias || '')
      if (isClassicPoolChampion(id, alias)) continue
      const prev = byId.get(id)
      if (prev) {
        if (!prev.name) {
          prev.name = String(entry.name)
          if (prev.name) nameToId.set(prev.name, prev.id)
        }
        if (!prev.alias && entry.alias) prev.alias = alias
        continue
      }
      const name = String(entry.name)
      // 同名只保留一个：collection 数据与正常 id 已先入池，这里跳过重复
      if (nameToId.has(name)) continue
      byId.set(id, { id, name, alias, roles: [], owned: true })
      nameToId.set(name, id)
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

export function draftActionKey(action) {
  if (!action) return ''
  return `${action.id}:${action.type}:${action.championId || 0}`
}

// 房间成员名字：优先用按 puuid 查到的召唤师名（客户端 lobby 成员有时只带英文 Riot ID 或空名）
export function roomMemberDisplayName(member, index, resolvedNames, summoner) {
  const info = member && member.puuid && resolvedNames ? resolvedNames[member.puuid] : null
  const resolved = info
    ? (info.displayName || (info.gameName ? `${info.gameName}${info.tagLine ? `#${info.tagLine}` : ''}` : '') || info.name || '')
    : ''
  if (resolved) return resolved
  if (member && member.name) return member.name
  if (member && member.isSelf && summoner) return `${summoner.gameName || ''}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` || '你'
  return `玩家 ${index + 1}`
}
