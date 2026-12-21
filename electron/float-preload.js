'use strict'
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('float', {
  getState: () => ipcRenderer.invoke('ingame:getState'),
  getPanel: () => ipcRenderer.invoke('ingame:getPanel'),
  setExpanded: (flag) => ipcRenderer.invoke('ingame:panel', !!flag),
  resize: (spec) => ipcRenderer.invoke('ingame:resize', spec && typeof spec === 'object'
    ? { width: Number(spec.width) || 0, height: Number(spec.height) || 0 }
    : Number(spec) || 0),
  toggleAutomation: (key, value) => ipcRenderer.invoke('ingame:automation', { key, value: !!value }),
  suggest: (championId) => ipcRenderer.invoke('ingame:suggest', championId),
  onState: (listener) => {
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('float:state', handler)
    return () => ipcRenderer.removeListener('float:state', handler)
  },
  onPanel: (listener) => {
    const handler = (_event, panel) => listener(panel)
    ipcRenderer.on('float:panel', handler)
    return () => ipcRenderer.removeListener('float:panel', handler)
  },
  onSuggestResult: (listener) => {
    const handler = (_event, result) => listener(result)
    ipcRenderer.on('ingame:suggest:result', handler)
    return () => ipcRenderer.removeListener('ingame:suggest:result', handler)
  },
})
