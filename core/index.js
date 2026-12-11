'use strict'

const connection = require('./lcu/connection')
const collectionMod = require('./lcu/collection')
const catalog = require('./lcu/catalog')
const store = require('./lcu/store')
const mastery = require('./lcu/mastery')
const usageMod = require('./usage')
const analyzer = require('./analyzer')
const filters = require('./lcu/filters')
const skinprefs = require('./lcu/skinprefs')
const storeitems = require('./lcu/storeitems')
const mythicshop = require('./mythicshop')
const championstats = require('./championstats')
const plans = require('./plans')
const activities = require('./activities')
const videoMap = require('./bili-map')
const appUpdate = require('./app-update')
const matchStats = require('./matches/service')

function configure({ cacheDir } = {}) {
  if (cacheDir) catalog.setCacheDir(cacheDir)
  if (cacheDir) matchStats.configure({ cacheDir })
}

async function requireConn() {
  const conn = await connection.discover()
  if (!conn) {
    const diag = connection.diagnose()
    const err = new Error(diag.reason || '未检测到客户端')
    err.code = diag.needsElevation ? 'NEEDS_ELEVATION' : 'NO_CLIENT'
    err.diagnose = diag
    throw err
  }
  return conn
}

async function status({ force = false } = {}) {
  const conn = await connection.discover({ force })
  if (!conn) {
    const diag = connection.diagnose()
    return { connected: false, ...diag }
  }
  const s = conn.summoner || {}
  return {
    connected: true,
    port: conn.port,
    source: conn.source,
    summoner: {
      summonerId: s.summonerId,
      puuid: s.puuid,
      gameName: s.gameName || s.displayName || '',
      tagLine: s.tagLine || '',
      level: s.summonerLevel,
    },
  }
}

let colCache = { at: 0, data: null, sid: null }

async function getCollection({ force = false, ttl = 300000 } = {}) {
  const conn = await requireConn()
  const sid = (conn.summoner && conn.summoner.summonerId) || null
  if (!force && colCache.data && colCache.sid === sid && Date.now() - colCache.at < ttl) {
    return colCache.data
  }
  const data = await collectionMod.getCollection(conn)
  colCache = { at: Date.now(), data, sid }
  return data
}

async function getUsage({ force = false, count = 100 } = {}) {
  const conn = await requireConn()
  const puuid = (conn.summoner && conn.summoner.puuid) || null
  return usageMod.buildUsage(conn, puuid, { force, count })
}

async function getPrices({ skinIds = null } = {}) {
  const conn = await requireConn()
  return store.fetchPrices(conn, { skinIds })
}

async function analyze(text, opts = {}) {
  const { withPrices = true, withUsage = true, refresh = false } = opts
  const conn = await requireConn()
  const [col, cat] = await Promise.all([
    getCollection({ force: refresh }),
    catalog.load(conn),
  ])

  const preFound = analyzer.extractSkinNames(text, cat, col.champions)
  const wantIds = preFound.map((s) => s.id)

  let prices = opts.prices || {}
  if (withPrices && !Object.keys(prices).length && wantIds.length) {
    prices = await store.fetchPrices(conn, { skinIds: wantIds }).catch(() => ({}))
    if (!Object.keys(prices).length) prices = {}
  }

  let usg = null
  if (withUsage) {
    usg = await getUsage().catch(() => null)
  }

  let stats = null
  if (opts.withStats !== false) {
    stats = await Promise.race([
      championstats.getAll({ modes: ['ranked', 'aram'] }).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), 600)),
    ])
  }

  const result = analyzer.analyze(text, col, cat, prices, usg, stats)
  return { ...result, stats: col.stats, summoner: col.summoner }
}

async function getSkin(skinId) {
  const id = Number(skinId)
  const conn = await requireConn()
  const [col, cat] = await Promise.all([getCollection(), catalog.load(conn)])
  const meta = cat.skins[id] || null
  if (!meta) throw Object.assign(new Error(`没有 id=${id} 的皮肤`), { code: 'NOT_FOUND' })

  const champ = col.champions.find((c) => c.id === meta.championId) || null
  const own = champ ? champ.skins.find((s) => s.id === id) : null

  let price = null
  try {
    const r = await require('./lcu/api').lcuRequest(conn, `/lol-store/v1/skins/${id}`, { timeout: 8000 })
    if (r.status === 200 && r.json) price = store.normalizeItem(r.json)
  } catch {
    /* 价格可选 */
  }

  return {
    skinId: id,
    name: meta.name,
    championId: meta.championId,
    championName: meta.championName,
    rarity: meta.rarity,
    rarityLabel: meta.rarityLabel,
    rarityRank: meta.rarityRank,
    legacy: meta.legacy,
    lines: meta.lines,
    owned: !!(own && own.owned),
    championOwned: !!(champ && champ.owned),
    championOwnedSkinCount: champ ? champ.ownedSkinCount : 0,
    championMaxRarityLabel: champ ? champ.maxOwnedRarityLabel : '',
    price,
  }
}

async function getChampionStats(opts = {}) {
  return championstats.getAll(opts)
}

async function getMythicShop(opts = {}) {
  const conn = await requireConn()
  return mythicshop.getMythicShop(conn, opts)
}

async function getStoreItems(opts = {}) {
  const conn = await requireConn()
  return storeitems.getStoreItems(conn, opts)
}

