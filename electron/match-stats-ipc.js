'use strict'

const core = require('../core')
const { exportReportPng, suggestReportPath } = require('./report-exporter')
const { createOngoingCardsService } = require('./ongoing-cards-service')

const sharedOngoingCardsService = createOngoingCardsService()

function registerMatchStatsIpc(handle, { emit, pickSavePath, ongoingCardsService } = {}) {
  const ongoingCards = ongoingCardsService || sharedOngoingCardsService
  handle('matches:ongoing-cards', (options) => ongoingCards.loadCards(options || {}))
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
  handle('matches:teammates', (options) => core.matchesTeammates({
    mode: options?.mode,
    minDuoGames: options?.minDuoGames,
    now: options?.now,
  }))
  handle('matches:teammates:sync', (options) => core.matchesTeammatesSync({
    mode: options?.mode,
    force: !!options?.force,
    minDuoGames: options?.minDuoGames,
  }, {
    onProgress: (progress) => notify('matches:teammates:progress', progress),
  }))
  handle('matches:games', (options) => core.matchesGames(options || {}))
  handle('matches:game', (options) => core.matchesGameDetail(options || {}))
  handle('matches:player:stats', (options) => core.matchesPlayerStats(options || {}))
  handle('matches:teamSynergy', (options) => core.matchesTeamSynergy(options || {}))
  handle('matches:player:games', (options) => core.matchesPlayerGames(options || {}))
  handle('matches:player:game', (options) => core.matchesPlayerGameDetail(options || {}))
  handle('matches:self:recent', (options) => core.matchesSelfRecentGame(options || {}))
  handle('matches:player:profile', (options) => core.matchesPlayerProfile(options || {}))
  handle('matches:player:summoners', (options) => core.matchesPlayerSummoners(options || {}))
  handle('matches:player:search', (options) => core.matchesPlayerSearch(options || {}))
  handle('matches:player:history', (options) => core.matchesPlayerHistory(options || {}))
  handle('matches:assets', () => core.matchesAssets())
  handle('matches:friends', (options) => core.matchesFriends({ force: !!options?.force }))
  handle('matches:live', (options) => core.getLiveGame(options || {}))
  handle('matches:export', (options) => core.matchesExport({
    outPath: options?.outPath || undefined,
    pickPath: pickSavePath,
  }))
  handle('elo:analyze', (options) => core.eloAnalysis({
    scope: options?.scope,
  }))
  handle('elo:predict', (options) => core.eloPredictNext({
    scope: options?.scope,
  }))
  handle('elo:ledger', () => core.eloLedgerView())
  handle('elo:void', (options) => core.eloVoidPrediction({
    scope: options?.scope,
  }))
  handle('elo:lineup', (options) => core.eloLineup({
    gameId: options?.gameId,
    force: !!options?.force,
  }))
  handle('matches:report:export', async (options) => {
    const data = await core.matchesReportData({ puuid: options?.puuid || undefined, hideNames: !!options?.hideNames })
    let outPath = options?.outPath || undefined
    if (!outPath && typeof pickSavePath === 'function') {
      outPath = await pickSavePath({
        title: '保存生涯报告长图',
        defaultPath: suggestReportPath(),
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      })
      if (!outPath) return { canceled: true }
    }
    return exportReportPng({ data, outPath })
  })
}

module.exports = { registerMatchStatsIpc }
