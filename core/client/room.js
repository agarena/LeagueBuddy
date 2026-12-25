'use strict'

// 客户端页面（房间 / 匹配 / BP / 结算）的纯数据整理与 LCU 请求规划。
// 只做数据规整，不发请求；electron/client-service.js 负责连接 LCU 并调用这里。

const { parseChampSelectState } = require('../in-game/champ-select')

// 与英雄联盟客户端一致的四类入口：玩家对战 / 人机对战 / 训练 / 自定义
const QUEUE_CATEGORIES = Object.freeze([
  { key: 'pvp', name: '玩家对战', en: 'PVP', desc: '与真人玩家对战：匹配、排位、大乱斗与轮换模式' },
  { key: 'ai', name: '人机对战', en: 'CO-OP VS AI', desc: '和其他玩家一起对抗电脑，练习英雄与配合' },
  { key: 'training', name: '训练', en: 'TRAINING', desc: '新手教程与训练模式' },
  { key: 'custom', name: '自定义', en: 'CUSTOM', desc: '创建自定义对局或加入其他人的自定义房间' },
])

const MODE_GROUPS = Object.freeze([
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
])

// 常用模式的展示资料；真实开放情况与完整列表以客户端 /lol-game-queues/v1/queues 返回为准
const QUEUE_META = {
  430: { key: 'blind', name: '自选模式', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '双方同时选择英雄，互相看不见对方阵容', category: 'pvp', group: 'sr', maxParty: 5 },
  480: { key: 'swift', name: '快速模式', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '节奏更快，约 20 分钟一局，开局前预设英雄与分路', category: 'pvp', group: 'sr', maxParty: 5 },
  490: { key: 'quick', name: '快速匹配', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '开局前预设英雄与分路，跳过选人阶段', category: 'pvp', group: 'sr', maxParty: 5 },
  400: { key: 'normal', name: '匹配模式（征召）', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '带禁用与轮选的人机/匹配征召模式', category: 'pvp', group: 'sr', maxParty: 5 },
  420: { key: 'solo', name: '排位赛 单排/双排', mode: '召唤师峡谷 · 5v5 · 竞技', detail: '单人或双人排队，最多 2 人', category: 'pvp', group: 'sr', maxParty: 2 },
  440: { key: 'flex', name: '排位赛 灵活排位', mode: '召唤师峡谷 · 5v5 · 排位', detail: '与 1–5 名好友组队（不能 4 人），按段位匹配', category: 'pvp', group: 'sr', maxParty: 5, premadeSizes: [1, 2, 3, 5] },
  4310: { key: 'classic', name: '经典模式 5v5', mode: '经典召唤师峡谷 · 5v5 · 匹配', detail: '来自《英雄联盟》初期的经典召唤师峡谷玩法，5v5 对战', category: 'pvp', group: 'classic', maxParty: 5 },
  450: { key: 'aram', name: '极地大乱斗', mode: '嚎哭深渊 · 5v5 · 娱乐', detail: '随机英雄，单线团战', category: 'pvp', group: 'aram', maxParty: 5 },
  2400: { key: 'hx-aram', name: '海克斯大乱斗', mode: '嚎哭深渊 · 5v5 · 娱乐', detail: '极地大乱斗 + 海克斯强化符文', category: 'pvp', group: 'aram', maxParty: 5 },
  1750: { key: 'arena', name: '斗魂竞技场 3x6', mode: '斗魂竞技场 · 3x6 · 轮换', detail: '多支小队轮番对决，用强化符文搭配出最强组合', category: 'pvp', group: 'arena', maxParty: 2 },
  1700: { key: 'arena-classic', name: '斗魂竞技场', mode: '斗魂竞技场 · 2v2v2v2 · 轮换', detail: '双人小队多轮对决，强化符文搭配', category: 'pvp', group: 'arena', maxParty: 2 },
  1090: { key: 'tft-normal', name: '云顶之弈（匹配）', mode: '云顶之弈 · 8 人 · 匹配', detail: '8 人各自为战，不计算排位胜点', category: 'pvp', group: 'tft', maxParty: 8 },
  1100: { key: 'tft-ranked', name: '云顶之弈（排位）', mode: '云顶之弈 · 8 人 · 排位', detail: '8 人各自为战，计算排位胜点', category: 'pvp', group: 'tft', maxParty: 8 },
  4320: { key: 'ai-classic', name: '经典模式 人机对战', mode: '经典召唤师峡谷 · 5v5 · 人机', detail: '组队与机器人进行经典模式 5v5 对战', category: 'ai', group: 'ai-classic', maxParty: 5 },
}
const QUEUE_ORDER = [430, 480, 490, 400, 420, 440, 4310, 450, 2400, 1750, 1700, 1090, 1100, 4320]
const FALLBACK_QUEUE_IDS = [430, 480, 420, 440, 4310, 450, 2400, 1750, 1090, 1100, 4320]

// 自定义对局预设（与阿卡丽（League Akari）一致：customGameLobby + isCustom 通过 /lol-lobby/v2/lobby 创建）
const CUSTOM_PRESETS = Object.freeze([
  { key: 'sr-blind', queueId: 3100, name: '召唤师峡谷 5v5 自选', safeName: '峡谷自选', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '经典召唤师峡谷，10 人自选模式' },
  { key: 'sr-draft', queueId: 3110, name: '召唤师峡谷 5v5 征召', safeName: '峡谷征召', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 2, maxParty: 10, desc: '带禁用与轮选顺序的 5v5 对战' },
  { key: 'sr-random', queueId: 3120, name: '召唤师峡谷 全随机', safeName: '峡谷随机', gameMode: 'CLASSIC', mapId: 11, teamSize: 5, mutatorsId: 4, maxParty: 10, desc: '召唤师峡谷全随机自定义' },
  { key: 'sr-1v1', queueId: 3100, name: '召唤师峡谷 1v1 自选', safeName: '峡谷单挑', gameMode: 'CLASSIC', mapId: 11, teamSize: 1, mutatorsId: 1, maxParty: 2, desc: '单挑练习，2 人房' },
  { key: 'aram', queueId: 3200, name: '嚎哭深渊 5v5 大乱斗', safeName: '嚎哭深渊', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '极地大乱斗，随机英雄单线团战' },
  { key: 'aram-draft', queueId: 3210, name: '嚎哭深渊 5v5 征召', safeName: '嚎哭征召', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 2, maxParty: 10, desc: '极地大乱斗征召模式' },
  { key: 'aram-random', queueId: 3220, name: '嚎哭深渊 全随机', safeName: '嚎哭全随机', gameMode: 'ARAM', mapId: 12, teamSize: 5, mutatorsId: 4, maxParty: 10, desc: '极地大乱斗全随机自定义' },
  { key: 'hex-aram', queueId: 3270, name: '海克斯大乱斗 5v5', safeName: '海克斯大乱斗', gameMode: 'KIWI', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '海克斯大乱斗自定义' },
  { key: 'hex-aram-jade', queueId: 3280, name: '海克斯大乱斗 经典模式版', safeName: '海克斯经典', gameMode: 'KIWI_JADE', mapId: 12, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '海克斯大乱斗经典模式自定义' },
  { key: 'practice', queueId: 3140, name: '训练模式', safeName: '训练模式', gameMode: 'PRACTICETOOL', mapId: 11, teamSize: 5, mutatorsId: 1, maxParty: 10, desc: '单人训练房，自由练习英雄、技能与连招' },
])

// 客户端可能因房间名过滤返回 437 INVALID_LOBBY_NAME：改用预设的安全名 + 随机短码重试
function safeLobbyName(preset) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 4; i += 1) code += chars[Math.floor(Math.random() * chars.length)]
  return `${(preset && preset.safeName) || '自定义对局'}${code}`
}

// 目前验证通过、允许建房的模式分组；其余特殊模式先只展示并标注「暂未支持」，测通后再放开
const BUILDABLE_GROUPS = new Set(['sr', 'aram', 'ai-sr', 'ai-aram'])

function isBuildableGroup(group) {
  return BUILDABLE_GROUPS.has(String(group || ''))
}

