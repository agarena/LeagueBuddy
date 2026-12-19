export const AVATAR_FALLBACK =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b3340"/><stop offset="1" stop-color="#09121a"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><path d="M32 9l18 10.5v18L32 55 14 37.5v-18z" fill="none" stroke="#4d7a86" stroke-width="2"/><path d="M21 30c0-7 5-11 11-11s11 4 11 11v4l-5 8H26l-5-8z" fill="#9fb9c1" opacity=".72"/><rect x="25" y="30" width="14" height="4" rx="2" fill="#0a1720"/><path d="M32 39l-3 7h6z" fill="#0a1720" opacity=".65"/></svg>'
  )

export function resolveAvatarSrc(path) {
  const value = String(path || '').trim()
  if (!value) return ''
  if (/^(https?:|data:|blob:|\.{1,2}\/)/i.test(value)) return value
  return 'lcu://' + encodeURI(value.replace(/^\/+/, ''))
}

export function avatarCandidates(item) {
  if (!item) return []
  const seen = new Set()
  const out = []
  for (const raw of [item.iconPath, item.fallbackIconPath]) {
    const src = resolveAvatarSrc(raw)
    if (!src || seen.has(src)) continue
    seen.add(src)
    out.push(src)
  }
  return out
}
