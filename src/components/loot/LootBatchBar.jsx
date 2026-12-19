import { formatEssence } from '../../lib/loot/selection.js'

export default function LootBatchBar({
  selectedCount,
  disenchantTotal,
  rerollUseCount,
  rerollLeftoverCount,
  rerollSize = 3,
  onClear,
  onDisenchant,
  onReroll,
}) {
  if (!selectedCount) return null
  const canReroll = selectedCount >= rerollSize
  const missing = Math.max(0, rerollSize - selectedCount)
  return (
    <div className="loot-batch" role="region" aria-label="批量操作">
      <div className="loot-batch-info">
        <span className="loot-batch-pulse" aria-hidden="true" />
        <span className="loot-batch-count" aria-live="polite">
          已选 <b>{selectedCount}</b> 个
        </span>
        <span className="loot-batch-sep" aria-hidden="true" />
        <span className="loot-batch-essence">
          分解可得 <b>+{formatEssence(disenchantTotal)}</b> 蓝色精粹
        </span>
        {canReroll && rerollLeftoverCount > 0 ? (
          <span className="loot-batch-leftover">三合后余 {rerollLeftoverCount} 个</span>
        ) : null}
      </div>
      <div className="loot-batch-actions">
        <button type="button" className="loot-text-btn" onClick={onClear}>清空</button>
        <button type="button" className="loot-action is-disenchant" onClick={onDisenchant}>
          <span>分解</span>
          <b>+{formatEssence(disenchantTotal)}</b>
        </button>
        <button
          type="button"
          className="loot-action is-reroll"
          onClick={onReroll}
          disabled={!canReroll}
          title={canReroll ? '按分解价值从低到高，每 3 个合成 1 个永久英雄' : `至少选 ${rerollSize} 个才能三合一`}
        >
          <span>三合一</span>
          {canReroll ? (
            <>
              <b>{rerollUseCount} 个</b>
              {rerollLeftoverCount > 0 ? <small>余 {rerollLeftoverCount} 个</small> : null}
            </>
          ) : (
            <small>还差 {missing} 个</small>
          )}
        </button>
      </div>
    </div>
  )
}
