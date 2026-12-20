'use strict'

function abortError() {
  return Object.assign(new Error('发送已停止'), { code: 'ABORTED' })
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) throw abortError()
}

function createInputLock({ now = Date.now } = {}) {
  let owner = null
  const queue = []

  function grant(next) {
    owner = { ...next, grantedAt: now() }
    return () => {
      if (owner && owner.id === next.id) owner = null
      drain()
    }
  }

  function drain() {
    while (!owner && queue.length) {
      const next = queue.shift()
      if (next.signal && next.signal.aborted) {
        next.reject(abortError())
        continue
      }
      if (next.timer) clearTimeout(next.timer)
      next.signal?.removeEventListener?.('abort', next.onAbort)
      next.resolve(grant(next))
    }
  }

  function acquire({ purpose = 'chat', estimatedMs = 5000, waitMs = 5000, signal = null } = {}) {
    throwIfAborted(signal)
    const id = Symbol(purpose)
    const entry = {
      id,
      purpose,
      signal,
      holdLimitMs: Math.max(1000, Number(estimatedMs) || 5000),
    }
    if (!owner) return Promise.resolve(grant(entry))
    return new Promise((resolve, reject) => {
      let timer = null
      const onAbort = () => {
        const index = queue.indexOf(entry)
        if (index >= 0) queue.splice(index, 1)
        if (timer) clearTimeout(timer)
        reject(abortError())
      }
      entry.resolve = resolve
      entry.reject = reject
      entry.onAbort = onAbort
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      if (waitMs > 0) {
        timer = setTimeout(() => {
          const index = queue.indexOf(entry)
          if (index >= 0) queue.splice(index, 1)
          signal?.removeEventListener?.('abort', onAbort)
          reject(Object.assign(new Error('发送队列等待超时'), { code: 'INPUT_LOCK_TIMEOUT' }))
        }, waitMs)
        entry.timer = timer
      }
      queue.push(entry)
    })
  }

  return {
    acquire,
    getOwner: () => (owner ? { ...owner } : null),
    getWaiting: () => queue.length,
    isLocked: () => !!owner,
  }
}

const InputLock = createInputLock()

function normalizeInGameSendLines(input, { maxLines = 10, maxCharsPerLine = 200 } = {}) {
  const raw = Array.isArray(input) ? input.join('\n') : String(input == null ? '' : input)
  const lines = []
  for (const part of raw.split(/\r?\n/)) {
    const line = part.replace(/[\u0000-\u001f\u007f]/g, '').trim()
    if (!line) continue
    lines.push(line.length > maxCharsPerLine ? line.slice(0, maxCharsPerLine) : line)
    if (lines.length >= maxLines) break
  }
  return lines
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal)
    if (!(ms > 0)) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

async function waitModifiersReleased({ isModifierDown, timeoutMs = 1000, pollMs = 20, sleep = defaultSleep, signal = null } = {}) {
  if (typeof isModifierDown !== 'function') return true
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    throwIfAborted(signal)
    let down = false
    try {
      down = !!isModifierDown()
    } catch {
      down = false
    }
    if (!down) return true
    await sleep(pollMs, signal)
  }
  return !isModifierDown()
}

function withChannelKey(sendKey, channel) {
  const key = String(sendKey || 'Enter').trim() || 'Enter'
  if (channel === 'all' && key.toLowerCase() === 'enter') return 'Shift+Enter'
  return key
}

