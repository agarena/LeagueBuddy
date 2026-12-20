'use strict'

const { vkForName } = require('./native-send-ops')

function createVoiceHotkey({ nativeInputService, getSettings = () => ({}), onPtt = () => {}, log = () => {} } = {}) {
  let release = null
  let input = null
  let swallowedVk = 0
  let keyDown = false
  let running = false

  function configuredVk() {
    const settings = getSettings() || {}
    const hotkey = (settings.voiceInput && settings.voiceInput.hotkey) || 'CapsLock'
    return vkForName(hotkey) || vkForName('CapsLock')
  }

  function handleEvent(raw) {
    if (!running) return
    const [vkText, direction] = String(raw || '').split(',')
    const vk = Number(vkText)
    if (!vk || vk !== swallowedVk) return
    if (direction === 'DOWN') {
      if (keyDown) return
      keyDown = true
      try { onPtt('down', vk) } catch { /* ignore */ }
    } else if (direction === 'UP') {
      if (!keyDown) return
      keyDown = false
      try { onPtt('up', vk) } catch { /* ignore */ }
    }
  }

  function swallow(vk) {
    if (swallowedVk && swallowedVk !== vk && input && typeof input.setSwallowedKey === 'function') {
      try { input.setSwallowedKey(swallowedVk, false) } catch { /* ignore */ }
    }
    swallowedVk = vk || 0
    if (vk && input && typeof input.setSwallowedKey === 'function') {
      try { input.setSwallowedKey(vk, true) } catch { /* ignore */ }
    }
  }

  function start() {
    if (running) {
      refresh()
      return true
    }
    if (!nativeInputService || typeof nativeInputService.acquire !== 'function') return false
    try {
      release = nativeInputService.acquire()
      input = nativeInputService.instance
      if (!input) {
        release?.()
        release = null
        return false
      }
      if (typeof input.onKeyEvent === 'function') input.onKeyEvent(handleEvent)
      running = true
      keyDown = false
      swallow(configuredVk())
      return true
    } catch (error) {
      log('语音全局热键启动失败：' + (error && error.message ? error.message : String(error)))
      try { release?.() } catch { /* ignore */ }
      release = null
      input = null
      running = false
      return false
    }
  }

  function stop() {
    if (!running && !release) return
    running = false
    keyDown = false
    if (input && swallowedVk && typeof input.setSwallowedKey === 'function') {
      try { input.setSwallowedKey(swallowedVk, false) } catch { /* ignore */ }
    }
    swallowedVk = 0
    if (input && typeof input.onKeyEvent === 'function') {
      try { input.onKeyEvent(() => {}) } catch { /* ignore */ }
    }
    input = null
    try { release?.() } catch { /* ignore */ }
    release = null
  }

  function refresh() {
    const next = configuredVk()
    if (running && next !== swallowedVk) {
      keyDown = false
      swallow(next)
    }
    return next
  }

  return {
    start,
    stop,
    refresh,
    handleEvent,
    get running() { return running },
    get vk() { return swallowedVk },
  }
}

module.exports = { createVoiceHotkey, vkForName }
