// 顶栏全局刷新状态：各数据源的刷新频率 + 最近一次刷新时间与结果。
// 页面在每次读取完成后调用 reportRefresh(source, { ok, note })，App 悬停刷新按钮时展示。

export const REFRESH_SOURCES = [
  { key: 'collection', label: '藏品与图鉴', frequency: '连接客户端时自动同步 · 手动刷新' },
  { key: 'skins', label: '皮肤商城', frequency: '打开/切页自动读取 · 手动刷新' },
  { key: 'loot', label: '战利品', frequency: '切到本页超过 60 秒自动读取 · 手动刷新' },
  { key: 'claim', label: '每日签到', frequency: '打开签到面板/全局刷新时读取' },
  { key: 'blueEssence', label: '蓝色精粹商城', frequency: '切到本页自动读取 · 手动刷新' },
  { key: 'stats', label: '战绩', frequency: '进页自动同步 · 每局结束自动同步 · 手动刷新' },
  { key: 'plans', label: '方案', frequency: '打开方案弹窗/全局刷新时读取' },
]

const listeners = new Set()
let latest = {}

export function reportRefresh(source, patch = {}) {
  const key = String(source || '').trim()
  if (!key) return null
  const entry = { source: key, at: Date.now(), ok: true, note: '', ...(patch && typeof patch === 'object' ? patch : {}) }
  latest = { ...latest, [key]: entry }
  for (const fn of Array.from(listeners)) {
    try { fn(entry, { ...latest }) } catch { /* ignore */ }
  }
  return entry
}

export function getRefreshSnapshot() {
  return { ...latest }
}

export function subscribeRefresh(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

export function formatRefreshTime(ms, now = Date.now()) {
  const t = Number(ms) || 0
  if (!t) return '从未刷新'
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return '从未刷新'
  const n = new Date(now)
  const clock = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return `今天 ${clock}`
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${clock}`
}
