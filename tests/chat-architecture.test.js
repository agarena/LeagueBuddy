'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

test('core chat service loads and sends without Electron module paths', async () => {
  const servicePath = require.resolve('../core/chat/service')
  delete require.cache[servicePath]

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    const segments = request.replace(/\\/g, '/').split('/')
    if (segments.includes('electron')) {
      throw new Error(`core/chat must not load Electron module: ${request}`)
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    let service
    assert.doesNotThrow(() => {
      service = require('../core/chat/service')
    }, 'core/chat/service must not require an Electron module')

    const result = await service.sendPresetLines(['hello'], {
      send: async () => ({ transport: 'lcu' }),
    })
    assert.equal(result.ok, true)

    const electronModules = Object.keys(require.cache).filter((file) => {
      const segments = file.replace(/\\/g, '/').split('/')
      return segments.includes('electron')
    })
    assert.deepEqual(electronModules, [])
  } finally {
    Module._load = originalLoad
  }
})
