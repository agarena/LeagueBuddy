import { useEffect, useMemo, useState } from 'react'
import { Panel, Segmented } from '../deck/index.js'
import { pct, compareShort, shortSlotLabel, bucketPartLabel } from '../../lib/matchDeck.js'

function cellTone(cell) {
  if (!cell.games) return 'is-empty'
  if (!cell.sufficient) return 'is-low'
  if (cell.delta > 1) return 'is-up'
  if (cell.delta < -1) return 'is-down'
  return 'is-flat'
}

function deltaSentence(delta) {
  if (!Number.isFinite(delta)) return ''
  if (Math.abs(delta) < 0.05) return '与个人基线持平'
  return `较个人基线${delta > 0 ? '高' : '低'} ${Math.abs(delta).toFixed(1)} 个百分点`
}

function buildInsight(time) {
  const busiest = time.busiestBucket
  if (!busiest) return '当前模式暂无带时间信息的有效对局。'
  const head = `${shortSlotLabel(busiest)} 是主要活跃时段：${busiest.games} 场（占 ${pct(busiest.share)}），胜率 ${pct(busiest.winRate)}，${deltaSentence(busiest.delta)}。`
  if (!time.bestBucket) {
    return `${head} 各时段样本均不足 15 场，暂不比较优劣，仅作时间安排参考。`
  }
  if (time.bestBucket.index === busiest.index) {
    return `${head} 它也是样本 ≥15 场的时段里胜率最高的一段；时段对比仅作参考。`
  }
  return `${head} 样本 ≥15 场的时段中，${shortSlotLabel(time.bestBucket)} 胜率最高：${pct(time.bestBucket.winRate)}（${time.bestBucket.games} 场，${deltaSentence(time.bestBucket.delta)}）。`
}

