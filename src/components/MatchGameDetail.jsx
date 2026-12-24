import { useState } from 'react'
import AkariMatchDetails from '../vendor-ui/AkariMatchDetails.jsx'

// 中性图标占位：几何纹样，不使用文字（避免"汉字头像"式占位）
export function IconTile({ size = 24, radius = 4 }) {
  return <span className="mg-icon-tile" style={{ width: size, height: size, borderRadius: radius }} aria-hidden="true" />
}

// 图标加载链：主地址失败自动切换备用地址，全部失败落到中性占位
export function MatchIcon({ srcs = [], size = 24, radius = 4, title = '', className = '' }) {
  const candidates = srcs.filter(Boolean)
  return (
    <FallbackImg candidates={candidates} size={size} radius={radius} title={title} className={className} />
  )
}

function FallbackImg({ candidates, size, radius, title, className }) {
  const [index, setIndex] = useState(0)
  const style = { width: size, height: size, borderRadius: radius }
  if (index >= candidates.length) {
    return <IconTile size={size} radius={radius} />
  }
  return (
    <img
      className={className}
      src={candidates[index]}
      alt=""
      title={title || undefined}
      style={style}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((v) => v + 1)}
    />
  )
}

// 展开后的对局详情：整块使用阿卡丽的 MatchCardDetails（原样复制），数据来自主进程的 SGP SUMMARY / DETAILS。
export default function MatchGameDetail({ detail, assets, selfPuuid, subjectPuuid = null, loading, error, onRetry, onPlayerClick, onLoadDetails }) {
  if (loading) {
    return <div className="mg-detail loading"><span className="spin" aria-label="加载中" /> 正在读取对局详情…</div>
  }
  if (error) {
    return (
      <div className="mg-detail error" role="alert">
        <span>对局详情读取失败：{error}</span>
        {onRetry ? <button className="btn" onClick={onRetry}>重试</button> : null}
      </div>
    )
  }
  if (!detail?.game) return null
  const akari = detail.akari
  if (!akari || !akari.summary || !akari.details) {
    return (
      <div className="mg-detail error" role="alert">
        <span>对局详情读取失败：{detail.akariError || '缺少 SGP 对局详情（请连接客户端后重试）'}</span>
        {onRetry ? <button className="btn" onClick={onRetry}>重试</button> : null}
      </div>
    )
  }
  const puuid = detail.puuid || subjectPuuid || selfPuuid || ''
  const handlePlayerClick = (targetPuuid) => {
    if (typeof onPlayerClick !== 'function') return
    const participant = (detail.participants || []).find((p) => p && p.puuid === targetPuuid)
    onPlayerClick(participant || { puuid: targetPuuid })
  }
  return (
    <div className="mg-detail akari-detail">
      <AkariMatchDetails
        summary={akari.summary}
        details={akari.details}
        puuid={puuid}
        assets={assets}
        onPlayerClick={handlePlayerClick}
        onLoadDetails={onLoadDetails}
      />
    </div>
  )
}
