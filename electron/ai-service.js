'use strict'

const { actionSummary } = require('../core/ai/gate')

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function wrap(fn) {
  try {
    return { ok: true, data: fn() }
  } catch (error) {
    return { ok: false, error: errorText(error) }
  }
}

function createAiService(options = {}) {
  const gate = options.gate
  if (!gate || typeof gate.getState !== 'function') {
    throw new Error('createAiService 需要 gate（createGate 的返回值）')
  }
  const userDataDir = options.userDataDir || gate.dir || ''
  const version = options.version || ''
  const now = typeof options.now === 'function' ? options.now : Date.now
  const extraState = typeof options.getState === 'function' ? options.getState : null

  function gateState() {
    const state = gate.getState() || {}
    let extra = null
    if (extraState) {
      try {
        extra = extraState()
      } catch {
        extra = null
      }
    }
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      return { ...extra, ...state }
    }
    return { ...state }
  }

  function snapshot() {
    const state = gateState()
    let recentActions = []
    try {
      recentActions = typeof gate.recentActions === 'function' ? gate.recentActions(20) : []
    } catch {
      recentActions = []
    }
    return {
      ...state,
      writeEnabled: state.writeEnabled === true,
      stopped: state.stopped === true,
      stoppedAt: state.stoppedAt == null ? null : state.stoppedAt,
      stopReason: state.stopReason || '',
      lastError: state.lastError || '',
      recentActions,
      version,
      userDataDir,
      at: Number.isFinite(now()) ? now() : Date.now(),
    }
  }

  function getState() {
    return wrap(snapshot)
  }

  function setWriteEnabled(enabled) {
    return wrap(() => {
      gate.setWriteEnabled(!!enabled)
      return snapshot()
    })
  }

  function stopAll(reason) {
    return wrap(() => {
      const value = typeof reason === 'string' ? reason : (reason && reason.reason) || ''
      gate.stopAll({ reason: value })
      return snapshot()
    })
  }

  function resume() {
    return wrap(() => {
      gate.resume()
      return snapshot()
    })
  }

  function recentActions(limit) {
    return wrap(() => gate.recentActions(limit == null ? 20 : limit))
  }

  function clearActions() {
    return wrap(() => {
      gate.clearActions()
      return snapshot()
    })
  }

  function isWriteAllowed(risk) {
    return wrap(() => gate.isWriteAllowed(risk) === true)
  }

  function logAction(payload) {
    return wrap(() => gate.logAction(payload || {}))
  }

  return {
    getState,
    setWriteEnabled,
    stopAll,
    resume,
    recentActions,
    clearActions,
    isWriteAllowed,
    logAction,
  }
}

// 集成方在 main.js 里直接传 ipcMain 调用即可；注意不要套 main.js 里会自动再包一层 { ok, data } 的 handle 帮助函数。
function registerAiIpc(ipcMain, service, onChange) {
  const notify = typeof onChange === 'function' ? onChange : null
  const channels = [
    ['ai:getState', () => service.getState()],
    ['ai:setWriteEnabled', (_event, enabled) => service.setWriteEnabled(enabled)],
    ['ai:stopAll', (_event, reason) => service.stopAll(reason)],
    ['ai:resume', () => service.resume()],
    ['ai:recentActions', (_event, limit) => service.recentActions(limit)],
    ['ai:clearActions', () => service.clearActions()],
  ]
  for (const [channel, handler] of channels) {
    ipcMain.handle(channel, async (...args) => {
      const result = handler(...args)
      if (notify && channel !== 'ai:getState' && channel !== 'ai:recentActions' && result && result.ok) {
        try {
          notify(result.data)
        } catch {
          /* 广播失败不影响调用结果 */
        }
      }
      return result
    })
  }
}

module.exports = {
  createAiService,
  registerAiIpc,
  actionSummary,
}
