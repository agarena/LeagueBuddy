'use strict'

const { loadMatchStats } = require('../core')

function registerMatchStatsIpc(handle, dependencies = {}) {
  const load = dependencies.loadMatchStats || loadMatchStats
  handle('matches:load', (options) => load({
    mode: options?.mode,
    count: options?.count,
    force: !!options?.force,
  }))
}

module.exports = { registerMatchStatsIpc }
