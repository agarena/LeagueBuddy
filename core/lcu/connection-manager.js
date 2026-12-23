'use strict'

const fs = require('node:fs')
const path = require('node:path')
const WebSocket = require('ws')
const connection = require('./connection')
const { getKnownError } = require('../error-catalog')
const { redactSensitive } = require('../diagnostics')

const DEFAULT_DISCONNECTED_POLL_MS = 1000
const DEFAULT_CONNECTED_POLL_MS = 6000
const DEFAULT_RETRY_MS = 2000
const DEFAULT_CONNECT_TIMEOUT_MS = 8000
const LAST_CONNECTED_FILE = 'last-connected-lcu.json'

function defaultCreateSocket(conn) {
  const auth = 'Basic ' + Buffer.from(`riot:${conn.token}`, 'utf8').toString('base64')
  return new WebSocket(`wss://riot:${conn.token}@127.0.0.1:${conn.port}`, {
    headers: { Authorization: auth },
    rejectUnauthorized: false,
  })
}

function sanitizeClient(client) {
  if (!client) return null
  const summoner = client.summoner || null
  return {
    pid: client.pid || null,
    port: client.port || null,
    source: client.source || '',
    installDir: client.installDir || null,
    region: client.region || null,
    rsoPlatformId: client.rsoPlatformId || null,
    summoner: summoner
      ? {
          summonerId: summoner.summonerId ?? null,
          puuid: summoner.puuid ?? null,
          gameName: summoner.gameName || summoner.displayName || '',
          tagLine: summoner.tagLine || '',
          level: summoner.summonerLevel ?? summoner.level ?? null,
          profileIconId: summoner.profileIconId ?? null,
        }
      : null,
  }
}

