'use strict'

const path = require('node:path')
const { pathToFileURL } = require('node:url')

const COLLAPSED = { width: 240, height: 40 }
const EXPANDED = { width: 640, height: 680 }
const EDGE_GAP = 24

function clamp(value, min, max) {
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}

function createFloatWindow(options = {}) {
  const devUrl = options.devUrl || ''
  const preloadPath = options.preloadPath || path.join(__dirname, 'float-preload.js')
  const getPrefs = typeof options.getPrefs === 'function' ? options.getPrefs : () => ({})
  const onMove = typeof options.onMove === 'function' ? options.onMove : () => {}
  let win = null
  let visible = false
  let loaded = false
  let expanded = !!(getPrefs() && getPrefs().floatExpanded)
  let collapsedBounds = { ...COLLAPSED }
  let lastState = null
  let lastPanel = null
  let moveTimer = null

  function screenApi() {
    return require('electron').screen
  }

  function pickPosition(size) {
    const prefs = getPrefs() || {}
    const display = screenApi().getPrimaryDisplay()
    const area = display.workArea || display.bounds || { x: 0, y: 0, width: 1920, height: 1080 }
    const hasX = prefs.floatX != null && Number.isFinite(Number(prefs.floatX))
    const hasY = prefs.floatY != null && Number.isFinite(Number(prefs.floatY))
    const x = hasX ? Number(prefs.floatX) : area.x + area.width - size.width - EDGE_GAP
    const y = hasY ? Number(prefs.floatY) : area.y + 120
    return clampIntoWorkArea({ x: Math.round(x), y: Math.round(y), width: size.width, height: size.height }, area)
  }

  function clampIntoWorkArea(bounds, area) {
    const width = Math.min(bounds.width, Math.max(240, area.width - 8))
    const height = Math.min(bounds.height, Math.max(40, area.height - 8))
    const x = clamp(bounds.x, area.x, area.x + Math.max(0, area.width - width))
    const y = clamp(bounds.y, area.y, area.y + Math.max(0, area.height - height))
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
  }

  function currentWorkArea(bounds) {
    const display = screenApi().getDisplayMatching(bounds) || screenApi().getPrimaryDisplay()
    return display.workArea || display.bounds || { x: 0, y: 0, width: 1920, height: 1080 }
  }

  function targetSize() {
    const area = screenApi().getPrimaryDisplay().workArea || { width: 1920, height: 1080 }
    if (!expanded) return { width: collapsedBounds.width, height: collapsedBounds.height }
    return { width: EXPANDED.width, height: Math.min(EXPANDED.height, Math.max(320, area.height - 40)) }
  }

  function ensureWindow() {
    if (win && !win.isDestroyed()) return win
    const { BrowserWindow } = require('electron')
    const size = expanded ? EXPANDED : COLLAPSED
    const bounds = pickPosition(size)
    win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: true,
      hasShadow: false,
      alwaysOnTop: true,
      title: 'LeagueBuddy Capsule',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    })
    try { win.setAlwaysOnTop(true) } catch { /* ignore */ }
    win.setMenuBarVisibility?.(false)
    win.on('move', () => {
      clearTimeout(moveTimer)
      moveTimer = setTimeout(() => {
        moveTimer = null
        if (!win || win.isDestroyed()) return
        const [x, y] = win.getPosition()
        try { onMove({ x, y }) } catch { /* ignore */ }
      }, 350)
      if (moveTimer && typeof moveTimer.unref === 'function') moveTimer.unref()
    })
    win.on('closed', () => {
      win = null
      loaded = false
      visible = false
    })
    win.webContents.on('did-finish-load', () => {
      loaded = true
      if (!win || win.isDestroyed()) return
      if (lastState) win.webContents.send('float:state', lastState)
      if (lastPanel && expanded) win.webContents.send('float:panel', lastPanel)
    })
    if (devUrl) {
      win.loadURL(`${devUrl.replace(/\/$/, '')}/float.html`)
    } else {
      const file = path.join(__dirname, '..', 'dist', 'float.html')
      const url = new URL(pathToFileURL(file).href)
      url.searchParams.set('_v', String(Date.now()))
      win.loadURL(url.href)
    }
    return win
  }

  function send(channel, payload) {
    if (!win || win.isDestroyed() || !loaded) return
    try { win.webContents.send(channel, payload) } catch { /* ignore */ }
  }

  function show(state) {
    if (state) lastState = state
    if (!win || win.isDestroyed()) ensureWindow()
    if (!win || win.isDestroyed()) return
    if (!visible) {
      visible = true
      try { win.showInactive() } catch { /* ignore */ }
      if (loaded && lastState) send('float:state', lastState)
    }
  }

  function hide() {
    if (win && !win.isDestroyed() && win.isVisible()) {
      try { win.hide() } catch { /* ignore */ }
    }
    visible = false
  }

  function sendState(state) {
    lastState = state
    if (win && !win.isDestroyed() && visible) send('float:state', state)
  }

  function sendPanel(panel) {
    lastPanel = panel
    send('float:panel', panel)
  }

  function setExpanded(flag) {
    const next = !!flag
    if (expanded === next) return expanded
    expanded = next
    if (win && !win.isDestroyed()) {
      const current = win.getBounds()
      const area = currentWorkArea(current)
      const size = targetSize()
      const bounds = clampIntoWorkArea({ x: current.x, y: current.y, width: size.width, height: size.height }, area)
      try { win.setBounds(bounds) } catch { /* ignore */ }
    }
    return expanded
  }

  function resizeHeight(spec) {
    if (!win || win.isDestroyed() || !visible) return
    const current = win.getBounds()
    const area = currentWorkArea(current)
    let width = current.width
    let height = current.height
    if (spec && typeof spec === 'object') {
      const requestedWidth = Number(spec.width)
      const requestedHeight = Number(spec.height)
      if (expanded) {
        width = EXPANDED.width
        if (Number.isFinite(requestedHeight) && requestedHeight > 0) height = requestedHeight
      } else {
        if (Number.isFinite(requestedWidth) && requestedWidth > 0) width = clamp(Math.round(requestedWidth), 120, EXPANDED.width)
        if (Number.isFinite(requestedHeight) && requestedHeight > 0) height = requestedHeight
        height = clamp(Math.round(height), 30, 200)
        collapsedBounds = { width: Math.round(width), height: Math.round(height) }
      }
    } else {
      if (!expanded) return
      width = EXPANDED.width
      height = Number(spec)
    }
    if (!Number.isFinite(height) || height <= 0) return
    const maxHeight = Math.max(200, area.height - 40)
    const minHeight = expanded ? 140 : 30
    const nextHeight = clamp(Math.round(height), minHeight, maxHeight)
    if (current.height === nextHeight && current.width === width) return
    const bounds = clampIntoWorkArea({ x: current.x, y: current.y, width, height: nextHeight }, area)
    try { win.setBounds(bounds) } catch { /* ignore */ }
  }

  function syncFromSettings() {
    const prefs = getPrefs() || {}
    const nextExpanded = prefs.floatExpanded === true
    if (nextExpanded !== expanded) setExpanded(nextExpanded)
    return expanded
  }

  function destroy() {
    clearTimeout(moveTimer)
    moveTimer = null
    if (win && !win.isDestroyed()) win.destroy()
    win = null
    visible = false
    loaded = false
    lastState = null
    lastPanel = null
  }

  return {
    show,
    hide,
    sendState,
    sendPanel,
    setExpanded,
    resizeHeight,
    syncFromSettings,
    destroy,
    isVisible: () => visible,
    isExpanded: () => expanded,
    getWindow: () => win,
  }
}

module.exports = { createFloatWindow, COLLAPSED, EXPANDED }
