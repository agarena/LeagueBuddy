import Overlay from '../deck/Overlay.jsx'
import AnimatedNumber from '../deck/AnimatedNumber.jsx'
import LootPortrait from './LootPortrait.jsx'
import { IconInfo } from '../Icon.jsx'
import {
  formatEssence,
  formatSignedEssence,
  groupDisenchantItems,
  ownedLabel,
  ownedTone,
  rerollOutputLabel,
} from '../../lib/loot/selection.js'

function ItemChip({ item, tone = 'muted', count, extra, size = 'xs' }) {
  return (
    <span className="loot-item-chip">
      <LootPortrait item={item} tone={tone} size={size} />
      <span className="loot-item-chip-name" title={item && item.name}>{item && item.name}</span>
      {count ? <b className="loot-item-chip-count">×{count}</b> : null}
      {extra ? <em className="loot-item-chip-extra">{extra}</em> : null}
    </span>
  )
}

function LeftoverBox({ items = [], config, compact = false }) {
  if (!items.length) return null
  const total = items.reduce((sum, item) => sum + Number(item.count || 0), 0)
  return (
    <section className={`loot-leftover-box${compact ? ' is-compact' : ''}`} aria-label="不参与合成的碎片">
      <div className="loot-leftover-head">
        <span className="loot-leftover-mark" aria-hidden="true">!</span>
        <div>
          <b>这 {total} 个碎片留在背包，不参与合成</b>
          <p>{(config.copy && config.copy.leftoverHint) || '从价值最高的开始留下，其余低价值碎片优先用于合成。'}</p>
        </div>
      </div>
      <div className="loot-chip-list">
        {items.map((item) => (
          <ItemChip key={item.lootId} item={item} tone="amber" count={item.count} extra={`+${formatEssence(item.disenchantValue || 0)}`} size="sm" />
        ))}
      </div>
    </section>
  )
}

function outcomeTone(outcome) {
  if (outcome && outcome.owned === false) return 'amber'
  return 'teal'
}

