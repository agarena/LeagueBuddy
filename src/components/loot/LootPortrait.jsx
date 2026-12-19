import { useEffect, useState } from 'react'
import { tileUrl } from '../../lib.js'
import { championShortName } from '../../lib/loot/selection.js'

export default function LootPortrait({ item, tone = 'muted', size = 'md' }) {
  const path = (item && item.iconPath) || ''
  const [failed, setFailed] = useState(!path)

  useEffect(() => {
    setFailed(!path)
  }, [path])

  if (path && !failed) {
    return (
      <img
        className={`loot-portrait is-${size}`}
        src={tileUrl(path)}
        alt=""
        draggable={false}
        onError={() => setFailed(true)}
      />
    )
  }

  return (
    <span className={`loot-portrait loot-portrait-art is-${size}`} data-tone={tone} aria-hidden="true">
      <span>{championShortName(item && item.name)}</span>
    </span>
  )
}
