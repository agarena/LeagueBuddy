// 选人阶段的共享数据：十名玩家的名字 / 头像 / 近 N 场概况，以及 OP.GG 韩服英雄数据。
// 队员卡、战绩查询页签、OP.GG 页签与速览都用这一份，避免同一个玩家被重复查询。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadPlayerStats, loadPlayerSummoners } from '../../lib/matchStats.js'
import { normalizeRoleKey } from '../../lib/clientRoom.js'

export function displayNameOf(info) {
  if (!info) return ''
  return info.displayName || (info.gameName ? `${info.gameName}${info.tagLine ? `#${info.tagLine}` : ''}` : '') || info.name || ''
}

export function summaryText(stats) {
  const summary = stats && stats.summary ? stats.summary : null
  if (!summary) return null
  const raw = Number(summary.winRate)
  const winRate = Number.isFinite(raw) ? (raw > 0 && raw <= 1 ? Math.round(raw * 100) : Math.round(raw)) : null
  const games = Number(summary.games) || 0
  const kda = Number(summary.kda)
  const kdaText = Number.isFinite(kda) && kda > 0
    ? kda.toFixed(2)
    : (((Number(summary.kills) || 0) + (Number(summary.assists) || 0)) / Math.max(1, Number(summary.deaths) || 0)).toFixed(2)
  return { winRate, games, kda: games ? kdaText : null }
}

export function useDraftPlayers({ api, visible, champSelect, namesHint = null, count = 50 }) {
  const [names, setNames] = useState({})
  const [summaries, setSummaries] = useState({})
  const myTeam = champSelect ? champSelect.myTeam || [] : []
  const theirTeam = champSelect ? champSelect.theirTeam || [] : []
  const allPuuids = useMemo(() => [...new Set([...myTeam, ...theirTeam].map((m) => m && m.puuid).filter(Boolean))], [champSelect])
  const puuidKey = allPuuids.join(',')

  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerSummoners !== 'function' || !allPuuids.length) return undefined
    let alive = true
    loadPlayerSummoners(api, { puuids: allPuuids })
      .then((data) => { if (alive && data && data.players) setNames((prev) => ({ ...prev, ...data.players })) })
      .catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, puuidKey])

  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerStats !== 'function') return undefined
    let alive = true
    setSummaries({})
    for (const puuid of allPuuids) {
      loadPlayerStats(api, { puuid, mode: 'all', count })
        .then((stats) => { if (alive) setSummaries((prev) => ({ ...prev, [puuid]: { stats } })) })
        .catch(() => { if (alive) setSummaries((prev) => ({ ...prev, [puuid]: { stats: null, error: true } })) })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, puuidKey, count])

  const infoOf = useCallback((member) => {
    const puuid = member && member.puuid
    if (!puuid) return null
    return names[puuid] || (namesHint && namesHint[puuid]) || null
  }, [names, namesHint])

  const nameOf = useCallback((member, index = 0) => {
    const info = infoOf(member)
    return displayNameOf(info) || `玩家 ${index + 1}`
  }, [infoOf])

  const iconOf = useCallback((member) => {
    const info = infoOf(member)
    return info && info.profileIconId ? Number(info.profileIconId) || 0 : 0
  }, [infoOf])

  const summaryOf = useCallback((member) => {
    const entry = member && member.puuid ? summaries[member.puuid] : null
    return entry && entry.stats ? summaryText(entry.stats) : null
  }, [summaries])

  const loading = useCallback((member) => !!member && !!member.puuid && !Object.prototype.hasOwnProperty.call(summaries, member.puuid), [summaries])

  return { names, summaries, nameOf, iconOf, summaryOf, loading, allPuuids }
}

// 局内 / 选人阶段的小队分组：主进程按房间成员与近期同队推断给出 { ally: {puuid:{id,kind,size}}, enemy: ... }
export function useIngameParty({ api, visible }) {
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!visible || !api) return undefined
    let alive = true
    if (typeof api.ingamePartyState === 'function') {
      api.ingamePartyState()
        .then((res) => {
          if (!alive) return
          const payload = res && res.ok === false ? null : (res && res.data !== undefined ? res.data : res)
          if (payload && typeof payload === 'object') setState(payload)
        })
        .catch(() => {})
    }
    const off = typeof api.onIngameParty === 'function'
      ? api.onIngameParty((payload) => { if (alive && payload && typeof payload === 'object') setState(payload) })
      : null
    return () => { alive = false; if (typeof off === 'function') off() }
  }, [api, visible])
  return state
}

export function useOpgg({ api, visible, active, mode }) {
  const [state, setState] = useState({ data: null, status: 'idle', error: '' })
  const cache = useRef({})
  const load = useCallback((force = false) => {
    if (!api || typeof api.clientOpgg !== 'function') {
      setState({ data: null, status: 'error', error: 'OP.GG 接口未接入' })
      return
    }
    if (!force && cache.current[mode]) {
      setState({ data: cache.current[mode], status: 'success', error: '' })
      return
    }
    setState((prev) => ({ data: prev.data, status: 'loading', error: '' }))
    api.clientOpgg({ mode, force })
      .then((res) => {
        if (res && res.ok === false) throw new Error(res.error || 'OP.GG 读取失败')
        const payload = res && res.data ? res.data : res
        if (payload && payload.error && !(Array.isArray(payload.list) && payload.list.length)) throw new Error(payload.error)
        cache.current[mode] = payload
        setState({ data: payload, status: 'success', error: '' })
      })
      .catch((err) => {
        setState((prev) => ({ data: prev.data, status: 'error', error: (err && err.message) || 'OP.GG 读取失败' }))
      })
  }, [api, mode])

  useEffect(() => {
    if (visible && active) load(false)
  }, [visible, active, load])

  return { data: state.data, status: state.status, error: state.error, reload: load }
}

// OP.GG 返回的分路名（TOP / MIDDLE / ADC …）统一成前端用的分路键
const OPGG_ROLE_MAP = { TOP: 'top', JUNGLE: 'jungle', MID: 'mid', MIDDLE: 'mid', ADC: 'bottom', BOTTOM: 'bottom', SUPPORT: 'utility', UTILITY: 'utility' }
export function opggRoleKey(role) {
  const raw = String(role || '').toUpperCase()
  return OPGG_ROLE_MAP[raw] || normalizeRoleKey(role) || ''
}

export function pctTextOf(value) {
  if (value == null || value === '') return '—'
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return `${(num > 0 && num <= 1 ? num * 100 : num).toFixed(1)}%`
}

// 一个英雄在指定分路（不指定则取最常用分路）下的 OP.GG 数据
export function opggPositionOf(data, championId, role = 'all') {
  const list = data && Array.isArray(data.list) ? data.list : []
  const entry = list.find((item) => Number(item && item.championId) === Number(championId))
  const positions = Array.isArray(entry && entry.positions) ? entry.positions : []
  if (!positions.length) return null
  const sorted = positions.slice().sort((a, b) => (Number(b.roleRate) || 0) - (Number(a.roleRate) || 0) || (Number(b.play) || 0) - (Number(a.play) || 0))
  if (role && role !== 'all') {
    const hit = positions.find((p) => opggRoleKey(p && p.role) === role)
    if (hit) return hit
  }
  return sorted[0] || null
}

// 梯队数字（1–5），拿不到时为 0
export function tierNumOf(position) {
  return Number(String((position && position.tier) || '').replace(/[^0-9]/g, '')) || 0
}
