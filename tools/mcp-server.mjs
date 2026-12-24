#!/usr/bin/env node
// LeagueBuddy 只读 MCP Server（A4-1）
// 按需启动、stdio 通信、不常驻、不新增依赖。
// 只暴露 core/ai/contracts.js 中 risk === 'read' 且无副作用的能力（排除 notify.send），
// 另加两个本地只读工具：events.recent（读 ai-events.jsonl）与 config.get（只读 ai/coach-rules.json）。
// stdout 只输出 JSON-RPC 协议消息，日志写 stderr。

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const __filename = fileURLToPath(import.meta.url)
const ROOT = path.resolve(path.dirname(__filename), '..')

const contracts = require('../core/ai/contracts.js')
const stateMod = require('../core/ai/state.js')
const eventLogMod = require('../core/ai/event-log.js')
const configStoreMod = require('../core/ai/config-store.js')

const VERSION = (() => {
  try {
    return String(require('../package.json').version || '0.0.0')
  } catch {
    return '0.0.0'
  }
})()

const SERVER_NAME = 'leaguebuddy-mcp'
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const DEFAULT_PROTOCOL_VERSION = '2024-11-05'
const EVENTS_FILE = 'ai-events.jsonl'
const CONFIG_REL = path.join('ai', 'coach-rules.json')

const EXCLUDED_READ_CAPABILITIES = new Set(['notify.send'])

function log(message) {
  try {
    process.stderr.write(`[leaguebuddy-mcp] ${message}\n`)
  } catch {
    /* stderr 不可写时忽略 */
  }
}

function rpcError(code, message, data) {
  const error = new Error(message)
  error.rpc = true
  error.code = code
  if (data !== undefined) error.data = data
  return error
}

// ===== 启动参数与目录解析 =====

function parseArgs(argv) {
  const out = { userdata: '', help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      out.help = true
    } else if (arg === '--userdata') {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) {
        out.userdata = ''
        out.missingUserdata = true
      } else {
        out.userdata = next
        i += 1
      }
    } else if (arg.startsWith('--userdata=')) {
      out.userdata = arg.slice('--userdata='.length)
    }
  }
  return out
}

