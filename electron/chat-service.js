'use strict'
const axios = require('axios')
const https = require('node:https')
const path = require('node:path')
const { execFile } = require('node:child_process')
const connection = require('../core/lcu/connection')
const presetsStore = require('../core/chat/presets')
const { createChatService } = require('../core/chat/service')
const { createNativeInputGate } = require('./send-gate')
const { ChatHttpApi } = require('../core/vendor/akari/chat')
const { createInGameSender } = require('../core/chat/in-game-send')
const { createNativeSendOps, isGameProcessForeground } = require('./native-send-ops')

const LCU_AGENT = new https.Agent({ rejectUnauthorized: false, keepAlive: true, maxSockets: 4 })

function parseGamePid(output) {
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = line.match(/^"League of Legends\.exe","(\d+)"/i)
    if (match) return Number(match[1])
  }
  return null
}

function queryGamePid({ platform = process.platform, exec = execFile } = {}) {
  return new Promise((resolve, reject) => {
    if (platform !== 'win32') return resolve(null)
    exec('tasklist', ['/FI', 'IMAGENAME eq League of Legends.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000 }, (error, stdout) => {
      if (error) return reject(error)
      resolve(parseGamePid(stdout))
    })
  })
}

function createElectronChatService(options = {}) {
  const nativeInputService = options.nativeInputService || require('./native-input-service').createNativeInputService()
  const discover = options.connection || connection
  const request = options.request || require('../core/lcu/api').lcuRequest
  const getGamePid = options.getGamePid || (() => queryGamePid())
  const defaultPresetFile = path.join(options.userDataDir || process.env.APPDATA || require('node:os').tmpdir(), 'LeagueBuddy', 'chat-presets.json')
  const presetFile = options.presetFile || defaultPresetFile
  const ApiClass = options.ChatHttpApi || ChatHttpApi
  const getSettings = typeof options.getSettings === 'function' ? options.getSettings : () => ({})

  async function discoverContext() {
    const conn = await discover.discover({ force: true })
    if (!conn) throw Object.assign(new Error('客户端未连接'), { code: 'NO_CLIENT' })
    const [phase, conversations, me] = await Promise.all([
      request(conn, '/lol-gameflow/v1/gameflow-phase', { timeout: 8000 }),
      request(conn, '/lol-chat/v1/conversations', { timeout: 8000 }),
      request(conn, '/lol-chat/v1/me', { timeout: 8000 }),
    ])
    const bad = [phase, conversations, me].find((r) => !r || r.status !== 200)
    if (bad) throw Object.assign(new Error('读取 LCU 聊天会话失败'), { code: 'LCU_CHAT_UNAVAILABLE' })
    const http = axios.create({
      baseURL: `https://127.0.0.1:${conn.port}`,
      httpsAgent: LCU_AGENT,
      auth: { username: 'riot', password: conn.token },
      timeout: 10000,
      proxy: false,
    })
    return {
      conn,
      api: new ApiClass(http),
      phase: String(phase.json || '').replace(/"/g, ''),
      conversations: conversations.json || [],
      summonerId: (me.json && me.json.summonerId) || (conn.summoner && conn.summoner.summonerId),
    }
  }

  let currentContext = null
  const service = createChatService({
    discoverContext: async () => {
      currentContext = await discoverContext()
      return currentContext
    },
    chatApi: {
      chatSend: (id, text, type, historical, summonerId, sendOptions) => {
        if (!currentContext) throw Object.assign(new Error('LCU 会话尚未发现'), { code: 'NO_CONTEXT' })
        return currentContext.api.chatSend(id, text, type, historical, summonerId, sendOptions)
      },
    },
    getGamePid,
    isGameForeground: options.isGameForeground,
    sendInGame: options.sendInGame || (async (lines, sendOptions = {}) => {
      const release = nativeInputService.acquire()
      try {
        const ops = createNativeSendOps({ nativeInputService })
        const settings = (getSettings() || {}).inGameSend || {}
        const sender = createInGameSender({ ops, settings })
        const result = await sender.sendLines(lines, {
          signal: sendOptions.signal || null,
          channel: sendOptions.channel,
          purpose: sendOptions.purpose,
          isForeground: () => isGameProcessForeground(ops.raw()),
        })
        return { ...result, transport: 'kotone' }
      } finally {
        release()
      }
    }),
    createGate: options.createGate || (async () => {
      const clipboard = options.clipboard || require('electron').clipboard
      return createNativeInputGate({ clipboard, getGamePid, nativeInputService })
    }),
    sleep: options.sleep,
    minInterval: options.minInterval,
  })

  return {
    ...service,
    nativeInputService,
    sendSuggestionLines: (lines) => service.sendLcuMessage(Array.isArray(lines) ? lines.join('\n') : String(lines || '')),
    presets: {
      load: () => presetsStore.loadPresets(presetFile),
      save: (items) => {
        const saved = presetsStore.savePresets(presetFile, items)
        try { options.onPresetsChanged?.(saved) } catch { /* ignore */ }
        return saved
      },
    },
  }
}

function registerChatIpc(handle, { presets, service }) {
  handle('chat:presets:load', () => presets.load())
  handle('chat:presets:save', (items) => presets.save(items))
  handle('chat:send', (lines) => service.sendLines(lines))
  handle('chat:stop', () => service.stop())
}

module.exports = { createElectronChatService, registerChatIpc, parseGamePid, queryGamePid }
