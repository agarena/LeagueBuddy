import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'data', 'augments.json')
const SYSTEM_PROMPT_MIN_ID = 1000

function arg(name, fallback = '') {
  const hit = process.argv.find((v) => v === `--${name}` || v.startsWith(`--${name}=`))
  if (!hit) return fallback
  if (hit.includes('=')) return hit.slice(hit.indexOf('=') + 1)
  return process.argv[process.argv.indexOf(hit) + 1] || fallback
}

const source = arg('source') || arg('input')
if (!source) {
  console.error('用法：node tools/build-augment-dict.mjs --source <LCU assets.json 或 cherry-augments.json>')
  process.exit(1)
}
const sourcePath = path.resolve(source)
const raw = JSON.parse(fs.readFileSync(sourcePath, 'utf8'))
const list = Array.isArray(raw) ? raw : raw.augments
const augmentList = Array.isArray(list) ? list : Object.entries(list || {}).map(([id, a]) => ({ id, ...(a || {}) }))

const entries = []
for (const entry of augmentList) {
  const id = Number(entry.id ?? entry.augmentId)
  const name = String(entry.name || entry.nameTRA || '').trim()
  if (!Number.isFinite(id) || id < SYSTEM_PROMPT_MIN_ID || !name) continue
  entries.push([String(id), { name, icon: entry.icon || entry.iconPath || entry.augmentSmallIconPath || null }])
}
const names = new Set()
const dup = []
for (const [, a] of entries) {
  if (names.has(a.name)) dup.push(a.name)
  names.add(a.name)
}

const appVersion = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'champion-names.json'), 'utf8')).version || null
  } catch {
    return null
  }
})()

const payload = {
  version: appVersion,
  source: 'LCU /lol-game-data/assets/v1/cherry-augments.json（海克斯大乱斗 Kiwi 池口径：id >= 1000）',
  fetchedAt: raw.fetchedAt || null,
  mode: 'aram-mayhem',
  queues: [2400, 2410, 2450],
  gameModes: ['KIWI', 'KIWI_JADE'],
  idRule: 'id >= 1000',
  count: entries.length,
  duplicateNames: dup,
  augments: Object.fromEntries(entries.sort((a, b) => Number(a[0]) - Number(b[0]))),
}
fs.writeFileSync(OUT, JSON.stringify(payload, null, 2) + '\n', 'utf8')
console.log(`[augments] ${entries.length} 条 → ${path.relative(ROOT, OUT)}；重名 ${dup.length} 组`)
if (dup.length) console.warn(`[augments] 重名：${dup.join('、')}`)