function existsFile(file) {
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function existsDir(dir) {
  try {
    return fs.statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function printHelp() {
  const text = [
    `LeagueBuddy 只读 MCP Server v${VERSION}`,
    '',
    '用法：node tools/mcp-server.mjs [--userdata <dir>]',
    '',
    '  --userdata <dir>  指定 LeagueBuddy userdata 目录（读取 ai-state.json、ai-events.jsonl、ai/coach-rules.json）',
    '                   未指定时依次读环境变量 LEAGUEBUDDY_USERDATA、自动探测便携目录/.dev-userdata/本地应用数据目录',
    '  --help            显示本帮助',
    '',
    '通信：stdio，JSON-RPC 2.0；输入自动识别按行 JSON 与 Content-Length 头，输出沿用客户端使用的格式。',
    '日志：只写 stderr；stdout 只输出协议消息。',
    '',
  ].join('\n')
  process.stderr.write(text)
}

function resolveUserData() {
  const cli = parseArgs(process.argv.slice(2))
  if (cli.help) {
    printHelp()
    process.exit(0)
  }
  if (cli.missingUserdata) log('--userdata 缺少目录参数，改用自动探测')
  if (cli.userdata) return { dir: path.resolve(cli.userdata), explicit: true, source: 'arg' }
  const envDir = process.env.LEAGUEBUDDY_USERDATA
  if (envDir) return { dir: path.resolve(envDir), explicit: true, source: 'env' }
  return { dir: '', explicit: false, source: 'auto' }
}

const userDataChoice = resolveUserData()

function detectUserDataDir() {
  if (userDataChoice.explicit) return userDataChoice.dir
  const target = stateMod.resolveStateFile({ cwd: process.cwd(), env: process.env })
  const dirs = []
  if (target.exists) dirs.push(path.dirname(target.file))
  for (const candidate of target.candidates || []) dirs.push(path.dirname(candidate))
  for (const dir of dirs) {
    if (existsFile(path.join(dir, EVENTS_FILE)) || existsFile(path.join(dir, CONFIG_REL))) return dir
  }
  return path.dirname(target.file)
}

const userDataDir = detectUserDataDir()

function resolveStateTarget() {
  if (userDataChoice.explicit) {
    const file = path.join(userDataDir, stateMod.STATE_FILE)
    return { file, exists: existsFile(file), source: userDataChoice.source }
  }
  return stateMod.resolveStateFile({ cwd: process.cwd(), env: process.env })
}

const stateTarget = resolveStateTarget()
const stateFile = stateTarget.file
const eventsFile = path.join(userDataDir, EVENTS_FILE)
const configFile = path.join(userDataDir, CONFIG_REL)

log(
  `启动 v${VERSION} · userdata=${userDataDir}（${userDataChoice.source}）· 状态快照=${stateFile}（${stateTarget.exists ? '存在' : '不存在'}）`
)

// ===== 数据读取 =====

let coreMod = null

function getCore() {
  if (coreMod) return coreMod
  coreMod = require('../core')
  const cacheDir = path.join(userDataDir, 'cache')
  try {
    coreMod.configure({ cacheDir })
    coreMod.matchesConfigure({
      dataDir: path.join(userDataDir, 'db'),
      assetsCacheDir: path.join(cacheDir, 'lcu-assets'),
    })
    if (typeof coreMod.plansConfigure === 'function') coreMod.plansConfigure(userDataDir)
    if (typeof coreMod.poroConfigure === 'function') coreMod.poroConfigure(userDataDir)
    if (coreMod.connection && typeof coreMod.connection.configure === 'function') {
      coreMod.connection.configure({ userDataDir })
    }
  } catch (error) {
    log(`核心数据层目录配置失败：${(error && error.message) || error}`)
  }
  return coreMod
}

function readStateSnapshot() {
  let raw = ''
  try {
    raw = fs.readFileSync(stateFile, 'utf8').replace(/^\uFEFF/, '')
  } catch (error) {
    const missing = error && error.code === 'ENOENT'
    return { snapshot: null, available: false, file: stateFile, readError: missing ? '' : (error && error.message) || '读取失败' }
  }
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { snapshot: parsed, available: true, file: stateFile, readError: '' }
    }
    return { snapshot: null, available: false, file: stateFile, readError: '状态快照内容不是对象' }
  } catch (error) {
    return { snapshot: null, available: false, file: stateFile, readError: (error && error.message) || 'JSON 解析失败' }
  }
}

async function fallbackSnapshot() {
  let status = null
  try {
    status = await getCore().status({ force: false })
  } catch (error) {
    status = { connected: false, reason: (error && error.message) || '状态查询失败' }
  }
  return stateMod.buildStateSnapshot({
    clientState: {
      connected: !!(status && status.connected),
      phase: '',
      stage: 'lobby',
      summoner: (status && status.summoner) || null,
      lobby: { exists: false },
    },
    ingameState: null,
    settings: null,
    gate: null,
    extra: {
      connection: status,
      recentError: status && status.connected ? null : (status && status.reason) || '主程序未运行或尚未写出状态快照',
    },
  })
}

async function currentSnapshot() {
  const read = readStateSnapshot()
  if (read.snapshot) {
    return { snapshot: read.snapshot, available: true, file: read.file, readError: '', notice: '' }
  }
  const snapshot = await fallbackSnapshot()
  return {
    snapshot,
    available: false,
    file: read.file,
    readError: read.readError,
    notice: '主程序未运行或尚未写出状态快照，已回退实时查询 core.status()',
  }
}

function readRecentEvents(limit, type) {
  const logStore = eventLogMod.createEventLog({ dir: userDataDir })
  const max = Math.max(1, Math.min(200, Math.floor(Number(limit) || 20)))
  const wantType = typeof type === 'string' ? type.trim() : ''
  const rows = logStore.recent(wantType ? 1000 : max)
  const filtered = wantType ? rows.filter((row) => row && row.type === wantType) : rows
  return {
    events: filtered.slice(-max),
    file: eventsFile,
    limit: max,
    type: wantType || null,
  }
}

function readConfig() {
  let raw = ''
  try {
    raw = fs.readFileSync(configFile, 'utf8')
  } catch (error) {
    const missing = error && error.code === 'ENOENT'
    if (missing) {
      return {
        status: 'missing',
        file: configFile,
        config: JSON.parse(JSON.stringify(configStoreMod.DEFAULT_CONFIG)),
        errors: [],
      }
    }
    return {
      status: 'corrupt',
      file: configFile,
      config: JSON.parse(JSON.stringify(configStoreMod.DEFAULT_CONFIG)),
      errors: [`读取失败：${(error && error.message) || error}`],
    }
  }
  if (!raw.trim()) {
    return {
      status: 'missing',
      file: configFile,
      config: JSON.parse(JSON.stringify(configStoreMod.DEFAULT_CONFIG)),
      errors: [],
    }
  }
  let parsed = null
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch (error) {
    return {
      status: 'corrupt',
      file: configFile,
      config: JSON.parse(JSON.stringify(configStoreMod.DEFAULT_CONFIG)),
      errors: [`JSON 解析失败：${(error && error.message) || error}`],
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      status: 'corrupt',
      file: configFile,
      config: JSON.parse(JSON.stringify(configStoreMod.DEFAULT_CONFIG)),
      errors: ['配置内容不是对象'],
    }
  }
  const validated = configStoreMod.validateConfig(parsed)
  return {
    status: 'ok',
    file: configFile,
    config: validated.config,
    errors: validated.errors,
    valid: validated.ok,
  }
}

// ===== 工具清单 =====

const SCHEMA_TYPES = {
  string: { type: 'string' },
  number: { type: 'number' },
  boolean: { type: 'boolean' },
  object: { type: 'object' },
  array: { type: 'array' },
  'string[]': { type: 'array', items: { type: 'string' } },
  'number[]': { type: 'array', items: { type: 'number' } },
  'object[]': { type: 'array', items: { type: 'object' } },
}

function schemaFromContractInput(input) {
  const properties = {}
  const required = []
  for (const [key, field] of Object.entries(input || {})) {
    const base = SCHEMA_TYPES[field.type] || {}
    properties[key] = { ...base, description: field.desc || '' }
    if (field.required) required.push(key)
  }
  const schema = { type: 'object', properties }
  if (required.length) schema.required = required
  return schema
}

const READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
})

