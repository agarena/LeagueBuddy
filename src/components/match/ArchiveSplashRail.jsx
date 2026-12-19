import { useEffect, useState } from 'react'
import { pct } from '../../lib/matchDeck.js'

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

export default function ArchiveSplashRail({ art, side = 'left' }) {
  return (
    <aside className={`rd-archive-art is-${side}`} aria-hidden="true">
      {art ? (
        <div className="rd-archive-art-frame">
          <SplashImage urls={art.urls} />
          <div className="rd-archive-art-fade" />
          <div className="rd-archive-art-cap">
            <span className="rd-archive-art-code">{side === 'left' ? 'SIGNATURE 01' : 'SIGNATURE 02'}</span>
            <b>{art.championName}</b>
            <small>
              {art.skinName}
              {art.skinRarityLabel ? ` · ${art.skinRarityLabel}` : ''}
            </small>
            <em>{art.games} 场 · 胜率 {pct(art.winRate)}</em>
          </div>
        </div>
      ) : null}
    </aside>
  )
}
