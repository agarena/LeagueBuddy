'use strict'

const { normalizeText, taskDisplay } = require('./claim-text')

function clean(text, max = 70) {
  const value = normalizeText(text)
  if (value.length <= max) return value
  return value.slice(0, max - 1) + '…'
}

function fitLines(lines, max = 300) {
  let body = ''
  for (const line of lines) {
    const sep = body ? 1 : 0
    if (body.length + sep + line.length <= max) {
      body += (body ? '\n' : '') + line
      continue
    }
    const remain = max - body.length - sep
    if (remain > 1) body += (body ? '\n' : '') + line.slice(0, remain - 1) + '…'
    break
  }
  return body
}

function buildClaimNotification(result) {
  const tasks = Array.isArray(result && result.tasks) ? result.tasks : []
  const failed = tasks.filter((task) => task && !task.ok)
  const succeeded = tasks.filter((task) => task && task.ok)
  const total = tasks.length

  if (!failed.length) {
    const names = succeeded.map((task) => taskDisplay(task).name).filter(Boolean)
    return {
      title: 'LeagueBuddy 自动领取完成',
      body: total
        ? `全部 ${total} 项已完成${names.length ? `：${clean(names.join('、'), 90)}` : ''}`
        : '本次没有需要领取的项目',
      ok: true,
    }
  }

  const title = succeeded.length
    ? `自动领取完成：${succeeded.length} 项成功，${failed.length} 项失败`
    : `自动领取未完成：${failed.length} 项失败`

  const shown = failed.slice(0, 3).map((task) => taskDisplay(task))
  const groupCounts = {}
  for (const item of shown) {
    if (item.group) groupCounts[item.group] = (groupCounts[item.group] || 0) + 1
  }
  const lines = []
  let activeGroup = ''
  for (const item of shown) {
    const detail = clean(item.detail || '未确认成功', 48)
    if (item.group && groupCounts[item.group] > 1) {
      if (activeGroup !== item.group) {
        lines.push(`${item.group}：`)
        activeGroup = item.group
      }
      lines.push(`· ${clean(item.name, 24)}：${detail}`)
    } else {
      activeGroup = ''
      lines.push(`${clean(item.label, 24)}：${detail}`)
    }
  }
  if (failed.length > 3) lines.push(`另有 ${failed.length - 3} 项失败，点击查看详情`)
  if (succeeded.length) lines.push(`其余 ${succeeded.length} 项已完成`)
  return {
    title,
    body: fitLines(lines, 300),
    ok: false,
  }
}

module.exports = { buildClaimNotification }
