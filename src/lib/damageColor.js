// 本场伤害数字的“热度条读数”方案：同队内伤害从低到高，红色由灰玫瑰红
// 升温到橙红；第一名用金红渐变 + 光晕 + 加粗；数字下方细条长度 = 本人伤害 / 队内最高伤害。
// 并列同值同色，并列最高都按第一名处理；0 或无效伤害不参与分档。

export const DAMAGE_TOP_RAMP = 'linear-gradient(180deg,#ffe3a0 0%,#ff8155 52%,#ff3d3d 100%)'
export const DAMAGE_TOP_GLOW = 'rgba(255, 92, 66, 0.62)'
export const DAMAGE_TOP_BAR = 'linear-gradient(90deg,#ffd27a,#ff4d4d)'
export const DAMAGE_TOP_BAR_GLOW = 'rgba(255, 90, 60, 0.6)'

const STOPS = [
  { t: 0, rgb: [166, 107, 104] },
  { t: 0.25, rgb: [210, 115, 102] },
  { t: 0.5, rgb: [245, 122, 99] },
  { t: 0.75, rgb: [255, 154, 88] },
  { t: 1, rgb: [255, 90, 69] }
]

const WEIGHT_STEPS = [500, 600, 600, 700, 800]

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

// 输入一队（或一组）伤害值，返回 伤害值 → 展示信息 的映射：
// color(基础色)、top(是否第一名)、weight(字重)、ratio(占队内最高比例)、barFill/barGlow(细条)、ramp/glow(第一名渐变与光晕)
export function buildDamageScale(values = []) {
  const unique = [...new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0)
  )].sort((a, b) => a - b)
  const map = new Map()
  if (!unique.length) return map
  const min = unique[0]
  const max = unique[unique.length - 1]
  const n = unique.length
  unique.forEach((value, tier) => {
    const t = n === 1 ? 1 : (value - min) / (max - min)
    const top = tier === n - 1
    const step = n <= 1 ? WEIGHT_STEPS.length - 1 : Math.round((tier / (n - 1)) * (WEIGHT_STEPS.length - 1))
    const color = mixDamageColor(top ? 1 : t)
    map.set(value, {
      color,
      top,
      weight: WEIGHT_STEPS[step],
      tier,
      t,
      ratio: max > 0 ? value / max : 0,
      ramp: top ? DAMAGE_TOP_RAMP : null,
      glow: top ? DAMAGE_TOP_GLOW : null,
      barFill: top ? DAMAGE_TOP_BAR : color,
      barGlow: top ? DAMAGE_TOP_BAR_GLOW : null
    })
  })
  return map
}

export function damageColor(value, values = []) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return null
  return buildDamageScale(values).get(num) || null
}
