import Panel from '../deck/Panel.jsx'
import { IconCheck, IconInfo } from '../Icon.jsx'
import { formatEssence, tierSelectionState } from '../../lib/loot/selection.js'

function TierCheck({ state }) {
  return (
    <span className={`loot-tier-check is-${state}`} aria-hidden="true">
      {state === 'all' ? <IconCheck size={12} /> : state === 'partial' ? <i /> : null}
    </span>
  )
}

export default function LootValueRail({ tiers, selected, config, onToggle }) {
  const copy = config.copy || {}
  return (
    <Panel
      code="VAL"
      title="按价值圈选"
      en="VALUE TIERS"
      meta={tiers.length ? `${tiers.length} 档` : null}
      className="loot-rail"
      bodyClassName="loot-rail-body"
    >
      <p className="loot-rail-hint">点一档，把当前列表里同价值、同精粹的碎片一起选上；蓝色（英雄碎片）与橙色（皮肤等）分开圈选，再点一次取消。</p>
      {tiers.length ? (
        <div className="loot-tier-list">
          {tiers.map((tier) => {
            const state = tierSelectionState(selected, tier)
            return (
              <button
                key={tier.value}
                type="button"
                className={`loot-tier-row is-${state}`}
                data-tone={tier.tone}
                data-currency={tier.currency || 'blue'}
                aria-pressed={state === 'all'}
                aria-label={`${tier.currency === 'orange' ? '橙色精粹' : '蓝色精粹'} +${formatEssence(tier.value)}，${tier.shardCount} 个碎片`}
                onClick={() => onToggle && onToggle(tier)}
              >
                <TierCheck state={state} />
                <span className="loot-tier-swatch" aria-hidden="true" />
                <span className="loot-tier-main">
                  <span className="loot-tier-value">
                    <b>+{formatEssence(tier.value)}</b>
                    <small>{tier.currency === 'orange' ? '橙色精粹' : '蓝色精粹'}</small>
                  </span>
                  <span className="loot-tier-sub">
                    {tier.currency === 'orange'
                      ? `${tier.itemCount} 项道具 · ${tier.shardCount} 个碎片`
                      : `${tier.itemCount} 位英雄 · ${tier.shardCount} 个碎片`}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="loot-rail-empty">当前筛选下没有可圈选的碎片</div>
      )}
      <div className="loot-rail-rule">
        <div className="loot-rail-rule-title">
          <IconInfo size={13} />
          <span>怎么选更省心</span>
        </div>
        <p>{copy.rerollRule || '按分解价值从低到高，每 3 个合成 1 个随机永久英雄。'}</p>
        <p>选得多时，价值最高的部分会留在背包。</p>
      </div>
    </Panel>
  )
}