const contractTools = contracts.CAPABILITIES
  .filter((cap) => cap.risk === 'read' && !EXCLUDED_READ_CAPABILITIES.has(cap.name))
  .map((cap) => ({
    name: cap.name,
    title: cap.title,
    description: `${cap.title}：${cap.summary}`,
    inputSchema: schemaFromContractInput(cap.input),
    annotations: READ_ONLY_ANNOTATIONS,
  }))

const localTools = [
  {
    name: 'events.recent',
    title: '读取最近事件',
    description: '读取事件流水 ai-events.jsonl 的最近若干条事件（只读，含滚动文件，坏行跳过）；可按事件类型过滤，类型见资源 leaguebuddy://contracts/events。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回最近事件条数，默认 20，范围 1-200' },
        type: { type: 'string', description: '只返回指定事件类型，如 room.member_joined' },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'config.get',
    title: '读取规则配置',
    description: '读取 userdata/ai/coach-rules.json 的规则配置（只读：不写回、不修复、不生成备份），按 config-store 校验规则返回配置与校验错误。',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY_ANNOTATIONS,
  },
]

const allTools = [...contractTools, ...localTools]
const toolByName = new Map(allTools.map((tool) => [tool.name, tool]))

function typeMatches(type, value) {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'object':
      return value != null && typeof value === 'object' && !Array.isArray(value)
    case 'array':
      return Array.isArray(value)
    case 'string[]':
      return Array.isArray(value) && value.every((item) => typeof item === 'string')
    case 'number[]':
      return Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isFinite(item))
    case 'object[]':
      return Array.isArray(value) && value.every((item) => item != null && typeof item === 'object' && !Array.isArray(item))
    default:
      return true
  }
}

