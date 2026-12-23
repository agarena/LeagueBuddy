const DEFAULT_ACTIONS = { signin: true, chest: true, missions: true, grants: true, events: true, shop: false }

export function normalizeCheckinConfig(input) {
  const src = input && typeof input === 'object' ? input : {}
  const actionsSrc = src.actions && typeof src.actions === 'object' ? src.actions : {}
  const actions = {}
  for (const key of Object.keys(DEFAULT_ACTIONS)) {
    actions[key] = actionsSrc[key] == null ? DEFAULT_ACTIONS[key] : !!actionsSrc[key]
  }
  const idsSrc = src.categoryIds && typeof src.categoryIds === 'object' ? src.categoryIds : {}
  const categoryIds = {}
  for (const item of GAME_CATEGORIES) {
    const list = Array.isArray(idsSrc[item.key]) ? idsSrc[item.key].map((id) => String(id)).filter(Boolean) : []
    categoryIds[item.key] = actions[item.key] ? [...new Set(list)] : []
  }
  return { version: 1, enabled: !!src.enabled, actions, categoryIds, updatedAt: src.updatedAt || null }
}

export const GAME_CATEGORIES = [
  { key: 'grants', label: '奖励', hint: '奖励中心里等待选择的奖励' },
  { key: 'missions', label: '任务', hint: '客户端任务里等待选择的奖励' },
  { key: 'events', label: '事件中心', hint: '活动通行证或活动里尚未领取的奖励' },
]

const BENIGN_RE = /(已达兑换上限|已达上限|到达上限|已兑换上限|余额不足|钱不够|已领完|已领取|已经领取|今日已签|已签，跳过|已无可领取|已无|没有可领取|没有可领取的档位|未解锁|没有可兑换数量|无可兑换|次数已用完|限购|sold out)/i

// 成功、已签过、达到上限、余额不足都算完成；只有其他报错才算失败
export function classifyTask(task) {
  if (!task) return { status: 'fail', done: false, summary: '' }
  const summary = String(task.summary || '')
  if (task.ok || task.skipped || BENIGN_RE.test(summary)) return { status: 'done', done: true, summary }
  return { status: 'fail', done: false, summary }
}

export function summarizeRun(tasks = []) {
  const rows = (Array.isArray(tasks) ? tasks : []).map((task) => {
    const verdict = classifyTask(task)
    return { ...task, done: verdict.done, failed: !verdict.done, status: verdict.status, summary: verdict.summary }
  })
  const failed = rows.filter((row) => row.failed)
  return {
    rows,
    total: rows.length,
    done: rows.length - failed.length,
    failed: failed.length,
    failures: failed,
  }
}

export function categorySelection(config) {
  const cfg = normalizeCheckinConfig(config)
  const out = {}
  for (const item of GAME_CATEGORIES) {
    if (cfg.actions[item.key] && cfg.categoryIds[item.key].length) out[item.key] = cfg.categoryIds[item.key].slice()
  }
  return out
}

export function categoryState(config, key, items = []) {
  const cfg = normalizeCheckinConfig(config)
  const enabled = !!cfg.actions[key]
  const ids = cfg.categoryIds[key] || []
  const all = enabled && ids.length === 0
  const selectedIds = enabled ? ids : []
  const itemIds = (items || []).map((item) => String(item.id))
  const selectedPresent = all ? itemIds.length : itemIds.filter((id) => selectedIds.includes(id)).length
  return {
    enabled,
    all,
    selectedIds,
    checked: all || selectedPresent > 0,
    indeterminate: enabled && !all && selectedPresent > 0,
    selectedPresent,
    itemCount: itemIds.length,
  }
}

export function toggleCategory(config, key, items = []) {
  const cfg = normalizeCheckinConfig(config)
  const state = categoryState(cfg, key, items)
  const next = { ...cfg, actions: { ...cfg.actions }, categoryIds: { ...cfg.categoryIds } }
  if (state.all) {
    next.actions[key] = false
    next.categoryIds[key] = []
  } else {
    next.actions[key] = true
    next.categoryIds[key] = []
  }
  return next
}

export function toggleCategoryItem(config, key, id, checked, items = []) {
  const cfg = normalizeCheckinConfig(config)
  const state = categoryState(cfg, key, items)
  const target = String(id)
  const itemIds = (items || []).map((item) => String(item.id))
  const next = { ...cfg, actions: { ...cfg.actions }, categoryIds: { ...cfg.categoryIds } }
  let ids
  if (state.all) {
    // 从「整个大类全领」改成只领部分：取消勾选的那项不再领，其余保持勾选
    ids = checked ? [] : itemIds.filter((item) => item !== target)
  } else {
    const set = new Set(state.selectedIds)
    if (checked) set.add(target)
    else set.delete(target)
    ids = [...set]
  }
  if (!ids.length) {
    next.actions[key] = false
    next.categoryIds[key] = []
  } else {
    next.actions[key] = true
    next.categoryIds[key] = ids
  }
  return next
}
