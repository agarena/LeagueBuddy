'use strict'

function subscribeKeyEvents(input, handler) {
  if (!input || typeof handler !== 'function') return () => {}
  if (typeof input.onKeyEvent === 'function') {
    input.onKeyEvent(handler)
    return () => {
      try { input.onKeyEvent(() => {}) } catch { /* ignore */ }
    }
  }
  if (typeof input.on === 'function') {
    const listener = (event) => {
      if (!event) return
      const vk = Number(event.keyCode != null ? event.keyCode : event.vk)
      if (!Number.isInteger(vk)) return
      handler(`${vk},${event.isDown || event.direction === 'DOWN' ? 'DOWN' : 'UP'}`)
    }
    input.on('keyEvent', listener)
    return () => {
      try { input.removeListener?.('keyEvent', listener) } catch { /* ignore */ }
      try { input.off?.('keyEvent', listener) } catch { /* ignore */ }
    }
  }
  return () => {}
}

function setSwallowedKey(input, vk, enabled) {
  if (!vk) return false
  const key = Number(vk)
  if (!Number.isInteger(key) || key < 1 || key > 255) return false
  if (input && typeof input.setSwallowedKey === 'function') {
    try { input.setSwallowedKey(key, !!enabled); return true } catch { /* fall through */ }
  }
  try {
    const raw = require('../core/vendor/akari/akari-input-win64.node')
    if (raw && typeof raw.setSwallowedKey === 'function') {
      raw.setSwallowedKey(key, !!enabled)
      return true
    }
  } catch { /* ignore */ }
  return false
}

module.exports = { subscribeKeyEvents, setSwallowedKey }