// 队列允许的组队人数：客户端没给出时按 1 到最大人数
function premadeRange(max) {
  const n = Math.max(1, Number(max) || 1)
  return Array.from({ length: n }, (_, i) => i + 1)
}

function catalogEntry(queueId, extra = {}) {
  const meta = QUEUE_META[queueId]
  return {
    key: meta.key,
    queueId,
    name: meta.name,
    mode: meta.mode,
    detail: meta.detail,
    category: meta.category || 'pvp',
    group: meta.group,
    maxParty: meta.maxParty,
    premadeSizes: meta.premadeSizes || premadeRange(meta.maxParty),
    ranked: /排位/.test(meta.name),
    available: true,
    buildable: isBuildableGroup(meta.group),
    unsupportedReason: isBuildableGroup(meta.group) ? '' : '暂未支持',
    curated: true,
    ...extra,
  }
}

// 训练模式走自定义对局通道，不依赖客户端队列列表：无论列表来自哪里都提供
function practiceQueue() {
  return {
    key: 'practice',
    queueId: 0,
    name: '训练模式',
    mode: '召唤师峡谷 · 5v5 · 训练房',
    detail: '训练模式房间，可以拉好友一起练习英雄、技能与连招',
    category: 'training',
    group: 'training',
    maxParty: 10,
    premadeSizes: premadeRange(10),
    ranked: false,
    available: true,
    buildable: true,
    unsupportedReason: '',
    curated: true,
    action: 'custom',
    preset: 'practice',
  }
}

// 内置目录：读不到客户端队列列表时使用
function fallbackQueues() {
  return [...FALLBACK_QUEUE_IDS.map((id) => catalogEntry(id)), practiceQueue()]
}

function availabilityOk(value) {
  const text = String(value == null ? 'Available' : value).trim()
  if (!text) return true
  return /^(available|upcoming)$/i.test(text)
}

function rawQueueId(raw) {
  return Number(raw && (raw.id != null ? raw.id : raw.queueId)) || 0
}

function rawQueueName(raw) {
  const candidates = [raw && raw.name, raw && raw.shortName, raw && raw.description, raw && raw.detailedDescription]
  for (const candidate of candidates) {
    const text = String(candidate || '').replace(/\s+/g, ' ').trim()
    if (text && !/^(game_queues_|lol_|queue\s*\d+$)/i.test(text)) return text
  }
  return ''
}

function isTrainingRawQueue(raw) {
  const id = rawQueueId(raw)
  if (id === 2000 || id === 2010 || id === 2020) return true
  const text = `${raw && raw.gameMode || ''} ${raw && raw.type || ''} ${raw && raw.name || ''} ${raw && raw.shortName || ''}`
  return /TUTORIAL|PRACTICETOOL|新手教程|训练模式/i.test(text)
}

function categoryForRawQueue(raw) {
  if (isTrainingRawQueue(raw)) return 'training'
  const gsc = String(raw && raw.gameSelectCategory || '').trim()
  if (/^kVersusAI$/i.test(gsc)) return 'ai'
  if (/^kTraining$/i.test(gsc)) return 'training'
  if (/^kCustom$/i.test(gsc) || /^CreateCustom$/i.test(gsc)) return 'custom'
  if (/^kPvP$/i.test(gsc)) return 'pvp'
  const category = String(raw && raw.category || '').trim()
  if (/^VersusAi$/i.test(category)) return 'ai'
  if (/^Custom$/i.test(category)) return 'custom'
  const type = String(raw && raw.type || '').toUpperCase()
  if (/BOT|TUTORIAL|PRACTICETOOL/i.test(type)) return type.includes('TUTORIAL') || type.includes('PRACTICETOOL') ? 'training' : 'ai'
  return 'pvp'
}

function groupForRawQueue(raw, category) {
  if (category === 'training') return 'training'
  const modeGroup = String(raw && raw.gameSelectModeGroup || '').trim()
  const mapId = Number(raw && raw.mapId) || 0
  const gameMode = String(raw && raw.gameMode || '').toUpperCase()
  if (/kTeamfightTactics/i.test(modeGroup) || gameMode === 'TFT' || mapId === 22) return 'tft'
  if (/kARAM/i.test(modeGroup) || gameMode === 'ARAM' || gameMode === 'KIWI' || mapId === 12) return category === 'ai' ? 'ai-aram' : 'aram'
  if (/kJade/i.test(modeGroup)) return category === 'ai' ? 'ai-classic' : 'classic'
  if (/kSummonersRift/i.test(modeGroup) || (gameMode === 'CLASSIC' && mapId === 11)) return category === 'ai' ? 'ai-sr' : 'sr'
  if (/kAlternativeLeagueGameModes/i.test(modeGroup) || /CHERRY/i.test(gameMode) || mapId === 30) return category === 'ai' ? 'ai-other' : 'arena'
  return category === 'ai' ? 'ai-other' : (category === 'pvp' ? 'other' : 'training')
}

// 客户端列表为空或全部被过滤时退回内置目录；需要区分来源时用 queueCatalogFromClient
function buildQueueCatalog(rawList) {
  const built = buildCatalogItems(Array.isArray(rawList) ? rawList : [])
  return built.fromClient > 0 ? built.items : fallbackQueues()
}

// 只用客户端列表构建，不带回退；fromClient 是来自客户端的条目数（训练模式是补上的，不计入）
function buildCatalogItems(rawItems) {
  const byId = new Map()
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue
    const id = rawQueueId(raw)
    if (!id || byId.has(id)) continue
    if (raw.isCustom === true) continue
    byId.set(id, raw)
  }
  const result = []
  const seen = new Set()
  for (const [id, raw] of byId) {
    if (raw.isVisible === false || raw.isEnabled === false) continue
    if (/CLASH|TOURNAMENT/i.test(`${raw.type || ''} ${raw.gameMode || ''}`)) continue
    const category = categoryForRawQueue(raw)
    if (category === 'custom') continue
    const group = groupForRawQueue(raw, category)
    if (!MODE_GROUPS.some((g) => g.key === group)) continue
    const meta = QUEUE_META[id] || null
    const sizes = Array.isArray(raw.allowablePremadeSizes) ? raw.allowablePremadeSizes.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0) : []
    const maxParty = meta ? meta.maxParty : (sizes.length ? Math.max(...sizes) : (Number(raw.maximumParticipantListSize) || (category === 'ai' ? 5 : group === 'tft' ? 8 : 5)))
    const premadeSizes = (meta && meta.premadeSizes) || (sizes.length ? sizes.slice().sort((a, b) => a - b) : premadeRange(maxParty))
    const rawName = rawQueueName(raw)
    const name = meta ? meta.name : (rawName || `队列 ${id}`)
    const description = String(raw.detailedDescription || raw.description || '').replace(/\s+/g, ' ').trim()
    const detail = meta ? meta.detail : (description && description !== name ? description : '客户端当前开放的匹配模式')
    const groupMeta = MODE_GROUPS.find((g) => g.key === group)
    const mode = meta ? meta.mode : `${groupMeta ? groupMeta.name : ''}${raw.isRanked ? ' · 排位' : ''}${category === 'ai' ? ' · 人机' : ''}`.trim()
    const available = availabilityOk(raw.queueAvailability || raw.availability)
    result.push({
      key: meta ? meta.key : `q-${id}`,
      queueId: id,
      name,
      mode,
      detail: available ? detail : `${detail}（当前客户端暂未开放）`,
      category,
      group,
      maxParty,
      premadeSizes,
      ranked: raw.isRanked === true || /排位/.test(name),
      available,
      buildable: isBuildableGroup(group),
      unsupportedReason: isBuildableGroup(group) ? '' : '暂未支持',
      curated: !!meta,
      priority: Number(raw.gameSelectPriority) || 0,
    })
    seen.add(id)
  }
  const fromClient = result.length
  const hasTraining = result.some((q) => q.category === 'training')
  if (!hasTraining) result.push(practiceQueue())
  const categoryRank = { pvp: 0, ai: 1, training: 2 }
  const groupRank = new Map(MODE_GROUPS.map((g, index) => [g.key, index]))
  const queueRank = new Map(QUEUE_ORDER.map((id, index) => [id, index]))
  result.sort((a, b) =>
    (categoryRank[a.category] ?? 9) - (categoryRank[b.category] ?? 9) ||
    (groupRank.get(a.group) ?? 99) - (groupRank.get(b.group) ?? 99) ||
    ((queueRank.has(a.queueId) ? queueRank.get(a.queueId) : 999)) - ((queueRank.has(b.queueId) ? queueRank.get(b.queueId) : 999)) ||
    (b.priority || 0) - (a.priority || 0) ||
    a.queueId - b.queueId
  )
  return { items: result, fromClient }
}

