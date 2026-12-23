'use strict'

// 紧急录制触发器：从局内快照里识别「自己拿到五杀」与「自己阵亡」，首帧只做基准不误报。
const { extractSnapshot } = require('./event-rules')

const CLIP_REASON_LABELS = { pentakill: '五杀', death: '阵亡', emergency: '紧急' }

function normText(value) {
  return String(value == null ? '' : value).normalize('NFKC').trim().toLowerCase()
}

function createClipTriggerDetector() {
  function fresh() {
    return { initialized: false, mapName: '', gameTime: -1, processed: new Set(), selfAlive: null }
  }
  let state = fresh()

  function reset() {
    state = fresh()
  }

  function update(input, context = {}) {
    const snapshot = input && Array.isArray(input.players) && Array.isArray(input.events)
      ? input
      : extractSnapshot(input)
    if (!snapshot) return []

    if (state.initialized && (snapshot.time + 5 < state.gameTime || (snapshot.mapName && state.mapName && snapshot.mapName !== state.mapName))) {
      state = fresh()
    }
    if (!state.initialized) state.mapName = snapshot.mapName
    state.gameTime = snapshot.time

    const selfPuuid = context.selfPuuid ? String(context.selfPuuid) : ''
    const rawActive = input && !Array.isArray(input.players) && input.activePlayer ? input.activePlayer : null
    const nameSource = [
      ...(Array.isArray(context.selfNames) ? context.selfNames : []),
      ...(rawActive ? [rawActive.summonerName, rawActive.riotId, rawActive.riotIdGameName] : []),
    ]
    const extraNames = nameSource.map(normText).filter(Boolean)
    const selfPlayer = snapshot.players.find((player) => (
      (selfPuuid && player.puuid && player.puuid === selfPuuid) ||
      (player.names && player.names.some((name) => extraNames.includes(name)))
    )) || null
    const selfNameKeys = new Set([...(selfPlayer && selfPlayer.names ? selfPlayer.names : []), ...extraNames])
    const isSelfName = (value) => {
      const key = normText(value)
      if (!key) return false
      if (selfNameKeys.has(key)) return true
      if (key.includes('#')) return selfNameKeys.has(key.slice(0, key.lastIndexOf('#')))
      return false
    }

    const isFirst = !state.initialized
    const triggers = []
    for (const ev of snapshot.events) {
      if (state.processed.has(ev.id)) continue
      state.processed.add(ev.id)
      if (isFirst) continue
      const isPenta = (ev.name === 'Multikill' && ev.killStreak >= 5) || ev.name === 'PentaKill'
      if (isPenta && isSelfName(ev.killerName)) {
        triggers.push({ reason: 'pentakill', key: `pentakill:${ev.id}`, gameTime: ev.time })
      }
    }

    const alive = selfPlayer ? selfPlayer.alive : null
    if (!isFirst && alive != null && state.selfAlive === true && alive === false) {
      triggers.push({ reason: 'death', key: `death:${Math.round(snapshot.time)}`, gameTime: snapshot.time })
    }
    if (alive != null) state.selfAlive = alive
    state.initialized = true
    return triggers
  }

  function getState() {
    return { gameTime: state.gameTime, initialized: state.initialized, selfAlive: state.selfAlive }
  }

  return { update, reset, getState }
}

module.exports = { CLIP_REASON_LABELS, createClipTriggerDetector }
