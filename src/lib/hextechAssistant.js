export const VERDICT_ORDER = ['联动生效', '条件生效', '数值实测', '玩法技巧', '机制说明', '版本变动', '不触发', 'bug']

const VERDICT_TONES = {
  联动生效: 'good',
  条件生效: 'info',
  数值实测: 'info',
  玩法技巧: 'ivory',
  机制说明: 'muted',
  版本变动: 'warn',
  不触发: 'warn',
  bug: 'bad',
}

const RISK_VERDICTS = new Set(['bug', '不触发', '版本变动'])

const VERDICT_WEIGHT = {
  联动生效: 0,
  条件生效: 1,
  数值实测: 2,
  玩法技巧: 3,
  机制说明: 4,
  版本变动: 5,
  不触发: 6,
  bug: 7,
}

export function verdictTone(verdict) {
  return VERDICT_TONES[verdict] || 'muted'
}

export function matchedCount(fact) {
  if (!fact) return 0
  if (Number.isFinite(Number(fact.matched_count))) return Number(fact.matched_count)
  return Array.isArray(fact.matched_entities) ? fact.matched_entities.length : 0
}

export function isRiskFact(fact) {
  if (!fact) return false
  if (fact.needs_review === true) return true
  return RISK_VERDICTS.has(fact.verdict)
}

export function factEntityKeys(fact) {
  const keys = new Set()
  for (const entity of (fact && fact.entities) || []) {
    if (entity && entity.id_key && entity.role !== 'context') keys.add(entity.id_key)
  }
  for (const entity of (fact && fact.matched_entities) || []) {
    if (entity && entity.id_key) keys.add(entity.id_key)
  }
  return keys
}

function riskRank(fact) {
  if (fact.needs_review && !RISK_VERDICTS.has(fact.verdict)) return 3
  if (fact.verdict === 'bug') return 0
  if (fact.verdict === '不触发') return 1
  if (fact.verdict === '版本变动') return 2
  return 4
}

function recommendRank(fact) {
  const weight = VERDICT_WEIGHT[fact.verdict] != null ? VERDICT_WEIGHT[fact.verdict] : 9
  return fact.needs_review ? weight + 10 : weight
}

function byDate(a, b) {
  if (a.upload_date === b.upload_date) return (a.t_start || 0) - (b.t_start || 0)
  return a.upload_date < b.upload_date ? 1 : -1
}

export function classifyFacts(facts) {
  const risks = []
  const recommends = []
  const singles = []
  for (const fact of Array.isArray(facts) ? facts : []) {
    if (!fact) continue
    const count = matchedCount(fact)
    if (count >= 2) {
      if (isRiskFact(fact)) risks.push(fact)
      else recommends.push(fact)
    } else if (count === 1) {
      singles.push(fact)
    }
  }
  risks.sort((a, b) => riskRank(a) - riskRank(b) || byDate(a, b))
  recommends.sort((a, b) => recommendRank(a) - recommendRank(b) || (matchedCount(b) - matchedCount(a)) || byDate(a, b))
  singles.sort((a, b) => Number(!!a.needs_review) - Number(!!b.needs_review) || recommendRank(a) - recommendRank(b) || byDate(a, b))
  return { risks, recommends, singles }
}

export function formatGameTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function factSourceUrl(fact) {
  if (!fact) return ''
  if (fact.t_url) return String(fact.t_url)
  if (fact.bvid) return `https://www.bilibili.com/video/${fact.bvid}`
  return ''
}

export function confidenceLabel(value) {
  if (value === 'high') return '高可信'
  if (value === 'medium') return '中等'
  if (value === 'low') return '待观察'
  return ''
}