// 供主进程读取客户端列表时使用：把来源一并返回。
// 列表为空或里面没有可用模式时 source 为 fallback，页面据此明示「当前显示的是内置模式」。
function queueCatalogFromClient(rawList) {
  const rawItems = Array.isArray(rawList) ? rawList : []
  const built = buildCatalogItems(rawItems)
  const customQueues = customQueuesFromClient(rawItems)
  if (built.fromClient > 0) return { catalog: built.items, customQueues, source: 'client', rawCount: rawItems.length, reason: '' }
  return {
    catalog: fallbackQueues(),
    customQueues,
    source: 'fallback',
    rawCount: rawItems.length,
    reason: rawItems.length ? '客户端列表里没有可用的模式' : '客户端返回的模式列表为空',
  }
}

// 客户端里 isCustom: true 的队列（如训练模式 3140、海克斯大乱斗自定义 3270）：
// 创建自定义房间 / 训练房时 POST /lol-lobby/v2/lobby 必须带上对应队列的 queueId，否则客户端返回 INVALID_LOBBY（queue id '-1' is NOT enabled）
function customQueuesFromClient(rawList) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    if (!raw || typeof raw !== 'object') continue
    if (raw.isCustom !== true) continue
    const queueId = rawQueueId(raw)
    if (!queueId || seen.has(queueId)) continue
    if (raw.isEnabled === false || raw.isVisible === false) continue
    if (!availabilityOk(raw.queueAvailability || raw.availability)) continue
    seen.add(queueId)
    out.push({
      queueId,
      gameMode: String(raw.gameMode || '').toUpperCase(),
      mapId: Number(raw.mapId) || 0,
      name: rawQueueName(raw) || `自定义队列 ${queueId}`,
      type: String(raw.type || ''),
    })
  }
  return out
}

function normalizeCustomGames(rawList) {
  const out = []
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    if (!raw || typeof raw !== 'object') continue
    const partyId = String(raw.partyId || raw.id || '').trim()
    if (!partyId) continue
    const filled = Number(raw.filledPlayerSlots != null ? raw.filledPlayerSlots : raw.filled) || 0
    const max = Number(raw.maxPlayerSlots != null ? raw.maxPlayerSlots : raw.max) || 0
    const mapId = Number(raw.mapId) || 0
    const gameType = String(raw.gameType || '').trim()
    out.push({
      partyId,
      id: raw.id != null ? raw.id : null,
      lobbyName: String(raw.lobbyName || '自定义对局').trim() || '自定义对局',
      ownerName: String(raw.ownerDisplayName || raw.ownerName || '').trim(),
      mapId,
      gameType,
      modeLabel: customGameTypeLabel(gameType, mapId),
      filled,
      max,
      full: max > 0 && filled >= max,
      hasPassword: raw.hasPassword === true,
      spectatorPolicy: String(raw.spectatorPolicy || ''),
    })
  }
  return out
}

function customGameTypeLabel(gameType, mapId) {
  const type = String(gameType || '').toUpperCase()
  const map = Number(mapId) || 0
  if (/ARAM|KIWI/.test(type) || map === 12) return '极地大乱斗'
  if (/CHERRY/.test(type) || map === 30) return '斗魂竞技场'
  if (/TFT/.test(type) || map === 22) return '云顶之弈'
  if (/PRACTICE/.test(type)) return '训练模式'
  if (/CLASSIC/.test(type) || map === 11) return '召唤师峡谷'
  return type || (map ? `地图 ${map}` : '自定义')
}

let activeCatalog = null
let activeCustomQueues = []

function setQueueCatalog(list) {
  activeCatalog = Array.isArray(list) && list.length ? list.map((item) => ({ ...item })) : null
  return activeCatalog || fallbackQueues()
}

function setCustomQueues(list) {
  activeCustomQueues = Array.isArray(list) ? list.map((item) => ({ ...item })).filter((item) => item && Number(item.queueId) > 0) : []
  return activeCustomQueues
}

function getCustomQueues() {
  return activeCustomQueues
}

function resetQueueCatalog() {
  activeCatalog = null
  activeCustomQueues = []
}

// 按预设的 gameMode + mapId 精确匹配客户端里启用的自定义队列（不跨模式回退，避免把经典自定义建成训练模式）
function customQueueForPreset(preset) {
  if (!preset) return null
  const queueId = Number(preset.queueId) || 0
  if (queueId > 0) {
    const exact = activeCustomQueues.find((q) => Number(q.queueId) === queueId)
    if (exact) return exact
  }
  const mode = String(preset.gameMode || '').toUpperCase()
  const mapId = Number(preset.mapId) || 0
  return activeCustomQueues.find((q) => q.gameMode === mode && q.mapId === mapId) || null
}

function customPresetForQueueId(queueId) {
  const id = Number(queueId) || 0
  if (!id) return null
  return CUSTOM_PRESETS.find((p) => p.key !== 'sr-1v1' && Number(p.queueId) === id) || null
}

function autoCreatePlanForLastGame(lastGame) {
  if (!lastGame || typeof lastGame !== 'object') return { error: '没有读取到上一局对局记录' }
  const queueId = Number(lastGame.queueId) || 0
  const gameMode = String(lastGame.gameMode || '').toUpperCase()
  const gameType = String(lastGame.gameType || '').toUpperCase()
  const mapId = Number(lastGame.mapId) || 0
  const isCustom = gameType === 'CUSTOM_GAME' || gameType === 'PRACTICETOOL' || gameMode === 'PRACTICETOOL' || queueId >= 3000
  if (isCustom) {
    const preset = customPresetForQueueId(queueId)
    if (preset) return { kind: 'custom', preset: preset.key, queueId, label: preset.name }
    if (gameMode === 'PRACTICETOOL') {
      const practice = CUSTOM_PRESETS.find((p) => p.key === 'practice')
      return { kind: 'custom', preset: practice.key, queueId: practice.queueId, label: practice.name }
    }
    if (gameMode === 'CLASSIC' && mapId === 11) {
      const draft = CUSTOM_PRESETS.find((p) => p.key === 'sr-draft')
      return { kind: 'custom', preset: draft.key, queueId: draft.queueId, label: draft.name }
    }
    if (gameMode === 'ARAM' && mapId === 12) {
      const aram = CUSTOM_PRESETS.find((p) => p.key === 'aram')
      return { kind: 'custom', preset: aram.key, queueId: aram.queueId, label: aram.name }
    }
    if (gameMode === 'KIWI' && mapId === 12) {
      const hex = CUSTOM_PRESETS.find((p) => p.key === 'hex-aram')
      return { kind: 'custom', preset: hex.key, queueId: hex.queueId, label: hex.name }
    }
    if (gameMode === 'KIWI_JADE' && mapId === 12) {
      const hex = CUSTOM_PRESETS.find((p) => p.key === 'hex-aram-jade')
      return { kind: 'custom', preset: hex.key, queueId: hex.queueId, label: hex.name }
    }
    return { error: `上一局自定义模式暂不支持自动建房（${gameMode || '未知'} / 地图 ${mapId || '未知'}）` }
  }
  if (queueId > 0) return { kind: 'queue', queueId, label: queueNameOf(queueId) || `队列 ${queueId}` }
  return { error: '上一局没有可用的模式信息' }
}

const BOT_DIFFICULTY_PREFERENCE = ['RSINTERMEDIATE', 'MEDIUM', 'RSBEGINNER', 'RSINTRO']
const BOT_POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']

