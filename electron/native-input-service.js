'use strict'

function createNativeInputService({ nativeModule } = {}) {
  let count = 0
  let instance
  const listeners = new Set()
  const onKey = (event) => {
    for (const listener of [...listeners]) {
      try { listener(event) } catch { /* observers cannot break passive input */ }
    }
  }
  const resolve = () => {
    if (!instance) {
      const mod = nativeModule || require('../core/vendor/akari/native-types.js')
      if (!mod.isLoaded()) mod.load()
      instance = mod.instance
      instance.on('keyEvent', onKey)
    }
    return instance
  }
  const remove = () => {
    if (count > 0 || !instance) return
    instance.off('keyEvent', onKey)
    if (instance.isInstalled) instance.uninstall()
    instance = null
  }

  return {
    acquire() {
      count += 1
      if (count === 1) {
        try {
          const input = resolve()
          if (!input.isInstalled) input.install()
        } catch (error) {
          count -= 1
          if (!count && instance) {
            if (instance.isInstalled) instance.uninstall()
            instance.off('keyEvent', onKey)
            instance = null
          }
          throw error
        }
      }
      let released = false
      return () => {
        if (released) return
        released = true
        count -= 1
        remove()
      }
    },

    stop() { /* owners release independently */ },
    forceStop() { count = 0; remove() },
    subscribe(vkCode, listener) {
      if (typeof vkCode === 'function') { listener = vkCode; vkCode = null }
      const entry = (event) => {
        if (vkCode == null || Number(event.keyCode) === vkCode) listener(event)
      }
      listeners.add(entry)
      return () => listeners.delete(entry)
    },
    get refCount() { return count },
    get instance() { return instance },
  }
}

module.exports = { createNativeInputService }
