import { Fragment, useEffect, useMemo, useState } from 'react'
import { Panel } from '../deck/index.js'
import {
  pct,
  shortSlotLabel,
  bucketPartLabel,
  buildTimeSummaryInsight,
  buildTimeInspectorModel
} from '../../lib/matchDeck.js'

function cellBackground(cell) {
  if (!cell.games) return { '--rd-cell-bg': 'rgba(116,140,156,0.035)', '--rd-cell-line': 'rgba(116,140,156,0.12)' }
  if (!cell.sufficient) return { '--rd-cell-bg': 'rgba(139,160,173,0.075)', '--rd-cell-line': 'rgba(139,160,173,0.18)' }
  const mag = Math.min(1, Math.abs(cell.delta) / 18)
  const alpha = 0.1 + mag * 0.42
  if (cell.delta >= 1) {
    return {
      '--rd-cell-bg': `rgba(79,227,193,${alpha.toFixed(2)})`,
      '--rd-cell-line': `rgba(79,227,193,${(0.22 + mag * 0.45).toFixed(2)})`
    }
  }
  if (cell.delta <= -1) {
    return {
      '--rd-cell-bg': `rgba(255,111,107,${alpha.toFixed(2)})`,
      '--rd-cell-line': `rgba(255,111,107,${(0.22 + mag * 0.45).toFixed(2)})`
    }
  }
  return { '--rd-cell-bg': 'rgba(168,183,196,0.09)', '--rd-cell-line': 'rgba(168,183,196,0.2)' }
}

function slotDeltaText(delta) {
  if (!Number.isFinite(delta)) return '—'
  if (Math.abs(delta) < 0.05) return '与个人基线持平'
  return `较个人基线${delta > 0 ? '高' : '低'} ${Math.abs(delta).toFixed(1)} 个百分点`
}

function InspectorBody({ model }) {
  return (
    <div className="rd-inspector-body">
      <div className="rd-inspector-headline">
        <div>
          <span className="rd-inspector-slot">{model.slot}</span>
          <b className={model.headlineTone === 'empty' ? 'rd-inspector-empty' : `is-${model.headlineTone}`}>{model.headline}</b>
        </div>
        {model.tag ? (
          <span className={'rd-tentative-tag' + (model.tag.solid ? ' is-solid' : '')}>{model.tag.label}</span>
        ) : null}
        {model.deltaChip ? (
          <span className={'rd-delta-chip is-' + model.deltaTone}>{model.deltaChip}</span>
        ) : null}
      </div>
      {model.facts.length ? (
        <div className="rd-inspector-facts">
          {model.facts.map((fact) => (
            <span key={fact.label}>
              <label>{fact.label}</label>
              <b>{fact.value}</b>
            </span>
          ))}
        </div>
      ) : null}
      <p className="rd-inspector-copy">{model.copy}</p>
    </div>
  )
}