function pickBotDifficulty(bot, fallback) {
  const options = Array.isArray(bot && bot.botDifficulties) ? bot.botDifficulties.map((d) => String(d || '').toUpperCase()) : []
  const wanted = String(fallback || 'RSINTERMEDIATE').toUpperCase()
  for (const candidate of [wanted, ...BOT_DIFFICULTY_PREFERENCE]) {
    if (options.includes(candidate)) return candidate
  }
  return wanted
}

function botFillPlan({ lobby, availableBots, difficulty = 'RSINTERMEDIATE' } = {}) {
  const raw = lobby && typeof lobby === 'object' ? lobby : null
  if (!raw || raw.errorCode) return { error: '当前没有房间' }
  const config = raw.gameConfig && typeof raw.gameConfig === 'object' ? raw.gameConfig : {}
  const isCustom = config.isCustom === true || raw.isCustom === true
  if (!isCustom) return { error: '只有自定义房间或训练模式可以一键加满' }
  const teamSize = Math.max(1, Number(config.maxTeamSize) || 5)
  const teamCount = Math.max(1, Number(config.numberOfTeamsInLobby) || 2)
  const teamIds = ['100', '200'].slice(0, teamCount)
  const occupied = { '100': 0, '200': 0 }
  const hasTeamArrays = Array.isArray(config.customTeam100) || Array.isArray(config.customTeam200)
  if (hasTeamArrays) {
    occupied['100'] = (Array.isArray(config.customTeam100) ? config.customTeam100 : []).filter(Boolean).length
    occupied['200'] = (Array.isArray(config.customTeam200) ? config.customTeam200 : []).filter(Boolean).length
  } else {
    for (const member of Array.isArray(raw.members) ? raw.members : []) {
      if (!member) continue
      const teamId = String(member.teamId) === '200' ? '200' : '100'
      if (occupied[teamId] < teamSize) occupied[teamId] += 1
    }
  }
  const slots = []
  for (const teamId of teamIds) {
    for (let i = occupied[teamId]; i < teamSize; i += 1) slots.push(teamId)
  }
  if (!slots.length) return { full: true, slots: [], bots: [], teamSize, teamCount, occupied }
  const teamPositions = {}
  for (const teamId of teamIds) {
    const rows = teamId === '100' ? config.customTeam100 : config.customTeam200
    const used = new Set()
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!row || row.isBot) continue
      const pos = String(row.firstPositionPreference || '').toUpperCase()
      if (BOT_POSITIONS.includes(pos)) used.add(pos)
    }
    const available = BOT_POSITIONS.filter((pos) => !used.has(pos))
    teamPositions[teamId] = available.length ? available : BOT_POSITIONS
  }
  const seen = new Set()
  const bots = []
  for (const item of Array.isArray(availableBots) ? availableBots : []) {
    if (!item || typeof item !== 'object' || item.active === false) continue
    const id = Number(item.id) || 0
    if (!id || seen.has(id)) continue
    seen.add(id)
    bots.push({ id, name: String(item.name || ''), difficulty: pickBotDifficulty(item, difficulty) })
  }
  const picks = []
  const cursor = { '100': 0, '200': 0 }
  for (let i = 0; i < slots.length && i < bots.length; i += 1) {
    const teamId = slots[i]
    const positions = teamPositions[teamId] || BOT_POSITIONS
    const position = positions[cursor[teamId] % positions.length] || 'TOP'
    cursor[teamId] += 1
    picks.push({ teamId, championId: bots[i].id, botDifficulty: bots[i].difficulty, position, name: bots[i].name })
  }
  return { full: false, slots, bots: picks, remaining: slots.length - picks.length, teamSize, teamCount, occupied }
}

function getQueueCatalog() {
  return activeCatalog || fallbackQueues()
}

const QUEUES = fallbackQueues()

function queueByKey(key) {
  const target = String(key || '')
  return getQueueCatalog().find((item) => item.key === target) || null
}

function queueById(id) {
  const target = Number(id) || 0
  if (!target) return null
  return getQueueCatalog().find((item) => Number(item.queueId) === target) || null
}

function queueNameOf(id) {
  const hit = queueById(id)
  if (hit) return hit.name
  const custom = activeCustomQueues.find((q) => Number(q.queueId) === Number(id))
  if (custom) return custom.name
  return id ? `队列 ${id}` : ''
}

function describeLcuError(code, fallback) {
  const text = String(code || '').trim()
  if (/^INVALID_LOBBY$/i.test(text)) return '客户端当前不支持这个模式或房间设置，请先选一个显示为可用的模式'
  if (/^NOT_LOBBY_LEADER$/i.test(text)) return '只有房主可以开始匹配或切换模式'
  if (/^RPC_ERROR$/i.test(text)) return fallback || '客户端暂时无法完成这个操作，请稍后再试'
  if (/LOBBY_PASSWORD|PASSWORD_INCORRECT|INVALID_PASSWORD/i.test(text)) return '房间密码不正确，请确认后再加入'
  if (/PARTY_NOT_FOUND|LOBBY_NOT_FOUND|CUSTOM_GAME_NOT_FOUND/i.test(text)) return '这个自定义房间已经关闭或不存在了，刷新列表后再试'
  if (/play-again is currently unavailable/i.test(text)) return '当前模式不支持直接再来一局，请回到房间重新开始'
  return fallback || text || '操作失败'
}

// 退出选人：当前客户端在自定义/征召选人阶段可用的是 session/quit（实测 204 并回到房间）。
// quitV2 / dodge 作为旧版本或其他模式的兜底；不要用 DELETE /lol-lobby/v2/lobby，选人阶段会返回 405。
const CHAMP_SELECT_SESSION_QUIT_PATH = '/lol-lobby-team-builder/champ-select/v1/session/quit'
const CHAMP_SELECT_QUIT_ARGS = '["", "teambuilder-draft", "quitV2", ""]'
const CHAMP_SELECT_QUIT_PATH = `/lol-login/v1/session/invoke?destination=lcdsServiceProxy&method=call&args=${encodeURIComponent(CHAMP_SELECT_QUIT_ARGS).replace(/%20/g, '+')}`
const CHAMP_SELECT_QUIT_BODY = { data: ['', 'teambuilder-draft', 'quitV2', ''] }
const CHAMP_SELECT_DODGE_PATH = '/lol-gameflow/v1/session/dodge'
const CHAMP_SELECT_DODGE_BODY = { dodgeIds: [1145141919810], phase: 'ChampSelect' }

const ROLE_ORDER = { top: 0, jungle: 1, mid: 2, bottom: 3, utility: 4 }

const STAGE_BY_PHASE = Object.freeze({
  Lobby: 'lobby',
  Matchmaking: 'searching',
  ReadyCheck: 'found',
  ChampSelect: 'bp',
  GameStart: 'ingame',
  InProgress: 'ingame',
  Reconnect: 'ingame',
  WaitingForStats: 'result',
  PreEndOfGame: 'result',
  EndOfGame: 'result',
})

function stageForPhase(phase) {
  return STAGE_BY_PHASE[String(phase || '')] || 'lobby'
}

function memberName(raw) {
  if (!raw || typeof raw !== 'object') return ''
  if (raw.gameName && raw.tagLine) return `${raw.gameName}#${raw.tagLine}`
  if (raw.gameName) return String(raw.gameName)
  if (raw.displayName) return String(raw.displayName)
  if (raw.summonerName) return String(raw.summonerName)
  return ''
}

