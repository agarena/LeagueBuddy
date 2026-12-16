import { useState } from 'react'

export function SkinArt({ src, alt, fallbackIcon, tone = 'normal', className = '' }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <span className={`cd-art-fallback tone-${tone} ${className}`}>
        {fallbackIcon ? <img src={fallbackIcon} alt="" draggable={false} onError={(event) => { event.currentTarget.style.display = 'none' }} /> : null}
      </span>
    )
  }
  return (
    <img
      className={className}
      src={src}
      alt={alt || ''}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
}

export function ChampAvatar({ id, name, icon, size = 32, className = '' }) {
  const [failed, setFailed] = useState(false)
  const src = icon || (id != null ? `/game-assets/v1/champion-icons/${id}.png` : '')
  const style = { width: size, height: size }
  if (!src || failed) {
    return (
      <span className={`cd-avatar-fallback ${className}`} style={style} aria-hidden="true">
        {String(name || '?').slice(0, 1)}
      </span>
    )
  }
  return (
    <img
      className={`cd-avatar ${className}`}
      style={style}
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
}
