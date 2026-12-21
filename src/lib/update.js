export function formatUpdateBytes(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' KB'
  return n + ' B'
}

export function buildUpdateDiagnostic({
  currentVersion,
  targetVersion,
  downloadUrl,
  code,
  title,
  reason,
  message,
  diagnostic,
  userAgent,
  href,
  logFile,
} = {}) {
  if (diagnostic) return diagnostic
  const lines = [
    'LeagueBuddy 更新错误诊断信息',
    `时间: ${new Date().toISOString()}`,
    `当前版本: ${currentVersion || '未知'}`,
    targetVersion ? `目标版本: ${targetVersion}` : '',
    `错误码: ${code || 'UPDATE_UNKNOWN'}`,
    title ? `标题: ${title}` : '',
    reason ? `说明: ${reason}` : '',
    `错误信息: ${message || '未知错误'}`,
    downloadUrl ? `下载地址: ${downloadUrl}` : '',
    userAgent ? `系统/界面: ${userAgent}` : '',
    href ? `页面: ${href}` : '',
    logFile ? `日志文件: ${logFile}` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

export async function copyDiagnosticText(text) {
  try {
    if (typeof window !== 'undefined' && window.lol && typeof window.lol.copyText === 'function') {
      const r = await window.lol.copyText(String(text || ''))
      if (r && r.ok) return true
    }
  } catch {
    /* 继续降级到浏览器剪贴板 */
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(String(text || ''))
      return true
    }
  } catch {
    /* 忽略 */
  }
  return false
}
