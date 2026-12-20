import { Fragment, useEffect, useMemo, useState } from 'react'
import { Panel } from '../deck/index.js'
import {
  pct,
  shortSlotLabel,
  bucketPartLabel,
  buildTimeTotals,
  buildTopTimeSlots,
  buildTimeInspectorModel,
  currentTimeSlot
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

function topDeltaText(delta) {
  if (!Number.isFinite(delta)) return '—'
  if (Math.abs(delta) < 0.05) return '与基线持平'
  return `${delta > 0 ? '高' : '低'} ${Math.abs(delta).toFixed(1)} 个百分点`
}

function TotalCell({ games, winRate, sufficient, className = '' }) {
  return (
    <div
      className={
        'rd-heat-total' +
        (className ? ` ${className}` : '') +
        (games && sufficient ? '' : ' is-thin') +
        (!games ? ' is-empty' : '')
      }
    >
      {games ? (
        <>
          <b>{sufficient ? pct(winRate) : `${games} 场`}</b>
          <small>{sufficient ? `n=${games}` : '样本少'}</small>
        </>
      ) : (
        <span className="rd-cell-dash">—</span>
      )}
    </div>
  )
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

export default function TimePanel({ dash, mode, now = null }) {
  const { time, baseline, total } = dash
  const [hoverKey, setHoverKey] = useState(null)
  const [clock, setClock] = useState(() => (now == null ? new Date() : new Date(now)))

  useEffect(() => {
    setHoverKey(null)
  }, [mode])

  useEffect(() => {
    if (now != null) {
      setClock(new Date(now))
      return undefined
    }
    const timer = setInterval(() => setClock(new Date()), 60000)
    return () => clearInterval(timer)
  }, [now])

  const currentSlot = useMemo(() => currentTimeSlot(clock), [clock])
  const currentBucketActive = !!currentSlot && time.activeBuckets.some((bucket) => bucket.index === currentSlot.timeBucket)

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

  const totals = useMemo(() => buildTimeTotals(time, baseline), [time, baseline])
  const totalsByDay = useMemo(
    () => new Map(totals.rowTotals.map((row) => [row.weekday, row])),
    [totals]
  )
  const topSlots = useMemo(
    () => (time.strongMatrix ? buildTopTimeSlots(time, { limit: 3, minGames: 15, baseline }) : []),
    [time, baseline]
  )
  const inspectorModel = useMemo(
    () => buildTimeInspectorModel({ time, total, baseline, hovered }),
    [time, total, baseline, hovered]
  )
  const cols = time.activeBuckets.length

  return (
    <Panel
      code="M3"
      title="时段节奏"
      en="TIME MATRIX"
      className="rd-panel rd-panel-time"
      delay={160}
      meta={<span className="rd-meta-mono">{cols} 时段 × 7 天</span>}
    >
      {!cols ? (
        <div className="cd-empty-mini">当前模式没有带时间信息的有效对局。</div>
      ) : (
        <>
          {!time.strongMatrix ? (
            <div className="rd-summary-banner is-inline">
              <span className="rd-chip is-warn">LOW SAMPLE</span>
              <p>
                当前模式只有 <b>{total}</b> 场，按星期拆分的矩阵与排名样本偏少，以下读数仅作参考。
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
              <div className="rd-col-head rd-col-total-head" role="columnheader">
                <b>合计</b>
                <small>按日期</small>
              </div>
              {time.matrix.map((row, rowIndex) => {
                const dayTotal = totalsByDay.get(row.index) || { games: 0, winRate: null, sufficient: false }
                return (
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
                      const isCurrent = !!currentSlot &&
                        currentSlot.weekday === row.index &&
                        currentSlot.timeBucket === cell.timeBucket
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
                            (isCurrent ? ' is-current' : '') +
                            (isHover ? ' is-hover' : '')
                          }
                          style={{ ...cellBackground(cell), '--rd-i': rowIndex * cols + colIndex }}
                          onPointerEnter={() => setHoverKey(key)}
                          onFocus={() => setHoverKey(key)}
                          onBlur={() => setHoverKey((current) => (current === key ? null : current))}
                          aria-label={
                            cell.games
                              ? `${cell.weekdayLabel} ${cell.timeLabel}，${cell.games} 场，胜率 ${pct(cell.winRate)}${isCurrent ? '（当前时段）' : ''}`
                              : `${cell.weekdayLabel} ${cell.timeLabel}，暂无对局${isCurrent ? '（当前时段）' : ''}`
                          }
                        >
                          {isCurrent ? <span className="rd-cell-current" aria-hidden="true">当前</span> : null}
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
                    <TotalCell
                      className="rd-row-total"
                      games={dayTotal.games}
                      winRate={dayTotal.winRate}
                      sufficient={dayTotal.sufficient}
                    />
                  </Fragment>
                )
              })}
              <div className="rd-matrix-corner rd-total-corner" role="rowheader">
                <span>合计</span>
                <small>按时段</small>
              </div>
              {time.bucketTotals.map((bucket) => (
                <TotalCell
                  key={`total-${bucket.index}`}
                  className="rd-col-total"
                  games={bucket.games}
                  winRate={bucket.winRate}
                  sufficient={bucket.games >= 5}
                />
              ))}
              <TotalCell
                className="rd-grand-total"
                games={totals.grand.games}
                winRate={totals.grand.winRate}
                sufficient={totals.grand.sufficient}
              />
            </div>

            <aside className="rd-time-side" aria-label="胜率前三时段与文本分析">
              <div className="rd-top3">
                <div className="rd-side-title">
                  <span>胜率前三</span>
                  <small>TOP 3 TIME SLOTS</small>
                </div>
                {topSlots.length ? (
                  <ol className="rd-top3-list">
                    {topSlots.map((slot) => (
                      <li className={'rd-top3-item' + (slot.rank === 1 ? ' is-first' : '')} key={slot.key}>
                        <span className="rd-top3-rank">{String(slot.rank).padStart(2, '0')}</span>
                        <div className="rd-top3-main">
                          <b className="rd-top3-slot" title={slot.shortLabel}>{slot.shortLabel}</b>
                          <span className="rd-top3-meta">
                            <span>{slot.games} 场 · {slot.wins} 胜 {slot.losses} 负</span>
                            <span className="rd-top3-delta">{topDeltaText(slot.delta)}</span>
                          </span>
                          <div className="rd-top3-bar">
                            <i style={{ width: `${Math.max(0, Math.min(100, slot.winRate * 100))}%` }} />
                          </div>
                        </div>
                        <b className={'rd-top3-rate' + (slot.delta >= 0 ? ' is-up' : ' is-down')}>{pct(slot.winRate)}</b>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="rd-top3-empty">
                    {time.strongMatrix
                      ? '达到 15 场样本的时段不足 3 个，继续积累对局后再排名。'
                      : '当前模式样本偏少，暂不生成胜率前三排名；继续积累对局后再比较时段优劣。'}
                  </div>
                )}
              </div>

              <div className={'rd-inspector' + (hovered ? ' is-focus' : '')} data-kind={inspectorModel.kind} aria-label="时段文本分析">
                <div className="rd-inspector-title">
                  <span>{hovered ? 'ANALYSIS · 单元格读数' : 'ANALYSIS · 时段分析'}</span>
                  <i aria-hidden="true" />
                </div>
                <InspectorBody model={inspectorModel} />
              </div>
            </aside>
          </div>
        </>
      )}
      <div className="rd-panel-footnote rd-time-footnote">
        <span>
          <i className="rd-legend-up" /> 高于基线
        </span>
        <span>
          <i className="rd-legend-down" /> 低于基线
        </span>
        <span>
          <i className="rd-legend-thin" /> 样本 &lt;5 场
        </span>
        <span className="rd-fn-note">颜色 = 相对个人基线 {pct(baseline)} 的偏差；悬停或聚焦格子查看右下文本分析</span>
        {currentSlot ? (
          <span className="rd-fn-current">
            <i aria-hidden="true" />当前 {currentSlot.weekdayLabel} {currentSlot.timeLabel}
            {currentBucketActive ? '' : ' 不在矩阵中（该时段暂无对局）'}
          </span>
        ) : null}
      </div>
    </Panel>
  )
}