export default function TimePanel({ dash, mode }) {
  const { time, baseline } = dash
  const [view, setView] = useState(time.strongMatrix ? 'weekday' : 'time')
  const [selectedKey, setSelectedKey] = useState(null)

  useEffect(() => {
    setView(time.strongMatrix ? 'weekday' : 'time')
    setSelectedKey(null)
  }, [mode, time.strongMatrix])

  const cells = useMemo(() => time.matrix.flatMap((row) => row.cells), [time])
  const selected = useMemo(() => {
    if (!selectedKey) return null
    const [weekday, bucket] = selectedKey.split(':').map(Number)
    return cells.find((cell) => cell.weekday === weekday && cell.timeBucket === bucket) || null
  }, [selectedKey, cells])

  const maxShare = Math.max(0.0001, ...time.bucketTotals.map((bucket) => bucket.share))
  const cols = time.activeBuckets.length
  const insight = useMemo(() => buildInsight(time), [time])

  return (
    <Panel
      code="M3"
      title="时段节奏"
      en="TIME MATRIX"
      className="rd-panel rd-panel-time"
      delay={160}
      meta={
        <div className="rd-panel-meta-row">
          <Segmented
            ariaLabel="时段分组"
            value={view}
            onChange={(next) => { setSelectedKey(null); setView(next) }}
            options={[['weekday', '按星期'], ['time', '不分周几']]}
          />
          <span className="rd-meta-mono">{view === 'weekday' ? `${cols} 时段 × 7 天` : `${cols} 个活跃时段`}</span>
        </div>
      }
    >
      {!cols ? (
        <div className="cd-empty-mini">当前模式没有带时间信息的有效对局。</div>
      ) : view === 'weekday' ? (
        <>
          <div className="rd-time-note">
            <span>只展示有对局的时段列（00–06 无对局自动隐藏）；每格标出胜率与样本量。</span>
            <span className="rd-meta-mono">{time.sufficientCellCount} 格 ≥5 场</span>
          </div>
          <div className="rd-time-matrix-wrap">
            <div className="rd-time-matrix" style={{ '--rd-time-cols': cols }}>
              <div className="rd-time-corner">星期</div>
              {time.activeBuckets.map((bucket) => (
                <div className="rd-time-col-head" key={bucket.index} title={bucket.label}>
                  <b>{shortSlotLabel(bucket)}</b>
                  <small>{bucketPartLabel(bucket)} · {bucket.games} 场</small>
                </div>
              ))}
              {time.matrix.map((row) => (
                <div className="rd-time-row" key={row.index} style={{ display: 'contents' }}>
                  <div className={'rd-time-row-head' + (row.weekend ? ' is-weekend' : '')}>{row.label}</div>
                  {row.cells.map((cell) => {
                    const key = `${cell.weekday}:${cell.timeBucket}`
                    return (
                      <button
                        type="button"
                        key={key}
                        className={'rd-time-cell ' + cellTone(cell) + (selectedKey === key ? ' is-selected' : '')}
                        title={cell.games ? `${cell.weekdayLabel} ${cell.timeLabel} · ${cell.games} 场 · ${pct(cell.winRate)}` : `${cell.weekdayLabel} ${cell.timeLabel} · 暂无对局`}
                        onClick={() => setSelectedKey(selectedKey === key ? null : key)}
                      >
                        {cell.games ? (
                          <>
                            <b>{cell.sufficient ? pct(cell.winRate) : `${cell.games} 场`}</b>
                            <small>{cell.sufficient ? `${cell.games} 场` : '样本不足'}</small>
                          </>
                        ) : (
                          <span className="rd-time-empty">·</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="rd-time-inspector">
            {selected ? (
              selected.games ? (
                <>
                  <b>{selected.weekdayLabel} · {selected.timeLabel.replace('-', '–')}</b>
                  <span>{selected.games} 场 · {selected.wins} 胜 {selected.losses} 负 · 胜率 {pct(selected.winRate)}</span>
                  <span className={selected.delta >= 0 ? 'is-up' : 'is-down'}>{selected.sufficient ? deltaSentence(selected.delta) : '样本不足 5 场，仅展示原始计数'}</span>
                  {selected.ci ? <span>95% 区间 {pct(selected.ci.low)}–{pct(selected.ci.high)}</span> : null}
                </>
              ) : (
                <><b>{selected.weekdayLabel} · {selected.timeLabel}</b><span>该时段在当前模式没有记录。</span></>
              )
            ) : time.candidate ? (
              <>
                <b>候选时段 {time.candidate.weekdayLabel} · {time.candidate.timeLabel.replace('-', '–')}</b>
                <span>{time.candidate.games} 场 · 胜率 {pct(time.candidate.winRate)} · {compareShort(time.candidate.delta)}</span>
                <span className={'rd-tentative-tag ' + (time.candidate.confident ? 'is-solid' : 'is-tentative')}>
                  {time.candidate.confident ? '区间下界高于基线' : '偏高 · 样本有限'}
                </span>
              </>
            ) : (
              <><b>时段洞察</b><span>{insight}</span></>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="rd-time-bars">
            {time.bucketTotals.map((bucket) => (
              <div className="rd-time-bar-row" key={bucket.index}>
                <div className="rd-time-bar-label">
                  <b>{shortSlotLabel(bucket)}</b>
                  <small>{bucketPartLabel(bucket)}</small>
                </div>
                <div className="rd-time-bar-track">
                  <i style={{ width: `${(bucket.share / maxShare) * 100}%` }} />
                </div>
                <div className="rd-time-bar-facts">
                  <b>{bucket.games} 场</b>
                  <small>占 {pct(bucket.share, 0)}</small>
                </div>
                <div className="rd-time-bar-rate">
                  <b className={bucket.delta >= 0 ? 'is-up' : 'is-down'}>{pct(bucket.winRate)}</b>
                  <small>{bucket.winRate == null ? '—' : `${bucket.wins} 胜 ${bucket.losses} 负`}</small>
                </div>
              </div>
            ))}
          </div>
          <p className="rd-time-insight">{insight}</p>
          {!time.strongMatrix ? <p className="rd-panel-footnote">当前样本偏少，按星期拆分后单格样本不足；已默认收起星期矩阵，仍可切换到「按星期」查看原始计数。</p> : null}
        </>
      )}
      {view === 'weekday' && !time.strongMatrix ? <p className="rd-panel-footnote">当前样本偏少，矩阵只展示原始计数与低饱和度样本；结论以跨时段汇总为准，不把单格偶然高胜率当成稳定优势。</p> : null}
    </Panel>
  )
}