function defaultLastConnectedStore(userDataDir) {
  const file = userDataDir ? path.join(userDataDir, 'cache', LAST_CONNECTED_FILE) : ''
  return {
    file,
    load() {
      if (!file) return null
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (!raw || !raw.port || !raw.token) return null
        return raw
      } catch {
        return null
      }
    },
    save(client) {
      if (!file) return
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, JSON.stringify({
          port: client.port,
          token: client.token,
          pid: client.pid || null,
          protocol: client.protocol || 'https',
          source: client.source || 'process',
          installDir: client.installDir || null,
          region: client.region || null,
          rsoPlatformId: client.rsoPlatformId || null,
          originalRsoPlatformId: client.originalRsoPlatformId || null,
          at: Date.now(),
        }), 'utf8')
      } catch {
        /* 写不了不影响连接 */
      }
    },
    clear() {
      if (!file) return
      try {
        fs.rmSync(file, { force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

function createConnectionManager(options = {}) {
  const listClients = options.listClients || (() => connection.probeClients())
  const verifyClient = options.verifyClient || ((client, timeout) => connection.verify(client, timeout))
  const createSocket = options.createSocket || defaultCreateSocket
  const invalidate = options.invalidate || (() => connection.invalidate())
  const lastStore = options.lastStore || (options.userDataDir ? defaultLastConnectedStore(options.userDataDir) : { load: () => null, save: () => {}, clear: () => {} })
  const log = typeof options.logger === 'function' ? options.logger : () => {}
  const now = typeof options.now === 'function' ? options.now : Date.now
  const setTimer = options.setTimer || setTimeout
  const clearTimer = options.clearTimer || clearTimeout
  const disconnectedPollMs = Number.isFinite(options.disconnectedPollMs) ? options.disconnectedPollMs : DEFAULT_DISCONNECTED_POLL_MS
  const connectedPollMs = Number.isFinite(options.connectedPollMs) ? options.connectedPollMs : DEFAULT_CONNECTED_POLL_MS
  const retryInterval = Number.isFinite(options.retryInterval) ? options.retryInterval : DEFAULT_RETRY_MS
  const connectTimeout = Number.isFinite(options.connectTimeout) ? options.connectTimeout : DEFAULT_CONNECT_TIMEOUT_MS
  const autoConnect = options.autoConnect !== false
  const retryOnFailure = options.retryOnFailure !== false

  const state = {
    state: 'disconnected',
    auth: null,
    clients: [],
    uxProcessCount: 0,
    clientProcessCount: 0,
    hasClientWithoutCommandLine: false,
    elevated: false,
    error: '',
    code: 'CLIENT_NOT_RUNNING',
    reason: '',
    needsElevation: false,
    clientRunning: false,
    at: now(),
  }

  const listeners = new Set()
  let started = false
  let stopped = true
  let pollTimer = null
  let retryTimer = null
  let pollPromise = null
  let activeConnect = null
  let connecting = false
  let connectingPid = null
  let socket = null
  let generation = 0
  let manualDisconnected = false
  let selectedPid = null
  let resumeAttempted = false
  let multiProbe = { key: '', at: 0, live: [] }
  let multiLogKey = ''

  function notify() {
    state.at = now()
    const status = getStatus()
    for (const fn of listeners) {
      try {
        fn(status)
      } catch {
        /* 订阅方异常不影响连接状态机 */
      }
    }
  }

  function getStatus() {
    const auth = state.auth
    const client = auth ? sanitizeClient(auth) : null
    return {
      connected: state.state === 'connected',
      state: state.state,
      port: auth ? auth.port : null,
      source: auth ? (auth.source || '') : '',
      summoner: client ? client.summoner : null,
      client,
      clients: state.clients.map(sanitizeClient),
      reason: state.reason || '',
      code: state.code || '',
      known: state.code ? getKnownError(state.code) : null,
      needsElevation: !!state.needsElevation,
      elevated: !!state.elevated,
      clientRunning: !!state.clientRunning,
      error: state.error || '',
      at: state.at,
    }
  }

  function setDisconnected({ code = '', reason = '', error = '', clientRunning = state.clientRunning, needsElevation = false, elevated = state.elevated } = {}) {
    state.state = 'disconnected'
    state.auth = null
    state.code = code
    state.reason = reason || (code && getKnownError(code)?.reason) || ''
    state.error = error ? redactSensitive(error) : ''
    state.clientRunning = clientRunning
    state.needsElevation = needsElevation
    state.elevated = elevated
    state.at = now()
  }

  function clearTimers() {
    if (pollTimer) {
      clearTimer(pollTimer)
      pollTimer = null
    }
    if (retryTimer) {
      clearTimer(retryTimer)
      retryTimer = null
    }
  }

  function isPidAlive(pid) {
    const num = Number(pid) || 0
    if (!num) return null
    try {
      process.kill(num, 0)
      return true
    } catch (error) {
      return error && error.code === 'ESRCH' ? false : null
    }
  }

  function schedulePoll(delay = state.state === 'connected' ? connectedPollMs : disconnectedPollMs) {
    if (stopped || !started) return
    if (pollTimer) clearTimer(pollTimer)
    pollTimer = setTimer(() => {
      pollTimer = null
      // 未连接时不再吃进程探测缓存，客户端一关就能尽快发现
      pollNow({ force: state.state !== 'connected' }).catch((error) => log('连接轮询失败: ' + ((error && error.message) || error)))
    }, Math.max(0, delay))
    if (pollTimer && typeof pollTimer.unref === 'function') pollTimer.unref()
  }

  function closeSocket() {
    const ws = socket
    socket = null
    if (ws) {
      try {
        ws.removeAllListeners?.()
        ws.close()
      } catch {
        /* ignore */
      }
    }
  }

  function resetConnectionState(reason, code = 'LCU_CONNECT_FAILED') {
    generation += 1
    connecting = false
    connectingPid = null
    closeSocket()
    invalidate()
    if (state.state === 'connected' || state.auth) {
      setDisconnected({ code: '', reason, clientRunning: state.clientRunning, elevated: state.elevated })
    } else if (state.state !== 'disconnected') {
      setDisconnected({ code, reason, clientRunning: state.clientRunning, elevated: state.elevated })
    } else {
      state.reason = reason || state.reason
      state.at = now()
    }
  }

  function waitForSocketOpen(ws, timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false
      const timer = setTimer(() => {
        if (settled) return
        settled = true
        reject(new Error(`WebSocket 连接超时（${timeoutMs}ms）`))
      }, timeoutMs)
      const done = (error) => {
        if (settled) return
        settled = true
        clearTimer(timer)
        if (error) reject(error)
        else resolve(ws)
      }
      ws.once('open', () => done())
      ws.once('error', (error) => done(error || new Error('WebSocket 连接失败')))
      ws.once('close', () => done(new Error('WebSocket 在连接建立前已关闭')))
    })
  }

  async function attemptConnect(target, { resume = false } = {}) {
    if (stopped || connecting || state.state === 'connected' || !target) return false
    connecting = true
    connectingPid = target.pid || null
    const myGeneration = ++generation
    const sanitized = sanitizeClient(target)
    state.state = 'connecting'
    state.code = ''
    state.reason = '正在连接客户端…'
    state.error = ''
    state.needsElevation = false
    state.at = now()
    notify()

    let ws = null
    try {
      ws = createSocket(target)
      if (!ws) throw new Error('无法创建 LCU WebSocket')
      await waitForSocketOpen(ws, connectTimeout)
      if (myGeneration !== generation || stopped) {
        try { ws.close() } catch { /* ignore */ }
        return false
      }
      const verified = await verifyClient({ ...target, summoner: target.summoner })
      if (!verified) throw new Error('客户端未返回召唤师信息')
      if (myGeneration !== generation || stopped) {
        try { ws.close() } catch { /* ignore */ }
        return false
      }
      socket = ws
      state.state = 'connected'
      state.auth = { ...target, ...verified, connectGeneration: myGeneration }
      state.code = ''
      state.reason = ''
      state.error = ''
      state.clientRunning = true
      state.needsElevation = false
      state.elevated = state.elevated
      connecting = false
      connectingPid = null
      log(`已连接玩家客户端 PID=${target.pid || '-'} 端口=${target.port}${resume ? '（恢复连接）' : ''}`)
      if (retryTimer) {
        clearTimer(retryTimer)
        retryTimer = null
      }
      lastStore.save?.(state.auth)
      resumeAttempted = true
      const currentWs = ws
      currentWs.on('close', () => {
        if (socket !== currentWs) return
        socket = null
        if (stopped) return
        const closedAuth = state.auth ? { ...state.auth } : null
        const pidAlive = closedAuth ? isPidAlive(closedAuth.pid) : null
        log('客户端 WebSocket 已关闭，等待重新连接')
        resetConnectionState('客户端连接已断开，等待重新连接', '')
        if (pidAlive === false) {
          // 进程已经不在了（客户端被关闭）：立即切到未检测到客户端，不等下一轮探测
          state.code = 'CLIENT_NOT_RUNNING'
          state.reason = '客户端已关闭，等待重新打开。'
          state.clientRunning = false
          state.needsElevation = false
          state.at = now()
          notify()
          schedulePoll(disconnectedPollMs)
          return
        }
        state.code = ''
        state.reason = '客户端连接已断开，等待重新连接'
        notify()
        schedulePoll(retryInterval)
        pollNow({ force: true }).catch(() => {})
      })
      currentWs.on('error', (error) => {
        log('客户端 WebSocket 异常: ' + redactSensitive((error && error.message) || error))
        try { currentWs.close() } catch { /* ignore */ }
      })
      notify()
      schedulePoll(connectedPollMs)
      return true
    } catch (error) {
      if (ws) {
        try {
          ws.removeAllListeners?.()
          ws.close()
        } catch {
          /* ignore */
        }
      }
      if (myGeneration !== generation || stopped) return false
      connecting = false
      connectingPid = null
      invalidate()
      if (resume) {
        lastStore.clear?.()
        resumeAttempted = true
      }
      const message = redactSensitive((error && error.message) || error || '连接失败')
      log('连接客户端失败: ' + message)
      setDisconnected({
        code: 'LCU_CONNECT_FAILED',
        reason: '与客户端的连接失败，程序会自动重试。',
        error: message,
        clientRunning: state.clients.length > 0 || state.clientRunning,
        needsElevation: false,
        elevated: state.elevated,
      })
      notify()
      if (retryOnFailure && started && !stopped && !manualDisconnected) {
        if (retryTimer) clearTimer(retryTimer)
        retryTimer = setTimer(() => {
          retryTimer = null
          pollNow({ force: true }).catch(() => {})
        }, retryInterval)
        if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref()
      } else {
        schedulePoll(disconnectedPollMs)
      }
      return false
    }
  }

  async function probeMultiClients(clients) {
    const key = clients.map((c) => `${c.pid || ''}:${c.port || ''}`).sort().join('|')
    // 只缓存校验成功的候选；全部失败（客户端还在启动/残留进程）时下次轮询立即重试
    if (multiProbe.key === key && multiProbe.live.length > 0 && now() - multiProbe.at < 5000) return multiProbe.live
    const checks = await Promise.all(clients.map(async (client) => {
      try {
        const verified = await verifyClient({ ...client }, 1500)
        if (!verified) return null
        return { ...client, summoner: verified.summoner || client.summoner || null }
      } catch {
        return null
      }
    }))
    const live = checks.filter(Boolean)
    multiProbe = { key, at: now(), live }
    return live
  }

  async function pollNow({ force = false } = {}) {
    if (stopped || !started) return getStatus()
    if (pollPromise) return pollPromise
    pollPromise = (async () => {
      let probed
      try {
        probed = await listClients({ force: !!force })
      } catch (error) {
        const message = redactSensitive((error && error.message) || error)
        log('探测客户端进程失败: ' + message)
        probed = { ok: false, clients: [], uxProcessCount: 0, clientProcessCount: 0, hasClientWithoutCommandLine: false, elevated: false, error: message }
      }
      if (stopped) return getStatus()
      const clients = Array.isArray(probed.clients) ? probed.clients : []
      state.clients = clients
      state.uxProcessCount = Number(probed.uxProcessCount) || 0
      state.clientProcessCount = Number(probed.clientProcessCount) || 0
      state.hasClientWithoutCommandLine = !!probed.hasClientWithoutCommandLine
      state.elevated = !!probed.elevated
      const processCount = state.uxProcessCount + state.clientProcessCount
      state.clientRunning = clients.length > 0 || processCount > 0

      if (state.state === 'connected' && state.auth) {
        const pid = state.auth.pid
        const stillThere = clients.some((c) => (pid != null && c.pid === pid) || (c.port && c.port === state.auth.port))
        if (!stillThere && clients.length === 0) {
          if (processCount === 0 || state.uxProcessCount === 0) {
            log('客户端进程已退出，断开连接')
            generation += 1
            closeSocket()
            invalidate()
            setDisconnected({
              code: 'CLIENT_NOT_RUNNING',
              reason: '客户端已关闭，等待重新打开。',
              clientRunning: processCount > 0,
              elevated: state.elevated,
            })
            selectedPid = null
            notify()
          }
        }
        if (state.state === 'connected') {
          schedulePoll(connectedPollMs)
          return getStatus()
        }
      }

      if (state.state === 'connecting' && !clients.some((c) => c.pid != null && c.pid === connectingPid)) {
        generation += 1
        closeSocket()
        connecting = false
        connectingPid = null
        setDisconnected({
          code: 'CLIENT_NOT_RUNNING',
          reason: '客户端已关闭，等待重新打开。',
          clientRunning: processCount > 0,
          elevated: state.elevated,
        })
        notify()
      }

      if (state.state === 'disconnected' && !connecting) {
        if (clients.length === 1) {
          const target = clients[0]
          if (autoConnect && !manualDisconnected) {
            selectedPid = target.pid || null
            activeConnect = attemptConnect(target).finally(() => {
              activeConnect = null
            })
          }
        } else if (clients.length > 1) {
          const picked = selectedPid != null ? clients.find((c) => c.pid === selectedPid) : null
          if (picked && autoConnect && !manualDisconnected) {
            activeConnect = attemptConnect(picked).finally(() => { activeConnect = null })
          } else {
            let candidates = clients
            let autoPicked = null
            let waitingForClients = false
            if (autoConnect && !manualDisconnected) {
              const live = await probeMultiClients(clients)
              if (stopped) return getStatus()
              if (live.length === 1) {
                autoPicked = live[0]
                candidates = live
                state.clients = live
                selectedPid = live[0].pid || null
              } else if (live.length > 1) {
                candidates = live
                state.clients = live
              } else {
                // 候选都还连不上：通常是客户端正在启动或残留进程未退出，等下一轮轮询自动重试
                waitingForClients = true
                state.clients = []
                setDisconnected({
                  code: 'CLIENT_STARTING',
                  reason: '检测到英雄联盟客户端，正在等待客户端就绪后自动连接。',
                  clientRunning: true,
                  needsElevation: false,
                  elevated: state.elevated,
                })
                notify()
              }
            }
            if (autoPicked) {
              log(`检测到多个客户端候选，只有 PID=${autoPicked.pid || '-'} 端口=${autoPicked.port || '-'} 可连接，自动连接`)
              activeConnect = attemptConnect(autoPicked).finally(() => { activeConnect = null })
            } else if (!waitingForClients) {
              const key = candidates.map((c) => `${c.pid || ''}:${c.port || ''}`).sort().join('|')
              if (key !== multiLogKey) {
                multiLogKey = key
                log('检测到多个客户端候选: ' + candidates.map((c) => `PID=${c.pid || '-'} 端口=${c.port || '-'}`).join(', '))
              }
              setDisconnected({
                code: 'MULTIPLE_CLIENTS',
                reason: '检测到多个英雄联盟客户端，请选择要连接的一个。',
                clientRunning: true,
                needsElevation: false,
                elevated: state.elevated,
              })
              notify()
            }
          }
        } else if (state.hasClientWithoutCommandLine || (processCount > 0 && clients.length === 0)) {
          const elevated = state.elevated
          setDisconnected({
            code: elevated ? 'LOCKFILE_EMPTY' : 'CLIENT_RUNNING_NO_ACCESS',
            reason: elevated
              ? '客户端在运行，但暂时读不到连接凭据，请重新登录英雄联盟或稍后重试。'
              : '客户端在运行，但读取连接凭据需要管理员权限。',
            clientRunning: true,
            needsElevation: !elevated,
            elevated,
          })
          notify()
        } else if (state.clientProcessCount === 1 && state.uxProcessCount === 0 && !resumeAttempted) {
          const last = lastStore.load?.()
          if (last) {
            resumeAttempted = true
            activeConnect = attemptConnect(last, { resume: true }).finally(() => { activeConnect = null })
          } else {
            resumeAttempted = true
            setDisconnected({
              code: 'CLIENT_NOT_RUNNING',
              reason: '未检测到英雄联盟客户端，请通过 WeGame 启动游戏。',
              clientRunning: true,
              elevated: state.elevated,
            })
            notify()
          }
        } else if (!probed.ok && processCount === 0) {
          const elevated = state.elevated
          setDisconnected({
            code: elevated ? 'LCU_CONNECT_FAILED' : 'CLIENT_RUNNING_NO_ACCESS',
            reason: elevated ? '无法检测客户端进程，请稍后重试。' : '暂时无法检测客户端进程，如客户端已打开请尝试以管理员身份重启。',
            error: probed.error || '',
            clientRunning: false,
            needsElevation: !elevated,
            elevated,
          })
          notify()
        } else {
          setDisconnected({
            code: 'CLIENT_NOT_RUNNING',
            reason: '未检测到英雄联盟客户端，请通过 WeGame 启动游戏。',
            clientRunning: false,
            needsElevation: false,
            elevated: state.elevated,
          })
          notify()
        }
      }

      if (!retryTimer && state.state !== 'connected') schedulePoll(disconnectedPollMs)
      else if (state.state === 'connected') schedulePoll(connectedPollMs)
      return getStatus()
    })().finally(() => {
      pollPromise = null
    })
    return pollPromise
  }

  async function refresh({ force = true } = {}) {
    if (!started || stopped) return getStatus()
    const status = await pollNow({ force })
    if (activeConnect && force) {
      // 让调用方拿到一个已开始连接的状态，不阻塞等待 WebSocket 超时
      return getStatus()
    }
    return status
  }

  function start() {
    if (started && !stopped) return
    started = true
    stopped = false
    manualDisconnected = false
    resumeAttempted = false
    pollNow({ force: true }).catch((error) => log('首次连接探测失败: ' + ((error && error.message) || error)))
  }

  function stop() {
    stopped = true
    started = false
    clearTimers()
    generation += 1
    connecting = false
    connectingPid = null
    closeSocket()
    if (state.state !== 'disconnected' || state.auth) {
      setDisconnected({ code: '', reason: '', clientRunning: false })
    }
  }

  async function connect(selection) {
    manualDisconnected = false
    const sel = selection && typeof selection === 'object' ? selection : { pid: selection }
    const wantPid = sel.pid != null ? Number(sel.pid) : null
    const wantPort = sel.port != null ? Number(sel.port) : null
    selectedPid = wantPid
    retryTimer && clearTimer(retryTimer)
    retryTimer = null
    await pollNow({ force: true })
    if ((wantPid != null || wantPort != null) && state.state === 'disconnected' && !connecting) {
      const target = state.clients.find((c) => (wantPid != null && c.pid === wantPid) || (wantPort != null && c.port === wantPort))
      if (target) {
        selectedPid = target.pid != null ? target.pid : null
        activeConnect = attemptConnect(target).finally(() => { activeConnect = null })
      }
    }
    return getStatus()
  }

  async function retry() {
    manualDisconnected = false
    selectedPid = null
    resumeAttempted = false
    await pollNow({ force: true })
    return getStatus()
  }

  function disconnect() {
    manualDisconnected = true
    selectedPid = null
    resetConnectionState('已手动断开连接', '')
    state.code = ''
    state.reason = '已手动断开连接'
    notify()
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  async function flush() {
    if (activeConnect) await activeConnect
    if (pollPromise) await pollPromise
  }

  return {
    start,
    stop,
    refresh,
    pollNow,
    connect,
    retry,
    disconnect,
    getStatus,
    subscribe,
    flush,
    listClients: () => state.clients.map(sanitizeClient),
    get pending() {
      return { connecting, connectingPid, activeConnect: !!activeConnect }
    },
  }
}

module.exports = {
  createConnectionManager,
  defaultCreateSocket,
  sanitizeClient,
  defaultLastConnectedStore,
  LAST_CONNECTED_FILE,
}
