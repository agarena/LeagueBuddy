'use strict'

const { lcuRequest } = require('./api')
const {
  CHAMPION_SHARD_TYPE,
  DEFAULT_REROLL_SIZE,
  buildPlan,
  planFingerprint,
  summarizeItems,
} = require('./loot-plan')

const CHAMPION_PERMANENT_TYPE = 'CHAMPION'
const BLUE_ESSENCE_LOOT_ID = 'CURRENCY_champion'
const OWNED_STATUS = 'ALREADY_OWNED'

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
  if (!loot || text(loot.type).toUpperCase() !== CHAMPION_SHARD_TYPE) return null
  const count = positiveInt(loot.count)
  if (!count) return null
  const lootId = text(loot.lootId).trim()
  if (!lootId) return null
  const championId = championIdFrom(loot)
  const disenchantValue = positiveInt(loot.disenchantValue)
  const upgradeEssenceValue = positiveInt(loot.upgradeEssenceValue)
  const disenchantRecipeName = text(loot.disenchantRecipeName).trim()
  const status = text(loot.redeemableStatus).trim().toUpperCase()
  const name = text(loot.localizedName || loot.itemDesc || loot.lootName) || (championId ? `英雄 ${championId}` : lootId)
  const primaryIcon = championIconPath(championId)
  const tileImage = text(loot.tilePath) || text(loot.splashPath)
  return {
    lootId,
    name,
    championId: championId || null,
    count,
    disenchantValue: disenchantValue || null,
    disenchantRecipeName,
    upgradeEssenceValue: upgradeEssenceValue || null,
    upgradeEssenceName: text(loot.upgradeEssenceName).trim(),
    upgradeRecipeName: text(loot.upgradeRecipeName).trim(),
    owned: status ? status === OWNED_STATUS : null,
    canDisenchant: !!(disenchantValue && disenchantRecipeName),
    iconPath: primaryIcon || tileImage,
    fallbackIconPath: primaryIcon && tileImage && tileImage !== primaryIcon ? tileImage : '',
    type: CHAMPION_SHARD_TYPE,
  }
}

