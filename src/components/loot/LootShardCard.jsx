import LootPortrait from './LootPortrait.jsx'
import { IconCheck } from '../Icon.jsx'
import { formatEssence, ownedLabel, ownedTone } from '../../lib/loot/selection.js'

export default function LootShardCard({ item, selected, tone = 'muted', index = 0, onToggle }) {
  const owned = ownedTone(item.owned)
  const canDisenchant = item.canDisenchant !== false
  const label = `${item.name}，${item.count} 个，分解可得 ${formatEssence(item.disenchantValue)} 蓝色精粹，${ownedLabel(item.owned)}`
  return (
    <button
      type="button"
      className={`loot-card${selected ? ' is-selected' : ''}${canDisenchant ? '' : ' is-locked'}`}
      data-tone={tone}
      aria-pressed={selected}
      aria-label={label}
      onClick={() => onToggle && onToggle(item.lootId)}
      style={{ '--loot-delay': `${Math.min(index, 11) * 18}ms` }}
    >
      <span className="loot-card-stripe" aria-hidden="true" />
      <span className="loot-card-head">
        <LootPortrait item={item} tone={tone} size="md" />
        <span className="loot-card-id">
          <span className="loot-card-name" title={item.name}>{item.name}</span>
          <span className="loot-card-sub">
            <span className={`loot-owned is-${owned}`}>{ownedLabel(item.owned)}</span>
            <span className="loot-card-count">×{item.count}</span>
          </span>
        </span>
        <span className="loot-card-check" aria-hidden="true">
          {selected ? <IconCheck size={13} /> : null}
        </span>
      </span>
      <span className="loot-card-metrics">
        <span className="loot-metric">
          <small>分解可得</small>
          <b className="is-blue">{canDisenchant ? `+${formatEssence(item.disenchantValue)}` : '不可分解'}</b>
        </span>
        <span className="loot-metric is-right">
          <small>升级需</small>
          <b>{item.upgradeEssenceValue != null ? formatEssence(item.upgradeEssenceValue) : '—'}</b>
        </span>
      </span>
    </button>
  )
}
