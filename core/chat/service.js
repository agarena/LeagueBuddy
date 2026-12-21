'use strict'
const { validatePreset } = require('./presets')
const { MINIMUM_SEND_INTERVAL } = require('./constants')

function abortError() {
  return Object.assign(new Error('发送已停止'), { code: 'ABORTED' })
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) throw abortError()
}

function wait(ms, signal, sleep) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError())
    const timer = setTimeout(done, ms)
    const onAbort = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      reject(abortError())
    }
    function done() {
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve()
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function sendPresetLines(lines, options = {}) {
  if (!Array.isArray(lines)) throw Object.assign(new Error('发送内容必须是数组'), { code: 'INVALID_LINES' })
  const presets = lines.map((line, index) => validatePreset({ id: String(index), text: line, enabled: true }))
  const results = presets.map((item) => ({ line: item.text, status: 'pending', ok: false }))
  const signal = options.signal
  let sent = 0
  for (let i = 0; i < presets.length; i += 1) {
    if (signal && signal.aborted) {
      results[i].status = 'aborted'
      results[i].error = '发送已停止'
      for (let j = i + 1; j < results.length; j += 1) {
        results[j].status = 'aborted'
        results[j].error = '发送已停止'
      }
      break
    }
    try {
      const details = await options.send(presets[i].text, { signal, index: i, channel: options.channel, purpose: options.purpose })
      if (details && details.ok === false) {
        throw Object.assign(new Error(details.error || details.reason || '发送失败'), { code: details.code })
      }
      results[i] = { line: presets[i].text, ok: true, status: 'sent', ...(details && details.transport ? { transport: details.transport } : {}) }
      sent += 1
    } catch (error) {
      const aborted = (signal && signal.aborted) || error.code === 'ABORTED'
      results[i] = {
        line: presets[i].text, ok: false, status: aborted ? 'aborted' : 'failed',
        error: error.message || String(error), ...(error.code ? { code: error.code } : {}),
      }
      for (let j = i + 1; j < results.length; j += 1) {
        results[j].status = aborted ? 'aborted' : 'skipped'
        results[j].error = aborted ? '发送已停止' : '上一条发送失败，已停止'
      }
      break
    }
    if (i < presets.length - 1 && !(signal && signal.aborted)) {
      try {
        const interval = Math.max(MINIMUM_SEND_INTERVAL, Number(options.minInterval) || 0)
        if (options.sleep) await options.sleep(interval, signal)
        else await wait(interval, signal)
      } catch (error) {
        for (let j = i + 1; j < results.length; j += 1) {
          results[j].status = error.code === 'ABORTED' ? 'aborted' : 'failed'
          results[j].error = error.message
        }
        break
      }
    }
  }
  return { ok: sent === presets.length, results, sent }
}

function normalizeChatPhase(raw) {
  const phase = String(raw == null ? '' : raw).replace(/"/g, '').trim().toLowerCase()
  if (!phase) return ''
  if (['champ-select', 'champselect', 'champion-select', 'championselect'].includes(phase)) return 'champ-select'
  if (['lobby', 'customgame', 'custom-game'].includes(phase)) return 'lobby'
  if (['in-game', 'ingame', 'inprogress', 'in-progress', 'reconnect'].includes(phase)) return 'in-game'
  return phase
}

function conversationForPhase(context) {
  const phase = normalizeChatPhase(context && context.phase)
  const type = phase === 'champ-select' ? 'championSelect'
    : phase === 'lobby' ? 'customGame' : null
  if (!type) return null
  const conversations = Array.isArray(context.conversations) ? context.conversations : []
  return conversations.find((item) => item && item.type === type && item.id) || null
}

function createChatService(deps = {}) {
  let controller = null
  let active = null
  let gate = null
  let gateRunning = false

  const discoverContext = deps.discoverContext || (async () => {
    throw Object.assign(new Error('未配置 LCU 聊天会话发现'), { code: 'NO_DISCOVERY' })
  })
  const getGamePid = deps.getGamePid || (async () => null)

  async function sendOne(text, sendOptions = {}) {
    const { signal = null, channel, purpose } = sendOptions
    const context = await discoverContext(signal ? { signal } : undefined)
    const phase = normalizeChatPhase(context.phase)
    if (phase === 'lobby' || phase === 'champ-select') {
      const conversation = conversationForPhase(context)
      if (!conversation) throw Object.assign(new Error(`未找到${phase === 'lobby' ? '大厅' : '选人'}聊天会话`), { code: 'NO_CONVERSATION' })
      await deps.chatApi.chatSend(conversation.id, text, 'chat', false, context.summonerId, { signal })
      return { transport: 'lcu' }
    }
    if (phase !== 'in-game') throw Object.assign(new Error('当前阶段不能发送聊天'), { code: 'UNSUPPORTED_PHASE' })
    if (typeof deps.sendInGame === 'function') {
      const result = await deps.sendInGame([text], { signal, channel, purpose })
      if (!result || result.ok === false) {
        const firstError = result && Array.isArray(result.results)
          ? result.results.find((row) => row && row.error)
          : null
        throw Object.assign(new Error((firstError && firstError.error) || (result && result.error) || '局内发送失败'), {
          code: (firstError && firstError.code) || (result && result.reason) || 'SEND_FAILED',
        })
      }
      return { transport: result.transport || 'keys' }
    }
    if (typeof deps.createGate !== 'function') {
      throw Object.assign(new Error('未配置局内发送闸门，已拒绝发送'), { code: 'GATE_REQUIRED' })
    }
    if (!gate) gate = await deps.createGate()
    if (!gate || typeof gate.sendLinesWithInputGate !== 'function') {
      throw Object.assign(new Error('局内发送闸门不可用'), { code: 'GATE_REQUIRED' })
    }
    if (!gateRunning) {
      await gate.start()
      gateRunning = true
    }
    const result = await gate.sendLinesWithInputGate([text], {
      signal,
      isGameForeground: deps.isGameForeground,
      getKeyStates: deps.getKeyStates,
      sendKey: deps.sendKey,
      minInterval: deps.minInterval,
    })
    if (!result || result.ok === false) {
      throw Object.assign(new Error((result && (result.error || result.reason)) || '局内发送失败'), {
        code: (result && result.code) || 'GATE_FAILED',
      })
    }
    return { transport: 'native' }
  }

  function sendLines(lines, options = {}) {
    if (active) throw Object.assign(new Error('已有发送任务正在进行'), { code: 'SEND_BUSY' })
    controller = new AbortController()
    const onAbort = () => controller.abort()
    if (options.signal) {
      if (options.signal.aborted) controller.abort()
      else options.signal.addEventListener('abort', onAbort, { once: true })
    }
    active = (async () => {
      try {
        return await sendPresetLines(lines, {
          signal: controller.signal,
          send: (line, sendOptions) => sendOne(line, sendOptions),
          minInterval: options.minInterval,
          sleep: deps.sleep,
          channel: options.channel,
          purpose: options.purpose,
        })
      } finally {
        controller = null
        if (options.signal) options.signal.removeEventListener('abort', onAbort)
        if (gateRunning) {
          gateRunning = false
          await gate.stop()
        }
      }
    })()
    return active.finally(() => { active = null })
  }

  async function stop() {
    if (controller) controller.abort()

    if (active) await active.catch(() => {})
    if (gateRunning) {
      gateRunning = false
      await gate.stop()
    }
    return true
  }

  async function sendLcuMessage(text, options = {}) {
    const context = await discoverContext(options.signal ? { signal: options.signal } : undefined)
    const phase = normalizeChatPhase(context.phase)
    if (phase !== 'lobby' && phase !== 'champ-select') {
      throw Object.assign(new Error('当前不在大厅或选人阶段，无法通过客户端发送'), { code: 'UNSUPPORTED_PHASE' })
    }
    const conversation = conversationForPhase(context)
    if (!conversation) {
      throw Object.assign(new Error(`未找到${phase === 'lobby' ? '大厅' : '选人'}聊天会话`), { code: 'NO_CONVERSATION' })
    }
    await deps.chatApi.chatSend(conversation.id, text, 'chat', false, context.summonerId, { signal: options.signal })
    return { transport: 'lcu', conversationId: conversation.id, phase }
  }

  return { sendLines, stop, sendLcuMessage }
}

module.exports = { sendPresetLines, createChatService, conversationForPhase, normalizeChatPhase, wait }
