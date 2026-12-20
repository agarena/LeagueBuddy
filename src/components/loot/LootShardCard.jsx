import LootPortrait from './LootPortrait.jsx'
import { IconCheck } from '../Icon.jsx'
import { canSelectItem, formatEssence, itemOwnedLabel, ownedTone } from '../../lib/loot/selection.js'

export default function LootShardCard({ item, selected, tone = 'muted', index = 0, onToggle }) {
  const owned = ownedTone(item.owned)
  const selectable = canSelectItem(item)
  const canDisenchant = item.canDisenchant === true || (item.canDisenchant !== false && item.disenchantValue != null)
  const isOrange = item.disenchantCurrency === 'orange'
  const actions = []
  if (item.canReroll) actions.push('可三合一')
  if (canDisenchant) actions.push(isOrange ? '可分解（橙色精萃）' : '可分解')
  if (item.canUpgrade) actions.push('可升级')
  if (!actions.length) actions.push('仅展示')
  const label = `${item.name}，${item.categoryLabel || '战利品'}，${item.count} 个，${actions.join('、')}，${itemOwnedLabel(item)}`
  return (
    <button
      type="button"
      className={`loot-card${selected ? ' is-selected' : ''}${selectable ? '' : ' is-locked'}`}
      data-tone={tone}
      aria-pressed={selectable ? selected : false}
      aria-disabled={selectable ? undefined : true}
      aria-label={label}
      onClick={() => { if (selectable && onToggle) onToggle(item.lootId) }}
      style={{ '--loot-delay': `${Math.min(index, 11) * 18}ms` }}
    >
      <span className="loot-card-stripe" aria-hidden="true" />
      <span className="loot-card-head">
        <LootPortrait item={item} tone={tone} size="md" />
        <span className="loot-card-id">
          <span className="loot-card-name" title={item.name}>{item.name}</span>
          <span className="loot-card-sub">
            <span className="loot-card-kind">{item.categoryLabel || '战利品'}</span>
            <span className={`loot-owned is-${owned}`}>{itemOwnedLabel(item)}</span>
            <span className="loot-card-count">×{item.count}</span>
          </span>
        </span>
        {selectable ? (
          <span className="loot-card-check" aria-hidden="true">
            {selected ? <IconCheck size={13} /> : null}
          </span>
        ) : null}
      </span>
      <span className="loot-card-metrics">
        <span className="loot-metric">
          <small>{isOrange ? '分解得橙色精萃' : '分解可得'}</small>
          <b className={canDisenchant ? (isOrange ? 'is-orange' : 'is-blue') : ''}>
            {canDisenchant ? `+${formatEssence(item.disenchantValue)}` : '不可分解'}
          </b>
        </span>
        <span className="loot-metric is-right">
          <small>{isOrange ? '升级需' : '升级需'}</small>
          <b>{item.upgradeEssenceValue != null ? formatEssence(item.upgradeEssenceValue) : item.canUpgrade ? '可升级' : '—'}</b>
        </span>
      </span>
      <span className="loot-card-actions">
        {actions.map((action) => (
          <span key={action} className={`loot-action-chip${action === '仅展示' ? ' is-static' : ''}`}>{action}</span>
        ))}
      </span>
    </button>
  )
}
