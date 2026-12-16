'use strict'

const core = require('../core')
const { exportReportPng } = require('./report-exporter')

function registerMatchStatsIpc(handle, { emit } = {}) {
  const notify = (channel, payload) => {
    if (typeof emit === 'function') emit(channel, payload)
  }
  handle('matches:load', (options) => core.loadMatchStats({
    mode: options?.mode,
    count: options?.count,
    force: !!options?.force,
  }))
  handle('matches:sync', async (options) => core.matchesSync({
    count: options?.count,
    serverId: options?.serverId || undefined,
  }, {
    onProgress: (progress) => notify('matches:sync:progress', progress),
  }))
  handle('matches:local', (options) => core.matchesLocalStats({
    mode: options?.mode,
    count: options?.count,
    queue: options?.queue,
    minimumSample: options?.minimumSample,
  }))
  handle('matches:duo', (options) => core.matchesDuo({
    mode: options?.mode,
    count: options?.count,
    threshold: options?.threshold,
    minDuoGames: options?.minDuoGames,
  }))
  handle('matches:games', (options) => core.matchesGames(options || {}))
  handle('matches:game', (options) => core.matchesGameDetail(options || {}))
  handle('matches:assets', () => core.matchesAssets())
  handle('matches:export', (options) => core.matchesExport({
    outPath: options?.outPath || undefined,
  }))
  handle('matches:report:export', async (options) => {
    const data = await core.matchesReportData({ puuid: options?.puuid || undefined })
    return exportReportPng({ data, outPath: options?.outPath || undefined })
  })
}

module.exports = { registerMatchStatsIpc }
