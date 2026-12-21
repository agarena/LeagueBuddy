import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW = path.join(ROOT, 'knowledge', 'export', 'knowledge.json')
const OUT = path.join(ROOT, 'data', 'knowledge.json')
const REPORT = path.join(ROOT, 'knowledge', 'data', 'resolution-report.json')
const ALIASES = path.join(ROOT, 'knowledge', 'data', 'aliases.json')

function arg(name, fallback = '') {
  const hit = process.argv.find((v) => v === `--${name}` || v.startsWith(`--${name}=`))
  if (!hit) return fallback
  if (hit.includes('=')) return hit.slice(hit.indexOf('=') + 1)
  return process.argv[process.argv.indexOf(hit) + 1] || fallback
}

const rawPath = path.resolve(arg('raw', RAW))
const outPath = path.resolve(arg('out', OUT))
const reportPath = path.resolve(arg('report', REPORT))
const strict = process.argv.includes('--strict')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function norm(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s·•・]/g, '')
}

function writeJson(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 1) + '\n', 'utf8')
  fs.renameSync(tmp, file)
}

const champions = readJson(path.join(ROOT, 'data', 'champion-names.json'))
const itemsDoc = readJson(path.join(ROOT, 'data', 'item-stats.json'))
const augmentsDoc = readJson(path.join(ROOT, 'data', 'augments.json'))
const raw = readJson(rawPath)
const aliasesRaw = fs.existsSync(ALIASES) ? readJson(ALIASES) : {}

function buildChampionIndex(doc) {
  const index = new Map()
  const byId = new Map()
  for (const [idKey, officialName] of Object.entries(doc.names || {})) {
    const id = Number(idKey)
    if (!Number.isFinite(id)) continue
    const record = { riotId: id, canonicalName: String(officialName) }
    byId.set(id, record)
    const names = [officialName, doc.titles?.[idKey], doc.aliases?.[idKey]]
    for (const name of names) {
      const key = norm(name)
      if (!key) continue
      if (!index.has(key)) index.set(key, record)
    }
  }
  return { index, byId }
}

function chooseItemId(ids) {
  const sorted = [...ids].sort((a, b) => a - b)
  const core = sorted.find((id) => id < 100000)
  return core ?? sorted[0]
}

function buildItemIndex(doc) {
  const byName = new Map()
  for (const [idKey, item] of Object.entries(doc.items || {})) {
    const id = Number(idKey)
    const name = String(item?.name || '').trim()
    if (!Number.isFinite(id) || !name) continue
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(id)
  }
  const index = new Map()
  for (const [name, ids] of byName) {
    const id = chooseItemId(ids)
    const key = norm(name)
    if (key) index.set(key, { riotId: id, canonicalName: name, candidateIds: [...ids].sort((a, b) => a - b) })
  }
  return { index, byName }
}

function buildAugmentIndex(doc) {
  const index = new Map()
  for (const [idKey, aug] of Object.entries(doc.augments || {})) {
    const id = Number(idKey)
    const name = String(aug?.name || '').trim()
    if (!Number.isFinite(id) || !name) continue
    const key = norm(name)
    if (!key) continue
    if (index.has(key)) throw new Error(`augments.json 存在重名：${name}`)
    index.set(key, { riotId: id, canonicalName: name })
  }
  return { index }
}

const indexes = {
  champion: buildChampionIndex(champions),
  item: buildItemIndex(itemsDoc),
  hextech: buildAugmentIndex(augmentsDoc),
}

function applyAlias(name, type) {
  let current = String(name ?? '').trim()
  const seen = new Set()
  for (let i = 0; i < 6; i += 1) {
    const next = aliasesRaw[`${type}:${current}`] ?? aliasesRaw[current]
    if (!next) break
    const target = String(next).trim()
    if (!target || target === current || seen.has(target)) break
    seen.add(current)
    current = target
  }
  return current
}

function resolveEntity(type, name) {
  if (!indexes[type]) return { status: 'not_applicable', riotId: null, canonicalName: null, resolvedType: type }
  const rawName = String(name ?? '').trim()
  const aliased = applyAlias(rawName, type)
  const candidates = aliased === rawName ? [rawName] : [aliased, rawName]
  for (const candidate of candidates) {
    const hit = indexes[type].index.get(norm(candidate))
    if (hit) {
      return {
        status: 'matched',
        resolvedType: type,
        riotId: hit.riotId,
        canonicalName: hit.canonicalName,
        aliasApplied: aliased !== rawName,
      }
    }
  }
  // 解析结果偶尔会把类型标错（例如把装备标成 hextech，把升级类海克斯标成 item）：仅当名称在另一本字典中唯一命中时纠正类型。
  const crossHits = []
  for (const otherType of Object.keys(indexes)) {
    if (otherType === type) continue
    for (const candidate of candidates) {
      const hit = indexes[otherType].index.get(norm(candidate))
      if (hit) crossHits.push({ resolvedType: otherType, ...hit })
    }
  }
  const distinct = [...new Map(crossHits.map((h) => [h.resolvedType + ':' + h.riotId, h])).values()]
  if (distinct.length === 1) {
    return {
      status: 'matched',
      resolvedType: distinct[0].resolvedType,
      riotId: distinct[0].riotId,
      canonicalName: distinct[0].canonicalName,
      aliasApplied: aliased !== rawName,
      typeCorrected: true,
    }
  }
  return { status: 'unresolved', resolvedType: type, riotId: null, canonicalName: null, aliasApplied: aliased !== rawName }
}

