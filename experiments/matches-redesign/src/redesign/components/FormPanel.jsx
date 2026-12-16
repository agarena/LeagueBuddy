import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtDateTime, fmtMonthDay, pct, compareShort } from '../data.js'
import AnimatedNumber from './AnimatedNumber.jsx'
import Panel from './Panel.jsx'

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

function RollingChart({ rolling, baseline }) {
  const [wrapRef, width] = useElementWidth()
  const [hoverIndex, setHoverIndex] = useState(null)
  const H = 198
  const W = Math.max(360, width || 760)
  const pad = { left: 38, right: 18, top: 16, bottom: 26 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const points = rolling.points
  const { lo, hi } = rolling.domain

  const xOf = (index) => pad.left + (points.length <= 1 ? 0.5 : index / (points.length - 1)) * plotW
  const yOf = (rate) => pad.top + (1 - (rate - lo) / Math.max(0.0001, hi - lo)) * plotH

  const linePath = useMemo(
    () => points.map((point, index) => `${index === 0 ? 'M' : 'L'}${xOf(index).toFixed(1)},${yOf(point.winRate).toFixed(1)}`).join(' '),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, W, lo, hi]
  )
  const areaPath = `${linePath} L ${xOf(points.length - 1).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xOf(0).toFixed(1)},${(pad.top + plotH).toFixed(1)} Z`

  const ticks = [lo, lo + (hi - lo) / 2, hi]
  const baselineY = yOf(baseline)
  const y50 = yOf(0.5)
  const hoverPoint = hoverIndex != null && points[hoverIndex] ? points[hoverIndex] : null
  const hoverX = hoverPoint ? xOf(hoverPoint.index) : 0
  const hoverY = hoverPoint ? yOf(hoverPoint.winRate) : 0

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
        aria-label={`滚动 ${rolling.windowSize} 场胜率走势，共 ${points.length} 个采样点，个人基线 ${pct(baseline)}`}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id="rd-chart-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4fe3c1" stopOpacity="0.28" />
            <stop offset="0.65" stopColor="#4fe3c1" stopOpacity="0.06" />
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
              <text x={pad.left - 8} y={y + 3} textAnchor="end" className="rd-axis-text">
                {Math.round(tick * 100)}%
              </text>
            </g>
          )
        })}

        {Math.abs(baseline - 0.5) > 0.015 ? (
          <line x1={pad.left} y1={y50} x2={W - pad.right} y2={y50} className="rd-chart-50" />
        ) : null}

        <line x1={pad.left} y1={baselineY} x2={W - pad.right} y2={baselineY} className="rd-chart-base" />
        <text x={W - pad.right - 16} y={baselineY - 7} textAnchor="end" className="rd-chart-base-label">
          个人基线 {pct(baseline)}
        </text>

        <path d={areaPath} fill="url(#rd-chart-area)" className="rd-chart-area" />
        <path d={linePath} fill="none" stroke="url(#rd-chart-line)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" pathLength="1" className="rd-chart-line-path" />

        {points.map((point, index) => {
          const isLast = index === points.length - 1
          if (!isLast && index % 4 !== 0) return null
          return (
            <circle
              key={point.index}
              cx={xOf(index)}
              cy={yOf(point.winRate)}
              r={isLast ? 3.6 : 2}
              className={isLast ? 'rd-chart-dot is-last' : 'rd-chart-dot'}
              style={{ animationDelay: `${420 + index * 10}ms` }}
            />
          )
        })}

        {labelIndexes.map((idx, i) => (
          <text
            key={`${idx}-${i}`}
            x={xOf(idx)}
            y={H - 6}
            textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}
            className="rd-axis-text"
          >
            {fmtMonthDay(points[idx].creation)}
          </text>
        ))}

        {hoverPoint ? (
          <g className="rd-chart-hover" pointerEvents="none">
            <line x1={hoverX} y1={pad.top} x2={hoverX} y2={pad.top + plotH} className="rd-chart-crosshair" />
            <circle cx={hoverX} cy={hoverY} r="8" className="rd-chart-hover-halo" />
            <circle cx={hoverX} cy={hoverY} r="3.6" className="rd-chart-hover-dot" />
          </g>
        ) : null}

        <rect
          x={pad.left}
          y={pad.top}
          width={plotW}
          height={plotH}
          fill="transparent"
          className="rd-chart-hit"
          onPointerMove={handleMove}
        />
      </svg>

      {hoverPoint ? (
        <div
          className="rd-chart-tip"
          style={{
            left: `${Math.min(88, Math.max(12, (hoverX / W) * 100))}%`,
            top: `${Math.max(2, Math.min(H - 76, hoverY - 78))}px`,
          }}
        >
          <div className="rd-chart-tip-head">
            <span>
              {fmtMonthDay(hoverPoint.fromCreation)} — {fmtMonthDay(hoverPoint.creation)}
            </span>
            <b className={hoverPoint.winRate >= baseline ? 'is-up' : 'is-down'}>{pct(hoverPoint.winRate)}</b>
          </div>
          <div className="rd-chart-tip-sub">
            近 {hoverPoint.games} 场 · {hoverPoint.wins} 胜 {hoverPoint.losses} 负 ·{' '}
            <em className={hoverPoint.winRate >= baseline ? 'is-up' : 'is-down'}>
              较基线{compareShort((hoverPoint.winRate - baseline) * 100)}
            </em>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function DotsStrip({ rolling }) {
  return (
    <div className="rd-dots-wrap">
      <div className="rd-dots-head">
        <span>最近 {rolling.total} 场逐局结果</span>
        <span className="rd-dots-dir">旧 → 新</span>
      </div>
      <div className="rd-dots" style={{ gridTemplateColumns: `repeat(${rolling.dots.length}, minmax(0, 1fr))` }}>
        {rolling.dots.map((dot, index) => (
          <span
            key={`${dot.creation}-${index}`}
            className={`rd-result-dot ${dot.win ? 'is-win' : 'is-loss'}`}
            style={{ '--rd-i': index }}
            title={`${fmtDateTime(dot.creation)} · ${dot.win ? '胜' : '负'}`}
          >
            {dot.win ? '胜' : '负'}
          </span>
        ))}
      </div>
      <div className="rd-dots-foot">
        <span>
          <i className="dot-win" /> {rolling.dots.filter((d) => d.win).length} 胜
        </span>
        <span>
          <i className="dot-loss" /> {rolling.dots.filter((d) => !d.win).length} 负
        </span>
        <span className="rd-dots-note">样本不足 20 场，不绘制滚动胜率曲线</span>
      </div>
    </div>
  )
}

export default function FormPanel({ dash }) {
  const { rolling, baseline, recent10, recent20, prev20, streak, gamesAll, total } = dash
  const recent5 = useMemo(() => {
    const list = gamesAll.slice(0, 5)
    const wins = list.filter((game) => game.win).length
    return { games: list.length, wins, losses: list.length - wins, winRate: list.length ? wins / list.length : null }
  }, [gamesAll])

  const secondary = recent20 || recent5
  const secondaryLabel = recent20 ? '近 20 场' : '近 5 场'

  const toneOf = (rate) => {
    if (rate == null) return 'flat'
    if (rate > baseline + 0.012) return 'up'
    if (rate < baseline - 0.012) return 'down'
    return 'flat'
  }

  const stats = [
    {
      label: '近 10 场',
      value: recent10.winRate,
      suffix: '%',
      sub: `${recent10.wins} 胜 ${recent10.losses} 负`,
      tone: toneOf(recent10.winRate),
      delay: 140,
    },
    {
      label: secondaryLabel,
      value: secondary.winRate,
      suffix: '%',
      sub: `${secondary.wins} 胜 ${secondary.losses} 负`,
      tone: toneOf(secondary.winRate),
      delay: 220,
    },
    {
      label: '当前连势',
      value: null,
      text: `${streak ? streak.count : 0} ${streak?.type === 'win' ? '连胜' : '连败'}`,
      sub: streak?.type === 'win' ? 'WIN STREAK' : 'LOSS STREAK',
      tone: streak?.type === 'win' ? 'up' : 'down',
      delay: 300,
    },
  ]
  if (prev20 && recent20) {
    stats.push({
      label: '前 20 场',
      value: prev20.winRate,
      suffix: '%',
      sub: `${prev20.wins} 胜 ${prev20.losses} 负`,
      tone: 'flat',
      delay: 380,
    })
  }

  return (
    <Panel
      code="M2"
      title="状态走势"
      en="FORM CURVE"
      className="rd-panel-form"
      delay={140}
      meta={
        <>
          <span className="rd-chip is-line">{rolling.mode === 'line' ? `ROLLING ${rolling.windowSize}` : 'RESULT STRIP'}</span>
          <span className="rd-meta-mono">{total >= 20 ? `最近 ${rolling.sourceGames} 场` : `${total} 场样本`}</span>
        </>
      }
    >
      <div className={'rd-form-stats' + (stats.length === 3 ? ' is-3' : '')}>
        {stats.map((item) => (
          <div className={`rd-form-stat is-${item.tone}`} key={item.label}>
            <span className="rd-field-label">{item.label}</span>
            <div className="rd-form-stat-val">
              {item.text ? (
                item.text
              ) : (
                <>
                  <AnimatedNumber
                    value={(item.value || 0) * 100}
                    duration={720}
                    delay={item.delay}
                    format={(v) => v.toFixed(1)}
                  />
                  <em>{item.suffix}</em>
                </>
              )}
            </div>
            <span className="rd-form-stat-sub">{item.sub}</span>
          </div>
        ))}
      </div>

      {rolling.mode === 'line' ? (
        <div className="rd-chart-shell">
          <RollingChart rolling={rolling} baseline={baseline} />
          <div className="rd-chart-foot">
            <span>
              <i className="rd-legend-line" /> 滚动 {rolling.windowSize} 场胜率
            </span>
            <span>
              <i className="rd-legend-base" /> 个人基线 {pct(baseline)}
            </span>
            {prev20 && recent20 ? (
              <span className="rd-chart-delta">
                近 20 场较前 20 场{' '}
                <b className={recent20.winRate >= prev20.winRate ? 'is-up' : 'is-down'}>
                  {compareShort((recent20.winRate - prev20.winRate) * 100)}
                </b>
              </span>
            ) : null}
          </div>
        </div>
      ) : (
        <DotsStrip rolling={rolling} />
      )}
    </Panel>
  )
}
