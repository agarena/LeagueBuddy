'use strict'
const { app, BrowserWindow, ipcMain, protocol, shell, dialog, Notification, session, desktopCapturer } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const crypto = require('node:crypto')
const os = require('node:os')

// 启动早期日志：在核心模块加载和 app ready 之前也能落盘，方便排查“双击无反应”类问题。
function earlyStartupLogDirs() {
  const dirs = []
  try {
    if (app.isPackaged && typeof app.getPath === 'function') {
      const exe = app.getPath('exe')
      if (exe) dirs.push(path.join(path.dirname(exe), 'userdata'))
    }
  } catch { /* ignore */ }
  try {
    if (typeof app.getPath === 'function') {
      const dir = app.getPath('userData')
      if (dir && !dirs.includes(dir)) dirs.push(dir)
    }
  } catch { /* ignore */ }
  return dirs
}

function earlyStartupLogPath() {
  const dirs = earlyStartupLogDirs()
  return dirs.length ? path.join(dirs[0], 'startup.log') : ''
}

function writeEarlyStartupLog(message, error) {
  const detail = error
    ? ` ${(error && error.stack) || (error && error.message) || String(error)}`
    : ''
  const line = `[${new Date().toISOString()}] [early] ${message}${detail}\n`
  const dirs = earlyStartupLogDirs()
  for (const dir of dirs) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.appendFileSync(path.join(dir, 'startup.log'), line, 'utf8')
      return
    } catch { /* 尝试下一个目录 */ }
  }
}

function showNativeFatal(title, detail) {
  try {
    if (dialog && typeof dialog.showErrorBox === 'function') dialog.showErrorBox(title, detail)
  } catch { /* ignore */ }
}

// 把主进程的 console.error / console.warn 同步写入 startup.log，打包后没有控制台也能看到错误。
function installConsoleLogBridge() {
  try {
    if (console.__startupLogBridge) return
    const rawError = typeof console.error === 'function' ? console.error.bind(console) : null
    const rawWarn = typeof console.warn === 'function' ? console.warn.bind(console) : null
    const formatArg = (value) => {
      if (value instanceof Error) return value.stack || value.message || String(value)
      if (typeof value === 'string') return value
      if (value === undefined) return 'undefined'
      try {
        const text = JSON.stringify(value)
        return text === undefined ? String(value) : text
      } catch {
        return String(value)
      }
    }
    const write = (level, args) => {
      try {
        let line = args.map(formatArg).join(' ')
        if (line.length > 4000) line = line.slice(0, 4000) + '…'
        if (typeof redactSensitive === 'function') line = redactSensitive(line)
        writeEarlyStartupLog(level + ' ' + line)
      } catch { /* ignore */ }
    }
    if (rawError) {
      console.error = (...args) => {
        rawError(...args)
        write('console.error', args)
      }
    }
    if (rawWarn) {
      console.warn = (...args) => {
        rawWarn(...args)
        write('console.warn', args)
      }
    }
    console.__startupLogBridge = true
  } catch { /* ignore */ }
}

installConsoleLogBridge()

process.on('uncaughtException', (e) => {
  try { console.error('[uncaught]', e) } catch { /* ignore */ }
  writeEarlyStartupLog('未捕获异常', e)
  try { appendStartupLog('未捕获异常', e) } catch { /* ignore */ }
})
process.on('unhandledRejection', (e) => {
  try { console.error('[unhandled]', e) } catch { /* ignore */ }
  writeEarlyStartupLog('未处理 Promise 拒绝', e)
  try { appendStartupLog('未处理 Promise 拒绝', e) } catch { /* ignore */ }
})

let core
let connection
let catalog
let store
let scheduleTestAutoExit
let buildClaimNotification
let createSettingsStore
let LOAD_COUNT_OPTIONS
let DEFAULT_LOAD_COUNT
let formatStartupHeader
let formatDiagnostic
let formatErrorPageHtml
let redactSensitive
let getKnownError
let createConnectionManager
let createWeGameService
let resolveUserDataDir

try {
  core = require('../core')
  connection = core.connection
  catalog = core.catalog
  store = require('../core/lcu/store')
  ;({ scheduleTestAutoExit } = require('./test-auto-exit'))
  ;({ buildClaimNotification } = require('../core/claim-notify'))
  ;({ createSettingsStore, LOAD_COUNT_OPTIONS, DEFAULT_LOAD_COUNT } = require('../core/app-settings'))
  ;({ formatStartupHeader, formatDiagnostic, formatErrorPageHtml, redactSensitive } = require('./diagnostics'))
  ;({ getKnownError } = require('../core/error-catalog'))
  ;({ createConnectionManager } = require('../core/lcu/connection-manager'))
  ;({ createWeGameService } = require('../core/game/wegame'))
  ;({ resolveUserDataDir } = require('./user-data'))
} catch (error) {
  writeEarlyStartupLog('启动模块加载失败', error)
  showNativeFatal(
    'LeagueBuddy 启动失败',
    `程序启动文件加载失败：\n${(error && (error.stack || error.message)) || String(error)}\n\n日志：${earlyStartupLogPath() || '无法写入'}`
  )
  try { app.exit(1) } catch { /* ignore */ }
  throw error
}

app.setAppUserModelId('com.yg.leaguebuddy')
if (app.commandLine && typeof app.commandLine.appendSwitch === 'function') {
  app.commandLine.appendSwitch('no-sandbox')
}

const DEV_URL = process.env.VITE_DEV_URL || ''
const isDev = !!DEV_URL
const demo4x3 = process.argv.includes('--demo-4x3') || process.env.LEAGUEBUDDY_DEMO_4X3 === '1'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lcu',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
  },
])

let win = null
let persistWindowStateNow = null
let chatService = null
let voiceService = null
let blueEssenceService = null
let lootService = null
let claimService = null
let chatStatusService = null
let nativeInputService = null
let liveBridge = null
let settingsStore = null
let inGameService = null
let clipService = null
let clientService = null
let knowledgeStore = null
let liveGameService = null
let floatWindow = null
let voiceHotkey = null
let inGameHotkeys = null
let chatContext = null
let connectionManager = null
let weGameService = null
let updateDownloader = null
let aiEventLog = null
let aiGate = null
let aiStateWriter = null
let aiStateTimer = null
let aiConfigStore = null
let aiRuleEngine = null
let aiScenarios = null
let aiLiveEconomy = null
let aiLivePollAt = 0
let aiLivePolling = false
let aiLastGameId = null
let aiEmittedJungler = false
let aiLastEconomyKey = ''
let startupErrorShown = false
let firstIpcLogged = false
let startupHeaderLogged = false
let uiReady = false
let mainUiLoading = false
let watchdogTimer = null
const APP_START_AT = Date.now()
const STARTUP_WATCHDOG_MS = 15000

function isElevatedSafe() {
  try {
    return connection && typeof connection.isElevated === 'function' ? connection.isElevated() : false
  } catch {
    return false
  }
}

async function getCollectionCached(_conn, { force = false } = {}) {
  return core.getCollection({ force })
}

function startupLogPath() {
  return path.join(app.getPath('userData'), 'startup.log')
}

