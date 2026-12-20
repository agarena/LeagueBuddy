import { useEffect, useMemo, useRef, useState } from 'react'
import { Panel } from '../deck/index.js'
import { fmtDateTime, fmtMonthDay, pct, compareShort, compareWinRateText } from '../../lib/matchDeck.js'

function useElementWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

function RollingChart({ rolling, baseline, compare = null }) {
  const [wrapRef, width] = useElementWidth()
  const [hoverIndex, setHoverIndex] = useState(null)
  const H = 196
  const W = Math.max(360, width || 760)
  const pad = { left: 40, right: 36, top: 18, bottom: 26 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const points = rolling.points
  const mineRolling = compare && compare.rolling && compare.rolling.mode === 'line' ? compare.rolling : null
  const minePoints = mineRolling ? mineRolling.points : null
  const hasMineCurve = !!(minePoints && minePoints.length)
  const mineBaseline = hasMineCurve && compare && Number.isFinite(compare.baseline) ? compare.baseline : null
  const { lo, hi } = useMemo(() => {
    const rates = [...points.map((point) => point.winRate), baseline]
    if (hasMineCurve) {
      rates.push(...minePoints.map((point) => point.winRate))
      if (mineBaseline != null) rates.push(mineBaseline)
    }
    const domainMin = Math.min(...rates, 0.5)
    const domainMax = Math.max(...rates, 0.5)
    const min = Math.max(0, Math.floor((domainMin - 0.08) * 10) * 10)
    let max = Math.min(100, Math.ceil((domainMax + 0.08) * 10) * 10)
    if (max - min < 20) max = Math.min(100, min + 20)
    return { lo: min / 100, hi: max / 100 }
  }, [points, baseline, minePoints, hasMineCurve, mineBaseline])
  const xOf = (index) => pad.left + (points.length <= 1 ? 0.5 : index / (points.length - 1)) * plotW
  const xOfMine = (index) => pad.left + (!minePoints || minePoints.length <= 1 ? 0.5 : index / (minePoints.length - 1)) * plotW
  const yOf = (rate) => pad.top + (1 - (rate - lo) / Math.max(0.0001, hi - lo)) * plotH

  const linePath = useMemo(
    () => points.map((point, index) => `${index === 0 ? 'M' : 'L'}${xOf(index).toFixed(1)},${yOf(point.winRate).toFixed(1)}`).join(' '),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, W, lo, hi]
  )
  const mineLinePath = hasMineCurve
    ? minePoints.map((point, index) => `${index === 0 ? 'M' : 'L'}${xOfMine(index).toFixed(1)},${yOf(point.winRate).toFixed(1)}`).join(' ')
    : ''
  const areaPath = `${linePath} L ${xOf(points.length - 1).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xOf(0).toFixed(1)},${(pad.top + plotH).toFixed(1)} Z`
  const ticks = [lo, lo + (hi - lo) / 2, hi]
  const baselineY = yOf(baseline)
  const y50 = yOf(0.5)
  const mineBaselineY = mineBaseline != null ? yOf(mineBaseline) : null
  const hoverPoint = hoverIndex != null && points[hoverIndex] ? points[hoverIndex] : null
  const hoverX = hoverPoint ? xOf(hoverPoint.index) : 0
  const hoverY = hoverPoint ? yOf(hoverPoint.winRate) : 0
  const hoverMinePoint = hoverPoint && hasMineCurve
    ? minePoints[Math.round((Math.min(points.length - 1, Math.max(0, hoverIndex)) / Math.max(1, points.length - 1)) * (minePoints.length - 1))]
    : null

  const handleMove = (event) => {
    const wrap = wrapRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const svgX = ((event.clientX - rect.left) / Math.max(1, rect.width)) * W
    const ratio = Math.min(1, Math.max(0, (svgX - pad.left) / plotW))
    setHoverIndex(Math.round(ratio * (points.length - 1)))
  }
  const labelIndexes = [0, Math.floor((points.length - 1) / 2), points.length - 1]

  return (
    <div className="rd-chart-wrap" ref={wrapRef}>
      <svg
        className="rd-chart-svg"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`滚动 ${rolling.windowSize} 场胜率走势，共 ${points.length} 个采样点，个人基线 ${pct(baseline)}${hasMineCurve ? `；紫色折线为我的同模式走势，基线 ${pct(mineBaseline)}` : ''}`}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id="rd-chart-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4fe3c1" stopOpacity="0.26" />
            <stop offset="0.7" stopColor="#4fe3c1" stopOpacity="0.05" />
            <stop offset="1" stopColor="#4fe3c1" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="rd-chart-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#3fc9d8" />
            <stop offset="1" stopColor="#72f0d0" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => {
          const y = yOf(tick)
          return (
            <g key={tick}>
              <line x1={pad.left} y1={y} x2={W - pad.right} y2={y} className="rd-grid-line" />
              <text x={pad.left - 8} y={y + 3} textAnchor="end" className="rd-axis-text">{Math.round(tick * 100)}%</text>
            </g>
          )
        })}
        {Math.abs(baseline - 0.5) > 0.015 ? <line x1={pad.left} y1={y50} x2={W - pad.right} y2={y50} className="rd-chart-50" /> : null}
        <line x1={pad.left} y1={baselineY} x2={W - pad.right} y2={baselineY} className="rd-chart-base" />
        <text x={W - pad.right - 4} y={Math.max(pad.top + 10, baselineY - 6)} textAnchor="end" className="rd-chart-base-label">
          {hasMineCurve ? '对方基线' : '个人基线'} {pct(baseline)}
        </text>
        {mineBaselineY != null ? (
          <line x1={pad.left} y1={mineBaselineY} x2={W - pad.right} y2={mineBaselineY} className="rd-chart-base-me" />
        ) : null}
        {mineBaselineY != null ? (
          <text x={pad.left + 4} y={Math.max(pad.top + 10, mineBaselineY - 6)} textAnchor="start" className="rd-chart-base-label is-me">
            我基线 {pct(mineBaseline)}
          </text>
        ) : null}
        <path d={areaPath} fill="url(#rd-chart-area)" className="rd-chart-area" />
        <path d={linePath} fill="none" stroke="url(#rd-chart-line)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" pathLength="1" className="rd-chart-line-path" />
        {mineLinePath ? <path d={mineLinePath} fill="none" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" className="rd-chart-line-me" /> : null}
        {points.map((point, index) => {
          const isLast = index === points.length - 1
          if (!isLast && index % 4 !== 0) return null
          return <circle key={point.index} cx={xOf(index)} cy={yOf(point.winRate)} r={isLast ? 3.4 : 2} className={isLast ? 'rd-chart-dot is-last' : 'rd-chart-dot'} />
        })}
        {hasMineCurve ? minePoints.map((point, index) => {
          const isLast = index === minePoints.length - 1
          if (!isLast && index % 4 !== 0) return null
          return <circle key={`me-${index}`} cx={xOfMine(index)} cy={yOf(point.winRate)} r={isLast ? 3 : 1.8} className={isLast ? 'rd-chart-dot is-me is-last-me' : 'rd-chart-dot is-me'} />
        }) : null}
        {labelIndexes.map((idx, i) => (
          <text key={`${idx}-${i}`} x={xOf(idx)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} className="rd-axis-text">{fmtMonthDay(points[idx].creation)}</text>
        ))}
        {hoverPoint ? (
          <g className="rd-chart-hover" pointerEvents="none">
            <line x1={hoverX} y1={pad.top} x2={hoverX} y2={pad.top + plotH} className="rd-chart-crosshair" />
            <circle cx={hoverX} cy={hoverY} r="8" className="rd-chart-hover-halo" />
            <circle cx={hoverX} cy={hoverY} r="3.4" className="rd-chart-hover-dot" />
          </g>
        ) : null}
        <rect x={pad.left} y={pad.top} width={plotW} height={plotH} fill="transparent" onPointerMove={handleMove} />
      </svg>
      {hoverPoint ? (
        <div className="rd-chart-tip" style={{ left: `${Math.min(84, Math.max(14, (hoverX / W) * 100))}%`, top: `${Math.max(2, Math.min(H - 76, hoverY - 74))}px` }}>
          <div className="rd-chart-tip-head">
            <span>{fmtMonthDay(hoverPoint.fromCreation)} — {fmtMonthDay(hoverPoint.creation)}</span>
            <b className={hoverPoint.winRate >= baseline ? 'is-up' : 'is-down'}>{pct(hoverPoint.winRate)}</b>
          </div>
          <div className="rd-chart-tip-sub">
            近 {hoverPoint.games} 场 · {hoverPoint.wins} 胜 {hoverPoint.losses} 负 · {compareShort((hoverPoint.winRate - baseline) * 100)}（个百分点）
          </div>
          {hoverMinePoint ? (
            <div className="rd-chart-tip-me">我（同位置）<b>{pct(hoverMinePoint.winRate)}</b></div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function DotsStrip({ rolling, baseline }) {
  const wins = rolling.dots.filter((dot) => dot.win).length
  return (
    <div className="rd-dots-wrap">
      <div className="rd-dots-head">
        <span>最近 {rolling.total} 场逐局结果</span>
        <span className="rd-dots-dir">旧 → 新</span>
      </div>
      <div className="rd-dots" style={{ gridTemplateColumns: `repeat(${rolling.dots.length}, minmax(0, 1fr))` }}>
        {rolling.dots.map((dot, index) => (
          <span key={`${dot.creation}-${index}`} className={`rd-result-dot ${dot.win ? 'is-win' : 'is-loss'}`} title={`${fmtDateTime(dot.creation)} · ${dot.win ? '胜' : '负'}`}>
            {dot.win ? '胜' : '负'}
          </span>
        ))}
      </div>
      <div className="rd-dots-foot">
        <span><i className="rd-dot-win" /> {wins} 胜</span>
        <span><i className="rd-dot-loss" /> {rolling.total - wins} 负</span>
        <span className="rd-dots-note">样本不足 20 场，只显示逐局胜负点阵；个人基线 {pct(baseline)}。</span>
      </div>
    </div>
  )
}

export default function TrendPanel({ dash, compare = null }) {
  const { rolling, baseline, recent10, recent20, prev20, streak, total } = dash
  const mine = compare && Number(compare.total) > 0 ? compare : null
  const secondary = recent20 || recent10
  const compareStrip = mine ? (
    <div className="rd-compare-strip" aria-label="与我的对比">
      <span className="rd-compare-title">对比我的情况</span>
      <span className="rd-compare-item">
        <i className="rd-legend-line is-subject" aria-hidden="true" />对方 <b>{pct(baseline)}</b>
      </span>
      <span className="rd-compare-item is-me">
        <i className="rd-legend-line is-me" aria-hidden="true" />我 <b>{pct(mine.baseline)}</b>
        <em>{compareWinRateText(mine.baseline, baseline)}</em>
      </span>
      {recent10 && mine.recent10 ? (
        <span className="rd-compare-mini">近 10 场：我 {pct(mine.recent10.winRate)} · 对方 {pct(recent10.winRate)}</span>
      ) : null}
    </div>
  ) : null

  return (
    <Panel
      code="M2"
      title="状态走势"
      en="FORM & MOMENTUM"
      className="rd-panel rd-panel-form"
      delay={100}
      meta={
        <span className="rd-meta-mono">
          {rolling.mode === 'line' ? `滚动 ${rolling.windowSize} 场 · 最近 ${rolling.points.length} 个采样点` : `逐局点阵 · ${total} 场`}
        </span>
      }
    >
      {compareStrip}
      {!total ? (
        <div className="cd-empty-mini">当前窗口没有可绘制的走势。</div>
      ) : rolling.mode === 'dots' ? (
        <DotsStrip rolling={rolling} baseline={baseline} />
      ) : (
        <>
          <div className="rd-form-summary">
            <div>
              <span className="rd-field-label">近 10 场</span>
              <b>{recent10.wins} 胜 {recent10.losses} 负</b>
              <small>{pct(recent10.winRate)}</small>
              {mine && mine.recent10 ? (
                <small className="rd-compare-me">我 {mine.recent10.wins} 胜 {mine.recent10.losses} 负 · {pct(mine.recent10.winRate)}</small>
              ) : null}
            </div>
            {recent20 ? (
              <div>
                <span className="rd-field-label">近 20 场</span>
                <b>{recent20.wins} 胜 {recent20.losses} 负</b>
                <small>{pct(recent20.winRate)}</small>
                {mine && mine.recent20 ? (
                  <small className="rd-compare-me">我 {mine.recent20.wins} 胜 {mine.recent20.losses} 负 · {pct(mine.recent20.winRate)}</small>
                ) : null}
              </div>
            ) : null}
            {prev20 ? (
              <div>
                <span className="rd-field-label">再往前 20 场</span>
                <b>{prev20.wins} 胜 {prev20.losses} 负</b>
                <small>{pct(prev20.winRate)}</small>
                {mine && mine.prev20 ? (
                  <small className="rd-compare-me">我 {mine.prev20.wins} 胜 {mine.prev20.losses} 负 · {pct(mine.prev20.winRate)}</small>
                ) : null}
              </div>
            ) : null}
            <div>
              <span className="rd-field-label">当前连续</span>
              <b className={streak?.type === 'win' ? 'is-up' : 'is-down'}>{streak ? `${streak.count} 连${streak.type === 'win' ? '胜' : '败'}` : '—'}</b>
              <small>近 10/20 场与走势共用窗口</small>
              {mine && mine.streak ? (
                <small className="rd-compare-me">
                  我 {mine.streak.count} 连{mine.streak.type === 'win' ? '胜' : '败'}
                </small>
              ) : null}
            </div>
          </div>
          <RollingChart
            rolling={rolling}
            baseline={baseline}
            compare={mine ? { rolling: mine.rolling, baseline: mine.baseline, total: mine.total } : null}
          />
        </>
      )}
      <p className="rd-panel-footnote">
        {rolling.mode === 'line'
          ? `折线为最近最多 60 场内的 ${rolling.windowSize} 场滚动胜率；虚线为 50% 与当前模式个人基线 ${pct(baseline)}。悬停查看窗口起止日期与胜负拆分。`
          : `当前只有 ${total} 场，20 场以内不绘制滚动曲线，避免把单局噪声伪装成趋势。${secondary ? `近 ${secondary.games} 场 ${pct(secondary.winRate)}。` : ''}`}
        {mine ? ' 紫色折线与紫色标记为我的同模式数据，便于与对方直接对比。' : ''}
      </p>
    </Panel>
  )
}
