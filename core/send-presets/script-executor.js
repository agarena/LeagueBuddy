'use strict'

// 逐行对齐 League Akari src/main/shards/in-game-send/custom-template-executor.ts（MIT）：
// 空沙盒 vm.createContext + 1000ms 超时，4 个错误阶段（load / contract / execute / result），
// 返回值必须为同步 string[]，过滤纯空白行但保留行首尾内容。

const vm = require('node:vm')
const { randomUUID } = require('node:crypto')

const TIMEOUT_MS = 1000

class TemplateExecutionError extends Error {
  constructor(stage, message, options = {}) {
    super(message, options)
    this.name = 'TemplateExecutionError'
    this.code = 'TEMPLATE_EXEC_ERROR'
    this.stage = stage
  }
}

function deepFreeze(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  for (const key of Object.keys(value)) deepFreeze(value[key], seen)
  return Object.freeze(value)
}

function causeTextOf(cause) {
  if (!cause) return ''
  const raw = cause.stack ? String(cause.stack) : (cause.message ? String(cause.message) : String(cause))
  return raw.split('\n').slice(0, 8).join('\n')
}

function toLastError(error, target) {
  const execErr = error instanceof TemplateExecutionError
    ? error
    : new TemplateExecutionError('execute', 'Template execution failed', { cause: error })
  return {
    stage: execErr.stage,
    target: target || null,
    occurredAt: Date.now(),
    message: execErr.message,
    causeText: causeTextOf(execErr.cause),
  }
}

/**
 * @param {{ id?: string, code: string }} item
 * @param {string} target friendly | enemy | all
 * @param {{ buildContext: (target: string) => { runtime?: object, extraOptions?: object }, timeoutMs?: number }} options
 */
function executeTemplateScript(item, target, { buildContext, timeoutMs = TIMEOUT_MS } = {}) {
  if (typeof buildContext !== 'function') throw new TypeError('buildContext is required')
  const id = String((item && item.id) || 'template')
  const code = String((item && item.code) || '')
  const sandbox = {}
  const context = vm.createContext(sandbox, {
    name: `in-game-send-custom-template:${id}`,
    codeGeneration: { strings: true, wasm: false },
  })

  try {
    new vm.Script(code, { filename: `in-game-send-custom-template-${id}.js` }).runInContext(context, { timeout: timeoutMs })
  } catch (cause) {
    throw new TemplateExecutionError('load', 'Failed to load template code', { cause })
  }

  if (typeof sandbox.getMessages !== 'function') {
    throw new TemplateExecutionError('contract', 'Template must define a top-level getMessages(ctx) function')
  }

  const built = buildContext(target) || {}
  const runtime = deepFreeze({ manager: Object.freeze({}), ...(built.runtime || {}) })
  const templateContext = Object.freeze({
    options: deepFreeze({ target, ...(built.extraOptions || {}) }),
    runtime,
  })

  const invocationKey = `__leagueBuddyTemplateInvocation_${randomUUID().replace(/-/g, '')}`
  sandbox[invocationKey] = { templateContext }

  let result
  try {
    result = new vm.Script(
      `getMessages(globalThis[${JSON.stringify(invocationKey)}].templateContext)`,
      { filename: `in-game-send-custom-template-${id}:invoke` }
    ).runInContext(context, { timeout: timeoutMs })
  } catch (cause) {
    throw new TemplateExecutionError('execute', 'Template execution failed', { cause })
  } finally {
    delete sandbox[invocationKey]
  }

  if (result && typeof result.then === 'function') {
    throw new TemplateExecutionError('result', 'getMessages(ctx) must return string[] synchronously')
  }
  if (!Array.isArray(result) || result.some((line) => typeof line !== 'string')) {
    throw new TemplateExecutionError('result', 'getMessages(ctx) must return string[]')
  }
  return [...result].filter((line) => line.trim().length > 0)
}

module.exports = {
  TIMEOUT_MS,
  TemplateExecutionError,
  deepFreeze,
  executeTemplateScript,
  toLastError,
}
