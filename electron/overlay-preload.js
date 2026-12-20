'use strict'
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('overlay', {
  getState: () => ipcRenderer.invoke('ingame:getState'),
  suggest: (championId) => ipcRenderer.invoke('ingame:suggest', championId),
  setInteractive: (flag) => ipcRenderer.invoke('ingame:overlay:setInteractive', !!flag),
  onState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('overlay:state', handler)
    return () => ipcRenderer.removeListener('overlay:state', handler)
  },
  onPrefs: (listener) => {
    const handler = (_event, prefs) => listener(prefs)
    ipcRenderer.on('overlay:prefs', handler)
    return () => ipcRenderer.removeListener('overlay:prefs', handler)
  },
  onSuggestResult: (listener) => {
    const handler = (_event, result) => listener(result)
    ipcRenderer.on('ingame:suggest:result', handler)
    return () => ipcRenderer.removeListener('ingame:suggest:result', handler)
  },
})
