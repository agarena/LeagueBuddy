const pad = (n) => String(n).padStart(2, '0')

export function formatStamp(date = new Date()) {
  const beijing = new Date(date.getTime() + 8 * 60 * 60 * 1000)
  return `${beijing.getUTCFullYear()}${pad(beijing.getUTCMonth() + 1)}${pad(beijing.getUTCDate())}${pad(beijing.getUTCHours())}${pad(beijing.getUTCMinutes())}`
}

export function parseStamp(value) {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const [, year, month, day, hour, minute] = match.map(Number)
  const ms = Date.parse(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+08:00`)
  return Number.isFinite(ms) ? ms : null
}

export function buildZipName(version, stamp) {
  return `LeagueBuddy-${version}-${stamp}-x64.zip`
}

export function parseZipName(name) {
  const match = /^LeagueBuddy-(\d+\.\d+\.\d+(?:[-+].+?)?)-(\d{12})-x64\.zip$/.exec(String(name || ''))
  if (!match) return null
  if (parseStamp(match[2]) == null) return null
  return { version: match[1], stamp: match[2] }
}
