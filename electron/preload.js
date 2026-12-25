'use strict'
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('lol', {
  info: () => ipcRenderer.invoke('app:info'),
  settingsGet: () => ipcRenderer.invoke('settings:get'),
  settingsSave: (patch) => ipcRenderer.invoke('settings:save', patch),
  ingameGetState: () => ipcRenderer.invoke('ingame:getState'),
  ingameRulesState: () => ipcRenderer.invoke('ingame:rulesState'),
  ingamePartyState: () => ipcRenderer.invoke('ingame:partyState'),
  onIngameParty: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('ingame:party', handler)
    return () => ipcRenderer.removeListener('ingame:party', handler)
  },
  ingameSuggest: (championId) => ipcRenderer.invoke('ingame:suggest', championId),
  knowledgeMeta: () => ipcRenderer.invoke('knowledge:meta'),
  knowledgeQuery: (payload) => ipcRenderer.invoke('knowledge:query', payload || {}),
  knowledgeSearch: (payload) => ipcRenderer.invoke('knowledge:search', payload || {}),
  knowledgeSearchEntities: (payload) => ipcRenderer.invoke('knowledge:searchEntities', payload || {}),
  knowledgeRoster: () => ipcRenderer.invoke('knowledge:roster'),
  knowledgeLiveState: () => ipcRenderer.invoke('knowledge:liveState'),
  knowledgeSetAugments: (ids) => ipcRenderer.invoke('knowledge:setAugments', ids || []),
  onKnowledgeLive: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('knowledge:live', handler)
    return () => ipcRenderer.removeListener('knowledge:live', handler)
  },
  onIngameState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('ingame:state', handler)
    return () => ipcRenderer.removeListener('ingame:state', handler)
  },
  onIngameNotice: (listener) => {
    const handler = (_event, notice) => listener(notice)
    ipcRenderer.on('ingame:notice', handler)
    return () => ipcRenderer.removeListener('ingame:notice', handler)
  },
  sendPresetsGet: () => ipcRenderer.invoke('send-presets:get'),
  sendPresetsRefresh: () => ipcRenderer.invoke('send-presets:refresh'),
  sendPresetsUpdate: (patch) => ipcRenderer.invoke('send-presets:update', patch || {}),
  sendPresetsDryRun: (payload) => ipcRenderer.invoke('send-presets:dryRun', payload || {}),
  sendPresetsSend: (payload) => ipcRenderer.invoke('send-presets:send', payload || {}),
  sendPresetsCancel: () => ipcRenderer.invoke('send-presets:cancel'),
  onSendPresetsContext: (listener) => {
    const handler = (_event, context) => listener(context)
    ipcRenderer.on('send-presets:context', handler)
    return () => ipcRenderer.removeListener('send-presets:context', handler)
  },
  onSendPresetsState: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('send-presets:state', handler)
    return () => ipcRenderer.removeListener('send-presets:state', handler)
  },
  onSendPresetsErrors: (listener) => {
    const handler = (_event, errors) => listener(errors)
    ipcRenderer.on('send-presets:errors', handler)
    return () => ipcRenderer.removeListener('send-presets:errors', handler)
  },
  onIngameRulesState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('ingame:rules:state', handler)
    return () => ipcRenderer.removeListener('ingame:rules:state', handler)
  },
  clipSave: (payload) => ipcRenderer.invoke('clip:save', payload),
  clipFailed: (payload) => ipcRenderer.invoke('clip:failed', payload),
  clipState: () => ipcRenderer.invoke('clip:state'),
  clipList: () => ipcRenderer.invoke('clip:list'),
  clipOpenFolder: () => ipcRenderer.invoke('clip:openFolder'),
  onClipRecordStart: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('clip:record:start', handler)
    return () => ipcRenderer.removeListener('clip:record:start', handler)
  },
  onClipRecordStop: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('clip:record:stop', handler)
    return () => ipcRenderer.removeListener('clip:record:stop', handler)
  },
  onClipSaved: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('clip:saved', handler)
    return () => ipcRenderer.removeListener('clip:saved', handler)
  },
  onIngameSuggestResult: (listener) => {
    const handler = (_event, result) => listener(result)
    ipcRenderer.on('ingame:suggest:result', handler)
    return () => ipcRenderer.removeListener('ingame:suggest:result', handler)
  },
  clientGetState: () => ipcRenderer.invoke('client:getState'),
  clientAction: (payload) => ipcRenderer.invoke('client:action', payload),
  opggRequest: (payload) => ipcRenderer.invoke('opgg:request', payload || {}),
  clientOpgg: (payload) => ipcRenderer.invoke('client:opgg', payload),
  clientOpggDetail: (payload) => ipcRenderer.invoke('client:opggDetail', payload || {}),
  clientNotify: (payload) => ipcRenderer.invoke('client:notify', payload),
  aiGateGet: () => ipcRenderer.invoke('ai:getState'),
  aiRecentActions: (limit) => ipcRenderer.invoke('ai:recentActions', limit == null ? 20 : limit),
  aiClearActions: () => ipcRenderer.invoke('ai:clearActions'),
  aiConfigGet: () => ipcRenderer.invoke('ai:configGet'),
  aiConfigSave: (patch) => ipcRenderer.invoke('ai:configSave', patch || {}),
  aiConfigReset: () => ipcRenderer.invoke('ai:configReset'),
  aiConfigBackup: (label) => ipcRenderer.invoke('ai:configBackup', label || ''),
  aiConfigRestore: (name) => ipcRenderer.invoke('ai:configRestore', name || 'latest'),
  aiGateSetWrite: (enabled) => ipcRenderer.invoke('ai:setWriteEnabled', !!enabled),
  aiStopAll: (reason) => ipcRenderer.invoke('ai:stopAll', reason || ''),
  aiResume: () => ipcRenderer.invoke('ai:resume'),
  onAiGateState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('ai:gate:state', handler)
    return () => ipcRenderer.removeListener('ai:gate:state', handler)
  },
  onClientState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('client:state', handler)
    return () => ipcRenderer.removeListener('client:state', handler)
  },
  winGetPin: () => ipcRenderer.invoke('win:getPin'),
  winTogglePin: () => ipcRenderer.invoke('win:togglePin'),
  onSettingsChanged: (listener) => {
    const handler = (_event, settings) => listener(settings)
    ipcRenderer.on('settings:changed', handler)
    return () => ipcRenderer.removeListener('settings:changed', handler)
  },
  status: (force) => ipcRenderer.invoke('lcu:status', force),
  onLcuStatus: (listener) => {
    const handler = (_event, status) => listener(status)
    ipcRenderer.on('lcu:status', handler)
    return () => ipcRenderer.removeListener('lcu:status', handler)
  },
  lcuConnect: (pid) => ipcRenderer.invoke('lcu:connect', pid),
  lcuRetry: () => ipcRenderer.invoke('lcu:retry'),
  lcuListClients: () => ipcRenderer.invoke('lcu:listClients'),
  gameInfo: (force) => ipcRenderer.invoke('app:gameInfo', force),
  launchWeGame: (customPath) => ipcRenderer.invoke('app:launchWeGame', customPath),
  chooseWeGamePath: () => ipcRenderer.invoke('app:chooseWeGamePath'),
  collection: (force) => ipcRenderer.invoke('lcu:collection', force),
  catalogLoad: (force) => ipcRenderer.invoke('catalog:load', force),
  catalogClear: () => ipcRenderer.invoke('catalog:clear'),
  storeProbe: () => ipcRenderer.invoke('store:probe'),
  storePrices: (skinIds) => ipcRenderer.invoke('store:prices', skinIds),
  analyze: (payload) => ipcRenderer.invoke('analyze', payload),
  skinParse: (payload) => ipcRenderer.invoke('skin:parse', payload),
  usage: (force) => ipcRenderer.invoke('usage:load', force),
  storeItems: (opts) => ipcRenderer.invoke('store:items', opts),
  storeMythic: (opts) => ipcRenderer.invoke('store:mythic', opts),
  championStats: (opts) => ipcRenderer.invoke('stats:champions', opts),
  matchStatsLoad: (opts) => ipcRenderer.invoke('matches:load', opts),
  matchSync: (opts) => ipcRenderer.invoke('matches:sync', opts),
  matchLocal: (opts) => ipcRenderer.invoke('matches:local', opts),
  matchDuo: (opts) => ipcRenderer.invoke('matches:duo', opts),
  matchTeammates: (opts) => ipcRenderer.invoke('matches:teammates', opts),
  matchTeammatesSync: (opts) => ipcRenderer.invoke('matches:teammates:sync', opts),
  onMatchTeammatesProgress: (listener) => {
    const handler = (_event, progress) => listener(progress)
    ipcRenderer.on('matches:teammates:progress', handler)
    return () => ipcRenderer.removeListener('matches:teammates:progress', handler)
  },
  matchGames: (opts) => ipcRenderer.invoke('matches:games', opts),
  matchGameDetail: (opts) => ipcRenderer.invoke('matches:game', opts),
  matchPlayerStats: (opts) => ipcRenderer.invoke('matches:player:stats', opts),
  matchOngoingCards: (opts) => ipcRenderer.invoke('matches:ongoing-cards', opts || {}),
  matchTeamSynergy: (opts) => ipcRenderer.invoke('matches:teamSynergy', opts),
  matchPlayerGames: (opts) => ipcRenderer.invoke('matches:player:games', opts),
  matchPlayerGameDetail: (opts) => ipcRenderer.invoke('matches:player:game', opts),
  matchSelfRecentGame: (opts) => ipcRenderer.invoke('matches:self:recent', opts),
  matchPlayerProfile: (opts) => ipcRenderer.invoke('matches:player:profile', opts),
  matchPlayerSummoners: (opts) => ipcRenderer.invoke('matches:player:summoners', opts),
  matchPlayerSearch: (opts) => ipcRenderer.invoke('matches:player:search', opts),
  banQuery: (opts) => ipcRenderer.invoke('ban:query', opts),
  banQueryBatch: (opts) => ipcRenderer.invoke('ban:queryBatch', opts),
  banBatchCancel: () => ipcRenderer.invoke('ban:batch:cancel'),
  surrenderVotesLoad: (opts) => ipcRenderer.invoke('surrenderVotes:load', opts),
  surrenderVotesSave: (opts) => ipcRenderer.invoke('surrenderVotes:save', opts),
  banFavoritesList: () => ipcRenderer.invoke('ban:favorites:list'),
  banFavoriteAdd: (opts) => ipcRenderer.invoke('ban:favorites:add', opts),
  banFavoriteRemove: (opts) => ipcRenderer.invoke('ban:favorites:remove', opts),
  banFavoriteUpdate: (opts) => ipcRenderer.invoke('ban:favorites:update', opts),
  onBanBatchProgress: (listener) => {
    const handler = (_event, progress) => listener(progress)
    ipcRenderer.on('ban:batch:progress', handler)
    return () => ipcRenderer.removeListener('ban:batch:progress', handler)
  },
  matchPlayerHistory: (opts) => ipcRenderer.invoke('matches:player:history', opts),
  matchAssets: () => ipcRenderer.invoke('matches:assets'),
  matchFriends: (opts) => ipcRenderer.invoke('matches:friends', opts),
  matchLive: (opts) => ipcRenderer.invoke('matches:live', opts),
  onMatchLiveEvent: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('matches:live:event', handler)
    return () => ipcRenderer.removeListener('matches:live:event', handler)
  },
  onMatchAuto: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('matches:auto', handler)
    return () => ipcRenderer.removeListener('matches:auto', handler)
  },
  matchExport: (opts) => ipcRenderer.invoke('matches:export', opts),
  matchReportExport: (opts) => ipcRenderer.invoke('matches:report:export', opts),
  eloAnalysis: (opts) => ipcRenderer.invoke('elo:analyze', opts),
  eloPredict: (opts) => ipcRenderer.invoke('elo:predict', opts),
  eloLedger: (opts) => ipcRenderer.invoke('elo:ledger', opts),
  eloVoid: (opts) => ipcRenderer.invoke('elo:void', opts),
  eloLineup: (opts) => ipcRenderer.invoke('elo:lineup', opts),
  onMatchSyncProgress: (listener) => {
    const handler = (_event, progress) => listener(progress)
    ipcRenderer.on('matches:sync:progress', handler)
    return () => ipcRenderer.removeListener('matches:sync:progress', handler)
  },
  activities: (force) => ipcRenderer.invoke('activities:list', force),
  poroStatus: (force) => ipcRenderer.invoke('poro:status', force),
  poroAction: (payload) => ipcRenderer.invoke('poro:action', payload),
  poroConfig: (payload) => ipcRenderer.invoke('poro:config', payload),
  videoMap: () => ipcRenderer.invoke('video:map'),
  videoRefresh: () => ipcRenderer.invoke('video:refresh'),
  checkUpdate: (force) => ipcRenderer.invoke('app:checkUpdate', force),
  updateState: () => ipcRenderer.invoke('app:updateState'),
  updateDownload: (version) => ipcRenderer.invoke('app:updateDownload', version),
  updateCancel: () => ipcRenderer.invoke('app:updateCancel'),
  updateApply: (version) => ipcRenderer.invoke('app:updateApply', { version }),
  updateOpenLog: () => ipcRenderer.invoke('app:updateOpenLog'),
  updateAckResult: () => ipcRenderer.invoke('app:updateAckResult'),
  onUpdateState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('update:state', handler)
    return () => ipcRenderer.removeListener('update:state', handler)
  },
  listPlans: () => ipcRenderer.invoke('plans:list'),
  savePlan: (payload) => ipcRenderer.invoke('plans:save', payload),
  deletePlan: (id) => ipcRenderer.invoke('plans:delete', id),
  sharePlan: (id) => ipcRenderer.invoke('plans:share', id),
  importPlan: (payload) => ipcRenderer.invoke('plans:import', payload),
  chatPresetsLoad: () => ipcRenderer.invoke('chat:presets:load'),
  chatPresetsSave: (presets) => ipcRenderer.invoke('chat:presets:save', presets),
  chatSend: (lines) => ipcRenderer.invoke('chat:send', lines),
  chatStop: () => ipcRenderer.invoke('chat:stop'),
  chatStatusGet: () => ipcRenderer.invoke('chat:status:get'),
  chatStatusSet: (availability) => ipcRenderer.invoke('chat:status:set', { availability }),
  onChatStatus: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('chat:status', handler)
    return () => ipcRenderer.removeListener('chat:status', handler)
  },
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceStart: () => ipcRenderer.invoke('voice:start'),
  voiceStop: () => ipcRenderer.invoke('voice:stop'),
  voiceSend: (text) => ipcRenderer.invoke('voice:send', text),
  voiceConfig: (config) => ipcRenderer.invoke('voice:config', config),
  voiceAudio: (frame) => ipcRenderer.invoke('voice:audio', frame),
  voiceStartRecording: () => ipcRenderer.invoke('voice:recording:start'),
  voiceEndRecording: () => ipcRenderer.invoke('voice:recording:end'),
  voiceRecords: () => ipcRenderer.invoke('voice:records'),
  beCatalog: (options) => ipcRenderer.invoke('be:catalog', options),
  bePurchasePreview: (items) => ipcRenderer.invoke('be:purchase:preview', items),
  bePurchaseStart: (items) => ipcRenderer.invoke('be:purchase:start', items),
  bePurchaseStop: () => ipcRenderer.invoke('be:purchase:stop'),
  bePurchaseStatus: () => ipcRenderer.invoke('be:purchase:status'),
  onBePurchaseProgress: (listener) => {
    const handler = (_event, progress) => listener(progress)
    ipcRenderer.on('be:purchase:progress', handler)
    return () => ipcRenderer.removeListener('be:purchase:progress', handler)
  },
  claimOverview: (options) => ipcRenderer.invoke('claim:overview', options),
  claimRun: (payload) => ipcRenderer.invoke('claim:run', payload),
  claimGameList: () => ipcRenderer.invoke('claim:game:list'),
  claimAutoGet: () => ipcRenderer.invoke('claim:auto:get'),
  claimAutoSave: (config) => ipcRenderer.invoke('claim:auto:save', config),
  claimAutoRun: (payload) => ipcRenderer.invoke('claim:auto:run', payload),
  onClaimAutoResult: (listener) => {
    const handler = (_event, result) => listener(result)
    ipcRenderer.on('claim:auto:result', handler)
    return () => ipcRenderer.removeListener('claim:auto:result', handler)
  },
  claimQueueGet: () => ipcRenderer.invoke('claim:queue:get'),
  onClaimQueueUpdate: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('claim:queue:update', handler)
    return () => ipcRenderer.removeListener('claim:queue:update', handler)
  },
  onNavigate: (listener) => {
    const handler = (_event, tab) => listener(tab)
    ipcRenderer.on('app:navigate', handler)
    return () => ipcRenderer.removeListener('app:navigate', handler)
  },
  lootList: (options) => ipcRenderer.invoke('loot:list', options),
  lootPreview: (payload) => ipcRenderer.invoke('loot:preview', payload),
  lootStart: (payload) => ipcRenderer.invoke('loot:start', payload),
  onLootProgress: (listener) => {
    const handler = (_event, progress) => listener(progress)
    ipcRenderer.on('loot:progress', handler)
    return () => ipcRenderer.removeListener('loot:progress', handler)
  },
  onVoiceStatus: (listener) => {
    const handler = (_event, status) => listener(status)
    ipcRenderer.on('voice:status', handler)
    return () => ipcRenderer.removeListener('voice:status', handler)
  },
  onVoicePtt: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('voice:ptt', handler)
    return () => ipcRenderer.removeListener('voice:ptt', handler)
  },
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  copyText: (text) => ipcRenderer.invoke('app:copyText', text),
  openLogFolder: () => ipcRenderer.invoke('app:openLogFolder'),
  diagnosticInfo: () => ipcRenderer.invoke('app:diagnosticInfo'),
  diagnosticExport: () => ipcRenderer.invoke('app:diagnosticExport'),
  retryMainUI: () => ipcRenderer.invoke('app:retryUI'),
  winMinimize: () => ipcRenderer.invoke('win:minimize'),
  winToggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize'),
  winClose: () => ipcRenderer.invoke('win:close'),
  relaunchElevated: () => ipcRenderer.invoke('app:relaunchElevated'),
})