function normalizeShards(raw) {
  const byId = new Map()
  for (const loot of Array.isArray(raw) ? raw : []) {
    const item = normalizeShard(loot)
    if (!item) continue
    const exists = byId.get(item.lootId)
    if (exists) exists.count += item.count
    else byId.set(item.lootId, item)
  }
  return [...byId.values()].sort(
    (a, b) =>
      (a.disenchantValue || Number.MAX_SAFE_INTEGER) - (b.disenchantValue || Number.MAX_SAFE_INTEGER) ||
      (a.upgradeEssenceValue || Number.MAX_SAFE_INTEGER) - (b.upgradeEssenceValue || Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name, 'zh-Hans-CN') ||
      a.lootId.localeCompare(b.lootId)
  )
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

function scoreRerollRecipe(recipe) {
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
  const hasRentalOutput = outputNames.some((output) => /RENTAL/i.test(output))

  let score = 0
  if (/reroll|re-roll/i.test(name) || type === 'REROLL') score += 100
  if (/CHAMPION/i.test(name)) score += 10
  if (slotQuantity === DEFAULT_REROLL_SIZE) score += 60
  if (hasChampionOutput) score += 30
  if (recipe.description && /3\s*champion/i.test(recipe.description)) score += 40
  if (/forge|craft/i.test(type)) score += 20
  if (hasRentalOutput) score -= 30
  return score > 0 ? score : null
}

function pickRerollRecipe(recipes) {
  let best = null
  let bestScore = -Infinity
  for (const recipe of Array.isArray(recipes) ? recipes : []) {
    const score = scoreRerollRecipe(recipe)
    if (score == null) continue
    if (score > bestScore) {
      best = recipe
      bestScore = score
    }
  }
  return best ? text(best.recipeName) : ''
}

async function resolveRerollRecipe(conn, sampleLootId, { request = lcuRequest, cache = null } = {}) {
  if (cache && cache.rerollRecipe) return { ok: true, recipeName: cache.rerollRecipe }
  if (!conn || !conn.port) return { ok: false, recipeName: '', error: '未连接到游戏客户端' }
  const response = await request(conn, `/lol-loot/v1/recipes/initial-item/${encodeURIComponent(sampleLootId)}`, {
    timeout: 15000,
  })
  if (!response || response.status !== 200 || !Array.isArray(response.json)) {
    return { ok: false, recipeName: '', error: `读取三合一配方失败：${describeFailure(response)}` }
  }
  const recipeName = pickRerollRecipe(response.json)
  if (!recipeName) {
    return { ok: false, recipeName: '', error: '客户端没有提供可用的三合一配方，可能游戏版本已调整玩法' }
  }
  if (cache) cache.rerollRecipe = recipeName
  return { ok: true, recipeName }
}

function addedEntries(response) {
  const added = response && response.json && response.json.added
  return Array.isArray(added) ? added : []
}

function blueEssenceGainedFrom(response) {
  let sum = 0
  let found = false
  for (const entry of addedEntries(response)) {
    const loot = entry && entry.playerLoot ? entry.playerLoot : entry
    if (!loot) continue
    if (text(loot.lootId) !== BLUE_ESSENCE_LOOT_ID && text(loot.lootName) !== BLUE_ESSENCE_LOOT_ID) continue
    found = true
    sum += positiveInt(entry.deltaCount)
  }
  return found ? sum : null
}

function isChampionOutcome(loot) {
  if (!loot) return false
  const type = text(loot.type).toUpperCase()
  const lootId = text(loot.lootId)
  if (!type && !lootId) return false
  if (/^CURRENCY_/.test(lootId) || type === 'CURRENCY') return false
  return (
    type === CHAMPION_PERMANENT_TYPE ||
    type === CHAMPION_SHARD_TYPE ||
    /^CHAMPION_/i.test(lootId)
  )
}

function outcomeFromLoot(loot) {
  const championId = championIdFrom(loot)
  const status = text(loot.redeemableStatus).trim().toUpperCase()
  const name = text(loot.localizedName || loot.itemDesc || loot.lootName) || (championId ? `英雄 ${championId}` : '永久英雄')
  return {
    lootId: text(loot.lootId),
    type: text(loot.type).toUpperCase(),
    championId: championId || null,
    name,
    owned: status ? status === OWNED_STATUS : null,
    iconPath: championIconPath(championId) || text(loot.tilePath) || text(loot.splashPath),
    fallbackIconPath: '',
  }
}

function genericOutcome() {
  return { lootId: '', type: CHAMPION_PERMANENT_TYPE, championId: null, name: '永久英雄', owned: null, iconPath: '' }
}

function extractOutcomes(steps = [], beforeRaw = [], afterRaw = []) {
  const successfulRerolls = steps.filter((step) => step.type === 'reroll' && step.ok)
  if (!successfulRerolls.length) return []
  const outcomes = []
  for (const step of successfulRerolls) {
    const entries = addedEntries(step.response)
    let found = 0
    for (const entry of entries) {
      const loot = entry && entry.playerLoot ? entry.playerLoot : entry
      if (!isChampionOutcome(loot)) continue
      const quantity = Math.max(1, positiveInt(entry.deltaCount) || 1)
      for (let i = 0; i < quantity; i += 1) {
        outcomes.push(outcomeFromLoot(loot))
        found += 1
      }
    }
    if (!found) outcomes.push(null)
  }

  const missing = outcomes.filter((outcome) => !outcome).length
  if (missing > 0) {
    const beforeCounts = new Map()
    for (const loot of Array.isArray(beforeRaw) ? beforeRaw : []) {
      if (!isChampionOutcome(loot)) continue
      const id = text(loot.lootId)
      beforeCounts.set(id, (beforeCounts.get(id) || 0) + positiveInt(loot.count))
    }
    const diffOutcomes = []
    for (const loot of Array.isArray(afterRaw) ? afterRaw : []) {
      if (!isChampionOutcome(loot)) continue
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
    return { ...genericOutcome(), lootId: `unknown-${index + 1}` }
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
      }
      const path = `/lol-loot/v1/recipes/${encodeURIComponent(item.disenchantRecipeName)}/craft?repeat=${group.count}`
      const response = await request(conn, path, { method: 'POST', body: [item.lootId], timeout: 25000 })
      if (!response || response.status < 200 || response.status >= 300) {
        result.failures.push({ step: i + 1, code: 'CRAFT_FAILED', message: describeFailure(response), current })
        break
      }
      const gained = blueEssenceGainedFrom(response)
      const expected = positiveInt(item.disenchantValue) * group.count
      const actual = gained == null ? expected : gained
      result.gainedBlueEssence += actual
      result.steps.push({
        type: 'disenchant',
        ok: true,
        index: i + 1,
        lootId: item.lootId,
        name: item.name,
        count: group.count,
        recipeName: item.disenchantRecipeName,
        gainedBlueEssence: actual,
        response,
      })
      done += group.count
      result.done = done
    }
    if (!result.failures.length) onProgress({ mode, done: total, total, unit: 'shard', current: null })
  } else if (mode === 'reroll') {
    const total = plan.groups.length
    result.total = total
    const sampleLootId = plan.groups[0] && plan.groups[0].lootIds[0]
    const recipe = await resolveRerollRecipe(conn, sampleLootId, { request, cache: recipeCache })
    if (!recipe.ok) {
      result.failures.push({ step: 0, code: 'NO_RECIPE', message: recipe.error })
      return result
    }
    result.recipeName = recipe.recipeName
    for (let i = 0; i < plan.groups.length; i += 1) {
      const group = plan.groups[i]
      const current = { index: group.index || i + 1, lootIds: group.lootIds, items: group.items }
      onProgress({ mode, done: i, total, unit: 'group', current })
      const path = `/lol-loot/v1/recipes/${encodeURIComponent(recipe.recipeName)}/craft?repeat=1`
      const response = await request(conn, path, { method: 'POST', body: group.lootIds, timeout: 25000 })
      if (!response || response.status < 200 || response.status >= 300) {
        result.failures.push({ step: i + 1, code: 'CRAFT_FAILED', message: describeFailure(response), current, lootIds: group.lootIds })
        break
      }
      result.steps.push({
        type: 'reroll',
        ok: true,
        index: i + 1,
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
  isChampionOutcome,
  outcomeFromLoot,
  extractOutcomes,
  executePlan,
  buildPlan,
  planFingerprint,
}
