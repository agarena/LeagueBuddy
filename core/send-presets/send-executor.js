'use strict'

// 跨阶段发送执行器（机制对齐 Akari send-executor.ts）：
// - 选人 / 房间：多行合并为一条消息，通过 LCU 聊天会话直接发送；
// - 游戏内：必须游戏在前台，逐行模拟 Enter → 输入文本 → Enter，行间按 sendInterval 间隔；
// - 新任务开始或按下「取消发送」快捷键时，立即中止正在进行的键盘模拟任务。

const SENDABLE_PHASES = new Set(['lobby', 'champ-select', 'in-game'])

function normalizePresetLines(lines) {
  if (!Array.isArray(lines)) return []
  return lines.map((line) => String(line == null ? '' : line)).filter((line) => line.trim().length > 0)
}

function createPresetSendExecutor(options = {}) {
  const getPhase = options.getPhase || (() => 'other')
  const chatService = options.chatService || null
  const isGameForeground = options.isGameForeground || (() => false)
  const getSendInterval = typeof options.getSendInterval === 'function' ? options.getSendInterval : () => 65
  const createKeyboardSession = options.createKeyboardSession || defaultCreateKeyboardSession

  let keyboardController = null

  function defaultCreateKeyboardSession({ signal, onProgress }) {
    const nativeInputService = options.nativeInputService
    if (!nativeInputService || typeof nativeInputService.acquire !== 'function') {
      throw Object.assign(new Error('原生输入服务不可用'), { code: 'NATIVE_INPUT_UNAVAILABLE' })
    }
    const release = nativeInputService.acquire()
    const { createNativeSendOps } = require('../../electron/native-send-ops')
    const { createInGameSender } = require('../chat/in-game-send')
    const ops = createNativeSendOps({ nativeInputService })
    const interval = Math.max(10, Math.min(3500, Number(getSendInterval()) || 65))
    const sender = createInGameSender({
      ops,
      settings: {
        openChatKey: 'Enter',
        sendKey: 'Enter',
        channel: 'team',
        preferClipboardPaste: false,
        blockKeyProtection: true,
        preOpenDelayMs: 30,
        preSendDelayMs: 50,
        lineIntervalMs: interval,
      },
    })
    return {
      async run(lines) {
        try {
          return await sender.sendLines(lines, {
            signal,
            channel: 'team',
            purpose: 'send-preset',
            isForeground: isGameForeground,
          })
        } finally {
          release()
        }
      },
    }
  }

  function cancelCurrent() {
    const had = !!keyboardController
    if (keyboardController) {
      keyboardController.abort()
      keyboardController = null
    }
    return { ok: true, cancelled: had }
  }

  async function sendLines(inputLines) {
    // 与阿卡丽一致：任何新发送请求都会先取消正在进行的游戏内键盘发送任务
    if (keyboardController) {
      keyboardController.abort()
      keyboardController = null
    }

    const lines = normalizePresetLines(inputLines)
    if (!lines.length) return { ok: false, sent: 0, reason: 'EMPTY', error: '' }

    const phase = getPhase()
    if (!SENDABLE_PHASES.has(phase)) {
      return { ok: false, sent: 0, code: 'UNSUPPORTED_PHASE', error: '仅可在英雄选择、房间或游戏内使用' }
    }

    if (phase === 'lobby' || phase === 'champ-select') {
      if (!chatService || typeof chatService.sendLcuMessage !== 'function') {
        return { ok: false, sent: 0, code: 'NO_CHAT_SERVICE', error: '聊天服务不可用' }
      }
      try {
        const res = await chatService.sendLcuMessage(lines.join('\n'))
        return { ok: true, sent: lines.length, transport: (res && res.transport) || 'lcu' }
      } catch (error) {
        return { ok: false, sent: 0, code: (error && error.code) || 'SEND_FAILED', error: (error && error.message) || String(error) }
      }
    }

    if (!isGameForeground()) {
      return { ok: false, sent: 0, code: 'GAME_NOT_FOREGROUND', error: '游戏不在前台，无法模拟键盘发送' }
    }

    const controller = new AbortController()
    keyboardController = controller
    try {
      const session = createKeyboardSession({ signal: controller.signal })
      const result = await session.run(lines)
      const firstError = result && Array.isArray(result.results)
        ? (result.results.find((r) => r && r.error) || {}).error
        : ''
      const aborted = controller.signal.aborted || (result && result.reason === 'ABORTED')
      return {
        ok: !!(result && result.ok) && !aborted,
        sent: Number((result && result.sent) || 0),
        cancelled: aborted,
        code: aborted ? 'ABORTED' : (result && result.reason) || undefined,
        error: aborted ? '已取消发送' : (firstError || (result && result.error) || ''),
      }
    } catch (error) {
      const aborted = controller.signal.aborted || (error && error.code === 'ABORTED')
      return {
        ok: false,
        sent: 0,
        cancelled: aborted,
        code: aborted ? 'ABORTED' : ((error && error.code) || 'SEND_FAILED'),
        error: aborted ? '已取消发送' : ((error && error.message) || String(error)),
      }
    } finally {
      if (keyboardController === controller) keyboardController = null
    }
  }

  return {
    sendLines,
    cancelCurrent,
    get busy() { return !!keyboardController },
  }
}

module.exports = { createPresetSendExecutor, normalizePresetLines, SENDABLE_PHASES }
