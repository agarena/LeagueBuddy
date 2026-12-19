'use strict'

function clean(text, max = 70) {
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  if (value.length <= max) return value
  return value.slice(0, max - 1) + '…'
}

function buildClaimNotification(result) {
  const tasks = Array.isArray(result && result.tasks) ? result.tasks : []
  const failed = tasks.filter((task) => task && !task.ok)
  const succeeded = tasks.filter((task) => task && task.ok)
  const total = tasks.length

  if (!failed.length) {
    const names = succeeded.map((task) => task.label).filter(Boolean)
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
  const lines = failed.slice(0, 3).map((task) => `${clean(task.label || '未命名任务', 24)}：${clean(task.summary || '未确认成功', 48)}`)
  if (failed.length > 3) lines.push(`另有 ${failed.length - 3} 项失败，点击查看详情`)
  if (succeeded.length) lines.push(`其余 ${succeeded.length} 项已完成`)
  return {
    title,
    body: clean(lines.join('\n'), 240),
    ok: false,
  }
}

module.exports = { buildClaimNotification }
