// 单局战绩详情浮窗：BP 战绩卡 / 局内历史卡点某一条近期战绩时弹出，不离开当前页面。
// 复用战绩页的 MatchGameDetail；自己的对局走 loadGameDetail，其他人的走 loadPlayerGameDetail。
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import MatchGameDetail from '../components/MatchGameDetail.jsx'
import { loadGameDetail, loadPlayerGameDetail } from '../lib/matchStats.js'

export default function MatchDetailModal({ api, gameId, puuid = '', isSelf = false, selfPuuid = null, assets = null, count = 50, onClose }) {
  const [state, setState] = useState({ loading: true, error: '', detail: null })
  const reqRef = useRef(0)

  const load = useCallback(() => {
    if (!api || !gameId) {
      setState({ loading: false, error: '缺少对局信息', detail: null })
      return
    }
    const token = ++reqRef.current
    setState({ loading: true, error: '', detail: null })
    const task = isSelf || !puuid
      ? loadGameDetail(api, gameId)
      : loadPlayerGameDetail(api, { puuid, gameId, count })
    task
      .then((detail) => { if (token === reqRef.current) setState({ loading: false, error: '', detail }) })
      .catch((err) => { if (token === reqRef.current) setState({ loading: false, error: (err && err.message) || '读取失败', detail: null }) })
  }, [api, gameId, puuid, isSelf, count])

  useEffect(() => {
    load()
    return () => { reqRef.current += 1 }
  }, [load])

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && typeof onClose === 'function') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (typeof document === 'undefined') return null
  return createPortal(
    <div
      className="d-match-modal"
      role="dialog"
      aria-modal="true"
      aria-label="对局详情"
      onMouseDown={(event) => { if (event.target === event.currentTarget && typeof onClose === 'function') onClose() }}
    >
      <div className="d-match-modal-panel">
        <div className="d-match-modal-head">
          <b>对局详情</b>
          <button type="button" className="d-match-modal-close" onClick={onClose} aria-label="关闭对局详情" title="关闭（Esc）">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M18.3 5.7a1 1 0 0 0-1.4 0L12 10.6 7.1 5.7a1 1 0 0 0-1.4 1.4l4.9 4.9-4.9 4.9a1 1 0 1 0 1.4 1.4l4.9-4.9 4.9 4.9a1 1 0 0 0 1.4-1.4L13.4 12l4.9-4.9a1 1 0 0 0 0-1.4z" /></svg>
          </button>
        </div>
        <div className="d-match-modal-body rd-page">
          <MatchGameDetail
            detail={state.detail}
            assets={assets}
            selfPuuid={selfPuuid}
            subjectPuuid={puuid || null}
            loading={state.loading}
            error={state.error}
            onRetry={load}
          />
        </div>
      </div>
    </div>,
    document.body
  )
}
