// 本场伤害数字的红阶：以同队最高伤害为 100%，按比例从灰玫瑰红渐变到鲜亮红。
// 深色背景上不往黑色压暗，而是提高饱和度与亮度，保证低值仍可读、高值更醒目。

const STOPS = [
  { t: 0, rgb: [183, 118, 122] },
  { t: 0.5, rgb: [233, 112, 107] },
  { t: 1, rgb: [255, 62, 62] }
]

export function damageRatio(value, max) {
  const v = Number(value)
  const m = Number(max)
  if (!Number.isFinite(v) || !Number.isFinite(m) || v <= 0 || m <= 0) return 0
  return Math.max(0, Math.min(1, v / m))
}

export function mixDamageColor(ratio) {
  const t = Math.max(0, Math.min(1, Number.isFinite(Number(ratio)) ? Number(ratio) : 0))
  let from = STOPS[0]
  let to = STOPS[STOPS.length - 1]
  for (let i = 0; i < STOPS.length - 1; i += 1) {
    if (t >= STOPS[i].t && t <= STOPS[i + 1].t) {
      from = STOPS[i]
      to = STOPS[i + 1]
      break
    }
  }
  const span = to.t - from.t || 1
  const k = (t - from.t) / span
  const channel = (index) => Math.round(from.rgb[index] + (to.rgb[index] - from.rgb[index]) * k)
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`
}

export function damageColor(value, max) {
  const v = Number(value)
  const m = Number(max)
  if (!Number.isFinite(v) || !Number.isFinite(m) || v <= 0 || m <= 0) return null
  return mixDamageColor(damageRatio(v, m))
}
