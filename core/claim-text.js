'use strict'

// 统一整理领取任务文案：标签里已经带了对象名（如「赏金魄罗商店·某商品」），
// 说明里又重复一次对象名时，只保留说明本身，界面和系统通知共用。

const PREFIX_RE = /^(赏金[魄瑰]罗商店|任务|奖励|事件中心)[·・]\s*(.+)$/
const TIER_RE = /^喜庆魄罗礼物(第\s*\d+\s*天档)$/
const LEAD_SEP_RE = /^[\s:：\-—–·,，、。]+/
const LEAD_CONT_RE = /^(已|未|领取|兑换|失败|成功|跳过|不在|没有|无法|余额|限购)/

function normalizeText(value) {
  return String(value == null ? '' : value)
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

function splitTaskLabel(rawLabel) {
  const label = normalizeText(rawLabel)
  const prefixed = PREFIX_RE.exec(label)
  if (prefixed) return { label, group: prefixed[1], subject: prefixed[2].trim() }
  const tier = TIER_RE.exec(label)
  if (tier) return { label, group: '喜庆魄罗礼物', subject: tier[1] }
  return { label, group: '', subject: label }
}

function stripDuplicateSummary(rawSummary, subject, label) {
  const summary = normalizeText(rawSummary)
  if (!summary) return ''
  const candidates = [label, subject].filter(Boolean).sort((a, b) => b.length - a.length)
  for (const candidate of candidates) {
    if (summary === candidate) return summary
    if (!summary.startsWith(candidate)) continue
    const rest = summary.slice(candidate.length)
    if (LEAD_SEP_RE.test(rest)) {
      const trimmed = rest.replace(LEAD_SEP_RE, '')
      if (trimmed) return trimmed
    } else if (LEAD_CONT_RE.test(rest)) {
      return rest
    }
  }
  for (const candidate of [subject, label].filter(Boolean)) {
    for (const mark of ['：', ':']) {
      const suffix = mark + candidate
      if (!summary.endsWith(suffix)) continue
      const cut = summary.slice(0, summary.length - suffix.length).trim()
      if (cut) return cut
    }
  }
  return summary
}

function taskDisplay(task) {
  const rawLabel = task && (task.label || task.title)
  const { label: normalizedLabel, group, subject } = splitTaskLabel(rawLabel)
  const label = normalizedLabel || '未命名任务'
  const rawSummary = normalizeText(task && task.summary)
  const detail = rawSummary ? stripDuplicateSummary(rawSummary, subject || label, label) : ''
  const name = subject || label
  return {
    label,
    group,
    name,
    detail,
    line: detail ? `${label}：${detail}` : label,
  }
}

module.exports = {
  normalizeText,
  splitTaskLabel,
  stripDuplicateSummary,
  taskDisplay,
}