function FailureBox({ failures = [] }) {
  if (!failures.length) return null
  return (
    <section className="loot-failure-box" role="alert">
      <div className="loot-failure-title">
        <IconInfo size={14} />
        <span>有 {failures.length} 处没有完成</span>
      </div>
      <ul>
        {failures.map((failure, index) => (
          <li key={`${failure.step || 0}-${index}`}>
            {failure.step ? <b>{failure.step > 1 || failure.lootIds ? `第 ${failure.step} 组` : '当前批次'}：</b> : null}
            <span>{failure.message || '客户端没有返回明确原因'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function LootConfirmDialog({ mode, plan, wallet, config, onClose, onConfirm }) {
  if (!plan) return null
  const isReroll = mode === 'reroll'
  const copy = config.copy || {}
  const disenchantGroups = isReroll ? [] : groupDisenchantItems(plan)
  const leftoverItems = plan.leftoverItems || []
  const groups = plan.groups || []
  const rerollKinds = [...new Set(groups.map((group) => group.kind || 'champion'))]
  const rerollProductText = rerollKinds.length === 1 ? rerollOutputLabel(rerollKinds[0]) : '随机同类永久道具'
  const before = wallet && wallet.ip != null ? Number(wallet.ip) : null
  const after = before != null ? before + Number(plan.totalBlueEssence || 0) : null
  const canConfirm = !!plan.ok

  return (
    <Overlay
      code={`CONFIRM // ${isReroll ? 'REROLL' : 'DISENCHANT'}`}
      title={isReroll ? '确认三合一' : '确认分解'}
      meta="整批只确认这一次"
      onClose={onClose}
      className="loot-modal"
    >
      {isReroll ? (
        <>
          <div className="loot-modal-summary">
            <div className="loot-summary-main">
              <small>参与三合一</small>
              <b>{plan.useCount}<em>个</em></b>
              <span>共 {groups.length} 组 · 每组 3 个</span>
            </div>
            <div className="loot-summary-side">
              <span>排法：分解价值从低到高</span>
              <span>产物：每组 1 个{rerollProductText}</span>
            </div>
          </div>
          <LeftoverBox items={leftoverItems} config={config} />
          <section className="loot-group-section">
            <div className="loot-section-title">
              <b>合成分组</b>
              <span>{groups.length} 组按顺序执行</span>
            </div>
            <div className="loot-group-list">
              {groups.map((group) => (
                <div className="loot-group-row" key={group.index || group.lootIds.join('+')}>
                  <span className="loot-group-no">{String(group.index || 1).padStart(2, '0')}</span>
                  <span className="loot-group-items">
                    {(group.items || []).map((item) => (
                      <ItemChip key={item.lootId} item={item} tone={item.tone || 'muted'} count={item.count} />
                    ))}
                  </span>
                  <span className="loot-group-arrow" aria-hidden="true">→</span>
                  <span className="loot-group-out">{rerollOutputLabel(group.kind || 'champion')}</span>
                </div>
              ))}
            </div>
          </section>
          <p className="loot-modal-note">{copy.rerollWarning || '合成结果随机，可能合出已经拥有的英雄。'}</p>
        </>
      ) : (
        <>
          <div className="loot-modal-summary is-disenchant">
            <div className="loot-summary-main">
              <small>预计到账</small>
              <b className="is-blue">+{formatEssence(plan.totalBlueEssence)}<em>蓝色精粹</em></b>
              {plan.totalOrangeEssence > 0 ? (
                <b className="is-orange">+{formatEssence(plan.totalOrangeEssence)}<em>橙色精萃</em></b>
              ) : null}
              <span>{plan.selectedCount} 个战利品</span>
            </div>
            <div className="loot-summary-side">
              {before != null ? (
                <>
                  <span>当前余额：{formatEssence(before)}</span>
                  <span>分解后：{formatEssence(after)}</span>
                </>
              ) : (
                <span>余额读取中，实际到账以客户端为准</span>
              )}
            </div>
          </div>
          <section className="loot-group-section">
            <div className="loot-section-title">
              <b>本次分解</b>
              <span>{disenchantGroups.length} 种战利品</span>
            </div>
            <div className="loot-disenchant-list">
              {disenchantGroups.map((row) => (
                <div className="loot-disenchant-row" key={row.lootId}>
                  <ItemChip item={row.item} tone={row.item.tone || 'muted'} count={row.count} size="sm" />
                  <b className="loot-disenchant-gain">+{formatEssence(row.total)}</b>
                </div>
              ))}
            </div>
          </section>
          <div className="loot-warning-box">
            <IconInfo size={14} />
            <span>{copy.disenchantWarning || '分解后碎片会消失，无法撤回。'}</span>
          </div>
        </>
      )}
      <footer className="loot-modal-foot">
        <button type="button" className="btn" onClick={onClose}>取消</button>
        <button
          type="button"
          className={`loot-confirm-primary ${isReroll ? 'is-reroll' : 'is-disenchant'}`}
          disabled={!canConfirm}
          onClick={() => onConfirm && onConfirm()}
        >
          {isReroll
            ? `确认三合一 ${plan.useCount} 个${plan.leftoverCount ? `（余 ${plan.leftoverCount} 个留下）` : ''}`
            : plan.totalOrangeEssence > 0
              ? `确认分解 ${plan.selectedCount} 个（+${formatEssence(plan.totalBlueEssence)} 蓝色精粹 / +${formatEssence(plan.totalOrangeEssence)} 橙色精萃）`
              : `确认分解 ${plan.selectedCount} 个（+${formatEssence(plan.totalBlueEssence)}）`}
        </button>
      </footer>
    </Overlay>
  )
}

export function LootProgressDialog({ mode, plan, progress }) {
  const isReroll = mode === 'reroll'
  const copy = plan || {}
  const groups = copy.groups || []
  const total = (progress && progress.total) || (isReroll ? groups.length : copy.useCount) || 0
  const done = Math.max(0, Math.min(total, (progress && progress.done) || 0))
  const percent = total ? Math.round((done / total) * 100) : 0
  const current = (progress && progress.current) || (isReroll && groups[0] ? { index: groups[0].index || 1, items: groups[0].items || [] } : null)
  const unit = isReroll ? '组' : '个碎片'

  return (
    <Overlay
      code="RUN // WORKING"
      title={isReroll ? '正在三合一' : '正在分解'}
      meta="请保持客户端开启"
      className="loot-modal loot-progress-modal"
    >
      <div className="loot-progress-top">
        <div className="loot-progress-count" aria-live="polite">
          <b>{done}</b>
          <span>/ {total} {unit}</span>
        </div>
        <span className="loot-progress-percent">{percent}%</span>
      </div>
      <div
        className="loot-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label={isReroll ? '三合一进度' : '分解进度'}
      >
        <div className="loot-progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <div className="loot-progress-step">
        {!current ? (
          <span className="loot-progress-step-label">正在刷新背包和蓝色精粹余额…</span>
        ) : isReroll ? (
          <>
            <span className="loot-progress-step-label">第 {current.index || done + 1} 组</span>
            <span className="loot-progress-items">
              {(current.items || []).map((item) => (
                <ItemChip key={item.lootId} item={item} tone={item.tone || 'muted'} count={item.count} />
              ))}
            </span>
            <span className="loot-group-arrow" aria-hidden="true">→</span>
            <span className="loot-group-out">{rerollOutputLabel(current.kind || (groups[0] && groups[0].kind) || 'champion')}</span>
          </>
        ) : (
          <>
            <span className="loot-progress-step-label">正在处理</span>
            <ItemChip
              item={current.item || (current.items && current.items[0]) || current}
              tone={current.tone || 'blue'}
              count={current.count}
            />
          </>
        )}
      </div>
      <p className="loot-modal-note">执行完成后会自动刷新背包和精粹余额，请不要关闭客户端。</p>
    </Overlay>
  )
}

export function LootResultDialog({ result, config, toneMap, onClose }) {
  if (!result) return null
  const copy = config.copy || {}
  const isReroll = result.mode === 'reroll'
  const completed = result.status === 'completed'
  const partial = result.status === 'partial'
  const outcomes = result.outcomes || []
  const outcomeLabels = [...new Set(outcomes.map((outcome) => outcome && outcome.kindLabel).filter(Boolean))]
  const outcomeTitle = outcomeLabels.length === 1 ? `合出${outcomeLabels[0]}` : '合出合成产物'
  const outcomeUnit = outcomeLabels.length === 1 ? outcomeLabels[0] : '合成产物'
  const leftoverItems = result.leftoverItems || []
  const failures = result.failures || []
  const title = completed ? (isReroll ? '合成完成' : '分解完成') : partial ? '部分完成' : '操作未完成'
  const code = completed ? 'RESULT // DONE' : partial ? 'RESULT // PARTIAL' : 'RESULT // FAILED'
  const before = result.walletBefore && result.walletBefore.ip != null ? Number(result.walletBefore.ip) : null
  const after = result.walletAfter && result.walletAfter.ip != null ? Number(result.walletAfter.ip) : null
  const actualDelta = before != null && after != null ? after - before : null
  const toneByValue = toneMap instanceof Map ? toneMap : new Map()

  return (
    <Overlay
      code={code}
      title={title}
      meta={result.snapshot ? '背包已刷新' : null}
      onClose={onClose}
      className="loot-modal loot-result-modal"
    >
      {isReroll && result.completedSteps > 0 ? (
        <div className="loot-result-hero is-reroll">
          <div>
            <small>{partial ? '已完成合成' : outcomeTitle}</small>
            <b><AnimatedNumber value={outcomes.length} duration={480} /><em>个</em></b>
          </div>
          <span>来自 {result.completedSteps} 组合成 · 结果已放进战利品</span>
        </div>
      ) : null}

      {!isReroll && result.completedSteps > 0 ? (
        <div className="loot-result-hero is-disenchant">
          <div>
            <small>实际到账{result.gainedOrangeEssence > 0 ? '' : '蓝色精粹'}</small>
            <b><span>+</span><AnimatedNumber value={result.gainedBlueEssence} duration={560} format={(value) => formatEssence(Math.round(value))} /><em>蓝色精粹</em></b>
            {result.gainedOrangeEssence > 0 ? (
              <b className="is-orange"><span>+</span><AnimatedNumber value={result.gainedOrangeEssence} duration={560} format={(value) => formatEssence(Math.round(value))} /><em>橙色精萃</em></b>
            ) : null}
          </div>
          {before != null && after != null ? (
            <span className="loot-result-balance">
              {formatEssence(before)} → <b>{formatEssence(after)}</b>
              {actualDelta != null ? <em>（+{formatEssence(Math.max(0, actualDelta))}）</em> : null}
            </span>
          ) : (
            <span className="loot-result-balance">已完成 {result.completedSteps} 种战利品分解</span>
          )}
        </div>
      ) : null}

      {isReroll && outcomes.length ? (
        <section className="loot-outcome-section">
          <div className="loot-section-title">
            <b>合成结果</b>
            <span>{outcomes.length} 个{outcomeUnit}</span>
          </div>
          <div className="loot-outcome-grid">
            {outcomes.map((outcome, index) => (
              <div className="loot-outcome-card" key={`${outcome.lootId || 'outcome'}-${index}`} style={{ '--loot-delay': `${index * 60}ms` }}>
                <LootPortrait item={outcome} tone={outcomeTone(outcome)} size="md" />
                <div className="loot-outcome-info">
                  <b title={outcome.name}>{outcome.name}</b>
                  <span className="loot-outcome-meta">
                    <span className={`loot-owned is-${ownedTone(outcome.owned)}`}>{ownedLabel(outcome.owned)}</span>
                    <small>{outcome.kindLabel || '战利品'}</small>
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p className="loot-modal-note">{copy.outcomeNote || '合出的永久英雄已放进你的战利品。'}</p>
        </section>
      ) : null}

      {isReroll ? <LeftoverBox items={leftoverItems} config={config} compact /> : null}

      {!isReroll && result.completedItems && result.completedItems.length ? (
        <section className="loot-group-section">
          <div className="loot-section-title">
            <b>分解明细</b>
            <span>{result.completedItems.length} 种战利品</span>
          </div>
          <div className="loot-disenchant-list">
            {result.completedItems.map((row) => {
              const gain = row.currency === 'orange' ? row.gainedOrangeEssence || 0 : row.gainedBlueEssence || 0
              return (
                <div className="loot-disenchant-row" key={row.lootId}>
                  <ItemChip
                    item={{ name: row.name, tone: toneByValue.get(row.value) || 'blue', iconPath: row.iconPath || '' }}
                    count={row.count}
                    size="sm"
                  />
                  <b className="loot-disenchant-gain">{formatSignedEssence(gain)}</b>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      <FailureBox failures={failures} />

      {partial ? (
        <p className="loot-modal-note">已完成的部分已经生效，剩余战利品仍留在背包。刷新后再操作即可继续。</p>
      ) : null}

      <footer className="loot-modal-foot">
        <button type="button" className="loot-confirm-primary is-reroll" onClick={onClose}>
          {partial || !completed ? '知道了' : '完成'}
        </button>
      </footer>
    </Overlay>
  )
}
