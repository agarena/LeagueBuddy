import { MODE_KEYS, MODE_META, modeTabSummary } from '../../lib/matchDeck.js'

export function buildModeTabs(modeOrder = []) {
  const ordered = [...MODE_KEYS].sort((a, b) => {
    const rank = new Map(modeOrder.map((key, index) => [key, index]))
    return (rank.get(a) ?? 99) - (rank.get(b) ?? 99)
  })
  return ['all', ...ordered]
}

export default function MatchModeSwitch({ mode, modeOrder = [], overview = {}, onSelect, busy = false }) {
  const tabs = buildModeTabs(modeOrder)
  return (
    <div className="rd-modes" role="tablist" aria-label="模式">
      {tabs.map((key) => {
        const meta = MODE_META[key] || { label: key }
        const { games } = modeTabSummary(overview, key)
        const active = key === mode
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            className={'rd-mode' + (active ? ' is-active' : '')}
            disabled={busy}
            onClick={() => {
              if (!active && onSelect) onSelect(key)
            }}
          >
            <span>{meta.label}</span>
            <b>{games}</b>
          </button>
        )
      })}
    </div>
  )
}
