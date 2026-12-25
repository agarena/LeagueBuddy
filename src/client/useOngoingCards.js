import { useCallback, useEffect, useMemo, useState } from 'react'
import { AKARI_LOAD_COUNT, kdaOutliersOf } from '../lib/akariPlayerCard.js'

// 批量拉取「当前模式」战绩卡数据（主进程带缓存与限流；队列或玩家集合变化时重新拉取）。
export function useOngoingCards({ api, puuids = [], queueId = 0, enabled = true, count = AKARI_LOAD_COUNT, intervalMs = 30000 } = {}) {
  const [state, setState] = useState({ loading: false, error: '', players: {}, queueInfo: {} })
  const supported = !!(api && typeof api.matchOngoingCards === 'function')
  const puuidsKey = useMemo(() => [...new Set((Array.isArray(puuids) ? puuids : []).filter(Boolean))].sort().join(','), [Array.isArray(puuids) ? puuids.join(',') : '']) // eslint-disable-line react-hooks/exhaustive-deps
  const qid = Number(queueId) || 0

  const refresh = useCallback(async () => {
    if (!supported || !enabled || !puuidsKey) return
    const list = puuidsKey.split(',').filter(Boolean)
    setState((prev) => ({ ...prev, loading: Object.keys(prev.players).length === 0 }))
    try {
      const res = await api.matchOngoingCards({ puuids: list, queueId: qid, count })
      if (res && res.ok && res.data) {
        setState({
          loading: false,
          error: '',
          players: res.data.players || {},
          queueInfo: res.data.queueInfo || {},
        })
      } else {
        const msg = (res && res.error) || '战绩读取失败'
        setState((prev) => ({ ...prev, loading: false, error: msg }))
      }
    } catch (err) {
      setState((prev) => ({ ...prev, loading: false, error: (err && err.message) || '战绩读取失败' }))
    }
  }, [api, supported, enabled, puuidsKey, qid, count])

  useEffect(() => {
    if (!enabled || !supported || !puuidsKey) {
      setState({ loading: false, error: '', players: {}, queueInfo: {} })
      return undefined
    }
    refresh()
    const timer = intervalMs > 0 ? setInterval(refresh, intervalMs) : null
    return () => { if (timer) clearInterval(timer) }
  }, [enabled, supported, puuidsKey, intervalMs, refresh])

  const kdaOutliers = useMemo(() => kdaOutliersOf(state.players), [state.players])

  return {
    supported,
    loading: state.loading,
    error: state.error,
    players: state.players,
    queueInfo: state.queueInfo,
    kdaOutliers,
    refresh,
  }
}