function normalizeLobbyMember(raw, self = {}, teamIdOverride = 0) {
  if (!raw || typeof raw !== 'object') return null
  const summonerId = Number(raw.summonerId != null ? raw.summonerId : raw.id) || null
  const puuid = raw.puuid ? String(raw.puuid) : ''
  const selfSummonerId = Number(self.selfSummonerId) || 0
  const selfPuuid = self.selfPuuid ? String(self.selfPuuid) : ''
  const isBot = raw.isBot === true
  const isSelf = !isBot && (raw.isLocalPlayer === true ||
    (selfSummonerId > 0 && summonerId === selfSummonerId) ||
    (!!selfPuuid && puuid === selfPuuid))
  const position = String(raw.firstPositionPreference || '').toLowerCase()
  return {
    summonerId,
    puuid,
    name: memberName(raw) || (isBot ? '人机' : ''),
    gameName: raw.gameName ? String(raw.gameName) : '',
    tagLine: raw.tagLine ? String(raw.tagLine) : '',
    level: Number(raw.summonerLevel) || null,
    iconId: Number(raw.summonerIconId) || 0,
    isSelf,
    isBot,
    botId: raw.botId ? String(raw.botId) : '',
    championId: Number(raw.botChampionId) || 0,
    botDifficulty: String(raw.botDifficulty || ''),
    isLeader: !isBot && (raw.isLeader === true || raw.isOwner === true),
    ready: isBot ? true : raw.ready !== false,
    allowedStartActivity: raw.allowedStartActivity !== false,
    teamId: Number(raw.teamId) || Number(teamIdOverride) || 0,
    position,
  }
}

function normalizeLobby(raw, self = {}) {
  if (!raw || typeof raw !== 'object' || raw.errorCode) return { exists: false }
  const config = raw.gameConfig && typeof raw.gameConfig === 'object' ? raw.gameConfig : {}
  const queueId = Number(config.queueId || raw.queueId) || 0
  const queue = queueById(queueId)
  const localRaw = raw.localMember && typeof raw.localMember === 'object' ? raw.localMember : null
  const memberRows = Array.isArray(raw.members) && raw.members.length ? raw.members : (localRaw ? [localRaw] : [])
  const members = []
  const seen = new Set()
  for (const row of memberRows) {
    const member = normalizeLobbyMember(row, self)
    if (!member) continue
    const key = member.isBot ? `bot:${member.botId || `${member.championId}:${members.length}`}` : (member.puuid || `sid:${member.summonerId || ''}`)
    if (seen.has(key)) continue
    seen.add(key)
    members.push(member)
  }
  if (localRaw) {
    const local = normalizeLobbyMember(localRaw, self)
    if (local) {
      const key = local.isBot ? `bot:${local.botId || 'local'}` : (local.puuid || `sid:${local.summonerId || ''}`)
      if (!seen.has(key)) members.unshift({ ...local, isSelf: true })
    }
  }
  const teamRows = [
    ...(Array.isArray(config.customTeam100) ? config.customTeam100.map((row) => ({ row, teamId: 100 })) : []),
    ...(Array.isArray(config.customTeam200) ? config.customTeam200.map((row) => ({ row, teamId: 200 })) : []),
  ]
  for (const { row, teamId } of teamRows) {
    if (!row || row.isBot !== true) continue
    const bot = normalizeLobbyMember(row, self, teamId)
    if (!bot) continue
    const key = `bot:${bot.botId || `${teamId}:${bot.championId}:${members.length}`}`
    if (seen.has(key)) continue
    seen.add(key)
    members.push(bot)
  }
  members.sort((a, b) => Number(b.isLeader) - Number(a.isLeader) || Number(b.isSelf) - Number(a.isSelf))
  const localMember = members.find((m) => m.isSelf) || null
  const isLeader = raw.isLeader === true || config.isLeader === true || !!(localMember && localMember.isLeader)
  const invitations = (Array.isArray(raw.invitations) ? raw.invitations : [])
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      invitationId: String(row.invitationId || ''),
      toSummonerId: Number(row.toSummonerId) || null,
      toSummonerName: String(row.toSummonerName || ''),
      state: String(row.state || ''),
    }))
  const isCustomLobby = config.isCustom === true || raw.isCustom === true
  const teamSize = Number(config.maxTeamSize) || 0
  const teamCount = Number(config.numberOfTeamsInLobby) || 2
  const customMax = teamSize ? teamSize * teamCount : 0
  return {
    exists: true,
    lobbyId: String(raw.lobbyId || raw.partyId || ''),
    partyId: String(raw.partyId || ''),
    queueId,
    queueKey: queue ? queue.key : '',
    queueName: queue ? queue.name : queueNameOf(queueId),
    isCustom: isCustomLobby,
    lobbyName: String(config.customLobbyName || raw.lobbyName || '').trim(),
    gameMode: String(config.gameMode || ''),
    maxLobbySize: isCustomLobby
      ? (customMax || Number(config.maxLobbySize) || Number(config.maxHumanPlayers) || 10)
      : (Number(config.maxLobbySize) || Number(config.maxHumanPlayers) || customMax || (queue ? queue.maxParty : 5)),
    isLeader,
    canStartActivity: raw.canStartActivity === true && (isLeader || (localMember ? localMember.allowedStartActivity : false)),
    localReady: localMember ? localMember.ready !== false : false,
    members,
    invitations,
  }
}

function normalizeFriends(list) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') continue
    const summonerId = Number(raw.summonerId != null ? raw.summonerId : raw.id) || null
    const puuid = raw.puuid ? String(raw.puuid) : ''
    if (!summonerId && !puuid) continue
    const key = puuid || `sid:${summonerId}`
    if (seen.has(key)) continue
    seen.add(key)
    let gameName = String(raw.gameName || '').trim()
    let tagLine = String(raw.tagLine || '').trim()
    const displayName = String(raw.displayName || raw.name || '').trim()
    if (!gameName && displayName) {
      const hash = displayName.lastIndexOf('#')
      if (hash > 0) {
        gameName = displayName.slice(0, hash).trim()
        tagLine = tagLine || displayName.slice(hash + 1).trim()
      } else {
        gameName = displayName
      }
    }
    const availability = String(raw.availability || 'offline').toLowerCase()
    const lol = raw.lol && typeof raw.lol === 'object' ? raw.lol : {}
    const online = availability !== 'offline' && availability !== 'mobile' ? true : availability === 'mobile'
    const gameStatus = String(lol.gameStatus || '')
    const spectating = availability === 'spectating' || gameStatus === 'spectating'
    const inGame = !spectating && (availability === 'dnd' || gameStatus === 'inGame' || gameStatus === 'championSelect' || gameStatus === 'inQueue')
    // 与客户端好友列表一致的展示状态：在线 / 离开 / 游戏中 / 观战中 / 离线
    const presence = availability === 'offline'
      ? 'offline'
      : availability === 'away'
        ? 'away'
        : spectating
          ? 'spectate'
          : availability === 'dnd' || inGame
            ? 'game'
            : 'online'
    out.push({
      summonerId,
      puuid,
      gameName,
      tagLine,
      name: gameName ? (tagLine ? `${gameName}#${tagLine}` : gameName) : (displayName || `好友 ${summonerId || ''}`),
      availability,
      online,
      inGame,
      presence,
      status: gameStatus,
      iconId: Number(raw.icon) || 0,
      groupName: String(raw.groupName || raw.displayGroupName || ''),
    })
  }
  out.sort((a, b) => Number(b.online) - Number(a.online))
  return out
}

function readyTimerMs(rawTimer) {
  const value = Number(rawTimer)
  if (!Number.isFinite(value) || value <= 0) return 0
  // 客户端不同版本分别返回秒（约 10 以内）或毫秒
  return value > 60 ? value : value * 1000
}

function normalizeReadyCheck(raw, phase, now = Date.now()) {
  const active = phase === 'ReadyCheck'
  if (!active) {
    return { active: false, state: '', playerResponse: 'None', accepted: false, declined: false, deadlineAt: 0, declinerIds: [] }
  }
  const data = raw && typeof raw === 'object' ? raw : {}
  const response = String(data.playerResponse || 'None')
  const timerMs = readyTimerMs(data.timer)
  return {
    active: true,
    state: String(data.state || 'InProgress'),
    playerResponse: response,
    accepted: response === 'Accepted',
    declined: response === 'Declined',
    deadlineAt: now + (timerMs > 0 ? timerMs : 10000),
    declinerIds: Array.isArray(data.declinerIds) ? data.declinerIds.map((n) => Number(n) || 0).filter(Boolean) : [],
  }
}

