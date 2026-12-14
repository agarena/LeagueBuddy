'use strict'

const connection = require('../core/lcu/connection')
const { lcuRequest } = require('../core/lcu/api')
const collection = require('../core/lcu/collection')
const catalog = require('../core/lcu/catalog')
const { loadBlueEssenceItems } = require('../core/lcu/blueessence')
const { createBlueEssencePurchaseService } = require('../core/lcu/blueessence-purchase')

function createBlueEssenceService(options = {}) {
  const discover = options.discover || connection.discover
  const request = options.request || lcuRequest
  const getCollection = options.getCollection || collection.getCollection
  const getCatalog = options.getCatalog || catalog.load
  const clearCollectionCache = options.clearCollectionCache || collection.clearCollectionCache
  const onProgress = options.onProgress || (() => {})
  const purchaser = createBlueEssencePurchaseService({ discover, request })

  async function loadCatalog() {
    const conn = await discover({ force: false })
    if (!conn) throw Object.assign(new Error('未检测到客户端'), { code: 'NO_CLIENT' })
    const [owned, meta] = await Promise.all([getCollection(conn), getCatalog(conn)])
    return loadBlueEssenceItems({ conn, collection: owned, catalog: meta, request })
  }

  return {
    catalog: loadCatalog,
    preview: (items) => purchaser.preview(items),
    start: async (items) => {
      try {
        return await purchaser.purchase(items, { onProgress })
      } finally {
        clearCollectionCache()
      }
    },
    stop: () => purchaser.stop(),
    status: () => purchaser.isRunning(),
  }
}

function registerBlueEssenceIpc(handle, service) {
  handle('be:catalog', () => service.catalog())
  handle('be:purchase:preview', (items) => service.preview(items))
  handle('be:purchase:start', (items) => service.start(items))
  handle('be:purchase:stop', () => service.stop())
  handle('be:purchase:status', () => service.status())
}

module.exports = { createBlueEssenceService, registerBlueEssenceIpc }
