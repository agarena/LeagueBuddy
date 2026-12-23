'use strict'

const os = require('node:os')
const { redactSensitive, buildDiagnostic, formatErrorPageHtml } = require('../core/diagnostics')

function collectEnvironment({ app, isElevated, extra } = {}) {
  const env = {
    version: app && typeof app.getVersion === 'function' ? app.getVersion() : '',
    electron: process.versions.electron || '',
    chrome: process.versions.chrome || '',
    platform: `${process.platform} ${process.arch}`,
    osRelease: os.release(),
    locale: (process.env.LANG || process.env.LC_ALL || '').trim(),
    cpu: `${Array.isArray(os.cpus()) ? os.cpus().length : 0} 核 ${(os.cpus()[0] && os.cpus()[0].model) || ''}`.trim(),
    memoryMB: `${Math.round(os.totalmem() / 1048576)}（可用 ${Math.round(os.freemem() / 1048576)}）`,
    exePath: process.execPath || '',
    userData: app && typeof app.getPath === 'function' ? safePath(app, 'userData') : '',
    elevated: typeof isElevated === 'function' ? !!isElevated() : undefined,
  }
  if (extra && typeof extra === 'object') {
    for (const [key, value] of Object.entries(extra)) {
      if (value != null && value !== '') env[key] = value
    }
  }
  return env
}

function safePath(app, name) {
  try {
    return app.getPath(name)
  } catch {
    return ''
  }
}

function formatStartupHeader({ app, isElevated, extra } = {}) {
  const env = collectEnvironment({ app, isElevated, extra })
  const lines = ['', '=== LeagueBuddy startup ===']
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || value === '') continue
    lines.push(`${key}: ${redactSensitive(value)}`)
  }
  return lines.join('\n') + '\n'
}

function formatDiagnostic({ code, title, reason, error, context, app, isElevated } = {}) {
  const env = collectEnvironment({ app, isElevated })
  return buildDiagnostic({
    code,
    title,
    reason,
    error,
    context: { app: env, ...(context || {}) },
  })
}

module.exports = {
  collectEnvironment,
  formatStartupHeader,
  formatDiagnostic,
  formatErrorPageHtml,
  redactSensitive,
}