function normalizeSearch(searchRaw, phase) {
  const state = typeof searchRaw === 'string'
    ? searchRaw
    : (searchRaw && typeof searchRaw === 'object' ? String(searchRaw.searchState || searchRaw.state || '') : '')
  return {
    searching: phase === 'Matchmaking',
    state,
  }
}

function sortTeamByRole(team) {
  return (Array.isArray(team) ? team : []).slice().sort((a, b) => {
    const ra = ROLE_ORDER[a.roleKey] != null ? ROLE_ORDER[a.roleKey] : 9
    const rb = ROLE_ORDER[b.roleKey] != null ? ROLE_ORDER[b.roleKey] : 9
    return ra - rb || (Number(a.cellId) || 0) - (Number(b.cellId) || 0)
  })
}

function cleanChampionIds(list) {
  const out = []
  for (const raw of Array.isArray(list) ? list : []) {
    const id = Number(raw) || 0
    if (id > 0) out.push(id)
  }
  return out
}

// 大乱斗家族（极地 450 / 海克斯 2400 等）：随机发牌 + 备选席换英雄；也兼容客户端用 subset/bench 标记的抽卡型选人
function isAramSession(base) {
  const queueId = Number(base && base.queueId) || 0
  const mode = String((base && base.gameMode) || '').toUpperCase()
  if ([450, 2400, 2410, 2450].includes(queueId)) return true
  if (mode === 'ARAM' || mode === 'KIWI' || mode === 'KIWI_JADE') return true
  return !!(base && (base.allowSubsetChampionPicks || base.benchEnabled))
}

function buildChampSelectView({ session, gameflow, selfPuuid = '', phase = 'ChampSelect', pickableChampionIds = null, currentChampion = 0, subsetChampionList = null, ongoingChampionSwap = null } = {}) {
  const base = parseChampSelectState({ session, gameflow, phase: phase || 'ChampSelect', selfPuuid })
  if (!base || !base.active) return null
  const localCellId = Number(session.localPlayerCellId)
  const teamCellIds = new Set((base.myTeam || []).map((m) => Number(m.cellId)))
  const actions = []
  const actionGroups = []
  const groups = Array.isArray(session.actions) ? session.actions : []
  for (const group of groups) {
    const list = Array.isArray(group) ? group : [group]
    const parsedGroup = []
    for (const action of list) {
      if (!action || typeof action !== 'object') continue
      const actorCellId = Number(action.actorCellId)
      if (!Number.isFinite(actorCellId)) continue
      const rawType = String(action.type || action.kind || 'pick').toLowerCase()
      const type = rawType === 'ban' ? 'ban' : (rawType === 'pick' ? 'pick' : rawType)
      const playable = type === 'ban' || type === 'pick'
      const item = {
        id: Number(action.id),
        actorCellId,
        type,
        playable,
        championId: Number(action.championId) || 0,
        completed: action.completed === true,
        isInProgress: action.isInProgress === true,
        isAlly: teamCellIds.has(actorCellId),
        isLocal: Number.isFinite(localCellId) && actorCellId === localCellId,
      }
      actions.push(item)
      parsedGroup.push(item)
    }
    if (parsedGroup.length) actionGroups.push(parsedGroup)
  }
  const timerRaw = session.timer && typeof session.timer === 'object' ? session.timer : {}
  const timerPhase = String(timerRaw.phase || '')
  // 准备阶段（PLANNING）只能预选，客户端此时仍可能把第一个 ban 标成 isInProgress，不能当成可提交动作
  const isPlanningPhase = timerPhase === 'PLANNING' || session.isPlanningPhase === true
  const firstUnfinishedGroup = actionGroups.find((group) => group.some((a) => !a.completed)) || null
  const currentAction = isPlanningPhase
    ? null
    : (actions.find((a) => a.playable && a.isInProgress && !a.completed) || null)
  // 与阿卡丽一致：取第一个未完成动作组里属于本地玩家的动作，避免把仪式动作/别人的动作当成本地动作
  const localGroupActions = firstUnfinishedGroup
    ? firstUnfinishedGroup.filter((a) => a.isLocal && a.playable)
    : []
  const localAction = isPlanningPhase
    ? null
    : (localGroupActions.find((a) => a.isInProgress && !a.completed) ||
      localGroupActions.find((a) => !a.completed) ||
      null)
  const pickIntentAction = actions.find((a) => a.isLocal && a.type === 'pick' && !a.completed) || null
  const bansRaw = session.bans && typeof session.bans === 'object' ? session.bans : {}
  const timer = base.timer ? {
    ...base.timer,
    phase: timerPhase,
  } : null
  const myTeam = sortTeamByRole(base.myTeam).map((m) => ({
    ...m,
    isActing: !!currentAction && Number(currentAction.actorCellId) === Number(m.cellId),
  }))
  const theirTeam = (base.theirTeam || []).map((m) => ({
    ...m,
    isActing: !!currentAction && Number(currentAction.actorCellId) === Number(m.cellId),
  }))
  const localMember = myTeam.find((m) => m.isSelf) || null
  const chatRoom = String(session.chatRoomName || session.chatRoomId || '')
  const benchChampions = (Array.isArray(session.benchChampions) ? session.benchChampions : [])
    .map((item) => ({ championId: Number(item && item.championId) || 0, isPriority: !!(item && item.isPriority) }))
    .filter((item) => item.championId > 0)
  const trades = (Array.isArray(session.trades) ? session.trades : [])
    .map((item) => ({ id: Number(item && item.id) || 0, cellId: Number(item && item.cellId) || 0, state: String((item && item.state) || '') }))
    .filter((item) => item.id > 0)
  const currentChampionRaw = currentChampion && typeof currentChampion === 'object' ? (currentChampion.championId != null ? currentChampion.championId : currentChampion.id) : currentChampion
  const currentChampionId = Number(currentChampionRaw) || Number(localMember && localMember.championId) || 0
  const swapRaw = ongoingChampionSwap && typeof ongoingChampionSwap === 'object' ? ongoingChampionSwap : null
  const swap = swapRaw ? {
    id: Number(swapRaw.id) || 0,
    initiatedByLocalPlayer: swapRaw.initiatedByLocalPlayer === true,
    otherSummonerIndex: Number(swapRaw.otherSummonerIndex) || 0,
    requesterChampionId: Number(swapRaw.requesterChampionId) || 0,
    requesterChampionName: String(swapRaw.requesterChampionName || ''),
    responderChampionName: String(swapRaw.responderChampionName || ''),
    responderIndex: Number(swapRaw.responderIndex) || 0,
    state: String(swapRaw.state || ''),
    type: String(swapRaw.type || ''),
  } : null
  return {
    active: true,
    queueId: base.queueId,
    gameMode: base.gameMode,
    side: base.side,
    sideLabel: base.sideLabel,
    localCellId: Number.isFinite(localCellId) ? localCellId : null,
    myTeam,
    theirTeam,
    localMember,
    bans: {
      myTeam: cleanChampionIds(bansRaw.myTeamBans),
      theirTeam: cleanChampionIds(bansRaw.theirTeamBans),
    },
    actions,
    currentAction,
    localAction,
    pickIntentAction,
    isPlanningPhase,
    turn: currentAction ? {
      active: true,
      type: currentAction.type,
      side: currentAction.isAlly ? 'ally' : 'enemy',
      actorCellId: currentAction.actorCellId,
      isLocal: !!localAction,
      championId: currentAction.championId,
    } : { active: false, type: '', side: '', actorCellId: null, isLocal: false, championId: 0 },
    timer: timer ? {
      phase: timer.phase,
      leftMs: Math.max(0, Number(timer.adjustedTimeLeftInPhase) || 0),
      totalMs: Math.max(0, Number(timer.totalTimeInPhase) || 0),
      isInfinite: !!timer.isInfinite,
    } : null,
    chatRoom,
    isAram: isAramSession(base),
    benchEnabled: session.benchEnabled === true,
    benchChampions,
    allowSubsetChampionPicks: session.allowSubsetChampionPicks === true,
    pickableChampionIds: pickableChampionIds == null ? [] : cleanChampionIds(pickableChampionIds),
    subsetChampionList: subsetChampionList == null ? [] : cleanChampionIds(subsetChampionList),
    currentChampion: currentChampionId,
    trades,
    ongoingChampionSwap: swap && swap.id ? swap : null,
  }
}

