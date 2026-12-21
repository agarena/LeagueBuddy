'use strict'

const https = require('node:https')
const { parseChampSelectState } = require('../core/in-game/champ-select')
const { buildTemplateVars } = require('../core/chat/template')
const { loadTauntData } = require('../core/in-game/taunt')

function fetchLiveClientData({ host = '127.0.0.1', port = 2999, timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    let finished = false
    const done = (value) => {
      if (finished) return
      finished = true
      resolve(value)
    }
    let req
    try {
      req = https.get({
        host,
        port,
        path: '/liveclientdata/allgamedata',
        rejectUnauthorized: false,
        timeout: timeoutMs,
        headers: { accept: 'application/json' },
      }, (res) => {
        if (!res || res.statusCode !== 200) {
          res?.resume?.()
          done(null)
          return
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
          if (body.length > 8 * 1024 * 1024) {
            req?.destroy?.()
            done(null)
          }
        })
        res.on('end', () => {
          try { done(JSON.parse(body)) } catch { done(null) }
        })
        res.on('error', () => done(null))
      })
      req.on('timeout', () => { req.destroy(); done(null) })
      req.on('error', () => done(null))
    } catch {
      done(null)
    }
  })
}

function createChatContext(options = {}) {
  const discover = options.discover || require('../core/lcu/connection').discover
  const request = options.request || require('../core/lcu/api').lcuRequest
  const fetchLive = typeof options.fetchLive === 'function' ? options.fetchLive : fetchLiveClientData
  const now = typeof options.now === 'function' ? options.now : () => new Date()
  let names = options.names || null
  let taunts = options.taunts || null
  if (!taunts) {
    try { taunts = loadTauntData() } catch { taunts = {} }
  }
  if (!names) {
    try { names = require('../data/champion-names.json') } catch { names = { names: {} } }
  }

  async function collect(connMaybe = null) {
    const date = now()
    const current = () => (date instanceof Date ? date : new Date(date))
    let conn = connMaybe
    if (!conn) {
      try { conn = await discover({ force: false }) } catch { conn = null }
    }
    if (!conn) return buildTemplateVars({ now: current(), names, taunts })

    const get = async (apiPath) => {
      try {
        const res = await request(conn, apiPath, { timeout: 2500 })
        return res && res.status >= 200 && res.status < 300 ? res.json : null
      } catch {
        return null
      }
    }

    let summoner = conn.summoner && (conn.summoner.gameName || conn.summoner.displayName) ? { ...conn.summoner } : null
    const phaseRaw = await get('/lol-gameflow/v1/gameflow-phase')
    const phase = typeof phaseRaw === 'string'
      ? phaseRaw.replace(/"/g, '')
      : String((phaseRaw && phaseRaw.phase) || '').replace(/"/g, '')
    let gameflow = null
    let session = null
    let live = null
    const work = [
      get('/lol-gameflow/v1/session').then((value) => { gameflow = value }),
      get('/lol-summoner/v1/current-summoner').then((value) => {
        if (value && (value.gameName || value.displayName)) summoner = { ...(summoner || {}), ...value }
      }),
    ]
    if (phase === 'ChampSelect') {
      work.push(get('/lol-champ-select/v1/session').then((value) => { session = value }))
    }
    if (phase === 'InProgress' || phase === 'Reconnect') {
      work.push(Promise.resolve().then(() => fetchLive()).then((value) => { live = value }).catch(() => {}))
    }
    await Promise.all(work)

    let champSelect = null
    if (session && Array.isArray(session.myTeam)) {
      const selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || (summoner && summoner.puuid) || ''
      champSelect = parseChampSelectState({ session, gameflow, phase, selfPuuid })
    }
    return buildTemplateVars({ now: current(), summoner, phase, champSelect, gameflow, live, names, taunts })
  }

  return { collect, names, taunts }
}

module.exports = { createChatContext, fetchLiveClientData }
