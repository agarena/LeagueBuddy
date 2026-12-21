'use strict'

const fs = require('node:fs')
const path = require('node:path')

const PROBE_SUBSCRIPTIONS = Object.freeze([
  'OnJsonApiEvent_lol-game-client-chat_v1_party-messages',
  'OnJsonApiEvent_lol-game-client-chat_v1_instant-messages',
  'OnJsonApiEvent_lol-game-client-chat_v2_in-session-notifications',
  'OnJsonApiEvent_chat_v5_messages',
  'OnJsonApiEvent_chat_v6_conversations',
  'OnJsonApiEvent_lol-chat_v1_conversations',
])

const MAX_EVENT_CHARS = 6000
const MAX_MESSAGE_CHARS = 800
const MAX_MESSAGES_PER_POLL = 30
const MAX_CONVERSATIONS = 12
const DEFAULT_INTERVAL_MS = 4000

function compact(value, limit) {
  try {
    const json = JSON.stringify(value)
    if (json == null) return String(value)
    if (json.length <= limit) return value
    return json.slice(0, limit) + '…(truncated)'
  } catch {
    return String(value).slice(0, limit)
  }
}

function summarizeConversation(conversation) {
  if (!conversation || typeof conversation !== 'object') return conversation
  const fields = [
    'id',
    'type',
    'gameName',
    'gameTag',
    'isGameChat',
    'gameMode',
    'gameType',
    'gameQueueType',
    'isMuted',
    'participants',
    'lastMessage',
  ]
  const summary = {}
  for (const field of fields) {
    if (conversation[field] !== undefined) summary[field] = conversation[field]
  }
  return summary
}

function messageKey(message) {
  if (!message || typeof message !== 'object') return ''
  return [message.id, message.timestamp, message.fromSummonerId || message.fromPid, message.body].join('|')
}

function createSurrenderProbe(options = {}) {
  const enabled = options.enabled === true
  const file = options.file || ''
  const request = options.request
  const now = typeof options.now === 'function' ? options.now : Date.now
  const intervalMs = Number(options.intervalMs) || DEFAULT_INTERVAL_MS
  const seenMessages = new Set()
  let lastPollAt = 0
  let polling = false

  function write(entry) {
    if (!enabled || !file) return
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.appendFileSync(file, JSON.stringify({ t: new Date(now()).toISOString(), ...entry }) + '\n')
    } catch {
      /* 探测日志写入失败不应影响主流程 */
    }
  }

  function mark(text, extra) {
    write({ kind: 'mark', text: String(text || ''), ...(extra || {}) })
  }

  function onEvent(uri, data) {
    if (!enabled) return
    write({ kind: 'event', uri: String(uri || ''), data: compact(data, MAX_EVENT_CHARS) })
  }

  async function poll(conn) {
    if (!enabled || !conn || typeof request !== 'function') return
    const current = now()
    if (polling || current - lastPollAt < intervalMs) return
    polling = true
    lastPollAt = current
    try {
      const res = await request(conn, '/lol-chat/v1/conversations', { timeout: 4000 })
      const list = Array.isArray(res && res.json) ? res.json : []
      write({
        kind: 'conversations',
        status: res && res.status,
        count: list.length,
        conversations: list.slice(0, MAX_CONVERSATIONS).map(summarizeConversation),
      })
      for (const conversation of list.slice(0, MAX_CONVERSATIONS)) {
        const id = conversation && conversation.id
        if (!id) continue
        const messagesRes = await request(conn, `/lol-chat/v1/conversations/${encodeURIComponent(id)}/messages`, { timeout: 4000 })
        const messages = Array.isArray(messagesRes && messagesRes.json) ? messagesRes.json : []
        const fresh = []
        for (const message of messages) {
          const key = messageKey(message)
          if (!key || seenMessages.has(key)) continue
          seenMessages.add(key)
          fresh.push(compact(message, MAX_MESSAGE_CHARS))
        }
        if (fresh.length) {
          write({
            kind: 'messages',
            conversationId: id,
            type: conversation.type,
            count: fresh.length,
            messages: fresh.slice(-MAX_MESSAGES_PER_POLL),
          })
        }
      }
    } catch (error) {
      write({ kind: 'poll-error', message: (error && error.message) || String(error) })
    } finally {
      polling = false
    }
  }

  return { enabled, file, mark, onEvent, poll }
}

module.exports = {
  createSurrenderProbe,
  PROBE_SUBSCRIPTIONS,
  compact,
  messageKey,
  summarizeConversation,
}