async function getChampion(championId) {
  const id = Number(championId)
  const col = await getCollection()
  const champ = col.champions.find((c) => c.id === id)
  if (!champ) throw Object.assign(new Error(`没有 id=${id} 的英雄`), { code: 'NOT_FOUND' })
  return champ
}

async function getSkinPreferences() {
  const conn = await requireConn()
  const cat = await catalog.load(conn)
  return skinprefs.readSkinPreferences(conn, cat)
}

async function getCurrentSelection() {
  const conn = await requireConn()
  const phase = await require('./lcu/api').lcuRequest(conn, '/lol-gameflow/v1/gameflow-phase', {
    timeout: 8000,
  })
  const currentPhase = phase.status === 200 ? String(phase.json || '').replace(/"/g, '') : ''

  const r = await require('./lcu/api').lcuRequest(conn, '/lol-champ-select/v1/session', {
    timeout: 8000,
  })
  if (r.status !== 200 || !r.json) {
    return {
      inChampSelect: false,
      phase: currentPhase,
      reason: '不在选人阶段（只有进入 BP 界面时才能读到当前选的皮肤）',
    }
  }
  const s = r.json
  const me = (s.myTeam || []).find((p) => p.cellId === s.localPlayerCellId) || null
  const championId = me ? me.championId : 0
  const selectedSkinId = me ? me.selectedSkinId : 0

  let skin = null
  if (selectedSkinId) {
    const cat = await catalog.load(conn).catch(() => null)
    const meta = cat && cat.skins[selectedSkinId]
    skin = meta
      ? { id: meta.id, name: meta.name, rarityLabel: meta.rarityLabel, isBase: meta.isBase }
      : { id: selectedSkinId, name: '', rarityLabel: '', isBase: championId && selectedSkinId === championId * 1000 }
  }

  return {
    inChampSelect: true,
    phase: currentPhase,
    championId,
    selectedSkinId,
    skin,
    skinLocked: !!(me && me.selectedSkinId),
    sessionId: s.id || null,
  }
}

async function getTopChampions({ limit = 20, force = false } = {}) {
  const [usg, col] = await Promise.all([getUsage({ force }), getCollection()])
  const nameOf = new Map(col.champions.map((c) => [c.id, c.name]))
  const ownedOf = new Map(col.champions.map((c) => [c.id, c]))
  return usg.champions.slice(0, limit).map((u) => {
    const c = ownedOf.get(u.championId)
    return {
      rank: u.rank,
      championId: u.championId,
      championName: nameOf.get(u.championId) || String(u.championId),
      masteryLevel: u.masteryLevel,
      masteryPoints: u.masteryPoints,
      games: u.games,
      recent30: u.recent30,
      winRate: u.winRate,
      score: Math.round(u.score),
      ownedSkinCount: c ? c.ownedSkinCount : 0,
      maxRarityLabel: c ? c.maxOwnedRarityLabel : '',
    }
  })
}

async function loadMatchStats(options = {}) {
  return matchStats.loadMatchStats(options)
}

async function listPlans() {
  return plans.listPlans()
}

async function getActivities(opts) {
  return activities.getActivities(opts || {})
}

const poro = require('./poro')
async function getPoroStatus(opts = {}) {
  const conn = await requireConn()
  return poro.getPoroStatus(conn, opts)
}
async function poroAction(type, payload = {}) {
  const conn = await requireConn()
  const opts = { dry: !!payload.dry, goodsIds: payload.goodsIds }
  if (type === 'signin') return poro.signInDaily(conn, opts)
  if (type === 'claimTiers') return poro.claimSigninTiers(conn, opts)
  if (type === 'chest') return poro.claimFreeChest(conn, opts)
  if (type === 'exchange') return poro.exchangeGoods(conn, { ...opts, goodsIds: opts.goodsIds || poro.getConfig().items.map((x) => x.goodsId) })
  if (type === 'runAll') return poro.runAll(conn, opts)
  throw Object.assign(new Error(`未知的魄罗操作类型 ${type}`), { code: 'BAD_ACTION' })
}
function poroConfig({ op = 'get', items } = {}) {
  if (op === 'save') return poro.saveConfig(items || [])
  if (op === 'clear') return poro.clearConfig()
  return poro.getConfig()
}

async function savePlan(payload) {
  return payload && payload.id ? plans.updatePlan(payload.id, payload) : plans.createPlan(payload || {})
}

async function deletePlan(id) {
  return plans.deletePlan(id)
}

module.exports = {
  plans,
  listPlans,
  savePlan,
  deletePlan,
  configure,
  plansConfigure: (dir) => plans.configure({ dataDir: dir }),
  getConnection: requireConn,
  status,
  getCollection,
  getUsage,
  getPrices,
  analyze,
  getSkin,
  getChampion,
  getCurrentSelection,
  getSkinPreferences,
  getStoreItems,
  getMythicShop,
  getChampionStats,
  getTopChampions,
  loadMatchStats,
  getActivities,
  activities,
  getPoroStatus,
  poroAction,
  poroConfig,
  poroConfigure: (dir) => poro.configure({ dataDir: dir }),
  videoMap,
  appUpdate,

  catalog,
  connection,
  mastery,
  filters,
  analyzer,
}
