export function formatPercent(value, digits = 1) {
  if (!Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function formatSignedPercentPoints(diff, digits = 1) {
  if (!Number.isFinite(diff)) return '—'
  const points = diff * 100
  const sign = points > 0 ? '+' : points < 0 ? '−' : ''
  return `${sign}${Math.abs(points).toFixed(digits)} 个百分点`
}

export function formatDeltaText(diff) {
  if (!Number.isFinite(diff)) return { text: '—', direction: 'flat' }
  const points = Math.round(diff * 1000) / 10
  const direction = points > 0.05 ? 'up' : points < -0.05 ? 'down' : 'flat'
  const sign = points > 0 ? '+' : points < 0 ? '−' : '±'
  return { text: `${sign}${Math.abs(points).toFixed(1)} 个百分点`, direction }
}

export function formatCount(value) {
  if (!Number.isFinite(Number(value))) return '—'
  return Number(value).toLocaleString('zh-CN')
}

export function sampleLevelOf(games) {
  const n = Number(games) || 0
  if (n >= 100) return { key: 'ok', label: '样本充足' }
  if (n >= 30) return { key: 'ok', label: '可参考' }
  if (n >= 10) return { key: 'low', label: '样本偏少' }
  if (n > 0) return { key: 'bad', label: '样本很小' }
  return { key: 'empty', label: '无样本' }
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

export function formatDateDot(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value) || value <= 0) return '—'
  const d = new Date(value)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function formatDateTimeShort(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value) || value <= 0) return '—'
  const d = new Date(value)
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatDateRange(start, end) {
  if (!Number.isFinite(Number(start)) || !Number.isFinite(Number(end))) return '—'
  return `${formatDateDot(start)} → ${formatDateDot(end)}`
}

export function modeWindowStatus(count, cap = 1000) {
  const n = Number(count) || 0
  if (n >= cap) return { label: `最近 ${cap} 场已满`, tone: 'ok', complete: true }
  if (n > 0) return { label: `已收录 ${n}/${cap} 场`, tone: n < 30 ? 'bad' : 'low', complete: false }
  return { label: '暂无有效对局', tone: 'empty', complete: false }
}
