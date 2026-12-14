'use strict'

function createNativeInputService({ nativeModule } = {}) {
  let count = 0
  let instance

  const resolve = () => {
    if (!instance) {
      const mod = nativeModule || require('../core/vendor/akari/native-types.js')
      if (!mod.isLoaded()) mod.load()
      instance = mod.instance
    }
    return instance
  }
  const remove = () => {
    if (count > 0 || !instance) return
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
    get refCount() { return count },
    get instance() { return instance },
  }
}

module.exports = { createNativeInputService }