const facts = []
const unresolved = new Map()
const resolvedByType = { champion: 0, item: 0, hextech: 0 }
const totalByType = { champion: 0, item: 0, hextech: 0 }
const seenUids = new Map()
const verdicts = {}
const typeCorrections = {}

for (const f of raw.facts || []) {
  const baseUid = crypto
    .createHash('sha1')
    .update(`${f.bvid}|${f.t_start}|${f.t_end}|${f.claim}`)
    .digest('hex')
    .slice(0, 16)
  const count = seenUids.get(baseUid) || 0
  seenUids.set(baseUid, count + 1)
  const uid = count ? `${baseUid}-${count + 1}` : baseUid

  const entities = []
  for (const e of f.entities || []) {
    const res = resolveEntity(e.type, e.name)
    const effectiveType = res.resolvedType || e.type
    if (totalByType[effectiveType] != null) {
      totalByType[effectiveType] += 1
      if (res.status === 'matched') resolvedByType[effectiveType] += 1
    }
    if (res.typeCorrected) {
      const key = `${e.type}->${res.resolvedType}`
      typeCorrections[key] = (typeCorrections[key] || 0) + 1
    }
    if (res.status === 'unresolved') {
      const key = `${e.type}:${e.name}`
      const entry = unresolved.get(key) || {
        type: e.type,
        name: e.name,
        aliasTarget: res.aliasApplied ? applyAlias(e.name, e.type) : null,
        refs: 0,
        sample_claim: f.claim,
      }
      entry.refs += 1
      unresolved.set(key, entry)
    }
    entities.push({
      type: effectiveType,
      role: e.role,
      name: e.name,
      name_raw: e.name_raw || e.name,
      canonical_name: res.canonicalName,
      riot_id: res.riotId,
      id_key: res.riotId != null ? `${effectiveType}:${res.riotId}` : null,
      id_status: res.status,
      ...(res.typeCorrected ? { source_type: e.type } : {}),
    })
  }

  verdicts[f.verdict] = (verdicts[f.verdict] || 0) + 1
  facts.push({
    uid,
    bvid: f.bvid,
    upload_date: f.upload_date,
    t_start: f.t_start,
    t_end: f.t_end,
    t_url: f.t_url,
    verdict: f.verdict,
    claim: f.claim,
    detail: f.detail || '',
    numbers: f.numbers || '',
    confidence: f.confidence || null,
    needs_review: f.needs_review === 1 || f.needs_review === true,
    entities,
  })
}

const unresolvedList = [...unresolved.values()].sort((a, b) => b.refs - a.refs || a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'zh'))
const unresolvedTypeCounts = {}
for (const u of unresolvedList) unresolvedTypeCounts[u.type] = (unresolvedTypeCounts[u.type] || 0) + 1
const unresolvedRefCounts = {}
for (const u of unresolvedList) unresolvedRefCounts[u.type] = (unresolvedRefCounts[u.type] || 0) + u.refs

const payload = {
  schema_version: 1,
  generated_at: new Date().toISOString(),
  scope: {
    mode: 'aram-mayhem',
    label: '海克斯大乱斗',
    queues: [2400, 2410, 2450],
    gameModes: ['KIWI', 'KIWI_JADE'],
  },
  source: {
    pipeline: 'knowledge',
    raw_generated_at: raw.generated_at || null,
    dict_version: champions.version || null,
    augment_dict_count: Object.keys(augmentsDoc.augments || {}).length,
  },
  stats: {
    facts: facts.length,
    facts_needs_review: facts.filter((f) => f.needs_review).length,
    verdicts,
    entity_refs: { total: totalByType, resolved: resolvedByType, unresolved: unresolvedRefCounts },
    type_corrections: typeCorrections,
    unresolved_unique: unresolvedTypeCounts,
  },
  facts,
}

writeJson(outPath, payload)
writeJson(path.join(ROOT, 'data', 'knowledge-aliases.json'), aliasesRaw)

const report = {
  generated_at: payload.generated_at,
  summary: {
    facts: facts.length,
    entity_refs: { total: totalByType, resolved: resolvedByType, unresolved: unresolvedRefCounts },
    type_corrections: typeCorrections,
    unresolved_unique: unresolvedTypeCounts,
  },
  unresolved: unresolvedList,
}
writeJson(reportPath, report)

console.log(
  `[knowledge] facts ${facts.length} → ${path.relative(ROOT, outPath)}；` +
    `实体引用 已解析 ${Object.values(resolvedByType).reduce((a, b) => a + b, 0)}/${Object.values(totalByType).reduce((a, b) => a + b, 0)}` +
    `（未解析 ${unresolvedList.length} 个名称 / ${unresolvedList.reduce((a, b) => a + b.refs, 0)} 处引用，明细 ${path.relative(ROOT, reportPath)}）`
)
if (strict && unresolvedList.length) process.exit(2)
