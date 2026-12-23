import { formatEssence } from '../../lib/loot/selection.js'

export default function LootBatchBar({
  selectedCount,
  disenchantTotal,
  disenchantOrangeTotal = 0,
  rerollUseCount,
  rerollLeftoverCount,
  rerollKinds = [],
  rerollSize = 3,
  onClear,
  onDisenchant,
  onReroll,
}) {
  if (!selectedCount) return null
  const canReroll = rerollUseCount >= rerollSize
  const missing = Math.max(0, rerollSize - rerollUseCount)
  const hasBlue = disenchantTotal > 0
  const hasOrange = disenchantOrangeTotal > 0
  return (
    <div className="loot-batch" role="region" aria-label="批量操作">
      <div className="loot-batch-info">
        <span className="loot-batch-pulse" aria-hidden="true" />
        <span className="loot-batch-count" aria-live="polite">
          已选 <b>{selectedCount}</b> 个
        </span>
        <span className="loot-batch-sep" aria-hidden="true" />
        {hasBlue || !hasOrange ? (
          <span className="loot-batch-essence">
            分解可得 <b>+{formatEssence(disenchantTotal)}</b> 蓝色精粹
          </span>
        ) : null}
        {hasOrange ? (
          <span className="loot-batch-essence is-orange">
            分解可得 <b>+{formatEssence(disenchantOrangeTotal)}</b> 橙色精萃
          </span>
        ) : null}
        {canReroll && rerollLeftoverCount > 0 ? (
          <span className="loot-batch-leftover">三合后余 {rerollLeftoverCount} 个</span>
        ) : null}
      </div>
      <div className="loot-batch-actions">
        <button type="button" className="loot-text-btn" onClick={onClear}>清空</button>
        <button type="button" className="loot-action is-disenchant" onClick={onDisenchant}>
          <span>分解</span>
          {hasBlue ? <b>+{formatEssence(disenchantTotal)}</b> : null}
          {hasOrange ? <b>+{formatEssence(disenchantOrangeTotal)}</b> : null}
        </button>
        <button
          type="button"
          className="loot-action is-reroll"
          onClick={onReroll}
          disabled={!canReroll}
          title={canReroll ? '同类型碎片按分解价值从低到高，每 3 个合成 1 个对应类型的随机永久道具' : `至少选 ${rerollSize} 个同类型碎片才能三合一`}
        >
          <span>三合一</span>
          {canReroll ? (
            <>
              <b>{rerollUseCount} 个</b>
              {rerollLeftoverCount > 0 ? <small>余 {rerollLeftoverCount} 个</small> : null}
              {rerollKinds.filter((row) => row.groups > 0).length > 1 ? (
                <small>{rerollKinds.filter((row) => row.groups > 0).map((row) => `${row.label}${row.useCount}`).join(' + ')}</small>
              ) : null}
            </>
          ) : (
            <small>还差 {missing} 个同类型碎片</small>
          )}
        </button>
      </div>
    </div>
  )
}
