import { useEffect, useMemo, useState } from 'react'
import { profileIconUrls } from '../../lib/matchStats.js'

function Silhouette({ size }) {
  return (
    <svg className="rd-avatar-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8.4" r="3.6" fill="currentColor" opacity="0.55" />
      <path d="M4.6 20.2c.9-3.6 3.8-5.5 7.4-5.5s6.5 1.9 7.4 5.5" fill="currentColor" opacity="0.42" />
    </svg>
  )
}

export default function ProfileAvatar({ profileIconId = 0, assets = null, size = 32, className = '', title = '', rounded = 6 }) {
  const candidates = useMemo(() => profileIconUrls(profileIconId, assets), [profileIconId, assets])
  const [index, setIndex] = useState(0)
  useEffect(() => { setIndex(0) }, [profileIconId, assets])

  const style = { width: size, height: size, borderRadius: rounded }
  if (!candidates.length || index >= candidates.length) {
    return (
      <span className={`rd-avatar is-fallback ${className}`.trim()} style={style} title={title || undefined} aria-hidden="true">
        <Silhouette size={Math.max(14, Math.round(size * 0.72))} />
      </span>
    )
  }
  return (
    <img
      className={`rd-avatar ${className}`.trim()}
      style={style}
      src={candidates[index]}
      alt=""
      title={title || undefined}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((value) => value + 1)}
    />
  )
}