function appendStartupLog(message, error) {
  try {
    const dir = app.getPath('userData')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'startup.log')
    if (!startupHeaderLogged) {
      startupHeaderLogged = true
      try {
        const header = formatStartupHeader({ app, isElevated: isElevatedSafe })
        if (header) fs.appendFileSync(file, header, 'utf8')
      } catch {
        /* 环境头写入失败不影响启动 */
      }
    }
    const detail = error
      ? ` ${redactSensitive((error && error.stack) || (error && error.message) || String(error))}`
      : ''
    try {
      if (fs.statSync(file).size > 128 * 1024) {
        const old = fs.readFileSync(file, 'utf8')
        fs.writeFileSync(file, old.slice(-64 * 1024), 'utf8')
      }
    } catch {
      /* 首次启动还没有日志文件 */
    }
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${redactSensitive(message)}${detail}\n`, 'utf8')
  } catch {
    /* 日志写不了不影响启动 */
  }
}

function logStage(message) {
  appendStartupLog(`${message}（启动 ${Date.now() - APP_START_AT}ms）`)
}

function buildErrorPage(error, { title, code, reason, context } = {}) {
  const known = getKnownError(code || (error && error.code))
  const finalTitle = title || (known && known.title) || '程序启动遇到问题'
  const finalCode = (known && known.code) || code || (error && error.code) || 'UNKNOWN'
  const detail = formatDiagnostic({
    code: finalCode,
    title: finalTitle,
    reason: reason || (known && known.reason) || '',
    error,
    context: { logFile: startupLogPath(), ...(context || {}) },
    app,
    isElevated: isElevatedSafe,
  })
  const html = formatErrorPageHtml({
    title: finalTitle,
    detail,
    code: finalCode,
    reason: reason || (known && known.reason) || '',
    solutions: known ? known.solutions : [],
    logFile: startupLogPath(),
  })
  return { html, detail, title: finalTitle, code: finalCode }
}

function showStartupErrorPage(error, title = '程序启动遇到问题', options = {}) {
  if (startupErrorShown) return
  startupErrorShown = true
  if (watchdogTimer) {
    clearTimeout(watchdogTimer)
    watchdogTimer = null
  }
  appendStartupLog(title, error)
  let page
  try {
    page = buildErrorPage(error, { title, ...options })
    if (!win || win.isDestroyed()) createWindow({ load: false })
    if (!win || win.isDestroyed()) throw new Error('主窗口不可用')
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page.html)).catch(() => {})
    if (!win.isVisible()) win.show()
  } catch (fail) {
    try {
      const detail = page ? page.detail : redactSensitive((error && (error.stack || error.message)) || String(error || ''))
      dialog.showErrorBox('LeagueBuddy 启动失败', `${title}\n${detail}\n\n日志：${startupLogPath()}`)
    } catch {
      /* ignore */
    }
  }
}

function startStartupWatchdog() {
  if (watchdogTimer) clearTimeout(watchdogTimer)
  watchdogTimer = setTimeout(() => {
    watchdogTimer = null
    if (uiReady || startupErrorShown) return
    appendStartupLog('启动看门狗触发：主界面长时间未就绪')
    const err = Object.assign(new Error('等待主界面就绪超过 15 秒'), { code: 'STARTUP_WATCHDOG' })
    showStartupErrorPage(err, '启动超时', { code: 'STARTUP_WATCHDOG' })
  }, STARTUP_WATCHDOG_MS)
  if (watchdogTimer && typeof watchdogTimer.unref === 'function') watchdogTimer.unref()
}

function loadSplash() {
  if (!win || win.isDestroyed()) return Promise.resolve()
  mainUiLoading = false
  const splashPath = path.join(__dirname, 'splash.html')
  return win.loadFile(splashPath).then(() => {
    mainUiLoading = false
    logStage('启动页已显示')
  })
}

function isLowSpecMode() {
  try {
    const state = settingsStore && typeof settingsStore.get === 'function' ? settingsStore.get() : null
    return !!(state && state.compat && state.compat.lowSpecMode)
  } catch {
    return false
  }
}

// 旧版更新器要求更新包里存在 程序文件\LeagueBuddy.exe；新版主程序改名为 LeagueBuddyCore.exe，首次启动清理兼容转发入口
function cleanupLegacyInnerEntry() {
  if (!app.isPackaged) return
  try {
    const exeDir = path.dirname(app.getPath('exe'))
    const core = path.join(exeDir, 'LeagueBuddyCore.exe')
    const legacy = path.join(exeDir, 'LeagueBuddy.exe')
    if (fs.existsSync(core) && fs.existsSync(legacy)) {
      fs.rmSync(legacy, { force: true })
      appendStartupLog('已清理旧版兼容入口：程序文件/LeagueBuddy.exe（主程序为 LeagueBuddyCore.exe）')
    }
  } catch { /* ignore */ }
}

// 只在首次启动时往桌面创建一次快捷方式；用户删掉后不再检查、也不再重建
function ensureFirstRunDesktopShortcut() {
  if (!app.isPackaged || process.platform !== 'win32') return
  try {
    const marker = path.join(app.getPath('userData'), 'data', 'desktop-shortcut.json')
    if (fs.existsSync(marker)) return
    const record = { done: true, createdAt: new Date().toISOString(), ok: false }
    try {
      const innerDir = path.dirname(app.getPath('exe'))
      const outerExe = path.resolve(innerDir, '..', 'LeagueBuddy.exe')
      const desktop = app.getPath('desktop')
      const linkPath = desktop ? path.join(desktop, 'LeagueBuddy.lnk') : ''
      if (outerExe && fs.existsSync(outerExe) && linkPath) {
        record.linkPath = linkPath
        record.target = outerExe
        if (fs.existsSync(linkPath)) {
          record.ok = true
          record.existed = true
        } else if (shell && typeof shell.writeShortcutLink === 'function') {
          record.ok = !!shell.writeShortcutLink(linkPath, 'create', {
            target: outerExe,
            cwd: path.dirname(outerExe),
            icon: outerExe,
            iconIndex: 0,
            description: 'LeagueBuddy 英雄联盟助手',
          })
        } else {
          record.error = 'writeShortcutLink 不可用'
        }
      } else {
        record.error = '找不到外层启动器或桌面目录'
      }
    } catch (error) {
      record.error = String((error && error.message) || error)
    }
    try {
      fs.mkdirSync(path.dirname(marker), { recursive: true })
      fs.writeFileSync(marker, JSON.stringify(record, null, 2), 'utf8')
    } catch { /* ignore */ }
    if (record.ok) {
      appendStartupLog(`首次启动：桌面快捷方式${record.existed ? '已存在' : '已创建'}（${record.linkPath || ''}）`)
    } else {
      appendStartupLog(`首次启动：创建桌面快捷方式失败${record.error ? '：' + record.error : ''}（之后不再重试）`)
    }
  } catch { /* ignore */ }
}

function savedWindowState() {
  try {
    const state = settingsStore && typeof settingsStore.get === 'function' ? settingsStore.get().window : null
    if (!state || typeof state !== 'object') return null
    return state
  } catch {
    return null
  }
}

function windowBoundsVisible(bounds) {
  if (!bounds) return false
  try {
    const { screen } = require('electron')
    if (!screen || typeof screen.getAllDisplays !== 'function') return true
    const displays = screen.getAllDisplays() || []
    if (!displays.length) return true
    return displays.some((display) => {
      const area = display.workArea || display.bounds
      if (!area) return false
      const overlapX = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
      const overlapY = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
      return overlapX >= 200 && overlapY >= 120
    })
  } catch {
    return true
  }
}

function createWindow({ load = true } = {}) {
  const saved = demo4x3 ? null : savedWindowState()
  const restored = !!(saved && Number.isFinite(Number(saved.x)) && Number.isFinite(Number(saved.y)) && windowBoundsVisible(saved))
  const windowOptions = {
    width: demo4x3 ? 1440 : (restored ? Number(saved.width) : 1360),
    height: demo4x3 ? 1080 : (restored ? Number(saved.height) : 880),
    minWidth: demo4x3 ? 1200 : 1100,
    minHeight: demo4x3 ? 900 : 680,
    backgroundColor: '#0a0e14',
    frame: false,
    show: false,
    autoHideMenuBar: true,
    title: 'LeagueBuddy',
    webPreferences: {
      preload: !app.isPackaged && process.env.LEAGUEBUDDY_NO_PRELOAD === '1' ? undefined : path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  }
  if (restored) {
    windowOptions.x = Number(saved.x)
    windowOptions.y = Number(saved.y)
  }
  const thisWin = new BrowserWindow(windowOptions)
  win = thisWin
  thisWin.on('focus', () => { try { thisWin.flashFrame(false) } catch { /* ignore */ } })

  if (demo4x3) {
    thisWin.setAspectRatio(4 / 3)
    thisWin.setMinimumSize(1200, 900)
  }

  // 先把窗口显示出来，再初始化其它功能，避免用户双击后长时间没有任何反馈
  const willMaximize = !demo4x3 && (!saved || saved.maximized !== false)
  if (willMaximize) {
    thisWin.maximize()
  } else if (!demo4x3) {
    if (!restored) thisWin.center()
  } else {
    thisWin.center()
  }
  thisWin.show()
  if (demo4x3) thisWin.setBounds({ width: 1440, height: 1080 })
  appendStartupLog(`窗口已显示（启动 ${Date.now() - APP_START_AT}ms）`)
  if (!demo4x3) {
    const savedDesc = saved
      ? `${saved.width}x${saved.height} @ ${saved.x},${saved.y} 最大化=${saved.maximized !== false}`
      : '无记录'
    const actionDesc = willMaximize ? '最大化' : (restored ? '按记录恢复' : '居中显示')
    appendStartupLog(`窗口状态：记录=${savedDesc}，本次=${actionDesc}`)
  }

  if (!demo4x3) {
    let saveTimer = null
    const persistWindowState = (reason = 'auto') => {
      if (!settingsStore || thisWin.isDestroyed()) return
      try {
        const minimized = thisWin.isMinimized()
        const maximized = thisWin.isMaximized()
        const bounds = maximized || minimized ? thisWin.getNormalBounds() : thisWin.getBounds()
        if (!bounds || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height) || bounds.width < 200 || bounds.height < 200) return
        const previous = savedWindowState()
        const nextMaximized = minimized ? !!(previous && previous.maximized !== false) : maximized
        const next = {
          x: Math.round(bounds.x),
          y: Math.round(bounds.y),
          width: Math.round(bounds.width),
          height: Math.round(bounds.height),
          maximized: nextMaximized,
        }
        settingsStore.save({ window: next })
        if (reason !== 'auto') {
          appendStartupLog(`窗口状态已保存（${reason}）：${next.width}x${next.height} @ ${next.x},${next.y} 最大化=${next.maximized}`)
        }
      } catch { /* 保存窗口状态失败不影响使用 */ }
    }
    persistWindowStateNow = (reason = 'quit') => persistWindowState(reason)
    const schedulePersist = () => {
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = null
        persistWindowState()
      }, 400)
      if (saveTimer && typeof saveTimer.unref === 'function') saveTimer.unref()
    }
    thisWin.on('resize', schedulePersist)
    thisWin.on('move', schedulePersist)
    thisWin.on('maximize', schedulePersist)
    thisWin.on('unmaximize', schedulePersist)
    thisWin.on('close', () => {
      appendStartupLog('主窗口收到关闭事件')
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = null
      persistWindowState('close')
    })
  }

  let pageErrored = false
  thisWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  thisWin.webContents.on('did-finish-load', () => {
    if (pageErrored || startupErrorShown) return
    if (mainUiLoading) {
      logStage('主界面已加载')
    } else {
      logStage('启动页已加载')
    }
  })
  thisWin.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || String(url || '').startsWith('data:')) return
    pageErrored = true
    console.error('[startup] 页面加载失败', code, description, url)
    showStartupErrorPage(
      Object.assign(new Error(description || '页面加载失败'), { code: 'STARTUP_LOAD_FAILED', originalCode: code }),
      '主界面加载失败',
      { code: 'STARTUP_LOAD_FAILED' }
    )
  })
  thisWin.webContents.on('render-process-gone', (_event, details) => {
    const reason = (details && details.reason) || 'unknown'
    console.error('[startup] 渲染进程异常退出', reason)
    appendStartupLog('渲染进程异常退出', new Error(reason))
    if (reason !== 'clean-exit' && reason !== 'killed') {
      pageErrored = true
      showStartupErrorPage(new Error(`渲染进程异常退出：${reason}`), '主界面异常退出', { code: 'RENDERER_GONE' })
    }
  })
  thisWin.on('unresponsive', () => {
    appendStartupLog('主界面无响应')
  })

  thisWin.on('closed', () => {
    appendStartupLog('主窗口已关闭，退出应用')
    if (win === thisWin) win = null
    if (process.platform !== 'darwin') app.quit()
  })

  // renderer 错误/警告转发到主进程控制台（便于后台启动时诊断首屏问题）
  thisWin.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) console.log('[renderer:%s] %s (%s:%s)', level >= 3 ? 'error' : 'warn', message, sourceId, line)
    if (level >= 3) {
      try { appendStartupLog(`渲染进程错误: ${String(message).slice(0, 1000)} (${sourceId}:${line})`) } catch { /* ignore */ }
    }
  })

  if (load) loadMainUI()
}

function loadMainUI() {
  if (!win || win.isDestroyed()) return
  mainUiLoading = true
  if (isDev) {
    win.loadURL(DEV_URL).catch((error) => {
      console.error('[startup] 开发页加载失败', error)
      showStartupErrorPage(error, '主界面加载失败', { code: 'STARTUP_LOAD_FAILED' })
    })
    return
  }
  const idxPath = path.join(__dirname, '..', 'dist', 'index.html')
  const { pathToFileURL } = require('node:url')
  const u = new URL(pathToFileURL(idxPath).href)
  u.searchParams.set('_v', String(Date.now()))
  if (process.argv.includes('--tab=stats')) u.searchParams.set('tab', 'stats')
  win.loadURL(u.href).catch((error) => {
    console.error('[startup] 主界面加载失败', error)
    showStartupErrorPage(error, '主界面加载失败', { code: 'STARTUP_LOAD_FAILED' })
  })
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_evt, ...args) => {
    if (!firstIpcLogged && !channel.startsWith('win:')) {
      firstIpcLogged = true
      uiReady = true
      if (watchdogTimer) {
        clearTimeout(watchdogTimer)
        watchdogTimer = null
      }
      logStage(`主界面已就绪（首个请求 ${channel}）`)
    }
    try {
      const data = await fn(...args)
      return { ok: true, data }
    } catch (e) {
      const code = (e && e.code) || 'ERROR'
      const known = getKnownError(code)
      let diagnostic = ''
      try {
        diagnostic = formatDiagnostic({
          code,
          title: known && known.title,
          reason: known && known.reason,
          error: e,
          app,
          isElevated: isElevatedSafe,
        })
      } catch { /* 诊断生成失败不影响错误返回 */ }
      return {
        ok: false,
        error: redactSensitive((e && e.message) || String(e)),
        code,
        status: (e && e.status) || 0,
        known,
        diagnostic,
      }
    }
  })
}

function showClaimNotification(result) {
  try {
    if (!Notification.isSupported()) return
    const summary = buildClaimNotification(result)
    const notification = new Notification({ title: summary.title, body: summary.body })
    notification.on('click', () => {
      if (!win) return
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      win.webContents.send('app:navigate', 'daily-checkin')
    })
    notification.show()
  } catch (error) {
    console.error('[claim] 系统通知发送失败', error)
  }
}

// 需要落盘给用户打开的文件（导出 JSON、分享长图等）一律先弹系统另存为窗口
async function pickSavePath(options) {
  const owner = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null
  const result = owner
    ? await dialog.showSaveDialog(owner, options)
    : await dialog.showSaveDialog(options)
  if (!result || result.canceled || !result.filePath) return null
  return result.filePath
}

function broadcast(channel, payload) {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
}

function startLiveBridge() {
  try {
    const { createLiveBridge } = require('../core/matches/live-bridge')
    liveBridge = createLiveBridge({
      discover: (opts) => connection.discover(opts),
      sync: () => core.matchesSync({ count: 1000 }),
      emit: broadcast,
      log: (msg) => console.log(msg),
    })
    liveBridge.start()
  } catch (error) {
    console.error('[live] 启动对局监听失败', error)
  }
}

function registerIpc() {
  const { registerOpggIpc } = require('./opgg-ipc')
  registerOpggIpc(handle)
  const { registerMatchStatsIpc } = require('./match-stats-ipc')
  registerMatchStatsIpc(handle, {
    emit: (channel, payload) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
    },
    pickSavePath,
  })
  const { registerBanQueryIpc } = require('./ban-query-ipc')
  registerBanQueryIpc(handle, {
    settingsStore,
    dataDir: path.join(app.getPath('userData'), 'data'),
    emit: broadcast,
  })
  const surrenderVotes = require('../core/surrender-votes')
  surrenderVotes.configure({ dataDir: path.join(app.getPath('userData'), 'data') })
  handle('surrenderVotes:load', async (options) => surrenderVotes.getRecord(options?.key))
  handle('surrenderVotes:save', async (options) => surrenderVotes.saveRecord(options?.key, options?.record))
  const { createElectronChatService, registerChatIpc } = require('./chat-service')
  const { createNativeInputService } = require('./native-input-service')
  const { createVoiceService, registerVoiceIpc } = require('./voice-service')
  const { createBlueEssenceService, registerBlueEssenceIpc } = require('./blueessence-service')
  const { createLootService, registerLootIpc } = require('./loot-service')
  const { createClaimService, registerClaimIpc } = require('./claim-service')
  nativeInputService = createNativeInputService()
  handle('settings:get', async () => settingsStore.get())
  handle('settings:save', async (patch) => {
    const next = settingsStore.save(patch || {})
    broadcast('settings:changed', next)
    try { clientService?.refresh?.() } catch { /* ignore */ }
    try { inGameService?.refresh() } catch { /* ignore */ }
    try { floatWindow?.syncFromSettings() } catch { /* ignore */ }
    try {
      const savedVoice = settingsStore.get().voiceInput || {}
      if (savedVoice.hotkeyEnabled === false || isLowSpecMode()) voiceHotkey?.stop()
      else if (voiceService && typeof voiceService.getStatus === 'function' && voiceService.getStatus().state === 'ready' && voiceHotkey && !voiceHotkey.running) voiceHotkey.start()
      else voiceHotkey?.refresh()
    } catch { /* ignore */ }
    try {
      if (isLowSpecMode()) inGameHotkeys?.stop()
      else inGameHotkeys?.sync?.()
    } catch { /* ignore */ }
    try {
      if (isLowSpecMode()) liveGameService?.stop()
      else if (connectionManager?.getStatus?.().connected) liveGameService?.start()
    } catch { /* ignore */ }
    if (patch && patch.compat) appendStartupLog(`低配兼容模式：${isLowSpecMode() ? '已开启（关闭全局钩子、局内轮询与硬件加速，硬件加速重启后生效）' : '已关闭'}`)
    try { voiceService?.refreshHotwords?.() } catch { /* ignore */ }
    return next
  })
  const { createChatContext } = require('./chat-context')
  const { createInGameHotkeys } = require('./in-game-hotkeys')
  const { renderTemplateMessage } = require('../core/chat/template')
  const { pickTauntLine, loadTauntData } = require('../core/in-game/taunt')
  chatContext = createChatContext({})
  chatService = createElectronChatService({
    userDataDir: app.getPath('userData'),
    nativeInputService,
    getSettings: () => settingsStore.get(),
    onPresetsChanged: () => {
      try { inGameHotkeys?.sync?.() } catch { /* ignore */ }
    },
  })
  const { createClipService } = require('./clip-service')
  clipService = createClipService({
    clipsDir: path.join(app.getPath('userData'), 'clips'),
    broadcast,
    log: (msg) => appendStartupLog(String(msg)),
  })
  handle('clip:save', async (payload) => clipService.saveClip(payload || {}))
  handle('clip:failed', async (payload) => clipService.handleFailed(payload || {}))
  handle('clip:state', async () => clipService.getState())
  handle('clip:list', async () => clipService.listClips())
  handle('clip:openFolder', async () => {
    const dir = clipService.getClipsDir()
    if (!dir) return { ok: false, error: '未配置片段目录' }
    try { fs.mkdirSync(dir, { recursive: true }) } catch { /* ignore */ }
    const error = await shell.openPath(dir)
    return { ok: !error, error: error || '' }
  })
  const { createInGameService } = require('./in-game-service')
  // 桌面胶囊已移除：房间 / 匹配 / 自动接受 / 自动开始等都在主窗口「客户端」页面里
  floatWindow = null
  const { createEventLog } = require('../core/ai/event-log')
  aiEventLog = createEventLog({ dir: app.getPath('userData') })
  inGameService = createInGameService({
    dataDir: path.join(app.getPath('userData'), 'data'),
    probeLogPath: path.join(app.getPath('userData'), 'surrender-probe.log'),
    settingsStore,
    broadcast,
    chatService,
    floatWindow,
    clipService,
    eventLog: aiEventLog,
    getLowSpecMode: isLowSpecMode,
  })
  handle('ingame:getState', async () => inGameService.getState())
  handle('ingame:rulesState', async () => inGameService.getRulesState())
  handle('ingame:partyState', async () => inGameService.getPartyState())
  const knowledge = require('../core/knowledge')
  knowledgeStore = knowledge.loadKnowledgeStore(path.join(__dirname, '..', 'data', 'knowledge.json'), {
    log: (msg) => console.log(msg),
  })
  const { createLiveGameService } = require('./live-game-service')
  liveGameService = createLiveGameService({
    knowledge: knowledgeStore,
    emit: broadcast,
    log: (msg) => console.log(msg),
  })
  const { createClientService } = require('./client-service')
  clientService = createClientService({
    discover: (opts) => connection.discover(opts),
    broadcast,
    getSettings: () => settingsStore.get(),
    // 模式目录读取成功 / 失败及原因写进启动日志，便于排查「模式比客户端少」的反馈
    log: (msg) => appendStartupLog(String(msg)),
    eventLog: aiEventLog,
  })
  // AI 化第二、三波：护栏 + 状态快照 + 事件分发 + 规则与场景
  const { createGate } = require('../core/ai/gate')
  const { createAiService, registerAiIpc } = require('./ai-service')
  const { createStateWriter } = require('../core/ai/state')
  const { createConfigStore } = require('../core/ai/config-store')
  const { createRuleEngine } = require('../core/ai/rules')
  const { createAutoStartScenario } = require('../core/ai/scenarios/auto-start')
  const { createChampSelectScenario } = require('../core/ai/scenarios/champ-select')
  const { createLiveRemindScenario } = require('../core/ai/scenarios/live-remind')
  aiGate = createGate({ dir: app.getPath('userData') })
  const aiService = createAiService({ gate: aiGate, userDataDir: app.getPath('userData'), version: app.getVersion() })
  registerAiIpc(ipcMain, aiService, (state) => broadcast('ai:gate:state', state))
  aiConfigStore = createConfigStore({ dir: app.getPath('userData') })
  handle('ai:configGet', async () => ({ config: aiConfigStore.get(), errors: [] }))
  handle('ai:configSave', async (patch) => {
    const res = aiConfigStore.save(patch && typeof patch === 'object' ? patch : {})
    return { config: (res && res.config) || aiConfigStore.get(), errors: (res && res.errors) || [] }
  })
  handle('ai:configReset', async () => {
    const res = aiConfigStore.reset()
    return { config: (res && res.config) || aiConfigStore.get(), errors: (res && res.errors) || [] }
  })
  handle('ai:configBackup', async (label) => {
    const res = aiConfigStore.backup(label || '')
    return { name: (res && res.name) || '' }
  })
  handle('ai:configRestore', async (name) => {
    const res = aiConfigStore.restore(name || 'latest')
    return { config: (res && res.config) || aiConfigStore.get(), errors: (res && res.errors) || [], name: (res && res.name) || '' }
  })

  const getAiConfig = () => {
    try { return aiConfigStore.get() } catch { return null }
  }
  const aiNotify = (payload, extra) => {
    const p = typeof payload === 'string' ? { text: payload, ruleId: (extra && (extra.ruleId || extra.kind)) || '' } : (payload && typeof payload === 'object' ? payload : {})
    const text = String(p.text || '').trim()
    if (!text) return
    broadcast('ingame:notice', { type: 'ai-rule', ok: p.blocked !== true, text, ruleId: String(p.ruleId || ''), adviceLevel: p.adviceLevel || '' })
  }
  const aiExecute = async (capability, params, meta) => {
    const p = params && typeof params === 'object' ? params : {}
    const name = String(capability || '')
    const actionTypes = {
      'lobby.startMatchmaking': 'queue:start',
      'lobby.cancelMatchmaking': 'queue:cancel',
      'lobby.leave': 'lobby:leave',
      'ready.accept': 'ready:accept',
      'ready.decline': 'ready:decline',
      'champSelect.hover': 'champSelect:hover',
      'champSelect.lockIn': 'champSelect:commit',
      'champSelect.setSummonerSpells': 'champSelect:setSummonerSpells',
      'champSelect.setRunes': 'champSelect:setRunes',
      'champSelect.setItemSet': 'champSelect:setItemSet',
    }
    try {
      if (name === 'notify.send') {
        aiNotify({ text: p.text || p.title || '', ruleId: (meta && meta.ruleId) || '' })
        return { ok: true }
      }
      if (actionTypes[name]) {
        if (!clientService || typeof clientService.runAction !== 'function') return { ok: false, error: '客户端服务不可用' }
        const payload = { ...p, type: actionTypes[name] }
        if (name === 'champSelect.setItemSet' && !(Number(payload.summonerId) > 0)) {
          const st = clientService.getState && clientService.getState()
          const sid = Number(st && st.summoner && st.summoner.summonerId) || 0
          if (sid) payload.summonerId = sid
        }
        const res = await clientService.runAction(payload)
        return { ok: !!(res && res.ok), error: (res && res.error) || '', data: res }
      }
      if (name === 'status.get') {
        const status = connectionManager && typeof connectionManager.getStatus === 'function' ? connectionManager.getStatus() : null
        return { ok: true, data: status || { connected: false } }
      }
      if (name === 'lobby.getState' || name === 'champSelect.getState') {
        const st = clientService && clientService.getState ? clientService.getState() : null
        return { ok: true, data: name === 'lobby.getState' ? (st && st.lobby) || null : (st && st.champSelect) || null }
      }
      if (name === 'live.getState') {
        return { ok: true, data: liveGameService && liveGameService.getState ? liveGameService.getState() : null }
      }
      if (name === 'collection.get') {
        return { ok: true, data: await core.getCollection({ force: false }) }
      }
      if (name === 'matches.list') {
        return { ok: true, data: await core.matchesGames({ mode: p.mode || 'all', count: Number(p.count) || 300, queue: Number(p.queue) || undefined }) }
      }
      if (name === 'mastery.get') {
        const list = await core.getTopChampions({ limit: Number(p.limit) || 20, force: false })
        return { ok: true, data: { champions: Array.isArray(list) ? list : [] } }
      }
      return { ok: false, error: `未接入能力：${name}` }
    } catch (error) {
      return { ok: false, error: (error && error.message) || String(error || '执行失败') }
    }
  }
  const getOpggForAi = async (query) => {
    const opgg = require('../core/in-game/opgg-kr')
    const q = query && typeof query === 'object' ? query : {}
    if (q.detail) return opgg.getChampionDetails({ championId: Number(q.championId) || 0, role: String(q.role || ''), mode: 'ranked', force: false })
    return opgg.getModeData('ranked', { force: false })
  }
  const aiMastery = () => core.getTopChampions({ limit: 200, force: false })
  const aiCollection = () => core.getCollection({ force: false })
  const { fetchEnemyJunglerAnalysis } = require('../core/ai/jungle-data')
  aiScenarios = {
    autoStart: createAutoStartScenario({ getConfig: getAiConfig, execute: aiExecute, notify: aiNotify, gate: aiGate }),
    champSelect: createChampSelectScenario({ getConfig: getAiConfig, execute: aiExecute, notify: aiNotify, gate: aiGate, getMastery: aiMastery, getOpgg: getOpggForAi, getCollection: aiCollection }),
    liveRemind: createLiveRemindScenario({
      getConfig: getAiConfig,
      notify: aiNotify,
      getEconomy: () => aiLiveEconomy,
      getEnemyJunglerGames: (championId, ctx) => {
        const puuid = ctx && ctx.facts ? String(ctx.facts.puuid || '') : ''
        if (!puuid) return null
        return fetchEnemyJunglerAnalysis({ enemyPuuid: puuid })
      },
    }),
  }
  aiRuleEngine = createRuleEngine({ store: aiConfigStore, gate: aiGate, execute: aiExecute, notify: aiNotify, log: (msg) => appendStartupLog(String(msg)) })
  // 事件同时喂给规则引擎与三个场景；不改事件日志本身的行为
  const rawEventAppend = aiEventLog && typeof aiEventLog.append === 'function' ? aiEventLog.append.bind(aiEventLog) : null
  if (rawEventAppend) {
    aiEventLog.append = (type, facts, meta) => {
      const envelope = rawEventAppend(type, facts, meta)
      if (envelope) {
        try { Promise.resolve(aiRuleEngine.handleEvent(envelope)).catch(() => {}) } catch { /* ignore */ }
        for (const scenario of [aiScenarios.autoStart, aiScenarios.champSelect, aiScenarios.liveRemind]) {
          try {
            const out = scenario && typeof scenario.onEvent === 'function' ? scenario.onEvent(envelope) : null
            if (out && typeof out.catch === 'function') out.catch(() => {})
          } catch { /* ignore */ }
        }
      }
      return envelope
    }
  }
  const pollAiLiveEvents = (nowMs) => {
    try {
      const cs = clientService && clientService.getState ? clientService.getState() : null
      const phase = String((cs && cs.phase) || '')
      if (phase !== 'InProgress' && phase !== 'Reconnect') {
        aiEmittedJungler = false
        aiLastEconomyKey = ''
        aiLiveEconomy = null
        return
      }
      if (aiLivePolling || nowMs - aiLivePollAt < 3000) return
      aiLivePollAt = nowMs
      aiLivePolling = true
      Promise.resolve(core.getLiveGame({})).then((live) => {
        if (!live || !live.connected) return
        const gameId = (live.gameInfo && live.gameInfo.gameId) || null
        if (gameId && gameId !== aiLastGameId) {
          aiLastGameId = gameId
          aiEmittedJungler = false
          aiLastEconomyKey = ''
        }
        const teams = Array.isArray(live.teams) ? live.teams : []
        const enemyTeam = teams.find((team) => team && team.side === 'enemy') || null
        if (!aiEmittedJungler && enemyTeam && Array.isArray(enemyTeam.players)) {
          const jungler = enemyTeam.players.find((player) => player && (Number(player.spell1Id) === 11 || Number(player.spell2Id) === 11)) || null
          if (jungler && Number(jungler.championId) > 0) {
            aiEmittedJungler = true
            if (aiEventLog) {
              aiEventLog.append('live.enemy_jungler_identified', {
                championId: Number(jungler.championId) || 0,
                puuid: String(jungler.puuid || ''),
                name: String(jungler.displayName || jungler.name || ''),
                spell1Id: Number(jungler.spell1Id) || 0,
                spell2Id: Number(jungler.spell2Id) || 0,
              }, { source: 'main', gameId })
            }
          }
        }
        const eco = live.economy
        if (eco && eco.available && Number.isFinite(Number(eco.allyValue)) && Number.isFinite(Number(eco.enemyValue))) {
          const allyValue = Number(eco.allyValue)
          const enemyValue = Number(eco.enemyValue)
          aiLiveEconomy = { available: true, allyValue, enemyValue, diff: Number.isFinite(Number(eco.diff)) ? Number(eco.diff) : enemyValue - allyValue }
          const key = `${Math.round(allyValue / 250)}:${Math.round(enemyValue / 250)}`
          if (key !== aiLastEconomyKey && aiEventLog) {
            aiLastEconomyKey = key
            aiEventLog.append('live.equipment_lead_changed', { allyValue, enemyValue, diff: aiLiveEconomy.diff }, { source: 'main', gameId })
          }
        }
      }).catch(() => {}).finally(() => { aiLivePolling = false })
    } catch { aiLivePolling = false }
  }
  aiStateWriter = createStateWriter({ dir: app.getPath('userData'), throttleMs: 300 })
  const writeAiState = () => {
    try {
      let status = null
      try { status = connectionManager && typeof connectionManager.getStatus === 'function' ? connectionManager.getStatus() : null } catch { status = null }
      let live = null
      try { live = liveGameService && typeof liveGameService.getState === 'function' ? liveGameService.getState() : null } catch { live = null }
      let gateState = null
      try {
        const g = aiGate.getState()
        gateState = { writeEnabled: g.writeEnabled === true, stopped: g.stopped === true, reason: g.stopReason || '' }
      } catch { gateState = null }
      aiStateWriter.update({
        clientState: clientService ? clientService.getState() : null,
        ingameState: inGameService && typeof inGameService.getState === 'function' ? inGameService.getState() : null,
        settings: settingsStore ? settingsStore.get() : null,
        gate: gateState,
        extra: { connection: status, live },
      })
      pollAiLiveEvents(Date.now())
    } catch { /* 快照写出失败不影响主流程 */ }
  }
  aiStateTimer = setInterval(writeAiState, 500)
  if (aiStateTimer && typeof aiStateTimer.unref === 'function') aiStateTimer.unref()
  writeAiState()
  handle('client:getState', async () => clientService.getState())
  handle('client:action', async (payload) => clientService.runAction(payload || {}))
  // 客户端流程提醒（匹配成功、轮到自己选人）：窗口不在前台时只闪任务栏，不弹 Windows 系统通知
  // （系统通知只保留给自动领取）；回到前台后停止闪烁。
  handle('client:notify', async (payload) => {
    const p = payload && typeof payload === 'object' ? payload : {}
    const title = String(p.title || '').slice(0, 60)
    if (!title) return { ok: false, error: '缺少通知标题' }
    if (!win || win.isDestroyed() || win.isFocused()) return { ok: true, skipped: 'focused' }
    try { win.flashFrame(true) } catch { /* ignore */ }
    return { ok: true }
  })
  handle('client:opgg', async (payload) => {
    const mode = payload && payload.mode === 'aram' ? 'aram' : 'ranked'
    try {
      const opgg = require('../core/in-game/opgg-kr')
      const data = await opgg.getModeData(mode, { force: !!(payload && payload.force) })
      return {
        region: data.region || 'kr',
        mode: data.mode || mode,
        fetchedAt: data.fetchedAt || 0,
        list: Array.isArray(data.list) ? data.list : [],
        stale: !!data.stale,
        error: data.error || null,
      }
    } catch (error) {
      return { region: 'kr', mode, fetchedAt: 0, list: [], stale: true, error: (error && error.message) || 'OP.GG 读取失败' }
    }
  })
  handle('client:opggDetail', async (payload) => {
    const mode = payload && payload.mode === 'aram' ? 'aram' : 'ranked'
    try {
      const opgg = require('../core/in-game/opgg-kr')
      const data = await opgg.getChampionDetails({
        championId: Number(payload && payload.championId) || 0,
        mode,
        role: String((payload && payload.role) || ''),
        force: !!(payload && payload.force),
      })
      return data
    } catch (error) {
      return {
        championId: Number(payload && payload.championId) || 0,
        mode, fetchedAt: 0, stale: true, error: (error && error.message) || 'OP.GG 详情读取失败',
        summary: null, spells: [], runes: [], skills: [], skillMasteries: [],
        items: { starter: [], boots: [], core: [], last: [] }, counters: [], version: '',
      }
    }
  })
  handle('win:getPin', async () => (win ? win.isAlwaysOnTop() : false))
  handle('win:togglePin', async () => {
    if (!win) return { ok: false, pinned: false }
    const next = !win.isAlwaysOnTop()
    win.setAlwaysOnTop(next)
    return { ok: true, pinned: next }
  })
  handle('knowledge:meta', async () => knowledgeStore.getMeta())
  handle('knowledge:query', async (payload) => knowledgeStore.query(payload || {}))
  handle('knowledge:roster', async () => {
    try {
      const roster = inGameService?.getRoster?.()
      if (roster && Array.isArray(roster.entries)) return roster
    } catch { /* ignore */ }
    return { active: false, at: 0, phase: '', queueId: 0, entries: [] }
  })
  function currentRosterEntries() {
    try {
      const roster = inGameService?.getRoster?.()
      if (roster && Array.isArray(roster.entries) && roster.entries.length) return roster.entries
    } catch { /* ignore */ }
    try {
      const live = liveGameService?.getState?.()
      const id = Number(live && live.self && live.self.championId) || 0
      if (id) return [{ championId: id, championName: (live.self && live.self.championName) || '', team: 'self' }]
    } catch { /* ignore */ }
    return []
  }
  handle('knowledge:searchEntities', async (payload) => {
    const p = payload && typeof payload === 'object' ? payload : {}
    const roster = Array.isArray(p.roster) ? p.roster : currentRosterEntries()
    return knowledgeStore.searchEntities({ ...p, roster })
  })
  handle('knowledge:search', async (payload) => knowledgeStore.searchFacts(payload && typeof payload === 'object' ? payload : {}))
  handle('knowledge:liveState', async () => liveGameService.getState())
  handle('knowledge:setAugments', async (ids) => liveGameService.setAugments(ids))
  handle('ingame:getPanel', async () => inGameService.getPanel())
  handle('ingame:suggest', async (championId) => inGameService.sendSuggestion(championId))
  handle('ingame:panel', async (expanded) => {
    const next = !!expanded
    const saved = settingsStore.save({ champSelect: { floatExpanded: next } })
    broadcast('settings:changed', saved)
    floatWindow?.setExpanded?.(next)
    inGameService?.setExpanded?.(next)
    return { ok: true, expanded: next }
  })
  handle('ingame:resize', async (spec) => {
    floatWindow?.resizeHeight?.(spec)
    return { ok: true }
  })
  handle('ingame:automation', async (payload) => {
    const key = payload && payload.key
    if (!['autoAccept', 'autoStartMatchmaking', 'autoReturnToLobby'].includes(key)) {
      return { ok: false, error: '未知的自动化开关' }
    }
    const current = settingsStore.get().automation || {}
    const saved = settingsStore.save({ automation: { ...current, [key]: !!(payload && payload.value) } })
    broadcast('settings:changed', saved)
    inGameService?.refresh?.()
    return { ok: true, automation: saved.automation }
  })
  async function handlePresetHotkey(binding) {
    const preset = binding && binding.preset ? binding.preset : binding
    if (!preset || !preset.text) return
    try {
      const vars = await chatContext.collect()
      const text = renderTemplateMessage(preset.text, vars)
      if (!text) throw new Error('模板渲染后内容为空')
      const result = await chatService.sendLines([text], { purpose: 'preset' })
      const ok = !!(result && result.ok)
      const firstError = result && Array.isArray(result.results)
        ? (result.results.find((row) => row && row.error) || {}).error
        : ''
      const error = ok ? '' : (firstError || (result && result.error) || '发送失败')
      broadcast('chat:preset:triggered', { ok, presetId: preset.id || '', text, error })
      broadcast('ingame:notice', { type: 'preset', ok, text: ok ? `已发送预设：${text}` : `预设发送失败：${error}` })
    } catch (error) {
      const message = (error && error.message) || String(error)
      broadcast('chat:preset:triggered', { ok: false, presetId: preset.id || '', text: '', error: message })
      broadcast('ingame:notice', { type: 'preset', ok: false, text: `预设发送失败：${message}` })
    }
  }

  let tauntTriggerRunning = false
  async function handleTauntHotkey(ordinal) {
    if (tauntTriggerRunning) return
    const settings = settingsStore.get()
    if (!(settings.inGameSend && settings.inGameSend.tauntEnabled)) return
    tauntTriggerRunning = true
    try {
      const vars = await chatContext.collect()
      let championId = 0
      if (vars.champion) {
        const names = (chatContext.names && chatContext.names.names) || {}
        for (const [id, name] of Object.entries(names)) {
          if (name === vars.champion) { championId = Number(id); break }
        }
      }
      if (!championId) championId = Number(inGameService?.getSelfChampionId?.() || 0)
      const line = pickTauntLine(championId, ordinal, loadTauntData())
      if (!line) {
        broadcast('ingame:notice', { type: 'taunt', ok: false, text: '当前英雄没有可用的嘲讽台词' })
        return
      }
      const result = await chatService.sendLines([line], { channel: 'all', purpose: 'taunt' })
      const ok = !!(result && result.ok)
      const firstError = result && Array.isArray(result.results)
        ? (result.results.find((row) => row && row.error) || {}).error
        : ''
      const error = ok ? '' : (firstError || (result && result.error) || '发送失败')
      broadcast('chat:taunt:result', { ok, line, ordinal, error })
      broadcast('ingame:notice', { type: 'taunt', ok, text: ok ? `已发送嘲讽：${line}` : `嘲讽发送失败：${error}` })
    } catch (error) {
      const message = (error && error.message) || String(error)
      broadcast('chat:taunt:result', { ok: false, line: '', ordinal, error: message })
      broadcast('ingame:notice', { type: 'taunt', ok: false, text: `嘲讽发送失败：${message}` })
    } finally {
      tauntTriggerRunning = false
    }
  }

  inGameHotkeys = createInGameHotkeys({
    nativeInputService,
    getBindings: () => {
      try {
        return chatService.presets.load()
          .filter((item) => item && item.enabled !== false && item.hotkey)
          .map((item) => ({ ...item, preset: item }))
      } catch { return [] }
    },
    getSettings: () => settingsStore.get(),
    onPreset: (binding) => { handlePresetHotkey(binding) },
    onTaunt: (ordinal) => { handleTauntHotkey(ordinal) },
    log: (message) => console.error('[hotkeys]', message),
  })

  const { createVoiceHotkey } = require('./voice-hotkey')
  voiceService = createVoiceService({
    userDataDir: app.getPath('userData'),
    dataDir: path.join(app.getPath('userData'), 'data'),
    chatService,
    getSettings: () => settingsStore.get(),
    modelDir: path.join(app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath(), 'resources', 'models', 'asr-zh'),
  })
  voiceHotkey = createVoiceHotkey({
    nativeInputService,
    getSettings: () => settingsStore.get(),
    onPtt: (action, vk) => broadcast('voice:ptt', { action, vk }),
    log: (message) => console.error('[voice-hotkey]', message),
  })
  registerChatIpc(handle, { presets: chatService.presets, service: chatService })
  registerVoiceIpc(handle, voiceService)
  blueEssenceService = createBlueEssenceService({
    onProgress: (progress) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('be:purchase:progress', progress)
    },
  })
  registerBlueEssenceIpc(handle, blueEssenceService)
  lootService = createLootService({
    onProgress: (progress) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('loot:progress', progress)
    },
  })
  registerLootIpc(handle, lootService)
  claimService = createClaimService({
    dataDir: app.getPath('userData'),
    onAutoResult: (result) => {
      if (!result || !result.manual) showClaimNotification(result)
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('claim:auto:result', result)
    },
    onQueueUpdate: (state) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('claim:queue:update', state)
    },
  })
  registerClaimIpc(handle, claimService)
  try { claimService.onConnectionChange(connectionManager?.getStatus ? connectionManager.getStatus() : null) } catch { /* ignore */ }
  const { createChatStatusService } = require('../core/chat/status')
  chatStatusService = createChatStatusService({
    discover: (opts) => connection.discover(opts),
    request: require('../core/lcu/api').lcuRequest,
    getSettings: () => settingsStore.get(),
    saveSettings: (patch) => {
      const next = settingsStore.save(patch || {})
      broadcast('settings:changed', next)
      return next
    },
    onState: (state) => broadcast('chat:status', state),
    log: (msg) => appendStartupLog(String(msg)),
  })
  handle('chat:status:get', async () => chatStatusService.getState())
  handle('chat:status:set', async (payload) => chatStatusService.setAvailability(payload && payload.availability))
  voiceService.setListener((status) => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('voice:status', status)
    try {
      if (status && status.state === 'ready') {
        if (isLowSpecMode()) voiceHotkey?.stop()
        else voiceHotkey?.start()
      } else if (status && (status.state === 'idle' || status.state === 'error')) voiceHotkey?.stop()
    } catch { /* ignore */ }
  })

  handle('app:info', async () => ({
    settings: {
      defaultLoadCount: settingsStore.get().defaultLoadCount,
      loadCountOptions: LOAD_COUNT_OPTIONS,
      defaultLoadCountFallback: DEFAULT_LOAD_COUNT,
    },
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    userData: app.getPath('userData'),
    dev: isDev,
  }))

  async function allSkinIds() {
    const col = await core.getCollection()
    const out = []
    for (const ch of col.champions || []) {
      for (const sk of ch.skins || []) if (!sk.isBase) out.push(sk.id)
    }
    return out
  }

  handle('lcu:status', async (force) => {
    if (!connectionManager) {
      const diag = connection.diagnose()
      return {
        connected: false,
        state: 'disconnected',
        reason: diag.reason,
        code: diag.code || 'CLIENT_NOT_RUNNING',
        known: getKnownError(diag.code || 'CLIENT_NOT_RUNNING'),
        needsElevation: diag.needsElevation,
        elevated: diag.elevated,
        clientRunning: diag.clientRunning,
        clients: [],
        lockfile: diag.lockfile,
      }
    }
    if (force) await connectionManager.refresh({ force: true })
    return connectionManager.getStatus()
  })
  handle('lcu:connect', async (pid) => {
    if (!connectionManager) throw Object.assign(new Error('连接服务尚未初始化'), { code: 'LCU_CONNECT_FAILED' })
    return connectionManager.connect(pid)
  })
  handle('lcu:retry', async () => {
    if (!connectionManager) throw Object.assign(new Error('连接服务尚未初始化'), { code: 'LCU_CONNECT_FAILED' })
    return connectionManager.retry()
  })
  handle('lcu:listClients', async () => {
    return connectionManager ? connectionManager.listClients() : []
  })

  handle('app:gameInfo', async (force) => {
    if (!weGameService) throw Object.assign(new Error('WeGame 探测服务尚未初始化'), { code: 'WEGAME_NOT_FOUND' })
    return weGameService.discover({ force: !!force })
  })
  handle('app:launchWeGame', async (customPath) => {
    if (!weGameService) throw Object.assign(new Error('WeGame 服务尚未初始化'), { code: 'WEGAME_NOT_FOUND' })
    const result = await weGameService.launch(typeof customPath === 'string' ? customPath : '')
    appendStartupLog(`已启动 WeGame: ${result.executablePath}`)
    return result
  })
  handle('app:chooseWeGamePath', async () => {
    if (!weGameService) throw Object.assign(new Error('WeGame 服务尚未初始化'), { code: 'WEGAME_NOT_FOUND' })
    const options = {
      title: '选择 WeGame 程序',
      properties: ['openFile'],
      filters: [{ name: 'WeGame 程序', extensions: ['exe'] }],
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (!result || result.canceled || !result.filePaths || !result.filePaths[0]) return { canceled: true }
    const chosen = result.filePaths[0]
    const check = weGameService.validateWeGamePath(chosen)
    if (!check.ok) {
      throw Object.assign(new Error('选择的程序不是 WeGame 可执行文件，请选择 wegame.exe 或 WeGameLauncher\\launcher.exe'), { code: 'WEGAME_NOT_FOUND' })
    }
    const next = settingsStore.save({ game: { weGamePath: check.path } })
    broadcast('settings:changed', next)
    weGameService.resetCache?.()
    const info = await weGameService.discover({ force: true })
    appendStartupLog(`已选择 WeGame 路径: ${check.path}`)
    return { canceled: false, info }
  })

  handle('usage:load', async (force) => {
    return core.getUsage({ force: !!force })
  })

  let relaunchElevatedInFlight = null
  handle('app:relaunchElevated', () => {
    if (relaunchElevatedInFlight) return relaunchElevatedInFlight
    relaunchElevatedInFlight = (async () => {
    if (core.connection.isElevated()) {
      throw new Error('当前已经是管理员权限，重启不会改变结果。请按提示重启游戏客户端后再点右上角刷新。')
    }

    const { execFile } = require('node:child_process')
    const fsx = require('node:fs')
    const exe = process.execPath
    const appPath = app.getAppPath()
    let workdir = path.dirname(exe)
    if (!app.isPackaged) {
      workdir = appPath
      try {
        if (!fsx.statSync(appPath).isDirectory()) workdir = path.dirname(appPath)
      } catch {
        workdir = path.dirname(appPath)
      }
    }

    const psQuote = (value) => "'" + String(value).replace(/'/g, "''") + "'"
    const relaunchArgs = app.isPackaged ? process.argv.slice(1) : [appPath, ...process.argv.slice(1)]
    const launchArgs = [...relaunchArgs]
    if (!launchArgs.some((arg) => String(arg).toLowerCase() === '--no-sandbox')) launchArgs.push('--no-sandbox')
    if (!launchArgs.some((arg) => String(arg).toLowerCase() === '--from-launcher')) launchArgs.push('--from-launcher')
    const argList = launchArgs.length
      ? ' -ArgumentList @(' + launchArgs.map((arg) => psQuote(arg)).join(', ') + ')'
      : ''
    const launch = `Start-Process -FilePath ${psQuote(exe)}${argList} -WorkingDirectory ${psQuote(workdir)} -Verb RunAs -PassThru`
    const cmd = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Stop'; $p = ${launch}; if ($p) { $p.Id }`
    const encoded = Buffer.from(cmd, 'utf16le').toString('base64')
    const logPath = path.join(app.getPath('userData'), 'relaunch.log')

    // 先释放单实例锁，避免提权后的新进程启动时被旧进程挡住
    try { persistWindowStateNow?.('relaunch') } catch { /* ignore */ }
    try { app.releaseSingleInstanceLock() } catch { /* ignore */ }
    const reacquireLock = () => {
      try {
        if (!app.requestSingleInstanceLock()) {
          // 已有其他实例接管（例如新进程已启动），当前实例退出即可
          try { persistWindowStateNow?.('relaunch') } catch { /* ignore */ }
          setTimeout(() => app.exit(0), 50)
        }
      } catch {
        /* ignore */
      }
    }

    return new Promise((resolve, reject) => {
      try {
        fsx.appendFileSync(logPath, `
[${new Date().toISOString()}] ${redactSensitive(cmd)}
`)
      } catch {
        /* ignore */
      }
      try {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-OutputFormat', 'Text', '-EncodedCommand', encoded],
          { windowsHide: true, timeout: 120000, encoding: 'utf8' },
          (err, out, errOut) => {
            try {
              fsx.appendFileSync(
                logPath,
                `  err=${(err && err.message) || 'none'} stderr=${(errOut || '').trim()} out=${(out || '').trim()}
`
              )
            } catch {
              /* ignore */
            }
            if (err) {
              reacquireLock()
              reject(new Error((errOut || '').trim() || err.message || '提权重启失败'))
              return
            }
            resolve(true)
            setTimeout(() => app.exit(0), 50)
          }
        )
      } catch (error) {
        reacquireLock()
        reject(error)
      }
    })
    })().finally(() => { relaunchElevatedInFlight = null })
    return relaunchElevatedInFlight
  })

  handle('lcu:collection', async (force) => {
    const conn = await connection.discover({ force: !!force })
    if (!conn) throw Object.assign(new Error('客户端未连接'), { code: 'NO_CLIENT' })
    return getCollectionCached(conn, { force: !!force })
  })

  handle('catalog:load', async (force) => {
    const conn = await connection.discover()
    const data = await catalog.load(conn, { force: !!force })
    return {
      source: data.source,
      skinCount: data.skinCount,
      championCount: data.championCount,
      fetchedAt: data.fetchedAt,
    }
  })

  handle('catalog:clear', async () => {
    catalog.clear()
    return true
  })

  handle('store:probe', async () => {
    const conn = await connection.discover()
    if (!conn) throw Object.assign(new Error('客户端未连接'), { code: 'NO_CLIENT' })
    return store.probe(conn)
  })

  handle('store:prices', async (skinIds) => {
    const conn = await connection.discover()
    if (!conn) throw Object.assign(new Error('客户端未连接'), { code: 'NO_CLIENT' })
    const [prices, sales] = await Promise.all([
      store.fetchPrices(conn, { skinIds: skinIds || null }),
      store.fetchSales(conn),
    ])

    const saleMap = new Map(sales.map((s) => [s.skinId, s]))
    for (const [id, p] of Object.entries(prices)) {
      const s = saleMap.get(Number(id))
      if (s && s.saleRp && p.rp && s.saleRp < p.rp) {
        p.originalRp = p.rp
        p.rp = s.saleRp
        p.discountPct = Math.round((1 - p.rp / p.originalRp) * 100)
        p.onSale = true
        p.saleEnd = s.endDate
      }
    }
    return { prices, sales, fetchedAt: Date.now() }
  })

  handle('store:items', async (opts) => core.getStoreItems(opts || {}))
  handle('store:mythic', async (opts) => core.getMythicShop(opts || {}))
  handle('stats:champions', async (opts) => core.getChampionStats(opts || {}))
  handle('activities:list', async (force) => core.getActivities({ force: !!force }))

  handle('poro:status', async (force) => core.getPoroStatus({ force: !!force }))
  handle('poro:action', async (payload) => {
    const p = payload || {}
    return core.poroAction(p.type, { dry: !!p.dry, goodsIds: p.goodsIds })
  })
  handle('poro:config', async (payload) => {
    const p = payload || {}
    return core.poroConfig({ op: p.op || 'get', items: p.items })
  })
  handle('video:map', async () => {
    const m = core.videoMap.getMap()
    return { generatedAt: m.generatedAt, sourceMid: m.sourceMid, count: m.count, items: m.items }
  })
  handle('video:refresh', async () => core.videoMap.refresh(true))
  handle('app:checkUpdate', async (force) => {
    const result = await core.appUpdate.check(!!force)
    return { ...result, updateState: updateDownloader ? updateDownloader.getState() : null }
  })
  handle('app:updateState', async () => {
    const state = updateDownloader ? updateDownloader.getState() : { status: 'idle' }
    return { ...state, lastResult: updateDownloader ? updateDownloader.readLastResult() : null }
  })
  handle('app:updateAckResult', async () => (updateDownloader ? updateDownloader.clearLastResult() : true))
  handle('app:updateDownload', async (version) => {
    if (!updateDownloader) throw Object.assign(new Error('更新组件未初始化'), { code: 'UPDATE_DOWNLOAD_FAILED' })
    const latest = core.appUpdate.getCachedLatest()
    if (!latest) throw Object.assign(new Error('请先检查更新'), { code: 'UPDATE_CHECK_FAILED' })
    if (version && String(version) !== String(latest.version)) {
      throw Object.assign(new Error('线上版本已变化，请重新检查更新'), { code: 'UPDATE_CHECK_FAILED' })
    }
    return updateDownloader.download(latest)
  })
  handle('app:updateCancel', async () => (updateDownloader ? updateDownloader.cancel() : false))
  handle('app:updateApply', async (payload) => {
    if (!updateDownloader) throw Object.assign(new Error('更新组件未初始化'), { code: 'UPDATE_APPLY_FAILED' })
    const version = typeof payload === 'string' ? payload : (payload && payload.version) || ''
    const staged = await updateDownloader.verifyStaged(version)
    if (!app.isPackaged) {
      throw Object.assign(new Error('开发模式下不执行自动覆盖安装，请使用打包后的便携版'), { code: 'UPDATE_APPLY_FAILED' })
    }
    const exe = app.getPath('exe')
    const exeDir = path.dirname(exe)
    const targetRoot = path.dirname(exeDir)
    const outerExe = path.join(targetRoot, 'LeagueBuddy.exe')
    const innerExe = path.join(exeDir, 'LeagueBuddyCore.exe')
    if (path.basename(exeDir) !== '程序文件' || !fs.existsSync(outerExe) || !fs.existsSync(innerExe)) {
      throw Object.assign(new Error('当前运行目录不是便携版布局，无法自动安装更新'), { code: 'UPDATE_APPLY_FAILED' })
    }
    const updaterSource = path.join(exeDir, 'LeagueBuddyUpdater.exe')
    if (!fs.existsSync(updaterSource)) {
      throw Object.assign(new Error('更新程序 LeagueBuddyUpdater.exe 缺失，请重新解压完整安装包'), { code: 'UPDATE_APPLY_FAILED' })
    }
    const updatesDir = updateDownloader.getUpdatesDir()
    const updaterCopy = path.join(updatesDir, 'updater.exe')
    try {
      fs.mkdirSync(updatesDir, { recursive: true })
      fs.copyFileSync(updaterSource, updaterCopy)
    } catch (e) {
      throw Object.assign(new Error('无法准备更新程序：' + ((e && e.message) || e)), { code: 'UPDATE_APPLY_PERMISSION' })
    }
    const args = [
      '--zip', staged.path,
      '--target', targetRoot,
      '--wait-pid', String(process.pid),
      '--log', updateDownloader.getLogFile(),
      '--result', updateDownloader.getResultFile(),
      '--version', staged.version,
      '--from-version', String(app.getVersion() || ''),
      '--relaunch', outerExe,
    ]
    const { spawn } = require('node:child_process')
    await new Promise((resolve, reject) => {
      let child
      try {
        child = spawn(updaterCopy, args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false, cwd: targetRoot })
      } catch (e) {
        reject(Object.assign(new Error('启动更新程序失败：' + ((e && e.message) || e)), { code: 'UPDATE_APPLY_FAILED' }))
        return
      }
      let done = false
      const timer = setTimeout(() => {
        if (done) return
        done = true
        resolve()
      }, 1500)
      child.once('error', (e) => {
        if (done) return
        done = true
        clearTimeout(timer)
        const code = e && (e.code === 'EACCES' || e.code === 'EPERM') ? 'UPDATE_APPLY_PERMISSION' : 'UPDATE_APPLY_FAILED'
        reject(Object.assign(new Error('启动更新程序失败：' + ((e && e.message) || e)), { code }))
      })
      child.once('spawn', () => {
        if (done) return
        done = true
        clearTimeout(timer)
        try { child.unref() } catch { /* ignore */ }
        resolve()
      })
    })
    appendStartupLog(`已启动更新程序，准备退出并安装 v${staged.version}`)
    setTimeout(() => {
      try { app.quit() } catch { /* ignore */ }
    }, 450)
    return { started: true, version: staged.version }
  })
  handle('app:updateOpenLog', async () => {
    const file = updateDownloader ? updateDownloader.getLogFile() : path.join(app.getPath('userData'), 'update.log')
    if (!fs.existsSync(file)) {
      const dir = path.dirname(file)
      const err = await shell.openPath(dir)
      if (err) throw Object.assign(new Error(err), { code: 'OPEN_LOG_FAILED' })
      return { opened: 'folder', path: dir }
    }
    const err = await shell.openPath(file)
    if (err) throw Object.assign(new Error(err), { code: 'OPEN_LOG_FAILED' })
    return { opened: 'file', path: file }
  })
  handle('plans:share', async (id) => {
    const all = await allSkinIds()
    return core.plans.sharePlan(id, all)
  })
  handle('plans:import', async (payload) => {
    const all = await allSkinIds()
    return core.plans.importPlan((payload && payload.code) || '', (payload && payload.name) || '', all)
  })

  handle('plans:list', async () => ({ plans: await core.listPlans() }))
  handle('plans:save', async (payload) => core.savePlan(payload || {}))
  handle('plans:delete', async (id) => core.deletePlan(id))

  handle('app:copyText', async (text) => {
    try {
      const { clipboard } = require('electron')
      clipboard.writeText(String(text || ''))
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  handle('app:openExternal', async (url) => {
    if (typeof url === 'string' && /^https?:/i.test(url)) {
      await shell.openExternal(url)
      return { ok: true }
    }
    return { ok: false, error: '只允许 http/https' }
  })

  handle('app:openLogFolder', async () => {
    const dir = app.getPath('userData')
    const err = await shell.openPath(dir)
    if (err) throw Object.assign(new Error(err), { code: 'OPEN_LOG_FAILED' })
    return true
  })
  handle('app:diagnosticInfo', async () => {
    const { collectEnvironment } = require('./diagnostics')
    return { env: collectEnvironment({ app, isElevated: isElevatedSafe }), logFile: startupLogPath() }
  })
  ipcMain.handle('app:diagnosticExport', async () => {
    try {
      const { exportDiagnosticBundle, buildBundleOptions } = require('./diagnostics')
      let display = null
      try {
        const { screen } = require('electron')
        if (screen && typeof screen.getPrimaryDisplay === 'function') display = screen.getPrimaryDisplay()
      } catch { /* 显示器信息不可用时忽略 */ }
      let connectionStatus = null
      try {
        connectionStatus = connectionManager && typeof connectionManager.getStatus === 'function'
          ? connectionManager.getStatus()
          : null
      } catch { /* 连接状态读取失败时忽略 */ }
      let settings = null
      try {
        settings = settingsStore && typeof settingsStore.get === 'function' ? settingsStore.get() : null
      } catch { /* 设置读取失败时忽略 */ }
      let info = null
      try {
        info = {
          version: app.getVersion(),
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          userData: app.getPath('userData'),
          dev: isDev,
        }
      } catch { /* ignore */ }
      const bundleOptions = buildBundleOptions({
        app,
        isElevated: isElevatedSafe,
        settings,
        connectionStatus,
        display,
        info,
        userDataChoice,
      })
      return await exportDiagnosticBundle({
        pickSavePath: (options) => pickSavePath(options),
        bundleOptions,
      })
    } catch (error) {
      return { ok: false, cancelled: false, error: redactSensitive((error && error.message) || String(error)) }
    }
  })
  handle('app:retryUI', async () => {
    startupErrorShown = false
    uiReady = false
    loadMainUI()
    return true
  })

  handle('win:minimize', async () => (win ? win.minimize() : null))
  handle('win:toggleMaximize', async () => {
    if (!win) return null
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  handle('win:close', async () => {
    appendStartupLog('收到关闭主窗口请求（标题栏关闭按钮）')
    return win ? win.close() : null
  })

  handle('analyze', async (payload) => {
    const conn = await connection.discover()
    if (!conn) throw Object.assign(new Error('客户端未连接'), { code: 'NO_CLIENT' })
    const text = (payload && payload.text) || ''
    const prices = (payload && payload.prices) || {}
    const [usg, result] = await Promise.all([
      core.getUsage().catch(() => null),
      core.analyze(text, {
        prices,
        withPrices: !prices || !Object.keys(prices).length,
        withUsage: false,
        refresh: !!(payload && payload.refresh),
      }),
    ])
    return {
      ...result,
      stats: (await core.getCollection()).stats,
      summoner: (await core.getCollection()).summoner,
      usage: usg ? { ...usg, byChampion: undefined } : null,
    }
  })

  handle('skin:parse', async (payload) => {
    const col = await core.getCollection()
    const cat = await catalog.load(null)
    const text = (payload && payload.text) || ''
    const r = core.analyzer.analyze(text, col, cat, {})
    const all = []
    const seen = new Set()
    for (const k of ['S', 'A', 'B', 'C', 'D', 'skip']) {
      for (const it of r.groups[k] || []) {
        if (seen.has(it.skinId)) continue
        seen.add(it.skinId)
        all.push(it)
      }
    }

    const extra = core.analyzer.extractSkinNames(text, cat)
    for (const sk of extra) {
      if (seen.has(sk.id)) continue
      seen.add(sk.id)
      const champ = col.champions.find((c) => c.id === sk.championId)
      all.push({
        skinId: sk.id,
        skinName: sk.name,
        championId: sk.championId,
        championName: (champ && champ.name) || sk.championName || '',
        rarity: sk.rarity,
        rarityLabel: sk.rarityLabel,
        tilePath: sk.tilePath,
      })
    }
    const { extractDeadline } = require('../core/dateextract')
    return { items: all, summary: { ...r.summary, matched: all.length }, expiresAt: extractDeadline(text) }
  })

}

// 用户直接双击 程序文件 里的主程序时，自动转交上一级启动器，保证文件解锁与失败提示等保护生效
if (app.isPackaged && process.platform === 'win32' && !process.argv.includes('--from-launcher')) {
  try {
    const outerExe = path.resolve(path.dirname(app.getPath('exe')), '..', 'LeagueBuddy.exe')
    if (fs.existsSync(outerExe)) {
      const { spawn } = require('node:child_process')
      const child = spawn(outerExe, process.argv.slice(1), { detached: true, stdio: 'ignore', cwd: path.dirname(outerExe) })
      if (child && child.pid) {
        child.unref()
        writeEarlyStartupLog('检测到直接启动程序文件，已转交外层启动器')
        app.exit(0)
      }
    }
  } catch { /* 转交失败时按原样继续启动 */ }
}

let userDataChoice = null
if (typeof app.setPath === 'function' && typeof app.getPath === 'function') {
  try {
    const exePath = app.isPackaged ? app.getPath('exe') : ''
    const appPath = typeof app.getAppPath === 'function' ? app.getAppPath() : ''
    userDataChoice = resolveUserDataDir({ isPackaged: !!app.isPackaged, exePath, appPath, env: process.env, osImpl: os })
    if (userDataChoice && userDataChoice.dir) app.setPath('userData', userDataChoice.dir)
  } catch (error) {
    console.warn('[portable] 解析数据目录失败，使用默认路径:', error && error.message)
  }
}

// 单实例锁放在 userData 重定向之后，锁文件才会落在便携目录内，不写到 %APPDATA%
const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  writeEarlyStartupLog('单实例锁获取失败：已有 LeagueBuddy 实例或残留进程，本次启动退出')
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) {
      if (app.isReady()) createWindow()
      else app.whenReady().then(() => { if (!win) createWindow() }).catch(() => {})
      return
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })

  let earlyLowSpec = false
  try {
    if (!settingsStore && typeof app.getPath === 'function') {
      settingsStore = createSettingsStore({ dataDir: path.join(app.getPath('userData'), 'data') })
    }
    const early = settingsStore && typeof settingsStore.get === 'function' ? settingsStore.get() : null
    earlyLowSpec = !!(early && early.compat && early.compat.lowSpecMode)
  } catch (error) {
    writeEarlyStartupLog('读取设置失败', error)
  }
  if (earlyLowSpec) {
    try { app.disableHardwareAcceleration() } catch { /* ignore */ }
    writeEarlyStartupLog('低配兼容模式已启用：关闭硬件加速')
  }

  app.whenReady().then(async () => {
    // 紧急录制：渲染进程调 getDisplayMedia 时由主进程挑游戏窗口（找不到就退到主屏幕）
    try {
      session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
        desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false })
          .then((sources) => {
            const game = (sources || []).find((source) => /league of legends/i.test(source.name || ''))
            const screen = (sources || []).find((source) => String(source.id || '').startsWith('screen:'))
            const picked = game || screen || (sources || [])[0]
            if (!picked) return callback({})
            callback({ video: picked })
          })
          .catch(() => callback({}))
      })
    } catch (error) {
      appendStartupLog('紧急录制采集器初始化失败', error)
    }
    if (!settingsStore) {
      try {
        settingsStore = createSettingsStore({ dataDir: path.join(app.getPath('userData'), 'data') })
      } catch (error) {
        appendStartupLog('读取设置失败，将使用默认窗口与配置', error)
      }
    }
    if (isLowSpecMode()) appendStartupLog('低配兼容模式已开启：不安装全局快捷键钩子、不启动局内实时轮询，硬件加速已关闭')
    cleanupLegacyInnerEntry()
    // 第一件事先把窗口和启动页亮出来，后续配置和初始化都在启动页可见后完成
    createWindow({ load: false })
    ensureFirstRunDesktopShortcut()
    startStartupWatchdog()
    try {
      if (typeof app.getGPUFeatureStatus === 'function') {
        appendStartupLog(`GPU 功能状态: ${JSON.stringify(app.getGPUFeatureStatus())}`)
      }
    } catch { /* ignore */ }
    try {
      const { screen } = require('electron')
      if (screen && typeof screen.getPrimaryDisplay === 'function') {
        const display = screen.getPrimaryDisplay()
        appendStartupLog(`主显示器: ${display.size.width}x${display.size.height} 缩放 ${display.scaleFactor}x`)
      }
    } catch { /* ignore */ }
    try {
      await loadSplash()
    } catch (error) {
      appendStartupLog('启动页加载失败', error)
    }
    logStage('数据目录与基础配置初始化')
    if (userDataChoice && userDataChoice.fallback) {
      appendStartupLog(`首选数据目录不可用，已回退到 ${userDataChoice.dir}`, new Error((userDataChoice.failures || []).map((x) => x.dir).join('; ') || 'fallback'))
    }
    try { fs.rmSync(path.join(os.tmpdir(), 'lol-champion-stats.json'), { force: true }) } catch { /* 清理旧版临时缓存 */ }
    try { fs.rmSync(path.join(os.tmpdir(), 'lol-lcu-conn-cache.json'), { force: true }) } catch { /* 清理旧版临时缓存 */ }

    core.configure({ cacheDir: path.join(app.getPath('userData'), 'cache') })
    core.matchesConfigure({
      dataDir: path.join(app.getPath('userData'), 'db'),
      assetsCacheDir: path.join(app.getPath('userData'), 'cache', 'lcu-assets'),
    })
    core.plansConfigure(path.join(app.getPath('userData')))
    core.poroConfigure(path.join(app.getPath('userData')))
    core.videoMap.configure({
      bundledFile: path.join(app.getAppPath(), 'data', 'bili-map.json'),
      userDataDir: app.getPath('userData'),
    })
    core.appUpdate.configure({
      userDataDir: app.getPath('userData'),
      currentVersion: app.getVersion(),
    })
    try {
      const { createUpdateDownloader } = require('../core/update-downloader')
      updateDownloader = createUpdateDownloader({
        userDataDir: app.getPath('userData'),
        logger: (line) => appendStartupLog(String(line)),
        onState: (state) => broadcast('update:state', state),
      })
      updateDownloader.init().catch(() => {})
    } catch (error) {
      appendStartupLog('更新组件初始化失败', error)
    }
    connection.configure({ userDataDir: app.getPath('userData') })
    require('../core/prestige').configure({ userDataDir: app.getPath('userData') })
    require('../core/release').configure({ userDataDir: app.getPath('userData') })
    if (!settingsStore) settingsStore = createSettingsStore({ dataDir: path.join(app.getPath('userData'), 'data') })
    weGameService = createWeGameService({
      log: (msg) => appendStartupLog(String(msg)),
      getCustomPath: () => {
        try { return settingsStore?.get()?.game?.weGamePath || '' } catch { return '' }
      },
    })
    connectionManager = createConnectionManager({
      userDataDir: app.getPath('userData'),
      logger: (msg) => appendStartupLog(String(msg)),
    })
    let lastConnectionIdentity = ''
    connectionManager.subscribe((status) => {
      const identity = status.connected
        ? `${(status.summoner && status.summoner.puuid) || ''}:${(status.summoner && status.summoner.summonerId) || ''}`
        : ''
      if (identity !== lastConnectionIdentity) {
        lastConnectionIdentity = identity
        try { require('../core/poro').invalidate() } catch { /* ignore */ }
      }
      broadcast('lcu:status', status)
      try {
        if (status.connected && !isLowSpecMode()) liveGameService?.start()
        else liveGameService?.stop()
      } catch { /* ignore */ }
      try {
        if (isLowSpecMode()) {
          inGameHotkeys?.stop()
          voiceHotkey?.stop()
        } else {
          inGameHotkeys?.sync?.()
        }
      } catch { /* ignore */ }
      try { clientService?.refresh?.() } catch { /* ignore */ }
      try { chatStatusService?.onConnectionChange?.(!!status.connected) } catch (error) { appendStartupLog('聊天状态同步失败', error) }
      try { claimService?.onConnectionChange?.(status) } catch (error) { appendStartupLog('自动领取连接判定失败', error) }
    })

    setTimeout(() => {
      core.videoMap
        .refresh(false)
        .then((r) => r && r.updated && console.log('[video] 映射已更新', r.count, '条'))
        .catch(() => {})
    }, 6000)

    const releaseDb = require('../core/release')
    releaseDb
      .fillMissingFromBili({ limit: 20 })
      .then((r) => r && r.filled && console.log('[release] B 站补全', r.filled, '条'))
      .catch(() => {})

    const prestige = require('../core/prestige')
    prestige
      .ensureFresh()
      .then((r) => r && r.ok && !r.skipped && console.log('[prestige] 已更新', r.count, '条'))
      .catch(() => {})

    protocol.handle('lcu', async (request) => {
      const contentTypeByPath = (p) => {
        const ext = path.extname(p).toLowerCase()
        if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
        if (ext === '.webp') return 'image/webp'
        if (ext === '.svg') return 'image/svg+xml'
        if (ext === '.json') return 'application/json'
        return 'image/png'
      }
      try {
        const u = new URL(request.url)
        const apiPath = '/' + u.hostname + decodeURIComponent(u.pathname)
        // 图标落本地缓存：首次从客户端取回后写盘，之后离线/重启也能显示
        const iconDir = path.join(app.getPath('userData'), 'cache', 'lcu-assets', 'icons')
        const cacheFile = path.join(iconDir, crypto.createHash('sha1').update(apiPath).digest('hex') + (path.extname(u.pathname) || '.png'))
        try {
          const cached = fs.readFileSync(cacheFile)
          return new Response(cached, {
            status: 200,
            headers: { 'content-type': contentTypeByPath(cacheFile), 'cache-control': 'public, max-age=86400' },
          })
        } catch {
          /* 未命中磁盘缓存，走客户端获取 */
        }
        const conn = await connection.discover()
        if (!conn) return new Response('no client', { status: 503 })
        const { lcuBinary } = require('../core/lcu/api')
        const r = await lcuBinary(conn, apiPath)
        if (!r.status || !r.buffer) return new Response('not found', { status: 404 })
        if (r.status === 200) {
          try {
            fs.mkdirSync(iconDir, { recursive: true })
            const tmp = `${cacheFile}.tmp`
            fs.writeFileSync(tmp, r.buffer)
            fs.renameSync(tmp, cacheFile)
          } catch {
            /* 写缓存失败不影响本次返回 */
          }
        }
        return new Response(r.buffer, {
          status: 200,
          headers: {
            'content-type': r.contentType,
            'cache-control': 'public, max-age=86400',
          },
        })
      } catch {
        return new Response('error', { status: 500 })
      }
    })

    try {
      registerIpc()
    } catch (error) {
      console.error('[startup] 初始化部分功能失败，仍显示主窗口', error)
      appendStartupLog('初始化部分功能失败', error)
    }
    logStage('服务初始化完成')
    loadMainUI()
    try { connectionManager?.start() } catch (error) { console.error('[startup] 连接服务启动失败', error) }
    setTimeout(() => {
      try { inGameService?.start() } catch (error) { console.error('[ingame] 启动对局监听失败', error) }
      try { clientService?.start() } catch (error) { console.error('[client] 启动客户端页面服务失败', error) }
      try { if (!isLowSpecMode() && connectionManager?.getStatus?.().connected) liveGameService?.start() } catch (error) { console.error('[knowledge] 启动局内实时服务失败', error) }
      try { if (!isLowSpecMode()) inGameHotkeys?.sync?.() } catch (error) { console.error('[hotkeys] 启动失败', error) }
      startLiveBridge()
    }, 0)
    scheduleTestAutoExit(process.argv, () => app.quit())

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  }).catch((error) => {
    console.error('[startup] 应用启动失败', error)
    try {
      aiEventLog?.append('app.startup_failed', {
        code: (error && error.code) || 'STARTUP_INIT_FAILED',
        message: String((error && error.message) || error || '').slice(0, 300),
      }, { source: 'main', severity: 'error' })
    } catch { /* ignore */ }
    showStartupErrorPage(error, '应用启动失败', { code: (error && error.code) || 'STARTUP_INIT_FAILED' })
    if (!win || win.isDestroyed()) app.quit()
  })
}

