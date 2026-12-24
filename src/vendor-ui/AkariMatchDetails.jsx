import { useEffect, useRef } from 'react'

// React 侧宿主：懒加载 Vue chunk，在展开位置挂载阿卡丽的 MatchCardDetails。
export default function AkariMatchDetails({ summary, details, puuid = '', loadingDetails = false, assets = null, onPlayerClick, onLoadDetails }) {
  const hostRef = useRef(null)
  const instanceRef = useRef(null)
  const handlersRef = useRef({ assets, onPlayerClick, onLoadDetails })
  handlersRef.current = { assets, onPlayerClick, onLoadDetails }

  useEffect(() => {
    let alive = true
    const container = hostRef.current
    if (!container) return undefined
    import('./akari/mount-match-details.js')
      .then((mod) => {
        if (!alive || !hostRef.current) return
        if (instanceRef.current) instanceRef.current.unmount()
        instanceRef.current = mod.mountAkariMatchDetails(hostRef.current, {
          summary,
          details,
          puuid,
          loadingDetails
        }, {
          assets: handlersRef.current.assets,
          onPlayerClick: (p, setCurrent) => handlersRef.current.onPlayerClick && handlersRef.current.onPlayerClick(p, setCurrent),
          onLoadDetails: (gameId) => handlersRef.current.onLoadDetails && handlersRef.current.onLoadDetails(gameId)
        })
      })
      .catch((err) => {
        console.error('[akari] 加载战绩详情组件失败', err)
      })
    return () => {
      alive = false
      if (instanceRef.current) {
        instanceRef.current.unmount()
        instanceRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (instanceRef.current) {
      instanceRef.current.update({ summary, details, puuid, loadingDetails }, {
        assets,
        onPlayerClick: (p, setCurrent) => handlersRef.current.onPlayerClick && handlersRef.current.onPlayerClick(p, setCurrent),
        onLoadDetails: (gameId) => handlersRef.current.onLoadDetails && handlersRef.current.onLoadDetails(gameId)
      })
    }
  }, [summary, details, puuid, loadingDetails, assets])

  return <div className="akari-match-details-host" ref={hostRef} />
}
