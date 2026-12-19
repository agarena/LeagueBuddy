import { useEffect, useState } from 'react'

function SplashImage({ urls }) {
  const [index, setIndex] = useState(0)
  const key = (urls || []).join('|')
  useEffect(() => {
    setIndex(0)
  }, [key])
  const candidates = urls || []
  if (index >= candidates.length) return null
  return (
    <img
      className="rd-archive-art-img"
      src={candidates[index]}
      alt=""
      draggable={false}
      onError={() => setIndex((value) => value + 1)}
    />
  )
}

export default function ArchiveSplashRail({ art = null, side = 'left' }) {
  return (
    <aside className={`rd-archive-art is-${side}`} aria-hidden="true">
      {art ? <SplashImage urls={art.urls} /> : null}
    </aside>
  )
}