function createInGameSender({ ops, settings = {}, sleep = defaultSleep, now = Date.now, lock = InputLock } = {}) {
  if (!ops || typeof ops.keyDownUp !== 'function' || typeof ops.sendUnicode !== 'function') {
    throw new TypeError('createInGameSender requires ops.keyDownUp and ops.sendUnicode')
  }
  const config = {
    openChatKey: settings.openChatKey == null ? 'Enter' : settings.openChatKey,
    sendKey: settings.sendKey == null ? 'Enter' : settings.sendKey,
    preOpenDelayMs: Number.isFinite(Number(settings.preOpenDelayMs)) ? Number(settings.preOpenDelayMs) : 20,
    prePasteDelayMs: Number.isFinite(Number(settings.prePasteDelayMs)) ? Number(settings.prePasteDelayMs) : 20,
    preSendDelayMs: Number.isFinite(Number(settings.preSendDelayMs)) ? Number(settings.preSendDelayMs) : 100,
    preferClipboardPaste: !!settings.preferClipboardPaste,
    blockKeyProtection: settings.blockKeyProtection !== false,
    channel: settings.channel === 'all' ? 'all' : 'team',
    lineIntervalMs: Number.isFinite(Number(settings.lineIntervalMs)) ? Math.max(0, Number(settings.lineIntervalMs)) : 65,
  }

  async function sendLines(input, options = {}) {
    const lines = normalizeInGameSendLines(input)
    const signal = options.signal || null
    if (!lines.length) return { ok: true, sent: 0, results: [], reason: 'EMPTY' }
    const results = lines.map((line) => ({ line, status: 'pending', ok: false }))
    const purpose = options.purpose || 'chat'
    const isForeground = typeof options.isForeground === 'function' ? options.isForeground : null
    const lockWaitMs = Number.isFinite(Number(options.lockWaitMs)) ? Number(options.lockWaitMs) : 5000
    let release = null
    try {
      release = await lock.acquire({
        purpose,
        estimatedMs: 5000 + lines.length * 2000,
        waitMs: lockWaitMs,
        signal,
      })
    } catch (error) {
      for (const row of results) {
        row.status = error.code === 'ABORTED' ? 'aborted' : 'failed'
        row.error = error.message
        row.code = error.code
      }
      return { ok: false, sent: 0, results, reason: error.code || 'LOCK_FAILED', error: error.message }
    }

    let sent = 0
    let stopReason = null
    const sendKey = withChannelKey(options.sendKey || config.sendKey, options.channel || config.channel)
    const openKey = options.openChatKey == null ? config.openChatKey : options.openChatKey
    try {
      for (let index = 0; index < lines.length; index += 1) {
        throwIfAborted(signal)
        if (isForeground && !isForeground()) {
          stopReason = 'FOREGROUND_LOST'
          results[index] = { line: lines[index], status: 'failed', ok: false, error: '游戏不在前台，已停止发送', code: 'FOREGROUND_LOST' }
          for (let j = index + 1; j < lines.length; j += 1) {
            results[j] = { line: lines[j], status: 'skipped', ok: false, error: '上一条失败，已停止' }
          }
          break
        }
        let windowOpen = false
        let clipboard = null
        try {
          if (config.blockKeyProtection && typeof ops.beginSendWindow === 'function') {
            ops.beginSendWindow(600)
            windowOpen = true
          }
          if (openKey) {
            await ops.keyDownUp(openKey)
            await sleep(config.preOpenDelayMs, signal)
          }
          await waitModifiersReleased({
            isModifierDown: ops.modifierKeysDown,
            timeoutMs: 1000,
            sleep,
            signal,
          })
          if (config.preferClipboardPaste && typeof ops.clipboardSave === 'function') {
            clipboard = await ops.clipboardSave(lines[index])
            await sleep(config.prePasteDelayMs, signal)
            await ops.keyDownUp('Ctrl+V')
            await sleep(100, signal)
            if (typeof clipboard === 'function') {
              clipboard()
              clipboard = null
            }
          } else {
            await ops.sendUnicode(lines[index])
          }
          await sleep(config.preSendDelayMs, signal)
          await ops.keyDownUp(sendKey)
          results[index] = { line: lines[index], status: 'sent', ok: true }
          sent += 1
        } catch (error) {
          const aborted = error.code === 'ABORTED' || (signal && signal.aborted)
          results[index] = {
            line: lines[index],
            status: aborted ? 'aborted' : 'failed',
            ok: false,
            error: error.message || String(error),
            code: aborted ? 'ABORTED' : (error.code || 'SEND_FAILED'),
          }
          stopReason = aborted ? 'ABORTED' : (error.code || 'SEND_FAILED')
          for (let j = index + 1; j < lines.length; j += 1) {
            results[j] = { line: lines[j], status: aborted ? 'aborted' : 'skipped', ok: false, error: aborted ? '发送已停止' : '上一条失败，已停止' }
          }
          break
        } finally {
          if (clipboard) {
            try { clipboard() } catch { /* ignore restore failure */ }
          }
          if (windowOpen && typeof ops.endSendWindow === 'function') {
            try { ops.endSendWindow() } catch { /* ignore */ }
          }
        }
        if (index < lines.length - 1 && config.lineIntervalMs > 0) {
          try {
            await sleep(config.lineIntervalMs, signal)
          } catch (error) {
            for (let j = index + 1; j < lines.length; j += 1) {
              results[j] = { line: lines[j], status: 'aborted', ok: false, error: error.message, code: 'ABORTED' }
            }
            stopReason = 'ABORTED'
            break
          }
        }
      }
    } catch (error) {
      const aborted = error.code === 'ABORTED' || (signal && signal.aborted)
      stopReason = aborted ? 'ABORTED' : (error.code || 'SEND_FAILED')
      for (const row of results) {
        if (row.status === 'pending') {
          row.status = aborted ? 'aborted' : 'skipped'
          row.ok = false
          row.error = error.message || String(error)
          if (aborted) row.code = 'ABORTED'
        }
      }
    } finally {
      if (release) release()
    }
    return {
      ok: sent === lines.length,
      sent,
      results,
      reason: stopReason,
    }
  }

  return { sendLines, config }
}

module.exports = {
  InputLock,
  createInputLock,
  normalizeInGameSendLines,
  waitModifiersReleased,
  withChannelKey,
  createInGameSender,
  defaultSleep,
}
