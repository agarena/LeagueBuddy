'use strict'

const banQuery = require('../core/ban-query')

const BATCH_INTERVAL_MS = 180

function registerBanQueryIpc(handle, { settingsStore, dataDir, emit } = {}) {
  if (dataDir) banQuery.configure({ dataDir })
  const notify = (channel, payload) => {
    if (typeof emit === 'function') emit(channel, payload)
  }
  let batchToken = 0

  function providerConfig() {
    const cfg = (settingsStore && typeof settingsStore.get === 'function' ? settingsStore.get() : {}) || {}
    const ban = cfg.banQuery || {}
    return {
      provider: ban.provider === 'cseu' ? 'cseu' : '4png',
      token: String(ban.token || ''),
    }
  }

  handle('ban:query', async (options = {}) => {
    const cfg = providerConfig()
    const result = await banQuery.queryBan({ qq: options?.qq, provider: cfg.provider, token: cfg.token })
    banQuery.recordResult(result)
    return result
  })

  handle('ban:queryBatch', async (options = {}) => {
    const qqs = Array.isArray(options?.qqs) ? options.qqs : []
    const tokens = []
    for (const raw of qqs) {
      const qq = banQuery.normalizeQq(raw)
      if (qq && !tokens.includes(qq)) tokens.push(qq)
    }
    const cfg = providerConfig()
    const runToken = ++batchToken
    const results = []
    notify('ban:batch:progress', { total: tokens.length, done: 0, qq: '', result: null })
    for (let index = 0; index < tokens.length; index += 1) {
      if (runToken !== batchToken) {
        notify('ban:batch:progress', { total: tokens.length, done: index, canceled: true })
        return { results, canceled: true }
      }
      const qq = tokens[index]
      let entry
      try {
        const result = await banQuery.queryBan({ qq, provider: cfg.provider, token: cfg.token })
        banQuery.recordResult(result)
        entry = result
      } catch (error) {
        entry = {
          qq,
          provider: cfg.provider,
          status: 'unknown',
          statusText: '查询失败',
          error: (error && error.message) || '查询失败',
          checkedAt: Date.now(),
        }
      }
      results.push(entry)
      notify('ban:batch:progress', { total: tokens.length, done: index + 1, qq, result: entry })
      if (index < tokens.length - 1 && runToken === batchToken) {
        await new Promise((resolve) => setTimeout(resolve, BATCH_INTERVAL_MS))
      }
    }
    return { results, canceled: false }
  })

  handle('ban:batch:cancel', async () => {
    batchToken += 1
    return true
  })

  handle('ban:favorites:list', async () => banQuery.listFavorites())
  handle('ban:favorites:add', async (options = {}) => banQuery.addFavorite(options || {}))
  handle('ban:favorites:remove', async (options = {}) => banQuery.removeFavorite(options?.qq))
  handle('ban:favorites:update', async (options = {}) => banQuery.updateFavorite(options?.qq, options?.patch || {}))
}

module.exports = { registerBanQueryIpc }
