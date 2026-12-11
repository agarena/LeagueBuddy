'use strict'

const pad = (n) => String(n).padStart(2, '0')

function toISO(y, m, d) {
  if (!y || !m || !d) return null
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  if (y < 2000 || y > 2100) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

function extractDeadline(text) {
  const src = String(text || '')
  if (!src.trim()) return null

  const found = []

  const reFull = /(\d{4})\s*[年\-\/\.]\s*(\d{1,2})\s*[月\-\/\.]\s*(\d{1,2})\s*[日号]?/g
  let m
  let stripped = src
  while ((m = reFull.exec(src)) !== null) {
    const iso = toISO(Number(m[1]), Number(m[2]), Number(m[3]))
    if (iso) found.push(iso)

    stripped = stripped.replace(m[0], '\u0000'.repeat(m[0].length))
  }

  const reNoYear = /(?:^|[^\d\u0000])(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g
  const now = new Date()
  while ((m = reNoYear.exec(stripped)) !== null) {
    const mon = Number(m[1])
    const day = Number(m[2])
    const y = now.getFullYear()
    let iso = toISO(y, mon, day)
    if (!iso) continue

    const cmp = new Date(iso + 'T23:59:59')
    if (cmp < now) iso = toISO(y + 1, mon, day)
    if (iso) found.push(iso)
  }

  if (!found.length) return null

  found.sort()
  return found[found.length - 1]
}

function humanDeadline(iso) {
  if (!iso) return '无'
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return iso
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`
}

module.exports = { extractDeadline, humanDeadline }
