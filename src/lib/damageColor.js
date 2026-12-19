// 本场伤害数字的热力渐变色：同队内按伤害高低分档（并列同色），
// 从低到高依次为 钢蓝 → 青 → 金 → 橙 → 亮红，保证最低与最高一眼能分开。
// 深色背景上全部保持足够亮度，不往黑色压暗。

const STOPS = [
  { t: 0, rgb: [124, 152, 184] },
  { t: 0.25, rgb: [71, 190, 201] },
  { t: 0.5, rgb: [240, 201, 92] },
  { t: 0.75, rgb: [255, 139, 66] },
  { t: 1, rgb: [255, 70, 70] }
]

export function mixDamageColor(t) {
  const pos = Math.max(0, Math.min(1, Number.isFinite(Number(t)) ? Number(t) : 0))
  let from = STOPS[0]
  let to = STOPS[STOPS.length - 1]
  for (let i = 0; i < STOPS.length - 1; i += 1) {
    if (pos >= STOPS[i].t && pos <= STOPS[i + 1].t) {
      from = STOPS[i]
      to = STOPS[i + 1]
      break
    }
  }
  const span = to.t - from.t || 1
  const k = (pos - from.t) / span
  const channel = (index) => Math.round(from.rgb[index] + (to.rgb[index] - from.rgb[index]) * k)
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`
}

// 输入一队（或一组）伤害值，返回 伤害值 → 颜色 的映射；相同伤害同色，并列最高共用最亮红。
export function buildDamageColors(values = []) {
  const unique = [...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0)
  )].sort((a, b) => a - b)
  const map = new Map()
  if (!unique.length) return map
  if (unique.length === 1) {
    map.set(unique[0], mixDamageColor(1))
    return map
  }
  const denom = unique.length - 1
  for (let i = 0; i < unique.length; i += 1) {
    map.set(unique[i], mixDamageColor(i / denom))
  }
  return map
}

export function damageColor(value, values = []) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return null
  return buildDamageColors(values).get(num) || null
}