// 选人阶段队伍聊天：客户端给的是消息列表 + 房间成员，整理成「谁说了什么」，自己发的标出来
// 只保留最近 CHAT_HISTORY_MAX 条，避免长时间选人时状态体积一直涨
const CHAT_HISTORY_MAX = 60

function normalizeChampChat(messagesRaw, participantsRaw, selfSummonerId = 0) {
  const people = new Map()
  for (const row of Array.isArray(participantsRaw) ? participantsRaw : []) {
    const id = Number(row && (row.summonerId != null ? row.summonerId : (row.id != null && !String(row.id).includes('|') ? row.id : 0))) || 0
    if (!id) continue
    people.set(id, {
      name: String((row && (row.summonerName || row.gameName || row.name)) || ''),
      iconId: Number(row && row.icon) || 0,
      puuid: String((row && row.puuid) || ''),
    })
  }
  const list = Array.isArray(messagesRaw) ? messagesRaw : []
  return list.slice(-CHAT_HISTORY_MAX).map((message, index) => {
    const from = Number(message && (message.fromSummonerId != null ? message.fromSummonerId : (message.fromId != null ? message.fromId : message.summonerId))) || 0
    const type = String((message && message.type) || 'chat')
    const body = String((message && message.body) || '')
    const person = people.get(from) || null
    // 部分客户端版本会把「加入了队伍聊天 / 离开」也标成 chat，按文本再兜底识别成系统消息
    const systemText = /(?:加入了?队伍聊天|加入(?:了)?(?:队伍|房间|大厅)|离开了?(?:队伍|房间|大厅)|joined|left)/i.test(body)
    const isSystem = type !== 'chat' || !from || systemText
    return {
      id: String((message && message.id != null ? message.id : index)),
      fromSummonerId: from,
      fromName: isSystem ? '系统' : ((person && person.name) || String((message && (message.summonerName || message.name)) || '') || (from ? `玩家 ${from}` : '系统')),
      fromIconId: person ? person.iconId : 0,
      fromPuuid: person ? person.puuid : '',
      isSelf: !isSystem && !!from && Number(selfSummonerId) > 0 && from === Number(selfSummonerId),
      isSystem,
      type: systemText && type === 'chat' ? 'system' : type,
      body,
      timestamp: Number(message && message.timestamp) || 0,
    }
  })
}

// 自定义对局（含训练模式）建房请求体；与客户端各版本实测可用的字段组合保持一致
function customLobbyBody(preset, lobbyName, lobbyPassword, options = {}) {
  const body = {
    customGameLobby: {
      configuration: {
        gameMode: options.gameMode || preset.gameMode,
        gameMutator: '',
        gameServerRegion: '',
        mapId: options.mapId || preset.mapId,
        mutators: { id: preset.mutatorsId },
        spectatorPolicy: options.spectatorPolicy || 'AllAllowed',
        teamSize: preset.teamSize,
      },
      lobbyName,
      lobbyPassword: options.nullPassword ? (lobbyPassword || null) : lobbyPassword,
    },
    isCustom: true,
  }
  if (options.queueId != null) body.queueId = options.queueId
  return body
}

// 客户端选人动作 id 从 0 开始，0 是有效 id，只有缺省/非整数才算没带
function parseActionId(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : null
}

