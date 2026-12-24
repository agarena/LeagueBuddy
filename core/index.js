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
const matchStore = require('./matches/store')
const matchDetail = require('./matches/detail')
const matchSync = require('./matches/sync')
const matchAnalysis = require('./matches/analysis')
const matchDuo = require('./matches/duo')
const matchExport = require('./matches/export')
const matchAssets = require('./matches/assets')
const matchReport = require('./matches/report')
const modeAnalysis = require('./matches/mode-analysis')
const modeStore = require('./matches/mode-store')
const soloStore = require('./matches/teammate-solo-store')
const teammateSync = require('./matches/teammate-sync')
const eloAnalysis = require('./matches/elo-analysis')
const eloLedger = require('./matches/elo-ledger')
const eloLineupMod = require('./matches/elo-lineup')
const liveGame = require('./matches/live')
const matchFriends = require('./matches/friends')
const playerArchive = require('./matches/player')
const teamSynergy = require('./matches/team-synergy')
const playerSearch = require('./matches/player-search')

function configure({ cacheDir } = {}) {
  if (cacheDir) catalog.setCacheDir(cacheDir)
  if (cacheDir) matchStats.configure({ cacheDir })
  if (cacheDir) championstats.configure({ cacheDir })
}

function matchesConfigure({ dataDir, assetsCacheDir } = {}) {
  if (dataDir) matchStore.configure({ dataDir })
  if (dataDir) modeStore.configure({ dataDir })
  if (dataDir) soloStore.configure({ dataDir })
  if (dataDir) matchSync.configureStore({ dataDir })
  if (assetsCacheDir) matchAssets.configure({ cacheDir: assetsCacheDir })
  if (dataDir) {
    eloLedger.configure({ dataDir })
    eloLineupMod.configure({ dataDir })
  }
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

// 解析本地战绩档案：显式 puuid 优先，否则取数据目录中最近更新的档案
function resolveMatchStore(options = {}) {
  const opts = options || {}
  if (opts.puuid) return matchStore.loadStore({ puuid: opts.puuid, dataDir: opts.dataDir })
  return matchStore.loadLatestStore({ dataDir: opts.dataDir })
}

// 以下三个包装函数负责先从本地库读 store，再交给口径/统计引擎
// （不能直接别名导出 computeXxx：IPC 第一参数是 options，不是 store）
async function matchesLocalStats(options = {}) {
  if (String(options.mode || '').toLowerCase() === 'all') return modeAnalysis.computeAllModeStatsData(options)
  if (modeAnalysis.isPrimaryMode(options.mode)) return modeAnalysis.computeModeStatsData(options)
  const { store } = resolveMatchStore(options)
  return matchAnalysis.computeStatsFromStore(store, options)
}

async function loadFriendSnapshot({ dataDir, selfPuuid = null, force = false } = {}) {
  const dir = dataDir || modeStore.getDataDir()
  try {
    await matchFriends.getFriends({ dataDir: dir, selfPuuid: selfPuuid || null, force })
  } catch {
    /* 好友列表不可用时回退缓存/空集合 */
  }
  return matchFriends.getFriendSnapshot({ dataDir: dir, selfPuuid: selfPuuid || null })
}

async function matchesDuo(options = {}) {
  const { store } = resolveMatchStore(options)
  let input = options
  if (!options.friendPuuids) {
    const snapshot = await loadFriendSnapshot({ dataDir: options.dataDir, selfPuuid: options.selfPuuid || store.puuid, force: false })
    input = { ...options, friendPuuids: [...snapshot.friendPuuids], friends: snapshot.friends }
  }
  return matchDuo.computeDuoStats(store, input)
}

async function matchesGames(options = {}) {
  if (String(options.mode || '').toLowerCase() === 'all') return modeAnalysis.listAllModeGamesData(options)
  if (modeAnalysis.isPrimaryMode(options.mode)) return modeAnalysis.listModeGamesData(options)
  const { store } = resolveMatchStore(options)
  return matchAnalysis.listGamesFromStore(store, options)
}

async function matchesPlayerStats(options = {}) {
  return playerArchive.getPlayerStats(options)
}

// 队伍合体：按模式读自己的归档（全部模式读四模式并集），统计房间成员一起组队的战绩
async function matchesTeamSynergy(options = {}) {
  const mode = String(options.mode || 'all').toLowerCase()
  const loaded = mode === 'all'
    ? modeAnalysis.loadUnionModeStore({ dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
    : modeAnalysis.loadModeStoreReady({ mode, dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
  return {
    ...teamSynergy.computeTeamSynergy(loaded.store, loaded.puuid, options.puuids, { count: options.count }),
    mode,
    existed: loaded.existed
  }
}

async function matchesPlayerGames(options = {}) {
  return playerArchive.getPlayerGames(options)
}

async function matchesPlayerGameDetail(options = {}) {
  const detail = await playerArchive.getPlayerGameDetail(options)
  return attachAkariBundle(detail, options)
}

// 结算页：自己最近结束的一局（服务器战绩，不限模式）
async function matchesSelfRecentGame(options = {}) {
  return playerArchive.getSelfRecentGame(options)
}

async function matchesPlayerProfile(options = {}) {
  return playerArchive.getPlayerProfile(options)
}

async function matchesPlayerSummoners(options = {}) {
  return playerArchive.getPlayerSummoners(options)
}

async function matchesPlayerSearch(options = {}) {
  return playerSearch.searchPlayers(options || {})
}

async function matchesPlayerHistory(options = {}) {
  return playerArchive.getPlayerHistoryWithMe({
    puuid: options.puuid,
    selfPuuid: options.selfPuuid || undefined,
    dataDir: options.dataDir,
  })
}

async function attachAkariBundle(detail, options = {}) {
  if (!detail || !detail.gameId) return detail
  try {
    const bundle = await matchDetail.getAkariGameBundle(detail.gameId, {
      dataDir: options.dataDir,
      serverId: options.serverId,
      force: !!options.forceDetail
    })
    return { ...detail, akari: { summary: bundle.summary, details: bundle.details, adapted: bundle.adapted || null } }
  } catch (err) {
    return { ...detail, akari: null, akariError: (err && err.message) || '对局详情读取失败' }
  }
}

async function matchesGameDetail(options = {}) {
  const detail = await modeAnalysis.findModeGameDetail(options)
  return attachAkariBundle(detail, options)
}

async function matchesTeammates(options = {}) {
  await loadFriendSnapshot({ dataDir: options.dataDir, selfPuuid: options.puuid || null, force: false })
  return teammateSync.teammatesView(options)
}

async function matchesTeammatesSync(options = {}, deps = {}) {
  const conn = await requireConn()
  const ctx = await matchStats.createMatchContext({ conn, serverId: options.serverId })
  const dataDir = options.dataDir || modeStore.getDataDir()
  const snapshot = await loadFriendSnapshot({ dataDir, selfPuuid: ctx.puuid, force: true })
  return teammateSync.syncModeTeammates({
    ...options,
    puuid: ctx.puuid,
    serverId: ctx.serverId,
    http: ctx.http,
    dataDir,
    friendSnapshot: snapshot
  }, {
    onProgress: deps.onProgress,
    fetchPage: deps.fetchPage,
    now: deps.now
  })
}

async function matchesAssets(options = {}) {
  return matchAssets.getGameAssets(options)
}

// 生涯报告数据（分享长图源数据）：四模式并集本地档案聚合，不依赖客户端在线
async function matchesReportData(options = {}) {
  const union = modeAnalysis.loadFullUnionStore({ puuid: options.puuid, dataDir: options.dataDir })
  const selfPuuid = union.store.puuid || options.puuid || null
  const snapshot = await loadFriendSnapshot({ dataDir: options.dataDir, selfPuuid, force: false })
  return matchReport.buildReportData(union.store, {
    ...options,
    friendPuuids: options.friendPuuids || [...snapshot.friendPuuids]
  })
}

// ===== Elo 实验室：数学建模分析 / 预测账本 / 双方近期战绩 =====

function eloNow(options) {
  return Number.isFinite(options && options.now) ? options.now : Date.now()
}

async function eloAnalysisWithLedger(options = {}) {
  const { store } = resolveMatchStore(options)
  const now = eloNow(options)
  const analysis = eloAnalysis.analyzeElo(store, { scope: options.scope, now })
  let ledgerState = null
  if (store.puuid) {
    const { ledger } = eloLedger.loadLedger({ puuid: store.puuid, dataDir: options.dataDir })
    const settled = eloLedger.settleLedger(ledger, store, { now, selfPuuid: store.puuid })
    if (settled.settled > 0) eloLedger.saveLedger(ledger, { puuid: store.puuid, dataDir: options.dataDir })
    ledgerState = eloLedger.ledgerView(ledger)
  } else {
    ledgerState = eloLedger.ledgerView(eloLedger.createEmptyLedger({}))
  }
  return { analysis, ledger: ledgerState }
}

async function eloPredictNext(options = {}) {
  const { store } = resolveMatchStore(options)
  if (!store.puuid) throw Object.assign(new Error('缺少本地战绩档案'), { code: 'NO_SELF' })
  const now = eloNow(options)
  const { ledger } = eloLedger.loadLedger({ puuid: store.puuid, dataDir: options.dataDir })
  eloLedger.settleLedger(ledger, store, { now, selfPuuid: store.puuid })
  const analysis = eloAnalysis.analyzeElo(store, { scope: options.scope, now })
  if (!analysis.meta.sufficient || !analysis.nextGame) {
    throw Object.assign(
      new Error(`有效对局不足 ${analysis.meta.minModelGames} 局，暂时无法生成预测`),
      { code: 'INSUFFICIENT_DATA' }
    )
  }
  const entry = eloLedger.createPrediction(ledger, {
    scope: analysis.meta.scope,
    now,
    probability: analysis.nextGame.probability,
    low: analysis.nextGame.low,
    high: analysis.nextGame.high,
    confidence: analysis.nextGame.confidence,
    modelVersion: analysis.meta.modelVersion,
    factors: analysis.nextGame.factors,
    predictedAtGameCount: analysis.meta.validGames
  })
  eloLedger.saveLedger(ledger, { puuid: store.puuid, dataDir: options.dataDir })
  return { analysis, ledger: eloLedger.ledgerView(ledger), createdId: entry.id }
}

async function eloLedgerView(options = {}) {
  const { store } = resolveMatchStore(options)
  if (!store.puuid) return eloLedger.ledgerView(eloLedger.createEmptyLedger({}))
  const now = eloNow(options)
  const { ledger } = eloLedger.loadLedger({ puuid: store.puuid, dataDir: options.dataDir })
  const settled = eloLedger.settleLedger(ledger, store, { now, selfPuuid: store.puuid })
  if (settled.settled > 0) eloLedger.saveLedger(ledger, { puuid: store.puuid, dataDir: options.dataDir })
  return eloLedger.ledgerView(ledger)
}

async function eloVoidPrediction(options = {}) {
  const { store } = resolveMatchStore(options)
  if (!store.puuid) return eloLedger.ledgerView(eloLedger.createEmptyLedger({}))
  const now = eloNow(options)
  const { ledger } = eloLedger.loadLedger({ puuid: store.puuid, dataDir: options.dataDir })
  const count = eloLedger.voidPending(ledger, { scope: options.scope, now, reason: options.reason || 'manual' })
  if (count > 0) eloLedger.saveLedger(ledger, { puuid: store.puuid, dataDir: options.dataDir })
  return { ...eloLedger.ledgerView(ledger), voided: count }
}

async function eloLineup(options = {}) {
  const { store } = resolveMatchStore(options)
  if (!store.puuid) return { available: false, reason: 'NO_STORE' }
  const now = eloNow(options)
  let fetchPlayerMatches = null
  let fetchUnavailableReason = null
  try {
    fetchPlayerMatches = await eloLineupMod.createSgpPlayerFetcher()
  } catch (err) {
    fetchUnavailableReason = (err && err.code) || 'NO_CLIENT'
  }
  return eloLineupMod.getLineupForm(store, {
    gameId: options.gameId,
    now,
    dataDir: options.dataDir,
    force: !!options.force,
    ttlMs: options.ttlMs,
    fetchUnavailableReason
  }, { fetchPlayerMatches })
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
  matchesConfigure,
  matchesSync: matchSync.syncMatchStore,
  matchesLocalStats,
  matchesDuo,
  matchesGames,
  matchesGameDetail,
  matchesPlayerStats,
  matchesTeamSynergy,
  matchesPlayerGames,
  matchesPlayerGameDetail,
  matchesSelfRecentGame,
  matchesPlayerProfile,
  matchesPlayerSummoners,
  matchesPlayerSearch,
  matchesPlayerHistory,
  matchesTeammates,
  matchesTeammatesSync,
  matchesAssets,
  matchesFriends: (options = {}) => matchFriends.getFriends(options),
  getLiveGame: liveGame.getLiveGame,
  clearLiveCaches: liveGame.clearLiveCaches,
  matchesReportData,
  matchesExport: matchExport.exportMatchJson,
  eloAnalysis: eloAnalysisWithLedger,
  eloPredictNext,
  eloLedgerView,
  eloVoidPrediction,
  eloLineup,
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
