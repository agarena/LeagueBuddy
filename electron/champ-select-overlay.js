'use strict'

const path = require('node:path')
const { pathToFileURL } = require('node:url')

function createChampSelectOverlay(options = {}) {
  const devUrl = options.devUrl || ''
  const preloadPath = options.preloadPath || path.join(__dirname, 'overlay-preload.js')
  let win = null
  let interactive = false
  let lastState = null
  let lastBoundsKey = ''
  let visible = false

  function ensureWindow() {
    if (win && !win.isDestroyed()) return win
    const { BrowserWindow } = require('electron')
    win = new BrowserWindow({
      width: 800,
      height: 450,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      title: 'LeagueBuddy Overlay',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setIgnoreMouseEvents(true, { forward: true })
    win.on('closed', () => {
      win = null
      lastBoundsKey = ''
      visible = false
      interactive = false
    })
    win.webContents.on('did-finish-load', () => {
      if (win && !win.isDestroyed() && lastState) win.webContents.send('overlay:state', lastState)
    })
    if (devUrl) {
      win.loadURL(`${devUrl.replace(/\/$/, '')}/overlay.html`)
    } else {
      const file = path.join(__dirname, '..', 'dist', 'overlay.html')
      const url = new URL(pathToFileURL(file).href)
      url.searchParams.set('_v', String(Date.now()))
      win.loadURL(url.href)
    }
    return win
  }

  function toDipRect(rect) {
    try {
      const { screen } = require('electron')
      if (typeof screen.screenToDipRect === 'function') {
        const dip = screen.screenToDipRect(null, { x: rect.left, y: rect.top, width: rect.width, height: rect.height })
        if (dip && dip.width > 0 && dip.height > 0) {
          return { x: Math.round(dip.x), y: Math.round(dip.y), width: Math.round(dip.width), height: Math.round(dip.height) }
        }
      }
    } catch {
      /* fall back to raw rect */
    }
    return { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) }
  }

  function show(rect, preferences = {}) {
    if (!rect || rect.width < 320 || rect.height < 180) return
    const w = ensureWindow()
    const bounds = toDipRect(rect)
    const key = `${bounds.x}|${bounds.y}|${bounds.width}|${bounds.height}`
    if (key !== lastBoundsKey) {
      lastBoundsKey = key
      try { w.setBounds(bounds) } catch { /* ignore */ }
    }
    if (!visible) {
      visible = true
      try { w.showInactive() } catch { /* ignore */ }
    }
    if (w.webContents && !w.webContents.isDestroyed()) {
      w.webContents.send('overlay:prefs', preferences || {})
    }
  }

  function hide() {
    if (win && !win.isDestroyed() && win.isVisible()) win.hide()
    visible = false
    if (interactive) {
      interactive = false
      try { win && !win.isDestroyed() && win.setIgnoreMouseEvents(true, { forward: true }) } catch { /* ignore */ }
    }
  }

  function sendState(payload) {
    lastState = payload
    if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('overlay:state', payload)
    }
  }

  function setInteractive(flag) {
    const next = !!flag
    if (interactive === next) return
    interactive = next
    if (!win || win.isDestroyed()) return
    try {
      if (interactive) win.setIgnoreMouseEvents(false)
      else win.setIgnoreMouseEvents(true, { forward: true })
    } catch {
      /* ignore */
    }
  }

  function destroy() {
    if (win && !win.isDestroyed()) win.destroy()
    win = null
    visible = false
    interactive = false
    lastBoundsKey = ''
  }

  return {
    show,
    hide,
    sendState,
    setInteractive,
    destroy,
    isVisible: () => visible,
    getWindow: () => win,
  }
}

module.exports = { createChampSelectOverlay }