export default function TimePanel({ dash, mode }) {
  const { time, baseline, total } = dash
  const [view, setView] = useState(time.strongMatrix ? 'weekday' : 'time')
  const [hoverKey, setHoverKey] = useState(null)

  useEffect(() => {
    setView(time.strongMatrix ? 'weekday' : 'time')
    setHoverKey(null)
  }, [mode, time.strongMatrix])

  const showWeekday = view === 'weekday'
  const changeView = (next) => {
    if (next === view) return
    setHoverKey(null)
    setView(next)
  }

  const hovered = useMemo(() => {
    if (!hoverKey) return null
    const [weekday, timeBucket] = hoverKey.split(':').map(Number)
    for (const row of time.matrix || []) {
      if (row.index !== weekday) continue
      const cell = row.cells.find((item) => item.timeBucket === timeBucket)
      if (cell) return cell
    }
    return null
  }, [hoverKey, time])

  const activeIsCandidate = !hovered && !!time.candidate
  const maxShare = Math.max(0.0001, ...time.bucketTotals.map((bucket) => bucket.share))
  const cols = time.activeBuckets.length
  const summaryInsight = useMemo(() => buildTimeSummaryInsight(time, total, baseline), [time, total, baseline])
  const inspectorModel = useMemo(
    () => buildTimeInspectorModel({ time, total, baseline, hovered }),
    [time, total, baseline, hovered]
  )

  return (
    <Panel
      code="M3"
      title="时段节奏"
      en="TIME MATRIX"
      className="rd-panel rd-panel-time"
      delay={160}
      meta={
        <div className="rd-panel-meta-row">
          <div className="rd-toggle rd-time-toggle" role="group" aria-label="时段视图切换">
            <button
              type="button"
              className={showWeekday ? 'is-active' : ''}
              aria-pressed={showWeekday}
              onClick={() => changeView('weekday')}
            >
              按星期
            </button>
            <button
              type="button"
              className={!showWeekday ? 'is-active' : ''}
              aria-pressed={!showWeekday}
              onClick={() => changeView('time')}
            >
              不分周几
            </button>
          </div>
          <span className="rd-meta-mono">{showWeekday ? `${cols} 时段 × 7 天` : `${cols} 个活跃时段`}</span>
        </div>
      }
    >
      {!cols ? (
        <div className="cd-empty-mini">当前模式没有带时间信息的有效对局。</div>
      ) : showWeekday ? (
        <>
          {!time.strongMatrix ? (
            <div className="rd-summary-banner is-inline">
              <span className="rd-chip is-warn">LOW SAMPLE</span>
              <p>
                当前模式只有 <b>{total}</b> 场，按星期拆分参考意义不足；建议切回「不分周几」看时段汇总。
              </p>
            </div>
          ) : null}
          <div className="rd-time-layout">
            <div
              className="rd-matrix"
              data-cols={cols}
              style={{ '--rd-cols': cols }}
              role="grid"
              aria-label="星期与时段胜率矩阵"
              onPointerLeave={() => setHoverKey(null)}
            >
              <div className="rd-matrix-corner" role="columnheader">
                <span>星期</span>
                <small>时段</small>
              </div>
              {time.activeBuckets.map((bucket) => (
                <div className="rd-col-head" key={bucket.index} role="columnheader">
                  <b>{shortSlotLabel(bucket)}</b>
                  <small>{bucketPartLabel(bucket)}</small>
                </div>
              ))}
              {time.matrix.map((row, rowIndex) => (
                <Fragment key={row.index}>
                  <div className={'rd-row-head' + (row.weekend ? ' is-weekend' : '')} role="rowheader">
                    <b>{row.label}</b>
                    <small>{row.weekend ? 'WEEKEND' : `D${rowIndex + 1}`}</small>
                  </div>
                  {row.cells.map((cell, colIndex) => {
                    const key = `${row.index}:${cell.timeBucket}`
                    const isCandidate = time.candidate &&
                      time.candidate.weekday === row.index &&
                      time.candidate.timeBucket === cell.timeBucket
                    const isHover = hoverKey === key
                    return (
                      <button
                        key={key}
                        type="button"
                        role="gridcell"
                        className={
                          'rd-heat-cell' +
                          (cell.games ? '' : ' is-empty') +
                          (cell.games > 0 && !cell.sufficient ? ' is-thin' : '') +
                          (isCandidate ? ' is-candidate' : '') +
                          (isHover ? ' is-hover' : '')
                        }
                        style={{ ...cellBackground(cell), '--rd-i': rowIndex * cols + colIndex }}
                        onPointerEnter={() => setHoverKey(key)}
                        onFocus={() => setHoverKey(key)}
                        onBlur={() => setHoverKey((current) => (current === key ? null : current))}
                        aria-label={
                          cell.games
                            ? `${cell.weekdayLabel} ${cell.timeLabel}，${cell.games} 场，胜率 ${pct(cell.winRate)}`
                            : `${cell.weekdayLabel} ${cell.timeLabel}，暂无对局`
                        }
                      >
                        {cell.games >= 5 ? (
                          <>
                            <b>{pct(cell.winRate, 1)}</b>
                            <small>n={cell.games}</small>
                          </>
                        ) : cell.games > 0 ? (
                          <>
                            <b className="rd-cell-thin">n={cell.games}</b>
                            <small>样本少</small>
                          </>
                        ) : (
                          <span className="rd-cell-dash">—</span>
                        )}
                        {isCandidate ? <i className="rd-cell-mark" aria-hidden="true" /> : null}
                      </button>
                    )
                  })}
                </Fragment>
              ))}
            </div>

            <aside className="rd-time-side" aria-label="时段分布与读数分析">
              <div className="rd-dist">
                <div className="rd-side-title">
                  <span>时段分布</span>
                  <small>VOLUME / WIN</small>
                </div>
                {time.bucketTotals.map((bucket) => (
                  <div className="rd-dist-row" key={bucket.index}>
                    <span className="rd-dist-label">{shortSlotLabel(bucket)}</span>
                    <div className="rd-dist-track">
                      <i style={{ width: `${(bucket.share / maxShare) * 100}%` }} />
                    </div>
                    <span className="rd-dist-n">{bucket.games}场</span>
                    <b className={bucket.delta >= 0 ? 'is-up' : 'is-down'}>{pct(bucket.winRate)}</b>
                  </div>
                ))}
              </div>

              <div className={'rd-inspector' + (hovered ? ' is-focus' : '')} data-kind={inspectorModel.kind}>
                <div className="rd-inspector-title">
                  <span>
                    {hovered
                      ? 'INSPECTOR · 单元格读数'
                      : activeIsCandidate
                        ? 'CANDIDATE · 候选时段'
                        : 'INSPECTOR · 时段读数'}
                  </span>
                  <i aria-hidden="true" />
                </div>
                <InspectorBody model={inspectorModel} />
              </div>
            </aside>
          </div>
        </>
      ) : (
        <div className="rd-time-summary">
          {!time.strongMatrix ? (
            <div className="rd-summary-banner">
              <span className="rd-chip is-warn">LOW SAMPLE</span>
              <p>
                当前模式只有 <b>{total}</b> 场，按星期 × 时段拆分参考意义不足，已自动切换为时段汇总。
              </p>
            </div>
          ) : null}
          <div className="rd-summary-slots">
            {time.bucketTotals.map((bucket, index) => (
              <div className="rd-slot-card" key={bucket.index} style={{ '--rd-i': index }}>
                <span className="rd-slot-label">
                  {shortSlotLabel(bucket)} · {bucketPartLabel(bucket)}
                </span>
                <div className="rd-slot-main">
                  <b className={bucket.delta >= 0 ? 'is-up' : 'is-down'}>{pct(bucket.winRate)}</b>
                  <span>
                    {bucket.games} 场 · 占 {pct(bucket.share, 1)}
                  </span>
                </div>
                <div className="rd-slot-bar">
                  <i style={{ width: `${(bucket.share / maxShare) * 100}%` }} />
                </div>
                <span className="rd-slot-sub">
                  {bucket.wins} 胜 {bucket.losses} 负 · {slotDeltaText(bucket.delta)}
                </span>
              </div>
            ))}
          </div>
          <div className="rd-summary-foot">
            <span className="rd-inspector-title">
              <span>{time.strongMatrix ? '时段洞察 · 不分周几' : '时段洞察 · 低样本汇总'}</span>
              <i aria-hidden="true" />
            </span>
            <p>{summaryInsight}</p>
          </div>
        </div>
      )}
      <div className="rd-panel-footnote rd-time-footnote">
        {showWeekday ? (
          <>
            <span>
              <i className="rd-legend-up" /> 高于基线
            </span>
            <span>
              <i className="rd-legend-down" /> 低于基线
            </span>
            <span>
              <i className="rd-legend-thin" /> 样本 &lt;5 场
            </span>
            <span className="rd-fn-note">颜色 = 相对个人基线 {pct(baseline)} 的偏差；悬停或聚焦格子查看右侧读数分析</span>
          </>
        ) : (
          <>
            <span>
              <i className="rd-legend-up" /> 高于基线
            </span>
            <span>
              <i className="rd-legend-down" /> 低于基线
            </span>
            <span className="rd-fn-note">不分周几：合并当前模式 7 天数据；颜色 = 相对个人基线 {pct(baseline)} 的偏差</span>
          </>
        )}
      </div>
    </Panel>
  )
}
