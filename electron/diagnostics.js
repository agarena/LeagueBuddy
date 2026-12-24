'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { redactSensitive, buildDiagnostic, formatErrorPageHtml } = require('../core/diagnostics')
const {
  buildDiagnosticZip,
  defaultBundleFileName,
  sanitizeConnection,
} = require('../core/diagnostics-bundle')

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

function displayInfo(display) {
  if (!display || typeof display !== 'object') return ''
  const size = display.size || display.bounds || {}
  return {
    size: { width: size.width || 0, height: size.height || 0 },
    scaleFactor: display.scaleFactor || display.scale || 0,
  }
}

function buildBundleOptions({
  app,
  isElevated,
  settings,
  connectionStatus,
  display,
  info,
  userDataChoice,
  extra,
  now,
} = {}) {
  const env = collectEnvironment({
    app,
    isElevated,
    extra: extra || {},
  })
  return {
    env,
    display: displayInfo(display),
    version: app && typeof app.getVersion === 'function' ? app.getVersion() : env.version,
    userDataDir: safePath(app, 'userData'),
    exePath: (app && typeof app.getPath === 'function' && safePath(app, 'exe')) || process.execPath || '',
    connection: sanitizeConnection(connectionStatus),
    settings: settings || null,
    info: info || null,
    userDataChoice: userDataChoice || null,
    now: now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date(),
  }
}

async function exportDiagnosticBundle({
  pickSavePath,
  bundleOptions = {},
  now,
  fsImpl = fs,
} = {}) {
  const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const fileName = defaultBundleFileName(date)
  try {
    const destination = typeof pickSavePath === 'function'
      ? await pickSavePath({
        title: '保存诊断包',
        defaultPath: fileName,
        filters: [{ name: 'Zip 压缩包', extensions: ['zip'] }],
      })
      : null
    if (!destination) return { ok: false, cancelled: true }

    const bundle = buildDiagnosticZip({ ...bundleOptions, now: date })
    fsImpl.writeFileSync(destination, bundle.buffer)
    return {
      ok: true,
      path: destination,
      fileName: path.basename(destination),
      size: bundle.buffer.length,
      entries: bundle.entries.map((entry) => entry.name),
    }
  } catch (error) {
    return {
      ok: false,
      cancelled: false,
      error: redactSensitive((error && error.message) || String(error)),
    }
  }
}

module.exports = {
  collectEnvironment,
  formatStartupHeader,
  formatDiagnostic,
  formatErrorPageHtml,
  redactSensitive,
  displayInfo,
  buildBundleOptions,
  exportDiagnosticBundle,
}
