'use strict'

const { lcuRequest } = require('./api')
const {
  CHAMPION_SHARD_TYPE,
  DEFAULT_REROLL_SIZE,
  rerollKindOfType,
  rerollKindLabel,
  buildPlan,
  planFingerprint,
  summarizeItems,
} = require('./loot-plan')

const CHAMPION_PERMANENT_TYPE = 'CHAMPION'
const BLUE_ESSENCE_LOOT_ID = 'CURRENCY_champion'
const ORANGE_ESSENCE_LOOT_ID = 'CURRENCY_cosmetic'
const OWNED_STATUS = 'ALREADY_OWNED'
const CURRENCY_NAMES = {
  CURRENCY_champion: '蓝色精粹',
  CURRENCY_cosmetic: '橙色精萃',
  CURRENCY_mythic: '神话精萃',
  CURRENCY_event: '事件代币',
}
const LOOT_NAMES = {
  MATERIAL_key_fragment: '钥匙碎片',
  MATERIAL_clashtickets: '冠军杯门票',
  CHEST_champion_mastery: '英雄成就宝箱',
}

const CATEGORY_DEFS = [
  { key: 'championShard', label: '英雄碎片', types: ['CHAMPION_RENTAL'] },
  { key: 'championPermanent', label: '永久英雄', types: ['CHAMPION'] },
  { key: 'skinShard', label: '皮肤碎片', types: ['SKIN_RENTAL'] },
  { key: 'skinPermanent', label: '永久皮肤', types: ['SKIN'] },
  { key: 'ward', label: '守卫皮肤', types: ['WARDSKIN_RENTAL', 'WARDSKIN'] },
  { key: 'emote', label: '表情', types: ['EMOTE'] },
  { key: 'icon', label: '召唤师图标', types: ['SUMMONERICON'] },
  { key: 'eternal', label: '永恒星碑', types: ['STATSTONE', 'STATSTONE_SHARD'] },
  { key: 'chest', label: '宝箱', types: ['CHEST'] },
  { key: 'key', label: '钥匙', types: ['KEY', 'KEY_FRAGMENT'] },
  { key: 'material', label: '材料', types: ['MATERIAL'] },
  { key: 'currency', label: '货币与材料', types: ['CURRENCY'] },
]
const CATEGORY_BY_TYPE = new Map()
CATEGORY_DEFS.forEach((def, index) => {
  for (const type of def.types) CATEGORY_BY_TYPE.set(type, { ...def, order: index })
})
const OTHER_CATEGORY = { key: 'other', label: '其他战利品', order: CATEGORY_DEFS.length }

function categoryOf(type) {
  return CATEGORY_BY_TYPE.get(type) || OTHER_CATEGORY
}

