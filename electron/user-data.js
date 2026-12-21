'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

function isWritableDir(dir, fsImpl = fs) {
  try {
    if (!dir) return false
    fsImpl.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, `.write-test-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    fsImpl.writeFileSync(probe, 'ok', 'utf8')
    fsImpl.rmSync(probe, { force: true })
    return true
  } catch {
    return false
  }
}

function resolveUserDataDir({ isPackaged, exePath, appPath, env = process.env, fsImpl = fs, osImpl = os } = {}) {
  const candidates = []
  if (isPackaged) {
    const exeDir = exePath ? path.dirname(exePath) : ''
    if (exeDir) candidates.push({ dir: path.join(exeDir, 'userdata'), source: 'portable', label: '便携目录 userdata' })
    const local = env.LOCALAPPDATA || env.APPDATA || path.join(osImpl.homedir(), 'AppData', 'Local')
    if (local) candidates.push({ dir: path.join(local, 'LeagueBuddy'), source: 'localappdata', label: '用户本地目录' })
    candidates.push({ dir: path.join(osImpl.tmpdir(), 'LeagueBuddy'), source: 'temp', label: '系统临时目录' })
  } else {
    if (appPath) candidates.push({ dir: path.join(appPath, '.dev-userdata'), source: 'dev', label: '项目开发目录' })
    candidates.push({ dir: path.join(osImpl.tmpdir(), 'LeagueBuddy-dev'), source: 'temp', label: '系统临时目录' })
  }
  const failures = []
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i]
    if (isWritableDir(candidate.dir, fsImpl)) {
      return {
        dir: candidate.dir,
        source: candidate.source,
        label: candidate.label,
        fallback: i > 0,
        primary: candidates[0] ? candidates[0].dir : '',
        failures,
      }
    }
    failures.push({ dir: candidate.dir, source: candidate.source })
  }
  return {
    dir: candidates.length ? candidates[candidates.length - 1].dir : osImpl.tmpdir(),
    source: 'fallback',
    label: '兜底目录',
    fallback: true,
    primary: candidates[0] ? candidates[0].dir : '',
    failures,
  }
}

module.exports = { resolveUserDataDir, isWritableDir }