function validateArgs(schema, args) {
  const properties = (schema && schema.properties) || {}
  const required = (schema && Array.isArray(schema.required) && schema.required) || []
  for (const key of required) {
    if (args[key] === undefined || args[key] === null) return `缺少必填参数 ${key}`
  }
  for (const [key, def] of Object.entries(properties)) {
    if (args[key] === undefined || args[key] === null) continue
    if (!typeMatches(def.type, args[key])) return `参数 ${key} 类型应为 ${def.type}`
  }
  return ''
}

function compactGame(game) {
  if (!game || typeof game !== 'object') return game
  return {
    gameId: game.gameId,
    creation: game.creation,
    duration: game.durationSec != null ? game.durationSec : game.duration,
    queueId: game.queueId,
    win: game.win === true,
    championId: game.championId,
    gameMode: game.gameMode,
    position: game.position || '',
    kills: game.kills,
    deaths: game.deaths,
    assists: game.assists,
    kda: game.kda,
  }
}

async function stateToolPayload(part) {
  const read = readStateSnapshot()
  if (read.snapshot) {
    const value = read.snapshot[part]
    return value && typeof value === 'object' ? value : {}
  }
  const snapshot = await fallbackSnapshot()
  const value = snapshot[part]
  return value && typeof value === 'object' ? value : {}
}

async function coachAdvice(args) {
  let championId = Number(args.championId) || 0
  let queueId = null
  const read = readStateSnapshot()
  const snapshot = read.snapshot || null
  if (snapshot) {
    const cs = snapshot.champSelect || {}
    if (cs.queueId != null) queueId = Number(cs.queueId)
    if (!championId) {
      const enemy = (Array.isArray(cs.theirTeam) ? cs.theirTeam : []).find((m) => m && Number(m.championId) > 0)
      if (enemy) championId = Number(enemy.championId)
    }
  }
  if (!championId) {
    throw Object.assign(new Error('敌方还没有选择英雄，请传 championId 参数，或先启动主程序写出状态快照'), { code: 'NO_CHAMPION' })
  }
  const opgg = require('../core/in-game/opgg-kr')
  const { buildSuggestionLines } = require('../core/in-game/suggestion')
  const { modeForQueue } = require('../core/in-game/teammate-sample')
  const dataDir = path.join(userDataDir, 'data')
  try {
    opgg.configure({ dataDir })
  } catch {
    /* ignore */
  }
  const mode = modeForQueue(queueId) === 'aram' ? 'aram' : 'ranked'
  const data = await opgg
    .getModeData(mode, {
      dataDir,
      // 只读边界：只用本地缓存，不发起网络请求
      requestJson: async () => {
        throw new Error('只读 MCP 不联网获取 OP.GG 数据')
      },
    })
    .catch(() => ({ data: {}, stale: true, fetchedAt: 0 }))
  const entry = (data && data.data && data.data[Number(championId)]) || null
  let names = { names: {} }
  try {
    names = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'champion-names.json'), 'utf8'))
  } catch {
    /* 没有名称表时退回英雄 ID */
  }
  const lines = buildSuggestionLines({ championId, entry, names })
  return {
    championId: Number(championId),
    lines,
    mode,
    source: entry ? 'opgg-cache' : 'none',
    stale: !!data.stale,
  }
}