app.on('before-quit', async (event) => {
  appendStartupLog('应用开始退出（before-quit）')
  try { persistWindowStateNow?.('quit') } catch { /* ignore */ }
  try { if (aiStateTimer) clearInterval(aiStateTimer) } catch { /* ignore */ }
  aiStateTimer = null
  try { aiStateWriter?.flush?.() } catch { /* ignore */ }
  try { aiStateWriter?.dispose?.() } catch { /* ignore */ }
  aiStateWriter = null
  try { chatStatusService?.stop() } catch { /* ignore */ }
  chatStatusService = null
  try { voiceHotkey?.stop() } catch { /* ignore */ }
  voiceHotkey = null
  try { inGameHotkeys?.stop() } catch { /* ignore */ }
  inGameHotkeys = null
  chatContext = null
  try { inGameService?.stop() } catch { /* ignore */ }
  try { clientService?.stop() } catch { /* ignore */ }
  clientService = null
  try { liveGameService?.stop() } catch { /* ignore */ }
  liveGameService = null
  try { floatWindow?.destroy?.() } catch { /* ignore */ }
  inGameService = null
  try { clipService?.clearRecording?.() } catch { /* ignore */ }
  clipService = null
  floatWindow = null
  try { liveBridge?.stop() } catch { /* ignore */ }
  liveBridge = null
  try { connectionManager?.stop() } catch { /* ignore */ }
  connectionManager = null
  if (!chatService && !voiceService && !blueEssenceService && !claimService) return
  event.preventDefault()
  appendStartupLog('等待后台服务停止后退出')
  const forceExitTimer = setTimeout(() => {
    console.error('[shutdown] 服务停止超过 8 秒，强制退出')
    writeEarlyStartupLog('退出等待服务停止超过 8 秒，强制结束进程，避免残留后台进程挡住下次启动')
    try { app.exit(0) } catch { /* ignore */ }
  }, 8000)
  let stopFailed = false
  for (const [name, service] of [
    ['voiceService', voiceService],
    ['chatService', chatService],
    ['blueEssenceService', blueEssenceService],
    ['claimService', claimService],
  ]) {
    try {
      await service?.stop()
    } catch (error) {
      stopFailed = true
      console.error(`[shutdown] ${name} stop failed`, error)
    }
  }
  voiceService = null
  chatService = null
  blueEssenceService = null
  claimService = null
  if (!stopFailed) {
    try {
      nativeInputService?.forceStop()
    } catch (error) {
      console.error('[shutdown] nativeInputService forceStop failed', error)
    }
  }
  clearTimeout(forceExitTimer)
  appendStartupLog('后台服务已停止，结束进程退出')
  // 与阿卡丽一致：before-quit 里再调用 app.quit() 在部分版本不生效，直接 app.exit(0) 结束进程
  app.exit(0)
})

app.on('window-all-closed', () => {
  appendStartupLog('全部窗口已关闭，退出应用')
  if (process.platform !== 'darwin') app.quit()
})

app.on('session-end', () => {
  try { persistWindowStateNow?.('session-end') } catch { /* ignore */ }
})

app.on('child-process-gone', (_event, details) => {
  const type = (details && details.type) || 'unknown'
  const reason = (details && details.reason) || 'unknown'
  const exitCode = details && details.exitCode != null ? details.exitCode : ''
  const line = `子进程异常退出: type=${type} reason=${reason} exitCode=${exitCode}`
  writeEarlyStartupLog(line)
  try { appendStartupLog(line) } catch { /* ignore */ }
})
