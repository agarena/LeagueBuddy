'use strict'

const { execFile } = require('node:child_process')

const UTF8_PREFIX = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; '

function quotePowerShell(value) {
  return "'" + String(value == null ? '' : value).replace(/'/g, "''") + "'"
}

function runPowerShell(script, { timeout = 8000, exec = execFile, maxBuffer = 4 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, stdout: '', stderr: 'not-win32', code: null })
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
            resolve({
              ok: false,
              stdout: String(stdout || ''),
              stderr: String(stderr || error.message || ''),
              code: error.code || null,
            })
            return
          }
          resolve({ ok: true, stdout: String(stdout || ''), stderr: String(stderr || ''), code: 0 })
        }
      )
    } catch (error) {
      resolve({ ok: false, stdout: '', stderr: (error && error.message) || String(error), code: null })
    }
  })
}

module.exports = { runPowerShell, quotePowerShell, UTF8_PREFIX }
