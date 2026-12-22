import claimText from '../../core/claim-text.js'

export function formatNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—'
}

export function currencyLabel(currency) {
  return currency === 'gold' ? '赏金' : '赏银'
}


export function moveListItem(items = [], from, to) {
  const list = Array.isArray(items) ? items.slice() : []
  const a = Number(from)
  const b = Number(to)
  if (!Number.isInteger(a) || !Number.isInteger(b)) return list
  if (a < 0 || a >= list.length || b < 0 || b >= list.length || a === b) return list
  const [moved] = list.splice(a, 1)
  list.splice(b, 0, moved)
  return list
}

export function buildAutoExchangeCost(rows = [], shopItems = []) {
  let silver = 0
  let gold = 0
  let count = 0
  for (const row of rows || []) {
    if (!row) continue
    const item = (shopItems || []).find((x) => Number(x.goodsId) === Number(row.goodsId))
    if (!item) continue
    const quantity = Math.max(1, Math.floor(Number(row.quantity) || 1))
    count += 1
    if (item.currency === 'gold') gold += Number(item.price || 0) * quantity
    else silver += Number(item.price || 0) * quantity
  }
  return { silver, gold, count }
}

export function fragmentProgress(count, need) {
  const target = Number(need) || 1
  const current = Math.max(0, Number(count) || 0)
  return { current, target, percent: Math.min(100, Math.round((current / target) * 100)), ready: current >= target }
}

export function sortFragments(items = []) {
  return [...items].sort((a, b) => {
    const aOwned = a && a.targetOwnedKnown && a.targetOwned ? 1 : 0
    const bOwned = b && b.targetOwnedKnown && b.targetOwned ? 1 : 0
    if (aOwned !== bOwned) return aOwned - bOwned
    const countDiff = (Number(b && b.count) || 0) - (Number(a && a.count) || 0)
    if (countDiff) return countDiff
    const needDiff = (Number(a && a.need) || 0) - (Number(b && b.need) || 0)
    if (needDiff) return needDiff
    return String((a && a.code) || '').localeCompare(String((b && b.code) || ''))
  })
}

export function resolveGameIconSrc(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (/^(https?:|data:|blob:|lcu:|\.{1,2}\/)/i.test(raw)) return raw
  return 'lcu://' + encodeURI(raw.replace(/^\/+/, ''))
}

export function gameItemIcons(item) {
  const out = []
  const seen = new Set()
  const push = (value) => {
    const src = resolveGameIconSrc(value)
    if (!src || seen.has(src)) return
    seen.add(src)
    out.push(src)
  }
  if (item && item.icon) push(item.icon)
  for (const reward of (item && item.rewards) || []) {
    if (reward && typeof reward === 'object') push(reward.icon)
  }
  return out
}

export function goodsQuantityLimit(item) {
  if (!item || !item.exchangeable) return 0
  return Math.max(0, Number(item.limitLeft) || 0)
}

export function clampQuantity(item, quantity) {
  const limit = goodsQuantityLimit(item)
  if (!limit) return 0
  return Math.min(limit, Math.max(1, Math.floor(Number(quantity) || 1)))
}

export function buildShopCost(items = [], quantities = new Map()) {
  let silver = 0
  let gold = 0
  let count = 0
  const selections = []
  for (const item of items) {
    if (!quantities || !quantities.has(Number(item.goodsId))) continue
    const quantity = clampQuantity(item, quantities.get(Number(item.goodsId)))
    if (!quantity) continue
    count += 1
    if (item.currency === 'gold') gold += Number(item.price || 0) * quantity
    else silver += Number(item.price || 0) * quantity
    selections.push({ goodsId: Number(item.goodsId), name: item.name, quantity })
  }
  return { silver, gold, count, selections }
}

export function countClaimable(data) {
  if (!data) return 0
  let count = 0
  if (data.signin && data.signin.ok) {
    if (!data.signin.signedToday) count += 1
    count += (data.signin.tiers || []).filter((tier) => tier.claimable).length
  }
  if (data.chest && data.chest.ok && data.chest.claimable) count += 1
  const game = data.gameClaims || {}
  for (const key of ['missions', 'grants', 'events']) {
    const section = game[key]
    if (section && section.available) count += (section.items || []).length
  }
  return count
}

export function accountLabel(data) {
  const kind = data && data.credential && data.credential.kind
  if (kind === 'wx') return '微信登录'
  if (kind === 'qq') return 'QQ 登录'
  return '未取得登录态'
}

export function splitTasksByCategory(tasks = []) {
  const groups = { free: [], game: [], shop: [] }
  for (const task of tasks) {
    if (['signin', 'tiers', 'chest'].includes(task.category)) groups.free.push(task)
    else if (task.category === 'shop') groups.shop.push(task)
    else groups.game.push(task)
  }
  return groups
}

export function taskDisplay(task) {
  return claimText.taskDisplay(task)
}