async function executeTool(name, args) {
  switch (name) {
    case 'status.get': {
      const read = readStateSnapshot()
      if (read.snapshot) {
        const conn = read.snapshot.connection
        return conn && typeof conn === 'object' ? conn : { connected: false }
      }
      return getCore().status({ force: !!args.force })
    }
    case 'lobby.getState':
      return stateToolPayload('lobby')
    case 'champSelect.getState':
      return stateToolPayload('champSelect')
    case 'live.getState':
      return stateToolPayload('live')
    case 'collection.get': {
      const col = await getCore().getCollection({ force: !!args.force })
      return {
        summoner: col.summoner,
        stats: col.stats,
        champions: col.champions,
      }
    }
    case 'matches.list': {
      const mode = String(args.mode || 'all').toLowerCase()
      if (!['all', 'ranked', 'aram', 'normal'].includes(mode)) {
        throw Object.assign(new Error(`不支持的 mode：${args.mode}（仅支持 all / ranked / aram / normal）`), { code: 'BAD_MODE' })
      }
      const count = Math.max(1, Math.min(1000, Math.floor(Number(args.count) || 300)))
      const queue = args.queue === undefined || args.queue === null ? null : Math.floor(Number(args.queue))
      if (queue != null && !Number.isFinite(queue)) {
        throw Object.assign(new Error('queue 应为数字'), { code: 'BAD_QUEUE' })
      }
      const options = { mode, count }
      if (queue != null) options.queue = queue
      const result = await getCore().matchesGames(options)
      let games = Array.isArray(result && result.games) ? result.games : []
      if (queue != null) games = games.filter((game) => game && game.queueId === queue)
      return {
        games: games.slice(0, count).map(compactGame),
        mode: (result && result.mode) || mode,
        storedCount: Number(result && result.storedCount) || 0,
        filteredTotal: queue != null ? games.length : Number(result && result.filteredTotal) || games.length,
      }
    }
    case 'mastery.get': {
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit) || 20)))
      const champions = await getCore().getTopChampions({ limit, force: !!args.force })
      return { champions: Array.isArray(champions) ? champions : [] }
    }
    case 'events.recent': {
      const result = readRecentEvents(args.limit === undefined ? 20 : args.limit, args.type)
      return { ...result, count: result.events.length }
    }
    case 'config.get':
      return readConfig()
    case 'coach.getAdvice':
      return coachAdvice(args)
    default:
      throw rpcError(-32602, `未知工具：${name}`)
  }
}

async function callTool(name, rawArgs) {
  const tool = toolByName.get(name)
  if (!tool) throw rpcError(-32602, `未知工具：${name}`)
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {}
  const argError = validateArgs(tool.inputSchema, args)
  if (argError) throw rpcError(-32602, `参数错误：${argError}`)
  try {
    const payload = await executeTool(name, args)
    const objectPayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : { value: payload }
    return {
      content: [{ type: 'text', text: JSON.stringify(objectPayload, null, 2) }],
      structuredContent: objectPayload,
      isError: false,
    }
  } catch (error) {
    if (error && error.rpc) throw error
    const message = (error && error.message) || String(error)
    log(`工具 ${name} 执行失败：${message}`)
    const payload = {
      error: message,
      code: (error && error.code) || null,
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload,
      isError: true,
    }
  }
}

// ===== 资源清单 =====

const RESOURCE_LIST = [
  {
    uri: 'leaguebuddy://state',
    name: 'current_state',
    title: '当前状态快照',
    description: '当前 LeagueBuddy 状态快照（userdata/ai-state.json）：连接、阶段、房间、选人、对局、自动化开关与护栏；文件不存在时回退 core.status()。',
    mimeType: 'application/json',
  },
  {
    uri: 'leaguebuddy://events/recent',
    name: 'recent_events',
    title: '最近事件',
    description: '事件流水 ai-events.jsonl 最近 100 条事件（按时间顺序，含滚动文件）。',
    mimeType: 'application/json',
  },
  {
    uri: 'leaguebuddy://contracts/capabilities',
    name: 'capabilities',
    title: '能力清单',
    description: 'core/ai/contracts.js 的 CAPABILITIES 能力清单与当前暴露的只读工具列表。',
    mimeType: 'application/json',
  },
  {
    uri: 'leaguebuddy://contracts/events',
    name: 'events',
    title: '事件清单',
    description: 'core/ai/contracts.js 的 EVENTS 事件清单（类型、标题与 facts 说明）。',
    mimeType: 'application/json',
  },
]

