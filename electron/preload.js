'use strict'
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('lol', {
  info: () => ipcRenderer.invoke('app:info'),
  status: (force) => ipcRenderer.invoke('lcu:status', force),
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
  activities: (force) => ipcRenderer.invoke('activities:list', force),
  poroStatus: (force) => ipcRenderer.invoke('poro:status', force),
  poroAction: (payload) => ipcRenderer.invoke('poro:action', payload),
  poroConfig: (payload) => ipcRenderer.invoke('poro:config', payload),
  videoMap: () => ipcRenderer.invoke('video:map'),
  videoRefresh: () => ipcRenderer.invoke('video:refresh'),
  checkUpdate: (force) => ipcRenderer.invoke('app:checkUpdate', force),
  listPlans: () => ipcRenderer.invoke('plans:list'),
  savePlan: (payload) => ipcRenderer.invoke('plans:save', payload),
  deletePlan: (id) => ipcRenderer.invoke('plans:delete', id),
  sharePlan: (id) => ipcRenderer.invoke('plans:share', id),
  importPlan: (payload) => ipcRenderer.invoke('plans:import', payload),
  chatPresetsLoad: () => ipcRenderer.invoke('chat:presets:load'),
  chatPresetsSave: (presets) => ipcRenderer.invoke('chat:presets:save', presets),
  chatSend: (lines) => ipcRenderer.invoke('chat:send', lines),
  chatStop: () => ipcRenderer.invoke('chat:stop'),
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceStart: () => ipcRenderer.invoke('voice:start'),
  voiceStop: () => ipcRenderer.invoke('voice:stop'),
  voiceSend: (text) => ipcRenderer.invoke('voice:send', text),
  voiceConfig: (config) => ipcRenderer.invoke('voice:config', config),
  voiceAudio: (frame) => ipcRenderer.invoke('voice:audio', frame),
  voiceStartRecording: () => ipcRenderer.invoke('voice:recording:start'),
  voiceEndRecording: () => ipcRenderer.invoke('voice:recording:end'),
  signalStatus: () => ipcRenderer.invoke('signal:status'),
  signalConfig: (config) => ipcRenderer.invoke('signal:config', config),
  signalStart: () => ipcRenderer.invoke('signal:start'),
  signalStop: () => ipcRenderer.invoke('signal:stop'),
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
  onSignalStatus: (listener) => {
    const handler = (_event, status) => listener(status)
    ipcRenderer.on('signal:status', handler)
    return () => ipcRenderer.removeListener('signal:status', handler)
  },
  onVoiceStatus: (listener) => {
    const handler = (_event, status) => listener(status)
    ipcRenderer.on('voice:status', handler)
    return () => ipcRenderer.removeListener('voice:status', handler)
  },
  onVoiceKey: (listener) => {
    const handler = (_event, key) => listener(key)
    ipcRenderer.on('voice:key', handler)
    return () => ipcRenderer.removeListener('voice:key', handler)
  },
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  copyText: (text) => ipcRenderer.invoke('app:copyText', text),
  winMinimize: () => ipcRenderer.invoke('win:minimize'),
  winToggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize'),
  winClose: () => ipcRenderer.invoke('win:close'),
  relaunchElevated: () => ipcRenderer.invoke('app:relaunchElevated'),
})