function disenchantCurrencyOf(type) {
  if (!type) return ''
  if (type.startsWith('CHAMPION')) return 'blue'
  if (type.startsWith('SKIN') || ['WARDSKIN_RENTAL', 'WARDSKIN', 'EMOTE', 'SUMMONERICON', 'STATSTONE', 'STATSTONE_SHARD'].includes(type)) return 'orange'
  return ''
}
function positiveInt(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function text(value) {
  return value == null ? '' : String(value)
}

function championIdFrom(loot) {
  const direct = positiveInt(loot && loot.storeItemId)
  if (direct) return direct
  const match = /_(\d+)$/.exec(text(loot && loot.lootId))
  return match ? positiveInt(match[1]) : 0
}

function championIconPath(championId) {
  return championId ? `/lol-game-data/assets/v1/champion-icons/${championId}.png` : ''
}

function normalizeShard(loot) {
  if (!loot) return null
  const type = text(loot.type).trim().toUpperCase()
  if (!type) return null
  const count = positiveInt(loot.count)
  if (!count) return null
  const lootId = text(loot.lootId).trim()
  if (!lootId) return null
  const category = categoryOf(type)
  const isChampion = type === CHAMPION_PERMANENT_TYPE || type === CHAMPION_SHARD_TYPE
  const championId = isChampion ? championIdFrom(loot) : 0
  const disenchantValue = positiveInt(loot.disenchantValue)
  const upgradeEssenceValue = positiveInt(loot.upgradeEssenceValue)
  const disenchantRecipeName = text(loot.disenchantRecipeName).trim()
  const upgradeRecipeName = text(loot.upgradeRecipeName).trim()
  const status = text(loot.redeemableStatus).trim().toUpperCase()
  const rawName = text(loot.localizedName || loot.itemDesc || loot.lootName)
  const name = CURRENCY_NAMES[lootId] || LOOT_NAMES[lootId] || rawName || (championId ? `英雄 ${championId}` : lootId)
  const primaryIcon = championIconPath(championId)
  const tileImage = text(loot.tilePath) || text(loot.splashPath)
  const currency = disenchantCurrencyOf(type)
  const rerollKind = rerollKindOfType(type)
  return {
    lootId,
    name,
    championId: championId || null,
    count,
    disenchantValue: disenchantValue || null,
    disenchantRecipeName,
    disenchantCurrency: currency,
    upgradeEssenceValue: upgradeEssenceValue || null,
    upgradeEssenceName: text(loot.upgradeEssenceName).trim(),
    upgradeRecipeName,
    owned: status ? status === OWNED_STATUS : null,
    canDisenchant: !!(disenchantValue && disenchantRecipeName),
    rerollKind,
    canReroll: !!rerollKind,
    canUpgrade: !!upgradeRecipeName || upgradeEssenceValue > 0,
    category: category.key,
    categoryLabel: category.label,
    categoryOrder: category.order,
    iconPath: primaryIcon || tileImage,
    fallbackIconPath: primaryIcon && tileImage && tileImage !== primaryIcon ? tileImage : '',
    type,
  }
}

function compareLootItems(a, b) {
  return (
    (a.categoryOrder || 0) - (b.categoryOrder || 0) ||
    (a.disenchantValue || Number.MAX_SAFE_INTEGER) - (b.disenchantValue || Number.MAX_SAFE_INTEGER) ||
    (a.upgradeEssenceValue || Number.MAX_SAFE_INTEGER) - (b.upgradeEssenceValue || Number.MAX_SAFE_INTEGER) ||
    a.name.localeCompare(b.name, 'zh-Hans-CN') ||
    a.lootId.localeCompare(b.lootId)
  )
}

function normalizeShards(raw) {
  const byId = new Map()
  for (const loot of Array.isArray(raw) ? raw : []) {
    const item = normalizeShard(loot)
    if (!item) continue
    const exists = byId.get(item.lootId)
    if (exists) {
      exists.count += item.count
    } else {
      byId.set(item.lootId, item)
    }
  }
  return [...byId.values()].sort(compareLootItems)
}

function describeFailure(response) {
  if (!response) return '没有收到客户端响应'
  if (response.error) return response.error === 'timeout' ? '客户端响应超时' : response.error
  const json = response.json
  if (json && typeof json === 'object') {
    const message = json.message || json.errorCode || json.error
    if (message) return `${message}（HTTP ${response.status}）`
  }
  return `客户端返回 HTTP ${response.status || 0}`
}

async function readPlayerLoot(conn, { request = lcuRequest } = {}) {
  if (!conn || !conn.port) {
    return { ok: false, status: 0, raw: [], error: '未连接到游戏客户端', code: 'NO_CLIENT' }
  }
  const response = await request(conn, '/lol-loot/v1/player-loot', { timeout: 20000 })
  if (!response || response.status !== 200 || !Array.isArray(response.json)) {
    return {
      ok: false,
      status: response ? response.status : 0,
      raw: [],
      error: `读取战利品失败：${describeFailure(response)}`,
      code: 'LOOT_READ_FAILED',
    }
  }
  return { ok: true, status: 200, raw: response.json, error: '' }
}

async function readWallet(conn, { request = lcuRequest } = {}) {
  if (!conn || !conn.port) return { ip: null }
  const response = await request(conn, '/lol-inventory/v1/wallet/IP', { timeout: 12000 })
  if (!response || response.status !== 200 || !response.json) return { ip: null }
  const value = Number(response.json.lol_blue_essence)
  return { ip: Number.isFinite(value) ? value : null }
}

async function refreshLoot(conn, { request = lcuRequest } = {}) {
  if (!conn || !conn.port) return { ok: false }
  const response = await request(conn, '/lol-loot/v1/refresh?force=true', { method: 'POST', timeout: 15000 })
  return { ok: !!(response && response.status >= 200 && response.status < 300) }
}

async function loadShards(conn, { request = lcuRequest } = {}) {
  const [loot, wallet] = await Promise.all([
    readPlayerLoot(conn, { request }),
    readWallet(conn, { request }),
  ])
  if (!loot.ok) {
    return {
      ok: false,
      code: loot.code,
      error: loot.error,
      items: [],
      summary: summarizeItems([]),
      wallet,
      fetchedAt: Date.now(),
    }
  }
  const items = normalizeShards(loot.raw)
  return {
    ok: true,
    items,
    summary: summarizeItems(items),
    wallet,
    fetchedAt: Date.now(),
  }
}

function scoreRerollRecipe(recipe, kind = 'champion') {
  if (!recipe || !text(recipe.recipeName).trim()) return null
  const name = text(recipe.recipeName)
  const type = text(recipe.type).toUpperCase()
  if (/disenchant|upgrade/i.test(name) || type === 'DISENCHANT' || type === 'UPGRADE') return null
  const slots = Array.isArray(recipe.slots) ? recipe.slots : []
  const slotQuantity = slots.reduce((sum, slot) => sum + Math.max(1, positiveInt(slot && slot.quantity) || 1), 0)
  const outputs = Array.isArray(recipe.outputs) ? recipe.outputs : []
  const outputNames = outputs.map((output) => text(output && output.lootName))
  if (outputNames.some((output) => /^CURRENCY_/i.test(output))) return null
  const hasChampionOutput = outputNames.some(
    (output) => output === CHAMPION_PERMANENT_TYPE || /^CHAMPION_(?!RENTAL)/i.test(output)
  )
  const hasSkinOutput = outputNames.some((output) => /^SKIN(?!_RENTAL)/i.test(output) || /^CHAMPION_SKIN/i.test(output))
  const hasWardOutput = outputNames.some((output) => /^WARDSKIN(?!_RENTAL)/i.test(output) || /^WARD/i.test(output))
  const hasRentalOutput = outputNames.some((output) => /RENTAL/i.test(output))
  const desc = text(recipe.description)

  let score = 0
  if (/reroll|re-roll/i.test(name) || type === 'REROLL') score += 100
  if (slotQuantity === DEFAULT_REROLL_SIZE) score += 60
  if (type === 'FORGE' || type === 'CRAFT') score += 20
  if (kind === 'skin') {
    if (/SKIN/i.test(name) && !/CHAMPION/i.test(name)) score += 10
    if (hasSkinOutput) score += 30
    if (/3\s*skin/i.test(desc)) score += 40
    if (hasChampionOutput) score -= 20
  } else if (kind === 'ward') {
    if (/WARD/i.test(name)) score += 10
    if (hasWardOutput) score += 30
    if (/3\s*ward/i.test(desc)) score += 40
    if (hasChampionOutput || hasSkinOutput) score -= 20
  } else {
    if (/CHAMPION/i.test(name)) score += 10
    if (hasChampionOutput) score += 30
    if (/3\s*champion/i.test(desc)) score += 40
    if (hasSkinOutput || hasWardOutput) score -= 20
  }
  if (hasRentalOutput) score -= 30
  return score > 0 ? score : null
}

function pickRerollRecipe(recipes, kind = 'champion') {
  let best = null
  let bestScore = -Infinity
  for (const recipe of Array.isArray(recipes) ? recipes : []) {
    const score = scoreRerollRecipe(recipe, kind)
    if (score == null) continue
    if (score > bestScore) {
      best = recipe
      bestScore = score
    }
  }
  return best ? text(best.recipeName) : ''
}

async function resolveRerollRecipe(conn, sampleLootId, { request = lcuRequest, cache = null, kind = 'champion' } = {}) {
  const cacheKey = kind || 'champion'
  if (cache) {
    if (cache.rerollRecipes && cache.rerollRecipes[cacheKey]) return { ok: true, recipeName: cache.rerollRecipes[cacheKey] }
    if (cacheKey === 'champion' && cache.rerollRecipe) return { ok: true, recipeName: cache.rerollRecipe }
  }
  if (!conn || !conn.port) return { ok: false, recipeName: '', error: '未连接到游戏客户端' }
  const response = await request(conn, `/lol-loot/v1/recipes/initial-item/${encodeURIComponent(sampleLootId)}`, {
    timeout: 15000,
  })
  if (!response || response.status !== 200 || !Array.isArray(response.json)) {
    return { ok: false, recipeName: '', error: `读取三合一配方失败：${describeFailure(response)}` }
  }
  const recipeName = pickRerollRecipe(response.json, cacheKey)
  if (!recipeName) {
    return { ok: false, recipeName: '', error: `客户端没有提供可用的${rerollKindLabel(cacheKey)}三合一配方，可能游戏版本已调整玩法` }
  }
  if (cache) {
    if (!cache.rerollRecipes) cache.rerollRecipes = {}
    cache.rerollRecipes[cacheKey] = recipeName
    if (cacheKey === 'champion') cache.rerollRecipe = recipeName
  }
  return { ok: true, recipeName }
}

function addedEntries(response) {
  const added = response && response.json && response.json.added
  return Array.isArray(added) ? added : []
}

function essenceGainedFrom(response) {
  let blue = null
  let orange = null
  for (const entry of addedEntries(response)) {
    const loot = entry && entry.playerLoot ? entry.playerLoot : entry
    if (!loot) continue
    const id = text(loot.lootId) || text(loot.lootName)
    const delta = positiveInt(entry.deltaCount)
    if (id === BLUE_ESSENCE_LOOT_ID) blue = (blue || 0) + delta
    else if (id === ORANGE_ESSENCE_LOOT_ID) orange = (orange || 0) + delta
  }
  return { blue, orange }
}

function blueEssenceGainedFrom(response) {
  return essenceGainedFrom(response).blue
}

function outcomeKindFromLoot(loot) {
  if (!loot) return ''
  const type = text(loot.type).toUpperCase()
  const lootId = text(loot.lootId) || text(loot.lootName)
  if (type === 'CHAMPION' || /^CHAMPION_(?!SKIN)/i.test(lootId)) return 'champion'
  if (type === 'SKIN' || /^CHAMPION_SKIN/i.test(lootId) || /^SKIN(?!_RENTAL)/i.test(lootId)) return 'skin'
  if (type === 'WARDSKIN' || /^WARDSKIN(?!_RENTAL)/i.test(lootId)) return 'ward'
  return ''
}

function outcomeLabel(kind) {
  if (kind === 'champion') return '永久英雄'
  if (kind === 'skin') return '永久皮肤'
  if (kind === 'ward') return '永久守卫皮肤'
  return '合成产物'
}

function isRerollOutcome(loot) {
  if (!loot) return false
  const type = text(loot.type).toUpperCase()
  const lootId = text(loot.lootId) || text(loot.lootName)
  if (!type && !lootId) return false
  if (/^CURRENCY_/.test(lootId) || type === 'CURRENCY') return false
  if (['MATERIAL', 'CHEST', 'KEY', 'KEY_FRAGMENT'].includes(type)) return false
  return true
}

function isChampionOutcome(loot) {
  return isRerollOutcome(loot) && outcomeKindFromLoot(loot) === 'champion'
}

function outcomeFromLoot(loot, kindHint = '') {
  const kind = outcomeKindFromLoot(loot) || kindHint || ''
  const type = text(loot.type).toUpperCase()
  const championId = kind === 'champion' || type === CHAMPION_PERMANENT_TYPE ? championIdFrom(loot) : 0
  const status = text(loot.redeemableStatus).trim().toUpperCase()
  const name = text(loot.localizedName || loot.itemDesc || loot.lootName) || (championId ? `英雄 ${championId}` : outcomeLabel(kind))
  return {
    lootId: text(loot.lootId),
    type,
    kind,
    kindLabel: outcomeLabel(kind),
    championId: championId || null,
    name,
    owned: status ? status === OWNED_STATUS : null,
    iconPath: championIconPath(championId) || text(loot.tilePath) || text(loot.splashPath),
    fallbackIconPath: '',
  }
}

function genericOutcome(kindHint = 'champion') {
  const kind = kindHint || 'champion'
  return {
    lootId: '',
    type: kind === 'skin' ? 'SKIN' : kind === 'ward' ? 'WARDSKIN' : CHAMPION_PERMANENT_TYPE,
    kind,
    kindLabel: outcomeLabel(kind),
    championId: null,
    name: outcomeLabel(kind),
    owned: null,
    iconPath: '',
  }
}

function extractOutcomes(steps = [], beforeRaw = [], afterRaw = []) {
  const successfulRerolls = steps.filter((step) => step.type === 'reroll' && step.ok)
  if (!successfulRerolls.length) return []
  const outcomes = []
  const outcomeKinds = []
  for (const step of successfulRerolls) {
    const kind = step.kind || 'champion'
    const entries = addedEntries(step.response)
    let found = 0
    for (const entry of entries) {
      const loot = entry && entry.playerLoot ? entry.playerLoot : entry
      if (!isRerollOutcome(loot)) continue
      const quantity = Math.max(1, positiveInt(entry.deltaCount) || 1)
      for (let i = 0; i < quantity; i += 1) {
        outcomes.push(outcomeFromLoot(loot, kind))
        outcomeKinds.push(kind)
        found += 1
      }
    }
    if (!found) {
      outcomes.push(null)
      outcomeKinds.push(kind)
    }
  }

  const missing = outcomes.filter((outcome) => !outcome).length
  if (missing > 0) {
    const beforeCounts = new Map()
    for (const loot of Array.isArray(beforeRaw) ? beforeRaw : []) {
      if (!isRerollOutcome(loot)) continue
      const id = text(loot.lootId)
      beforeCounts.set(id, (beforeCounts.get(id) || 0) + positiveInt(loot.count))
    }
    const diffOutcomes = []
    for (const loot of Array.isArray(afterRaw) ? afterRaw : []) {
      if (!isRerollOutcome(loot)) continue
      const id = text(loot.lootId)
      const delta = positiveInt(loot.count) - (beforeCounts.get(id) || 0)
      for (let i = 0; i < delta; i += 1) diffOutcomes.push(outcomeFromLoot(loot))
    }
    let cursor = 0
    for (let i = 0; i < outcomes.length && cursor < diffOutcomes.length; i += 1) {
      if (!outcomes[i]) outcomes[i] = diffOutcomes[cursor++]
    }
  }

  return outcomes.map((outcome, index) => {
    if (outcome) return outcome
    return { ...genericOutcome(outcomeKinds[index]), lootId: `unknown-${index + 1}` }
  })
}

async function executePlan({ conn, plan, request = lcuRequest, onProgress = () => {}, recipeCache = null } = {}) {
  const mode = plan && plan.mode
  const result = {
    ok: false,
    status: 'failed',
    mode,
    steps: [],
    failures: [],
    total: 0,
    done: 0,
    gainedBlueEssence: 0,
    gainedOrangeEssence: 0,
    recipeName: '',
  }
  if (!plan || !plan.ok) {
    result.failures.push({ step: 0, code: 'INVALID_PLAN', message: plan && plan.errors && plan.errors[0] ? plan.errors[0].message : '没有可执行的操作' })
    return result
  }
  if (!conn || !conn.port) {
    result.failures.push({ step: 0, code: 'NO_CLIENT', message: '未连接到游戏客户端' })
    return result
  }

  if (mode === 'disenchant') {
    const total = plan.selectedCount
    result.total = total
    result.recipeName = ''
    let done = 0
    for (let i = 0; i < plan.groups.length; i += 1) {
      const group = plan.groups[i]
      const item = group.items[0]
      const current = { lootId: item.lootId, name: item.name, count: group.count }
      onProgress({ mode, done, total, unit: 'shard', current })
      if (!item.disenchantRecipeName) {
        result.failures.push({ step: i + 1, code: 'NO_RECIPE', message: `${item.name} 没有可用的分解配方`, current })
        break
      }      const path = `/lol-loot/v1/recipes/${encodeURIComponent(item.disenchantRecipeName)}/craft?repeat=${group.count}`
      const response = await request(conn, path, { method: 'POST', body: [item.lootId], timeout: 25000 })
      if (!response || response.status < 200 || response.status >= 300) {
        result.failures.push({ step: i + 1, code: 'CRAFT_FAILED', message: describeFailure(response), current })
        break
      }
      const currency = item.disenchantCurrency || 'blue'
      const gained = essenceGainedFrom(response)
      const expected = positiveInt(item.disenchantValue) * group.count
      const actual = (currency === 'orange' ? gained.orange : gained.blue) ?? expected
      const blueGain = currency === 'blue' ? actual : 0
      const orangeGain = currency === 'orange' ? actual : 0
      result.gainedBlueEssence += blueGain
      result.gainedOrangeEssence += orangeGain
      result.steps.push({
        type: 'disenchant',
        ok: true,
        index: i + 1,
        lootId: item.lootId,
        name: item.name,
        count: group.count,
        recipeName: item.disenchantRecipeName,
        currency,
        gainedBlueEssence: blueGain,
        gainedOrangeEssence: orangeGain,
        response,
      })
      done += group.count
      result.done = done
    }
    if (!result.failures.length) onProgress({ mode, done: total, total, unit: 'shard', current: null })
  } else if (mode === 'reroll') {
    const total = plan.groups.length
    result.total = total
    const recipesByKind = new Map()
    for (let i = 0; i < plan.groups.length; i += 1) {
      const group = plan.groups[i]
      const kind = group.kind || 'champion'
      const kindLabel = group.kindLabel || rerollKindLabel(kind)
      const current = { index: group.index || i + 1, kind, kindLabel, lootIds: group.lootIds, items: group.items }
      onProgress({ mode, done: i, total, unit: 'group', current })
      let recipe = recipesByKind.get(kind)
      if (!recipe) {
        const sampleLootId = group.lootIds && group.lootIds[0]
        const resolved = await resolveRerollRecipe(conn, sampleLootId, { request, cache: recipeCache, kind })
        if (!resolved.ok) {
          result.failures.push({ step: i + 1, code: 'NO_RECIPE', message: resolved.error, current, kind })
          break
        }
        recipe = resolved
        recipesByKind.set(kind, recipe)
        if (!result.recipeName) result.recipeName = recipe.recipeName
      }
      const path = `/lol-loot/v1/recipes/${encodeURIComponent(recipe.recipeName)}/craft?repeat=1`
      const response = await request(conn, path, { method: 'POST', body: group.lootIds, timeout: 25000 })
      if (!response || response.status < 200 || response.status >= 300) {
        result.failures.push({ step: i + 1, code: 'CRAFT_FAILED', message: describeFailure(response), current, lootIds: group.lootIds, kind })
        break
      }
      result.steps.push({
        type: 'reroll',
        ok: true,
        index: i + 1,
        kind,
        kindLabel,
        lootIds: group.lootIds,
        items: group.items,
        recipeName: recipe.recipeName,
        response,
      })
      result.done = i + 1
    }
    if (!result.failures.length) onProgress({ mode, done: total, total, unit: 'group', current: null })
  } else {
    result.failures.push({ step: 0, code: 'BAD_MODE', message: '未知的批量操作类型' })
    return result
  }

  result.ok = result.done === result.total && result.failures.length === 0
  result.status = result.ok ? 'completed' : result.steps.length ? 'partial' : 'failed'
  return result
}

module.exports = {
  CHAMPION_SHARD_TYPE,
  CHAMPION_PERMANENT_TYPE,
  BLUE_ESSENCE_LOOT_ID,
  normalizeShard,
  normalizeShards,
  readPlayerLoot,
  readWallet,
  refreshLoot,
  loadShards,
  scoreRerollRecipe,
  pickRerollRecipe,
  resolveRerollRecipe,
  describeFailure,
  isRerollOutcome,
  isChampionOutcome,
  outcomeKindFromLoot,
  outcomeFromLoot,
  extractOutcomes,
  executePlan,
  buildPlan,
  planFingerprint,
}