async function readResourcePayload(uri) {
  switch (uri) {
    case 'leaguebuddy://state': {
      const snap = await currentSnapshot()
      const payload = {
        snapshotAvailable: snap.available,
        snapshotFile: snap.file,
        snapshot: snap.snapshot,
      }
      if (snap.readError) payload.readError = snap.readError
      if (snap.notice) payload.notice = snap.notice
      return payload
    }
    case 'leaguebuddy://events/recent': {
      const recent = readRecentEvents(100)
      return { file: recent.file, count: recent.events.length, events: recent.events }
    }
    case 'leaguebuddy://contracts/capabilities':
      return {
        riskLevels: contracts.RISK_LEVELS,
        capabilities: contracts.CAPABILITIES,
        exposedTools: contractTools.map((tool) => tool.name),
        excludedReadCapabilities: [...EXCLUDED_READ_CAPABILITIES],
        localTools: localTools.map((tool) => tool.name),
      }
    case 'leaguebuddy://contracts/events':
      return { events: contracts.EVENTS }
    default:
      throw rpcError(-32002, `未知资源：${uri}`)
  }
}

// ===== JSON-RPC 2.0 over stdio =====

let framing = 'line'
let framingDetected = false
let buffer = Buffer.alloc(0)
let pendingRequests = 0
let pendingWrites = 0
let stdinEnded = false
let exiting = false

function sendRaw(text) {
  pendingWrites += 1
  try {
    process.stdout.write(text, () => {
      pendingWrites -= 1
      maybeShutdown()
    })
  } catch (error) {
    pendingWrites -= 1
    log(`写 stdout 失败：${(error && error.message) || error}`)
    maybeShutdown()
  }
}

