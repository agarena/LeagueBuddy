// Elo 实验室页面纯格式化/汇总函数（不依赖 React，便于单测）

export const ELO_SCOPES = [
  ['all', '全部'],
  ['solo', '单排'],
  ['ranked', '排位单双'],
  ['aram', '大乱斗'],
]

export const SCOPE_LABELS = Object.fromEntries(ELO_SCOPES)

export function scopeLabel(scope) {
  return SCOPE_LABELS[scope] || scope || '全部'
}

export function formatPercent(value, digits = 1) {
  if (!Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function formatPp(value) {
  if (!Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)}pp`
}

export function formatSigned(value, digits = 2) {
  if (!Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(digits)}`
}

export function formatInterval(low, high) {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return '—'
  return `${Math.round(low * 100)}%–${Math.round(high * 100)}%`
}

export function confidenceInfo(confidence) {
  if (confidence === 'strong') return { key: 'strong', label: '强信号', cls: 'strong' }
  if (confidence === 'insufficient') return { key: 'insufficient', label: '样本不足', cls: 'insufficient' }
  return { key: 'weak', label: '弱信号', cls: 'weak' }
}

export function describeFetchReason(reason) {
  const map = {
    NO_CLIENT: '未检测到客户端：仅能展示本地缓存与本人数据，连接客户端后可拉取其余 9 人近期战绩。',
    NEEDS_ELEVATION: '需要管理员权限才能连接客户端；当前仅展示本地缓存与本人数据。',
    SGP_RATE_LIMIT: '近期战绩查询过于频繁，稍后再试；已用缓存/中性值兜底。',
    BAD_FORM_DATA: '近期战绩数据格式异常，已用缓存/中性值兜底。',
    FETCH_FAILED: '部分玩家近期战绩拉取失败，已用缓存/中性值兜底。',
    PARTIAL_DATA: '部分玩家暂无近期战绩，已按 50% 中性值兜底。',
    NO_GAME: '本地库还没有可用对局。',
    NO_STORE: '还没有本地战绩档案。',
    NO_PARTICIPANTS: '该对局缺少参与者数据。',
  }
  return map[reason] || '部分玩家暂无近期战绩，已按 50% 中性值兜底。'
}

export function summarizeEntries(entries) {
  const list = Array.isArray(entries) ? entries : []
  const settled = list.filter((entry) => entry.status === 'settled')
  const pending = list.filter((entry) => entry.status === 'pending')
  const voided = list.filter((entry) => entry.status === 'void')
  const n = settled.length
  const hits = settled.filter((entry) => entry.hit).length
  const brierSum = settled.reduce((sum, entry) => sum + (Number.isFinite(entry.brier) ? entry.brier : 0), 0)
  const logLossSum = settled.reduce((sum, entry) => sum + (Number.isFinite(entry.logLoss) ? entry.logLoss : 0), 0)
  return {
    total: list.length,
    settled: n,
    pending: pending.length,
    voided: voided.length,
    hits,
    hitRate: n ? hits / n : null,
    brier: n ? brierSum / n : null,
    logLoss: n ? logLossSum / n : null,
    coinBrier: 0.25,
    coinLogLoss: Math.log(2),
  }
}

export function filterLedgerByScope(entries, scope) {
  const list = Array.isArray(entries) ? entries : []
  return list
    .filter((entry) => entry.scope === scope)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}

export function formatDateTime(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return '—'
  const d = new Date(Number(ms))
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function entryStatusInfo(entry) {
  if (!entry) return { label: '—', cls: 'pending', result: '—', detail: '—' }
  if (entry.status === 'pending') return { label: '待结算', cls: 'pending', result: '等待下一局', detail: '下一局同步后自动对账' }
  if (entry.status === 'void') return { label: '已作废', cls: 'void', result: '—', detail: entry.voidReason === 'superseded' ? '被新的预测替换' : '手动作废' }
  const win = entry.actualWin === true
  return {
    label: '已结算',
    cls: 'settled',
    result: win ? '胜' : '负',
    detail: entry.hit ? '命中' : '未命中',
    hit: !!entry.hit,
  }
}

export function describeVerdict(verdict) {
  if (verdict === 'evidence') return { label: '发现异常模式', cls: 'warn' }
  return { label: '未发现显著证据', cls: 'ok' }
}
