import { useEffect, useState } from 'react'
import { AVATAR_FALLBACK, avatarCandidates } from '../../lib/loot/avatar.js'

export default function LootPortrait({ item, size = 'md' }) {
  const candidates = avatarCandidates(item)
  const signature = candidates.join('|')
  const [index, setIndex] = useState(0)

  useEffect(() => {
    setIndex(0)
  }, [signature])

  const exhausted = index >= candidates.length
  const src = exhausted ? AVATAR_FALLBACK : candidates[index]

  return (
    <img
      className={`loot-portrait is-${size}`}
      src={src}
      alt=""
      draggable={false}
      data-fallback={exhausted ? 'true' : undefined}
      onError={exhausted ? undefined : () => setIndex((current) => current + 1)}
    />
  )
}
