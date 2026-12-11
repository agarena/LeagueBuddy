'use strict'

const { spawn: spawnProcess } = require('node:child_process')

function launchElectron({
  electronPath = require('electron'),
  args = process.argv.slice(2),
  env = process.env,
  spawn = spawnProcess,
} = {}) {
  const childEnv = { ...env }

  delete childEnv.ELECTRON_RUN_AS_NODE
  return spawn(electronPath, args, { stdio: 'inherit', env: childEnv })
}

if (require.main === module) {
  const child = launchElectron()
  child.on('error', (error) => {
    console.error('[electron-launcher] Failed to start Electron:', error)
    process.exitCode = 1
  })
  child.on('exit', (code) => {
    process.exitCode = Number.isInteger(code) ? code : 1
  })
}

module.exports = { launchElectron }
