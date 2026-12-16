import { Fragment, useMemo, useState } from 'react'
import { pct, compareShort, shortSlotLabel, bucketPartLabel } from '../data.js'
import Panel from './Panel.jsx'

function cellBackground(cell) {
  if (!cell.games) return { '--rd-cell-bg': 'rgba(116,140,156,0.035)', '--rd-cell-line': 'rgba(116,140,156,0.12)' }
  if (!cell.sufficient) return { '--rd-cell-bg': 'rgba(139,160,173,0.075)', '--rd-cell-line': 'rgba(139,160,173,0.18)' }
  const mag = Math.min(1, Math.abs(cell.delta) / 18)
  const alpha = 0.1 + mag * 0.42
  if (cell.delta >= 1) {
    return {
      '--rd-cell-bg': `rgba(79,227,193,${alpha.toFixed(2)})`,
      '--rd-cell-line': `rgba(79,227,193,${(0.22 + mag * 0.45).toFixed(2)})`,
    }
  }
  if (cell.delta <= -1) {
    return {
      '--rd-cell-bg': `rgba(255,111,107,${alpha.toFixed(2)})`,
      '--rd-cell-line': `rgba(255,111,107,${(0.22 + mag * 0.45).toFixed(2)})`,
    }
  }
  return { '--rd-cell-bg': 'rgba(168,183,196,0.09)', '--rd-cell-line': 'rgba(168,183,196,0.2)' }
}

function deltaSentence(delta) {
  if (!Number.isFinite(delta)) return ''
  if (Math.abs(delta) < 0.05) return '与基线持平'
  return `较基线${delta > 0 ? '高' : '低'} ${Math.abs(delta).toFixed(1)} 个百分点`
}

function buildSummaryInsight(time, total, baseline) {
  const busiest = time.busiestBucket
  if (!busiest) return '当前模式暂无带时间信息的有效对局。'
  const head = `${shortSlotLabel(busiest)} 是主要活跃时段：${busiest.games} 场（占 ${pct(busiest.share)}），胜率 ${pct(busiest.winRate)}，${deltaSentence(busiest.delta)}。`
  if (!time.bestBucket) {
    return `${head}各时段样本均不足 15 场，暂不比较时段优劣；继续积累对局后会给出更稳的时段判断。`
  }
  const eligibleCount = time.bucketTotals.filter((bucket) => bucket.games >= 15).length
  const best = time.bestBucket
  if (eligibleCount <= 1) {
    return `${head}仅 ${shortSlotLabel(best)} 达到 15 场样本门槛，暂不做多时段优劣比较；继续积累对局后再判断。`
  }
  if (best.index === busiest.index) {
    return `${head}它也是样本 ≥15 场的时段里胜率最高的一段；时段汇总仍受单局波动影响，仅用于安排时间参考。`
  }
  return `${head}样本 ≥15 场的时段中，${shortSlotLabel(best)} 胜率最高：${pct(best.winRate)}（${best.games} 场，${deltaSentence(best.delta)}）。时段汇总仍受单局波动影响，仅用于安排时间参考。`
}