function planAction(payload) {
  const p = payload && typeof payload === 'object' ? payload : {}
  const type = String(p.type || '')
  switch (type) {
    case 'lobby:create': {
      const queue = (p.queueId != null && queueById(p.queueId)) || queueByKey(p.queueKey)
      const queueId = Number(p.queueId) || (queue ? Number(queue.queueId) : 0) || 0
      if (!queueId) return { error: '未知的排队模式' }
      if (queue && queue.available === false) return { error: '这个模式当前客户端暂未开放，请换一个可用的模式' }
      if (queue && queue.buildable === false && p.auto !== true) return { error: '这个模式暂未支持建房，后续测试通过后会开放' }
      const requests = []
      // 已经在房间里时先离开旧房间再创建，否则部分客户端版本会保留原房间（点了模式没变化）
      if (p.replace === true) requests.push({ method: 'DELETE', path: '/lol-lobby/v2/lobby', optional: true, waitGone: true })
      requests.push({ method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId } })
      return { requests }
    }
    case 'lobby:createCustom': {
      const preset = CUSTOM_PRESETS.find((item) => item.key === String(p.preset || '')) || CUSTOM_PRESETS[0]
      const lobbyName = (String(p.name || '').trim() || preset.name).slice(0, 40)
      const lobbyPassword = String(p.password || '').slice(0, 20)
      const customQueue = customQueueForPreset(preset)
      if (!customQueue) {
        return { error: `客户端当前没有可用的自定义队列（${preset.name}），请刷新模式列表或稍后再试` }
      }
      const queueId = customQueue.queueId
      const modeOptions = { queueId, gameMode: customQueue.gameMode || preset.gameMode, mapId: customQueue.mapId || preset.mapId }
      const body = customLobbyBody(preset, lobbyName, lobbyPassword, { ...modeOptions, spectatorPolicy: 'LobbyAllowed', nullPassword: true })
      // 客户端版本差异：保留同一 queueId 的另一种观战策略 / 密码写法作为备用；
      // 若原房间名被客户端过滤（437 INVALID_LOBBY_NAME），再用安全名 + 随机短码兜底。
      const fallbackName = safeLobbyName(preset)
      const alternates = [
        { method: 'POST', path: '/lol-lobby/v2/lobby', body: customLobbyBody(preset, lobbyName, lobbyPassword, { ...modeOptions, spectatorPolicy: 'AllAllowed', nullPassword: false }) },
        { method: 'POST', path: '/lol-lobby/v2/lobby', body: customLobbyBody(preset, fallbackName, lobbyPassword, { ...modeOptions, spectatorPolicy: 'LobbyAllowed', nullPassword: true }) },
        { method: 'POST', path: '/lol-lobby/v2/lobby', body: customLobbyBody(preset, fallbackName, lobbyPassword, { ...modeOptions, spectatorPolicy: 'AllAllowed', nullPassword: false }) },
      ]
      const requests = []
      if (p.replace === true) requests.push({ method: 'DELETE', path: '/lol-lobby/v2/lobby', optional: true, waitGone: true })
      requests.push({ method: 'POST', path: '/lol-lobby/v2/lobby', body, alternates })
      return { requests }
    }
    case 'customGames:list':
      return {
        requests: [
          { method: 'POST', path: '/lol-lobby/v1/custom-games/refresh', optional: true },
          { method: 'GET', path: '/lol-lobby/v1/custom-games', capture: true },
        ],
      }
    case 'customGames:join': {
      const partyId = String(p.partyId || '').trim()
      if (!partyId) return { error: '缺少自定义对局信息' }
      const requests = []
      if (p.replace === true) requests.push({ method: 'DELETE', path: '/lol-lobby/v2/lobby', optional: true })
      requests.push({
        method: 'POST',
        path: `/lol-lobby/v2/party/${encodeURIComponent(partyId)}/join`,
        body: { lobbyPassword: String(p.password || '') },
      })
      return { requests }
    }
    case 'lobby:leave':
      return { requests: [{ method: 'DELETE', path: '/lol-lobby/v2/lobby' }] }
    case 'lobby:invite': {
      const summonerId = Number(p.summonerId) || 0
      if (!summonerId) return { error: '缺少好友编号' }
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby/invitations', body: [{ toSummonerId: summonerId }] }] }
    }
    case 'lobby:ready':
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby/members/localMember/ready', body: { ready: p.ready !== false } }] }
    case 'queue:start': {
      if (p.custom === true) {
        // 自定义对局 / 训练房不走匹配队列，直接开始选人；不同客户端版本接口路径略有差异，逐个回退
        return {
          requests: [{
            method: 'POST',
            path: '/lol-lobby/v1/lobby/custom/start-champ-select',
            alternates: [
              { method: 'POST', path: '/lol-lobby/v2/lobby/custom/start-champ-select' },
              { method: 'POST', path: '/lol-lobby/v2/lobby/matchmaking/search' },
            ],
          }],
        }
      }
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby/matchmaking/search' }] }
    }
    case 'queue:cancel':
      return { requests: [{ method: 'DELETE', path: '/lol-lobby/v2/lobby/matchmaking/search' }] }
    case 'ready:accept':
      return { requests: [{ method: 'POST', path: '/lol-matchmaking/v1/ready-check/accept' }] }
    case 'ready:decline':
      return { requests: [{ method: 'POST', path: '/lol-matchmaking/v1/ready-check/decline' }] }
    case 'playAgain':
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/play-again' }] }
    case 'champSelect:hover': {
      const actionId = parseActionId(p.actionId)
      const championId = Number(p.championId) || 0
      if (actionId === null || !championId) return { error: '缺少选人或英雄信息' }
      return { requests: [{ method: 'PATCH', path: `/lol-champ-select/v1/session/actions/${actionId}`, body: { championId } }] }
    }
    case 'champSelect:commit': {
      const actionId = parseActionId(p.actionId)
      const championId = Number(p.championId) || 0
      if (actionId === null || !championId) return { error: '缺少选人或英雄信息' }
      const actionType = p.actionType === 'ban' ? 'ban' : 'pick'
      // 与阿卡丽一致：PATCH action 同时带 type/championId/completed=true 才会真正锁定或禁用。
      // 旧写法先 PATCH championId 再 POST /complete 在新版客户端会返回 2xx 但动作不生效。
      return {
        requests: [{
          method: 'PATCH',
          path: `/lol-champ-select/v1/session/actions/${actionId}`,
          body: { type: actionType, championId, completed: true },
          alternates: [
            { method: 'POST', path: `/lol-champ-select/v1/session/actions/${actionId}/complete`, body: { championId, completed: true } },
            { method: 'PATCH', path: `/lol-champ-select/v1/session/actions/${actionId}`, body: { championId, completed: true } },
          ],
        }],
      }
    }
    case 'champSelect:benchSwap': {
      const championId = Number(p.championId) || 0
      if (!championId) return { error: '缺少英雄信息' }
      return { requests: [{ method: 'POST', path: `/lol-champ-select/v1/session/bench/swap/${championId}` }] }
    }
    case 'champSelect:benchPick': {
      const actionId = parseActionId(p.actionId)
      const championId = Number(p.championId) || 0
      if (actionId === null || !championId) return { error: '缺少选人或英雄信息' }
      const actionType = p.actionType === 'ban' ? 'ban' : 'pick'
      return {
        requests: [{
          method: 'PATCH',
          path: `/lol-champ-select/v1/session/actions/${actionId}`,
          body: { championId, completed: p.complete !== false, type: actionType },
        }],
      }
    }
    case 'champSelect:setSummonerSpells': {
      const spell1Id = Number(p.spell1Id) || 0
      const spell2Id = Number(p.spell2Id) || 0
      if (spell1Id <= 0 || spell2Id <= 0) return { error: '缺少召唤师技能信息' }
      if (spell1Id === spell2Id) return { error: '两个召唤师技能不能相同' }
      return {
        requests: [{
          method: 'PATCH',
          path: '/lol-champ-select/v1/session/my-selection',
          body: { spell1Id, spell2Id },
        }],
      }
    }
    case 'champSelect:setRunes': {
      const pageId = parseActionId(p.pageId)
      if (pageId !== null && pageId > 0) {
        return { requests: [{ method: 'PUT', path: '/lol-perks/v1/currentpage', body: { id: pageId } }] }
      }
      const primaryStyleId = Number(p.primaryStyleId) || 0
      const subStyleId = Number(p.subStyleId) || 0
      const selectedPerkIds = Array.isArray(p.selectedPerkIds)
        ? p.selectedPerkIds.map((id) => Number(id) || 0).filter((id) => id > 0)
        : []
      if (!primaryStyleId || !subStyleId || !selectedPerkIds.length) return { error: '缺少符文页信息' }
      const pageName = String(p.pageName || 'LeagueBuddy').trim().slice(0, 40) || 'LeagueBuddy'
      return {
        requests: [{
          method: 'PUT',
          path: '/lol-perks/v1/currentpage',
          body: { name: pageName, primaryStyleId, subStyleId, selectedPerkIds, current: true },
        }],
      }
    }
    case 'champSelect:setItemSet': {
      const summonerId = Number(p.summonerId) || 0
      const itemSet = p.itemSet
      if (summonerId <= 0 || !itemSet || typeof itemSet !== 'object' || Array.isArray(itemSet)) {
        return { error: '缺少出装方案信息' }
      }
      if (!itemSet.title && !itemSet.id) return { error: '缺少出装方案信息' }
      if (itemSet.blocks != null && !Array.isArray(itemSet.blocks)) return { error: '出装方案分组格式不正确' }
      return {
        requests: [{
          method: 'POST',
          path: `/lol-item-sets/v1/item-sets/${summonerId}/sets`,
          body: itemSet,
        }],
      }
    }
    case 'champSelect:swapAccept':
    case 'champSelect:swapDecline':
    case 'champSelect:swapCancel':
    case 'champSelect:swapRequest': {
      const swapId = Number(p.swapId) || 0
      if (!swapId) return { error: '缺少交换请求信息' }
      const action = type.replace('champSelect:swap', '').toLowerCase()
      return { requests: [{ method: 'POST', path: `/lol-champ-select/v1/session/champion-swaps/${swapId}/${action}` }] }
    }
    case 'chat:send': {
      const text = String(p.text || '').trim().slice(0, 1200)
      const room = String(p.chatRoom || '').trim()
      if (!text) return { error: '消息不能为空' }
      if (!room) return { error: '当前没有可发言的聊天房间' }
      const summonerId = Number(p.summonerId) || 0
      return {
        requests: [{
          method: 'POST',
          // 会话 id 原样放进路径，与聊天功能里已在使用的发送方式一致；fromId 必须是字符串
          path: `/lol-chat/v1/conversations/${room}/messages`,
          body: { body: text, fromId: String(summonerId), fromPid: '', fromSummonerId: summonerId, id: room, isHistorical: false, timestamp: '', type: 'chat' },
        }],
      }
    }
    case 'champSelect:exit':
    case 'champSelect:dodge':
      return {
        requests: [{
          method: 'POST',
          path: CHAMP_SELECT_SESSION_QUIT_PATH,
          alternates: [
            { method: 'POST', path: CHAMP_SELECT_DODGE_PATH, body: CHAMP_SELECT_DODGE_BODY },
            { method: 'POST', path: CHAMP_SELECT_QUIT_PATH, body: CHAMP_SELECT_QUIT_BODY },
          ],
        }],
      }
    default:
      return { error: '不支持的操作' }
  }
}

module.exports = {
  QUEUES,
  QUEUE_CATEGORIES,
  MODE_GROUPS,
  QUEUE_META,
  CUSTOM_PRESETS,
  STAGE_BY_PHASE,
  buildQueueCatalog,
  queueCatalogFromClient,
  practiceQueue,
  fallbackQueues,
  setQueueCatalog,
  resetQueueCatalog,
  getQueueCatalog,
  customQueuesFromClient,
  setCustomQueues,
  getCustomQueues,
  customQueueForPreset,
  customPresetForQueueId,
  autoCreatePlanForLastGame,
  botFillPlan,
  pickBotDifficulty,
  queueByKey,
  queueById,
  queueNameOf,
  describeLcuError,
  normalizeCustomGames,
  normalizeChampChat,
  stageForPhase,
  normalizeLobby,
  normalizeFriends,
  normalizeReadyCheck,
  normalizeSearch,
  readyTimerMs,
  buildChampSelectView,
  planAction,
  CHAMP_SELECT_SESSION_QUIT_PATH,
  CHAMP_SELECT_QUIT_PATH,
}
