'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

function loadBundled(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

const { buildQueueCatalog } = require('../core/client/room')

test('模式目录：每个队列带可组队人数与是否排位，不再有写死的预计等待', () => {
  const catalog = buildQueueCatalog([
    { id: 430, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', name: '自选模式', allowablePremadeSizes: [1, 2, 3, 4, 5] },
    { id: 440, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', name: '排位赛 灵活排位', allowablePremadeSizes: [1, 2, 3, 5] },
    { id: 420, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', name: '排位赛 单排/双排', allowablePremadeSizes: [1, 2] },
    { id: 450, gameMode: 'ARAM', mapId: 12, queueAvailability: 'Available', name: '极地大乱斗' },
  ])
  assert.deepEqual(catalog.find((q) => q.queueId === 430).premadeSizes, [1, 2, 3, 4, 5])
  assert.deepEqual(catalog.find((q) => q.queueId === 440).premadeSizes, [1, 2, 3, 5])
  assert.deepEqual(catalog.find((q) => q.queueId === 420).premadeSizes, [1, 2])
  assert.equal(catalog.find((q) => q.queueId === 440).ranked, true)
  assert.equal(catalog.find((q) => q.queueId === 420).ranked, true)
  assert.equal(catalog.find((q) => q.queueId === 430).ranked, false)
  assert.equal(catalog.find((q) => q.queueId === 450).ranked, false)
  assert.ok(catalog.every((q) => !Object.prototype.hasOwnProperty.call(q, 'estimate')), '目录里不再有预计等待字段')
  const practice = catalog.find((q) => q.key === 'practice')
  assert.deepEqual(practice.premadeSizes, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '训练模式房间可以拉好友')
  assert.equal(practice.ranked, false)
  const fallback = buildQueueCatalog([])
  assert.ok(fallback.length > 0)
  assert.ok(fallback.every((q) => Array.isArray(q.premadeSizes) && q.premadeSizes.length > 0), '拿不到客户端队列时按最大人数兜底')
  assert.deepEqual(fallback.find((q) => q.queueId === 440).premadeSizes, [1, 2, 3, 5])
})

test('组队人数：展示文案与不能排队的原因', () => {
  const { premadeSizesOf, premadeText, premadeBlockReason, currentQueue } = loadBundled('src/lib/clientRoom.js')
  assert.equal(premadeText([1, 2, 3, 4, 5]), '1–5 人')
  assert.equal(premadeText([1, 2, 3, 5]), '1 / 2 / 3 / 5 人')
  assert.equal(premadeText([1]), '单人')
  assert.equal(premadeText([2]), '2 人')
  assert.equal(premadeText([]), '')
  assert.deepEqual(premadeSizesOf({ premadeSizes: [5, 1, 3] }), [1, 3, 5])
  assert.deepEqual(premadeSizesOf({ maxParty: 3 }), [1, 2, 3])
  assert.deepEqual(premadeSizesOf(null), [1])

  const flex = { queueId: 440, premadeSizes: [1, 2, 3, 5], maxParty: 5 }
  assert.equal(premadeBlockReason(flex, 3), '')
  assert.equal(premadeBlockReason(flex, 4), '灵活排位不能 4 人排队')
  assert.equal(premadeBlockReason(flex, 0), '', '还没有房间时不拦截')
  const blind = { queueId: 430, premadeSizes: [1, 2, 3, 4, 5] }
  assert.equal(premadeBlockReason(blind, 6), '当前队伍 6 人，该模式支持 1–5 人')
  const duo = { queueId: 420, premadeSizes: [1, 2] }
  assert.equal(premadeBlockReason(duo, 3), '当前队伍 3 人，该模式支持 1–2 人')
  const practice = { key: 'practice', premadeSizes: [1] }
  assert.equal(premadeBlockReason(practice, 2), '该模式只能 1 人')
  assert.equal(premadeBlockReason(null, 4), '')

  // 房间里的队列不在当前目录里时也要有可组队人数（按最大人数兜底），不能变成 undefined
  const fallbackQueue = currentQueue({ queues: [], lobby: { exists: true, queueId: 1700, queueName: '轮换模式', maxLobbySize: 5 } })
  assert.equal(fallbackQueue.name, '轮换模式')
  assert.ok(!Object.prototype.hasOwnProperty.call(fallbackQueue, 'estimate'))
})