export default function TimePanel({ dash }) {
  const { time, baseline, total } = dash
  const [view, setView] = useState(time.matrixMode ? 'weekday' : 'time')
  const [hoverKey, setHoverKey] = useState(null)
  const showWeekday = view === 'weekday'

  const changeView = (next) => {
    if (next === view) return
    setHoverKey(null)
    setView(next)
  }

  const hovered = useMemo(() => {
    if (!hoverKey) return null
    const [weekday, timeBucket] = hoverKey.split(':').map(Number)
    for (const row of time.matrix) {
      if (row.index !== weekday) continue
      const cell = row.cells.find((item) => item.timeBucket === timeBucket)
      if (cell) return cell
    }
    return null
  }, [hoverKey, time])

  const active = hovered || time.candidate
  const activeIsCandidate = !hovered && !!time.candidate
  const maxShare = Math.max(0.0001, ...time.bucketTotals.map((b) => b.share))
  const cols = time.activeBuckets.length
  const summaryInsight = useMemo(() => buildSummaryInsight(time, total, baseline), [time, total, baseline])

  const renderInspector = () => {
    if (hovered) {
      const fullLabel = `${hovered.weekdayLabel} · ${hovered.timeLabel.replace('-', '–')}`
      if (!hovered.games) {
        return (
          <div className="rd-inspector-body">
            <div className="rd-inspector-headline">
              <div>
                <span className="rd-inspector-slot">{fullLabel}</span>
                <b className="rd-inspector-empty">暂无对局</b>
              </div>
            </div>
            <p className="rd-inspector-copy">该时段在当前模式没有记录。</p>
          </div>
        )
      }
      return (
        <div className="rd-inspector-body">
          <div className="rd-inspector-headline">
            <div>
              <span className="rd-inspector-slot">{fullLabel}</span>
              <b className={hovered.winRate >= baseline ? 'is-up' : 'is-down'}>{pct(hovered.winRate)}</b>
            </div>
            <span className={'rd-delta-chip ' + (hovered.delta >= 0 ? 'is-up' : 'is-down')}>
              {compareShort(hovered.delta)}
            </span>
          </div>
          <div className="rd-inspector-facts">
            <span>
              <label>样本</label>
              <b>{hovered.games} 场</b>
            </span>
            <span>
              <label>战绩</label>
              <b>
                {hovered.wins} 胜 {hovered.losses} 负
              </b>
            </span>
            <span>
              <label>95% 区间</label>
              <b>{hovered.ci ? `${pct(hovered.ci.low)}–${pct(hovered.ci.high)}` : '—'}</b>
            </span>
          </div>
          <p className="rd-inspector-copy">
            {!hovered.sufficient
              ? '样本不足 5 场，不参与胜率判断，仅展示原始计数。'
              : hovered.games < 15
                ? `样本 ${hovered.games} 场，波动较大，建议与其他时段合并观察。`
                : Math.abs(hovered.delta) < 0.05
                  ? `与个人基线 ${pct(baseline)} 基本持平。`
                  : `较个人基线 ${pct(baseline)} ${hovered.delta > 0 ? '高' : '低'} ${Math.abs(hovered.delta).toFixed(1)} 个百分点。`}
          </p>
        </div>
      )
    }
    if (time.candidate) {
      const c = time.candidate
      return (
        <div className="rd-inspector-body">
          <div className="rd-inspector-headline">
            <div>
              <span className="rd-inspector-slot">
                {c.weekdayLabel} · {c.timeLabel.replace('-', '–')}
              </span>
              <b className={c.winRate >= baseline ? 'is-up' : 'is-down'}>{pct(c.winRate)}</b>
            </div>
            <span className={'rd-tentative-tag ' + (c.confident ? 'is-solid' : 'is-tentative')}>
              {c.confident ? '相对稳定优势' : '偏高 · 样本有限'}
            </span>
          </div>
          <div className="rd-inspector-facts">
            <span>
              <label>样本</label>
              <b>{c.games} 场</b>
            </span>
            <span>
              <label>战绩</label>
              <b>
                {c.wins} 胜 {c.losses} 负
              </b>
            </span>
            <span>
              <label>95% 区间</label>
              <b>{c.ciLow != null ? `${pct(c.ciLow)}–${pct(c.ciHigh)}` : '—'}</b>
            </span>
          </div>
          <p className="rd-inspector-copy">
            {c.confident
              ? `区间下界高于个人基线 ${pct(baseline)}，可作为优先开黑时段参考。`
              : `较个人基线 ${pct(baseline)} 高 ${c.delta.toFixed(1)} 个百分点，但 95% 区间与基线仍有重叠，仅作探索性提示。`}
          </p>
        </div>
      )
    }
    return (
      <div className="rd-inspector-body">
        <div className="rd-inspector-headline">
          <div>
            <span className="rd-inspector-slot">时段洞察</span>
            <b className="rd-inspector-empty">暂无足够样本</b>
          </div>
        </div>
        <p className="rd-inspector-copy">
          {time.matrixMode
            ? '当前没有单格样本达到 15 场，暂不给出时段倾向。'
            : `当前模式只有 ${total} 场，按星期拆分后单格样本不足 5 场；建议切回「不分周几」查看时段汇总。`}
        </p>
      </div>
    )
  }

  return (
    <Panel
      code="M3"
      title="时段节奏"
      en="TIME MATRIX"
      className="rd-panel-time"
      delay={220}
      meta={
        <>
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
          <span className="rd-meta-mono rd-time-meta">
            {showWeekday
              ? `${cols} 时段 × 7 天 · ${time.sufficientCellCount} 格 ≥5 场`
              : `${cols} 个时段 · ${total} 场`}
          </span>
        </>
      }
    >
      {showWeekday ? (
        <>
          {!time.matrixMode ? (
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
                    const isCandidate =
                      time.candidate &&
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

            <aside className="rd-time-side">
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

              <div className={'rd-inspector' + (hovered ? ' is-focus' : '')}>
                <div className="rd-inspector-title">
                  <span>
                    {hovered ? 'INSPECTOR · 单元格读数' : activeIsCandidate ? 'CANDIDATE · 候选时段' : 'INSPECTOR · 时段读数'}
                  </span>
                  <i aria-hidden="true" />
                </div>
                {renderInspector()}
              </div>
            </aside>
          </div>
        </>
      ) : (
        <div className="rd-time-summary">
          {!time.matrixMode ? (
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
                  {bucket.wins} 胜 {bucket.losses} 负 · 较基线{compareShort(bucket.delta)}
                </span>
              </div>
            ))}
          </div>
          <div className="rd-summary-foot">
            <span className="rd-inspector-title">
              <span>{time.matrixMode ? '时段洞察 · 不分周几' : '时段洞察 · 低样本汇总'}</span>
              <i aria-hidden="true" />
            </span>
            <p>{summaryInsight}</p>
          </div>
        </div>
      )}
      <div className="rd-panel-footnote">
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
            <span className="rd-fn-note">颜色 = 相对个人基线 {pct(baseline)} 的偏差；格内显示胜率与样本量</span>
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
