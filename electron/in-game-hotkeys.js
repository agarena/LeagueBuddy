'use strict'

const { parseHotkeyCombo, createHotkeyMatcher, sameModifiers, isModifierVk, normalizeVk } = require('../core/chat/hotkeys')
const { tauntKeyOrdinal, loadTauntData } = require('../core/in-game/taunt')
const { subscribeKeyEvents } = require('./key-events')
const { isGameProcessForeground } = require('./native-send-ops')

function createInGameHotkeys(options = {}) {
  const nativeInputService = options.nativeInputService
  const getBindings = typeof options.getBindings === 'function' ? options.getBindings : () => []
  const getSettings = typeof options.getSettings === 'function' ? options.getSettings : () => ({})
  const isGameForeground = typeof options.isGameForeground === 'function' ? options.isGameForeground : isGameProcessForeground
  const onPreset = typeof options.onPreset === 'function' ? options.onPreset : () => {}
  const onTaunt = typeof options.onTaunt === 'function' ? options.onTaunt : () => {}
  const log = typeof options.log === 'function' ? options.log : () => {}
  const presetTriggerOnKeyUp = !!options.presetTriggerOnKeyUp
  const shouldTriggerPreset = typeof options.shouldTriggerPreset === 'function' ? options.shouldTriggerPreset : null

  const matcher = createHotkeyMatcher(() => bindings)
  const pressed = new Set()
  // 对齐阿卡丽 last-active：记录最后按下的非修饰键组合，等所有按键全部松开时再触发
  let lastComboCandidate = null
  let bindings = []
  let release = null
  let input = null
  let unsubscribe = null
  let running = false

  function refresh() {
    let raw = []
    try { raw = getBindings() || [] } catch { raw = [] }
    bindings = raw.map((item) => {
      const hotkey = item && (item.hotkey || '')
      return { ...item, hotkey, parsed: parseHotkeyCombo(hotkey) }
    }).filter((item) => item.parsed)
    return bindings.length
  }

  function handleEvent(raw) {
    if (!running) return
    const [vkText, direction] = String(raw || '').split(',')
    const vk = normalizeVk(vkText)
    if (!Number.isInteger(vk) || vk <= 0) return
    const down = direction === 'DOWN'
    if (!down) {
      pressed.delete(vk)
      matcher.handle(vk, false)
      if (presetTriggerOnKeyUp && pressed.size === 0 && lastComboCandidate) {
        const pending = lastComboCandidate
        lastComboCandidate = null
        if (!shouldTriggerPreset || shouldTriggerPreset(pending)) {
          try { onPreset(pending) } catch (error) { log('[hotkeys] 预设快捷键回调失败：' + ((error && error.message) || error)) }
        }
      }
      if (pressed.size === 0) lastComboCandidate = null
      return
    }
    if (pressed.has(vk)) return
    pressed.add(vk)
    if (!isModifierVk(vk)) {
      // 与阿卡丽 _lastActiveShortcut 一致：新非修饰键按下后，旧候选组合即被替换
      lastComboCandidate = null
    }
    const matched = matcher.handle(vk, true)
    if (matched) {
      if (presetTriggerOnKeyUp && !matched.isCancel) {
        if (!isModifierVk(vk)) lastComboCandidate = matched
        return
      }
      if (!shouldTriggerPreset || shouldTriggerPreset(matched)) {
        try { onPreset(matched) } catch (error) { log('[hotkeys] 预设快捷键回调失败：' + ((error && error.message) || error)) }
      }
      return
    }
    const ordinal = tauntKeyOrdinal(vk)
    if (!ordinal) return
    if (!sameModifiers(matcher.modifiers(), [17])) return
    const settings = getSettings() || {}
    if (!(settings.inGameSend && settings.inGameSend.tauntEnabled)) return
    try {
      if (!isGameForeground()) return
      onTaunt(ordinal)
    } catch (error) {
      log('[hotkeys] 嘲讽快捷键回调失败：' + ((error && error.message) || error))
    }
  }

  function needsHook() {
    refresh()
    const settings = getSettings() || {}
    return bindings.length > 0 || !!(settings.inGameSend && settings.inGameSend.tauntEnabled)
  }

  function start() {
    if (running) {
      refresh()
      return true
    }
    if (!needsHook()) return false
    if (!nativeInputService || typeof nativeInputService.acquire !== 'function') return false
    try {
      release = nativeInputService.acquire()
      input = nativeInputService.instance
      if (!input) {
        release?.()
        release = null
        return false
      }
      unsubscribe = subscribeKeyEvents(input, handleEvent)
      running = true
      matcher.reset()
      pressed.clear()
      lastComboCandidate = null
      refresh()
      return true
    } catch (error) {
      log('全局快捷键服务启动失败：' + ((error && error.message) || error))
      try { unsubscribe?.() } catch { /* ignore */ }
      try { release?.() } catch { /* ignore */ }
      unsubscribe = null
      release = null
      input = null
      running = false
      return false
    }
  }

  function sync() {
    if (!needsHook()) {
      if (running) stop()
      return false
    }
    if (!running) return start()
    return true
  }

  function stop() {
    if (!running && !release) return
    running = false
    pressed.clear()
    lastComboCandidate = null
    matcher.reset()
    if (unsubscribe) {
      try { unsubscribe() } catch { /* ignore */ }
      unsubscribe = null
    }
    input = null
    try { release?.() } catch { /* ignore */ }
    release = null
  }

  return {
    start,
    stop,
    sync,
    refresh,
    handleEvent,
    get running() { return running },
    get bindings() { return bindings },
  }
}

module.exports = { createInGameHotkeys, loadTauntData }
