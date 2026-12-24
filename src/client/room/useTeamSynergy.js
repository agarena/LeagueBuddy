// 队伍合体战绩：按「房间成员名单 + 模式」读取一次，每局结束后由 refreshNonce 触发重读。
import { useEffect, useRef, useState } from 'react'
import { loadTeamSynergy } from '../../lib/matchStats.js'

export const TEAM_SYNERGY_COUNT = 1000

export function useTeamSynergy({ api, visible, puuids, mode, refreshNonce = 0 }) {
  const [state, setState] = useState({ data: null, loading: false, error: '' })
  const key = (Array.isArray(puuids) ? puuids : []).join('|')
  const lastRefreshRef = useRef(refreshNonce)

  useEffect(() => {
    if (!visible || !api || !key) { setState({ data: null, loading: false, error: '' }); return undefined }
    let alive = true
    lastRefreshRef.current = refreshNonce
    setState((prev) => ({ data: prev.key === key + mode ? prev.data : null, loading: true, error: '' }))
    loadTeamSynergy(api, { puuids: key.split('|'), mode, count: TEAM_SYNERGY_COUNT })
      .then((data) => { if (alive) setState({ data: data || null, loading: false, error: data ? '' : '当前版本不支持队伍合体战绩', key: key + mode }) })
      .catch((err) => { if (alive) setState({ data: null, loading: false, error: (err && err.message) || '队伍合体战绩读取失败', key: key + mode }) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, key, mode, refreshNonce])

  return state
}
