'use strict'

const { execFile } = require('node:child_process')

const UTF8_PREFIX = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; '

function quotePowerShell(value) {
  return "'" + String(value == null ? '' : value).replace(/'/g, "''") + "'"
}

function errorMeta(error, timeout) {
  const code = error && typeof error.code === 'number' ? error.code : null
  return {
    exitCode: code,
    killed: !!(error && error.killed),
    signal: (error && error.signal) || null,
    timedOut: !!(error && error.killed) || (error && error.code === 'ETIMEDOUT') || false,
    timeout,
  }
}

function runPowerShell(script, { timeout = 8000, exec = execFile, maxBuffer = 4 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now()
    const elapsed = () => Math.max(0, Date.now() - started)
    if (process.platform !== 'win32') {
      resolve({ ok: false, stdout: '', stderr: 'not-win32', code: null, exitCode: null, killed: false, signal: null, timedOut: false, elapsedMs: elapsed() })
      return
    }
    const full = UTF8_PREFIX + String(script || '')
    try {
      exec(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-OutputFormat', 'Text', '-Command', full],
        { windowsHide: true, timeout, maxBuffer, encoding: 'utf8' },
        (error, stdout, stderr) => {
          if (error) {
            const meta = errorMeta(error, timeout)
            resolve({
              ok: false,
              stdout: String(stdout || ''),
              stderr: String(stderr || error.message || ''),
              code: error.code || null,
              ...meta,
              elapsedMs: elapsed(),
            })
            return
          }
          resolve({
            ok: true,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            code: 0,
            exitCode: 0,
            killed: false,
            signal: null,
            timedOut: false,
            elapsedMs: elapsed(),
          })
        }
      )
    } catch (error) {
      resolve({
        ok: false,
        stdout: '',
        stderr: (error && error.message) || String(error),
        code: null,
        exitCode: null,
        killed: false,
        signal: null,
        timedOut: false,
        elapsedMs: elapsed(),
      })
    }
  })
}

module.exports = { runPowerShell, quotePowerShell, UTF8_PREFIX }
