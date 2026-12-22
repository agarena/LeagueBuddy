// 房间成员的战绩：每人一份，按「玩家 + 当前模式」缓存；每局结束后由 refreshNonce 触发增量刷新。
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadOtherRoomStats, loadSelfRoomStats, roomCardCache } from './roomStats.js'

export function useRoomStats({ api, visible, lobbyExists, members, activeMode, refreshNonce = 0, summoner }) {
  const [memberStats, setMemberStats] = useState({})
  const lastRefreshRef = useRef(refreshNonce)
  const puuidKey = useMemo(() => (members || []).map((m) => m.puuid || '').join('|'), [members])

  useEffect(() => {
    if (!visible || !api || !lobbyExists) return undefined
    let alive = true
    const needsRefresh = refreshNonce !== lastRefreshRef.current
    lastRefreshRef.current = refreshNonce
    const viewerPuuid = (summoner && summoner.puuid) || null
    for (const member of members || []) {
      const puuid = member.puuid
      if (!puuid) continue
      const isSelf = !!member.isSelf || (!!viewerPuuid && puuid === viewerPuuid)
      const cacheKey = `${puuid}|${activeMode}`
      const cached = roomCardCache.get(cacheKey)
      if (cached) setMemberStats((prev) => (prev[puuid] === cached ? prev : { ...prev, [puuid]: cached }))
      if (cached && !needsRefresh) continue
      const canLocal = isSelf && typeof api.matchLocal === 'function'
      const canRemote = !isSelf && typeof api.matchPlayerStats === 'function'
      if (!canLocal && !canRemote) continue
      const task = canLocal
        ? loadSelfRoomStats(api, activeMode)
        : loadOtherRoomStats(api, puuid, activeMode, needsRefresh, viewerPuuid)
      Promise.resolve(task)
        .then((stats) => {
          if (!alive || !stats) return
          roomCardCache.set(cacheKey, stats)
          setMemberStats((prev) => ({ ...prev, [puuid]: stats }))
        })
        .catch(() => {
          if (!alive) return
          if (!roomCardCache.has(cacheKey)) {
            setMemberStats((prev) => (prev[puuid] ? prev : { ...prev, [puuid]: { __failed: true } }))
          }
        })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, lobbyExists, puuidKey, activeMode, refreshNonce])

  return memberStats
}
