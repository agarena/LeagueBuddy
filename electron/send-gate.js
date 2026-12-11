'use strict'

const ENTER = 13
const CONTROL = 17
const V = 86
const ESCAPE = 27
const { MINIMUM_SEND_INTERVAL } = require('../core/chat/constants')

const CONFLICT_KEYS = Object.freeze([
  81, 87, 69, 82, 68, 70, 49, 50, 51, 52, 53, 54, 1, 2, 4, 5, 6
])

const TEXT_CLIPBOARD_FORMATS = new Set(['text/plain', 'text/html'])

class GateCancellation extends Error {
  constructor(reason, code, details = {}) {
    super(reason)
    this.name = 'GateCancellation'
    this.reason = reason
    this.code = code
    this.keys = details.keys
  }
}

function abortError() {
  return new GateCancellation('abort', 'ABORTED')
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    if (signal?.aborted) {
      onAbort()
    } else {
      signal?.addEventListener('abort', onAbort, { once: true })
    }
  })
}

function wait(ms, signal, sleep) {
  if (signal?.aborted) return Promise.reject(abortError())
  if (ms <= 0) return Promise.resolve()

  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal?.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(sleep(ms, signal)).then(
      () => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      },
      (error) => {
        signal?.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

function pressedConflictKeys(states, conflictKeys) {
  const pressed = new Set()
  for (const state of states || []) {
    if (state && state.pressed && conflictKeys.includes(state.vkCode)) {
      pressed.add(state.vkCode)
    }
  }
  return [...pressed]
}

function clipboardError(code, message, cause) {
  const error = new GateCancellation('clipboard', code)
  error.message = message
  if (cause) error.cause = cause
  return error
}

function createClipboardAdapter(clipboard) {
  if (!clipboard || typeof clipboard.availableFormats !== 'function') {
    throw new TypeError('clipboard.availableFormats() is required')
  }

  let lastWrite

  const readState = () => ({
    text: clipboard.readText(),
    html: clipboard.availableFormats()
      .map((format) => String(format).toLowerCase())
      .includes('text/html') ? clipboard.readHTML() : null
  })

  return {
    restoreResult: 'restored',
    async save() {
      const formats = clipboard.availableFormats().map((format) => String(format).toLowerCase())
      const unsupported = formats.filter((format) => !TEXT_CLIPBOARD_FORMATS.has(format))
      if (unsupported.length) {
        throw clipboardError(
          'CLIPBOARD_NOT_TEXT',
          `Clipboard contains non-text format: ${unsupported.join(', ')}`
        )
      }

      try {
        return {
          text: clipboard.readText(),
          html: formats.includes('text/html') ? clipboard.readHTML() : null
        }
      } catch (cause) {
        throw clipboardError('CLIPBOARD_READ_FAILED', 'Failed to read text clipboard', cause)
      }
    },

    async write(text) {
      clipboard.writeText(text)
      lastWrite = readState()
      this.restoreResult = 'restored'
    },

    async restore(snapshot) {
      const current = readState()
      if (!lastWrite ||
          current.text !== lastWrite.text ||
          (current.html || '') !== (lastWrite.html || '')) {
        this.restoreResult = 'skipped'
        return { status: 'skipped' }
      }

      if (snapshot.html !== null) {
        clipboard.write({ text: snapshot.text, html: snapshot.html })
      } else {
        clipboard.writeText(snapshot.text)
      }
      this.restoreResult = 'restored'
      return { status: 'restored' }
    }
  }
}

async function defaultPasteText(sendKey) {
  await sendKey(CONTROL, true)
  try {
    await sendKey(V, true)
  } finally {
    await sendKey(V, false)
    await sendKey(CONTROL, false)
  }
}

async function runWithInputGate(task, options) {
  const {
    isGameForeground,
    getKeyStates,
    sendKey,
    signal,
    onState,
    sleep = defaultSleep,
    pollInterval = 10,
    keyPressDelay = 20,
    conflictKeys = CONFLICT_KEYS,
    clipboard
  } = options
  const taskClipboard = task.clipboard || clipboard
  const customPasteText = options.pasteText || task.pasteText
  const pasteText = typeof customPasteText === 'function'
    ? customPasteText
    : (text) => defaultPasteText(sendKey)

  let state = 'idle'
  let clipboardSnapshot
  let chatOpened = false
  let sent = false
  let result
  let clipboardRestore

  const setState = (next) => {
    state = next
    if (onState) onState(next)
  }

  const checkpoint = async (allowConflict = false) => {
    if (signal?.aborted) throw abortError()
    if (!(await isGameForeground())) {
      throw new GateCancellation('focus', 'GAME_NOT_FOREGROUND')
    }
    if (signal?.aborted) throw abortError()
    const keys = pressedConflictKeys(await getKeyStates(), conflictKeys)
    if (!allowConflict && keys.length) {
      throw new GateCancellation('conflict', 'INPUT_CONFLICT', { keys })
    }
  }

  const pressEnter = async (opening) => {
    await sendKey(ENTER, true)
    if (opening) chatOpened = true
    try {
      await checkpoint()
    } finally {
      await sendKey(ENTER, false)
    }
    await checkpoint()
    if (!opening) sent = true
  }

  const escapeChat = async () => {
    if (!chatOpened || sent) return

    if (!(await isGameForeground())) return
    await sendKey(ESCAPE, true)
    await sendKey(ESCAPE, false)
  }

  try {
    setState('idle')
    if (!taskClipboard && typeof customPasteText !== 'function') {
      throw clipboardError(
        'CLIPBOARD_REQUIRED',
        'A clipboard adapter or explicit pasteText is required'
      )
    }
    await checkpoint(true)
    setState('waitingRelease')

    while (pressedConflictKeys(await getKeyStates(), conflictKeys).length) {
      await wait(pollInterval, signal, sleep)
      if (signal?.aborted) throw abortError()
      if (!(await isGameForeground())) {
        throw new GateCancellation('focus', 'GAME_NOT_FOREGROUND')
      }
    }

    setState('armed')
    await checkpoint()

    if (taskClipboard) {
      clipboardSnapshot = await taskClipboard.save()
      await checkpoint()
    }

    setState('openingChat')
    await pressEnter(true)
    await wait(keyPressDelay, signal, sleep)
    await checkpoint()

    setState('pasting')
    if (taskClipboard) {
      await taskClipboard.write(task.text)
      await checkpoint()
    }
    await pasteText(task.text)
    await checkpoint()

    setState('sending')
    await pressEnter(false)
    await checkpoint()

    result = { ok: true, state: 'done', sent: true }
    setState('done')
  } catch (error) {
    const cancellation = error instanceof GateCancellation
      ? error
      : new GateCancellation('error', 'SEND_FAILED')
    result = {
      ok: false,
      state: 'cancelled',
      reason: cancellation.reason,
      sent,
      ...(cancellation.code ? { code: cancellation.code } : {}),
      ...(cancellation.keys ? { keys: cancellation.keys } : {}),
      ...(cancellation.reason === 'error'
        ? { error: error && error.message ? error.message : String(error) }
        : {})
    }
    setState('cancelled')
  }

  const cleanupErrors = []
  try {
    await escapeChat()
  } catch (error) {
    cleanupErrors.push(error)
  }
  if (clipboardSnapshot) {
    try {
      await taskClipboard.restore(clipboardSnapshot)
      clipboardRestore = taskClipboard.restoreResult || 'restored'
    } catch (error) {
      cleanupErrors.push(error)
    }
  }

  if (clipboardRestore) result.clipboardRestore = clipboardRestore

  if (cleanupErrors.length) {
    result.cleanupErrors = cleanupErrors.map((error) => error?.message || String(error))
    if (result.ok) {
      result = {
        ok: false,
        state: 'cancelled',
        reason: 'clipboard',
        code: 'CLIPBOARD_RESTORE_FAILED',
        sent,
        cleanupErrors: result.cleanupErrors
      }
    }
  }

  return result
}

async function sendLinesWithInputGate(lines, options) {
  const normalized = lines.filter((line) => typeof line === 'string' && line.trim().length > 0)
  if (!normalized.length) return { ok: true, state: 'done', sent: 0 }

  const sleep = options.sleep || defaultSleep
  const minimumInterval = Math.max(MINIMUM_SEND_INTERVAL, Number(options.minInterval) || 0)
  let sent = 0

  for (let index = 0; index < normalized.length; index += 1) {
    const result = await runWithInputGate({ text: normalized[index] }, options)
    if (!result.ok) return { ...result, sent }

    sent += 1
    if (index < normalized.length - 1) {
      try {
        await wait(minimumInterval, options.signal, sleep)
      } catch (error) {
        if (error instanceof GateCancellation) {
          return { ok: false, state: 'cancelled', reason: error.reason, code: error.code, sent }
        }
        return {
          ok: false,
          state: 'cancelled',
          reason: 'error',
          code: 'SEND_FAILED',
          error: error?.message || String(error),
          sent
        }
      }
    }
  }

  return { ok: true, state: 'done', sent }
}

function createNativeInputGate({ nativeModule, getGamePid, clipboard, nativeInputService } = {}) {
  if (!clipboard || typeof clipboard.availableFormats !== 'function') {
    throw new TypeError('clipboard.availableFormats() is required')
  }

  let native
  let running = false
  let releaseNative
  const clipboardAdapter = createClipboardAdapter(clipboard)
  const shared = nativeInputService
  const resolveNative = shared ? () => shared.instance : () => {
    if (!native) native = nativeModule || require('../core/vendor/akari/native-types.js')
    return native
  }
  const ensureStarted = async () => {
    if (shared) {
      if (!releaseNative) releaseNative = shared.acquire()
    } else {
      const module = resolveNative()
      if (!module.isLoaded()) module.load()
      if (!module.instance.isInstalled) module.instance.install()
    }
  }

  const runLines = async (lines, options = {}) => {
    if (!running) throw new Error('Native input gate has not been started')
    const module = resolveNative()
    const pid = await getGamePid()
    return sendLinesWithInputGate(lines, {
      ...options,
      clipboard: clipboardAdapter,
      isGameForeground: async () =>
        Number.isInteger(pid) && pid > 0 && module.instance.isProcessForeground(pid),
      getKeyStates: () => module.instance.getKeyStates(),
      sendKey: (key, press) => module.instance.sendKey(key, press)
    })
  }

  return {
    async start() {
      await ensureStarted()
      running = true
    },

    stop() {
      if (!running) return
      running = false
      if (releaseNative) {
        releaseNative()
        releaseNative = null
      } else if (!shared) {
        const module = resolveNative()
        if (module.instance.isInstalled) module.instance.uninstall()
      }
    },

    run: runLines,
    sendLinesWithInputGate: runLines,

    isRunning() {
      return running
    }
  }
}

module.exports = {
  runWithInputGate,
  sendLinesWithInputGate,
  createClipboardAdapter,
  createNativeInputGate,
  CONFLICT_KEYS,
  MINIMUM_SEND_INTERVAL
}