function sendMessage(message) {
  const json = JSON.stringify(message)
  if (framing === 'content-length') {
    sendRaw(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`)
  } else {
    sendRaw(`${json}\n`)
  }
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result: result === undefined ? {} : result })
}

function sendError(id, code, message, data) {
  const error = { code, message: String(message == null ? '未知错误' : message) }
  if (data !== undefined) error.data = data
  sendMessage({ jsonrpc: '2.0', id: id === undefined ? null : id, error })
}

async function dispatch(method, params) {
  const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {}
  switch (method) {
    case 'initialize': {
      const requested = typeof p.protocolVersion === 'string' ? p.protocolVersion : ''
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL_VERSION
      return {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: SERVER_NAME,
          title: 'LeagueBuddy 只读 MCP Server',
          version: VERSION,
        },
        instructions:
          'LeagueBuddy 只读 MCP：只能查询状态、事件、战绩、藏品、熟练度与规则配置，不提供任何写游戏或改配置的能力。' +
          '状态工具优先读取 userdata/ai-state.json，文件不存在时回退实时查询 core.status()；事件来自 ai-events.jsonl。',
      }
    }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools: allTools }
    case 'tools/call': {
      if (typeof p.name !== 'string' || !p.name) throw rpcError(-32602, 'tools/call 缺少工具名 name')
      return callTool(p.name, p.arguments)
    }
    case 'resources/list':
      return { resources: RESOURCE_LIST }
    case 'resources/templates/list':
      return { resourceTemplates: [] }
    case 'resources/read': {
      if (typeof p.uri !== 'string' || !p.uri) throw rpcError(-32602, 'resources/read 缺少资源 uri')
      const payload = await readResourcePayload(p.uri)
      return {
        contents: [
          {
            uri: p.uri,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      }
    }
    case 'logging/setLevel':
      return {}
    default:
      throw rpcError(-32601, `未知方法：${method}`)
  }
}

function handleMessage(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    sendError(null, -32600, '无效请求：不是对象')
    return
  }
  const hasId = Object.prototype.hasOwnProperty.call(message, 'id')
  const id = hasId ? message.id : null
  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    if (hasId) sendError(id, -32600, '无效请求：缺少 jsonrpc 2.0 或 method')
    return
  }
  if (!hasId) {
    if (message.method !== 'notifications/initialized') log(`收到通知 ${message.method}`)
    return
  }
  pendingRequests += 1
  Promise.resolve()
    .then(() => dispatch(message.method, message.params))
    .then((result) => {
      sendResult(id, result)
    })
    .catch((error) => {
      if (error && error.rpc) {
        sendError(id, error.code, error.message, error.data)
      } else {
        log(`处理 ${message.method} 出错：${(error && error.stack) || error}`)
        sendError(id, -32603, `内部错误：${(error && error.message) || error}`)
      }
    })
    .finally(() => {
      pendingRequests -= 1
      maybeShutdown()
    })
}

function handleRawPayload(text) {
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    log(`JSON 解析失败：${(error && error.message) || error}`)
    sendError(null, -32700, `解析错误：${(error && error.message) || error}`)
    return
  }
  if (Array.isArray(parsed)) {
    if (!parsed.length) {
      sendError(null, -32600, '无效请求：空批次')
      return
    }
    for (const item of parsed) handleMessage(item)
    return
  }
  handleMessage(parsed)
}

function markFraming(mode) {
  if (framingDetected) return
  framingDetected = true
  framing = mode
  log(`检测到客户端 framing：${mode === 'content-length' ? 'Content-Length' : '按行 JSON'}`)
}

function drainBuffer() {
  for (;;) {
    let skip = 0
    while (skip < buffer.length) {
      const byte = buffer[skip]
      if (byte === 10 || byte === 13 || byte === 32 || byte === 9) skip += 1
      else break
    }
    if (skip > 0) buffer = buffer.subarray(skip)
    if (!buffer.length) return

    const head = buffer.subarray(0, Math.min(buffer.length, 32)).toString('utf8')
    if (/^content-length:/i.test(head)) {
      let sepIndex = buffer.indexOf('\r\n\r\n')
      let sepLength = 4
      const alt = buffer.indexOf('\n\n')
      if (sepIndex === -1 || (alt !== -1 && alt < sepIndex)) {
        sepIndex = alt
        sepLength = 2
      }
      if (sepIndex === -1) return
      const headerText = buffer.subarray(0, sepIndex).toString('utf8')
      const matched = /(?:^|\r?\n)content-length:\s*(\d+)/i.exec(headerText)
      if (!matched) {
        log('Content-Length 头缺少长度，跳过该消息')
        buffer = buffer.subarray(sepIndex + sepLength)
        continue
      }
      const length = Number(matched[1])
      const start = sepIndex + sepLength
      if (!Number.isFinite(length) || length < 0) {
        buffer = buffer.subarray(start)
        continue
      }
      if (buffer.length < start + length) return
      const body = buffer.subarray(start, start + length).toString('utf8')
      buffer = buffer.subarray(start + length)
      markFraming('content-length')
      handleRawPayload(body)
      continue
    }

    const nl = buffer.indexOf(10)
    if (nl === -1) return
    const line = buffer.subarray(0, nl).toString('utf8').trim()
    buffer = buffer.subarray(nl + 1)
    if (!line) continue
    markFraming('line')
    handleRawPayload(line)
  }
}

function maybeShutdown() {
  if (exiting || !stdinEnded || pendingRequests > 0 || pendingWrites > 0) return
  exiting = true
  setImmediate(() => process.exit(0))
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
  try {
    drainBuffer()
  } catch (error) {
    log(`读取输入出错：${(error && error.stack) || error}`)
  }
})

process.stdin.on('end', () => {
  stdinEnded = true
  maybeShutdown()
})

process.stdin.on('close', () => {
  stdinEnded = true
  maybeShutdown()
})

process.stdin.on('error', (error) => {
  log(`stdin 错误：${(error && error.message) || error}`)
  stdinEnded = true
  maybeShutdown()
})

process.stdout.on('error', (error) => {
  log(`stdout 错误：${(error && error.message) || error}`)
})

process.on('uncaughtException', (error) => {
  log(`未捕获异常：${(error && error.stack) || error}`)
})

process.on('unhandledRejection', (error) => {
  log(`未处理的 Promise 拒绝：${(error && error.stack) || error}`)
})

process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))
