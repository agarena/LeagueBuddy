'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { transformSync } = require('esbuild')

const sourcePath = path.join(
  __dirname,
  '..',
  'vendor',
  'league-akari',
  'src',
  'main',
  'shards',
  'in-game-send',
  'send-executor.ts'
)

function loadExecutor({ gateResult = { ok: true, sent: 2 }, nativeAvailable = true } = {}) {
  const nativeCalls = []
  const gateCalls = []
  const nativeInstance = {
    sendKey: async (...args) => nativeCalls.push(['key', ...args]),
    sendString: async (...args) => nativeCalls.push(['string', ...args]),
    getKeyStates: () => []
  }
  const source = fs.readFileSync(sourcePath, 'utf8')
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs', target: 'node18' })
  const module = { exports: {} }
  const localRequire = (id) => {
    if (id === '@main/native') {
      return {
        NATIVE_SUPPORT: { nativeInput: { available: nativeAvailable } },
        nativeInput: { instance: nativeInstance }
      }
    }
    if (id === '@shared/utils/sleep') return { sleep: async () => {} }
    if (id === './context') {
      return {
        IN_GAME_SEND_ENTER_KEY_CODE: 13,
        IN_GAME_SEND_ENTER_KEY_INTERNAL_DELAY: 20,
        IN_GAME_SEND_MAIN_NAMESPACE: 'in-game-send-main'
      }
    }
    throw new Error(`Unexpected import: ${id}`)
  }
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports)

  const context = {
    logger: { info() {}, warn() {} },
    settings: { sendInterval: 900 },
    ongoingGame: { state: { queryStage: { phase: 'in-game' } } },
    isGameClientForeground: async () => true,
    inputGate: {
      sendLinesWithInputGate: async (lines, options) => {
        gateCalls.push({ lines, options })
        return gateResult
      }
    }
  }
  return { executor: new module.exports.InGameSendExecutor(context), context, nativeCalls, gateCalls }
}

test('vendored in-game executor sends all lines through the injected gate', async () => {
  const h = loadExecutor()

  const result = await h.executor.sendLines(['first', '', 'second'])

  assert.equal(result, true)
  assert.equal(h.gateCalls.length, 1)
  assert.deepEqual(h.gateCalls[0].lines, ['first', 'second'])
  assert.ok(h.gateCalls[0].options.signal instanceof AbortSignal)
  assert.equal(h.gateCalls[0].options.signal.aborted, false)
  assert.equal(h.gateCalls[0].options.minInterval, 900)
  assert.equal(typeof h.gateCalls[0].options.isGameForeground, 'function')
  assert.equal(typeof h.gateCalls[0].options.getKeyStates, 'function')
  assert.equal(typeof h.gateCalls[0].options.sendKey, 'function')
  assert.equal(h.nativeCalls.length, 0)
})

test('vendored in-game executor fails closed when no input gate was injected', async () => {
  const h = loadExecutor()
  delete h.context.inputGate

  const result = await h.executor.sendLines(['hello'])

  assert.equal(result, false)
  assert.equal(h.gateCalls.length, 0)
  assert.equal(h.nativeCalls.length, 0)
})

test('vendored in-game executor propagates gate cancellation as false', async () => {
  const h = loadExecutor({ gateResult: { ok: false, reason: 'conflict', sent: 0 } })

  const result = await h.executor.sendLines(['hello'])

  assert.equal(result, false)
  assert.equal(h.gateCalls.length, 1)
  assert.equal(h.nativeCalls.length, 0)
})

test('vendored in-game executor does not fall back to native when native input is unavailable', async () => {
  const h = loadExecutor({ nativeAvailable: false })

  const result = await h.executor.sendLines(['hello'])

  assert.equal(result, false)
  assert.equal(h.gateCalls.length, 0)
  assert.equal(h.nativeCalls.length, 0)
})
