import { AnimatedNumber, Panel } from '../deck/index.js'
import { pct, comparePoints, compareWinRateText } from '../../lib/matchDeck.js'

export default function MetricsPanel({ dash, compare = null }) {
  const { baseline, summary, total, kdaRatio, avgKp, avgDamageShare } = dash
  const mine = compare && Number(compare.total) > 0 ? compare : null
  const delta50 = baseline - 0.5
  const tone = delta50 > 0.0005 ? 'up' : delta50 < -0.0005 ? 'down' : 'flat'
  const winShare = Math.max(0.02, Math.min(0.98, baseline))
  const myShare = mine ? Math.max(0.02, Math.min(0.98, mine.baseline)) : null
  const mineKda = mine ? Number(mine.kdaRatio).toFixed(2) : ''
  const mineKp = mine && mine.avgKp != null ? pct(mine.avgKp) : '—'
  const mineDamage = mine && mine.avgDamageShare != null ? pct(mine.avgDamageShare) : '—'

  return (
    <Panel
      code="M1"
      title="核心指标"
      en="CORE READOUTS"
      className="rd-panel rd-panel-metrics"
      delay={40}
      meta={<span className="rd-meta-mono">窗口基准 {pct(baseline)} · {total} 场</span>}
    >
      <div className="rd-winrate-block">
        <div className="rd-winrate-head">
          <div>
            <span className="rd-field-label">总体胜率</span>
            <div className="rd-winrate-value">
              <AnimatedNumber value={baseline * 100} duration={720} format={(v) => v.toFixed(1)} />
              <span className="rd-unit">%</span>
            </div>
          </div>
          <div className="rd-winrate-chips">
            <span className={`rd-delta-chip is-${tone}`}>
              {tone === 'flat' ? '等于 50%' : `${delta50 > 0 ? '高于' : '低于'} 50% ${Math.abs(delta50 * 100).toFixed(1)} 个百分点`}
            </span>
            {mine ? (
              <span className="rd-compare-chip is-me" title={`我同模式胜率 ${pct(mine.baseline)}（${mine.total} 场）`}>
                <i className="rd-compare-dot" aria-hidden="true" />
                我 <b>{pct(mine.baseline)}</b>
                <em>{compareWinRateText(mine.baseline, baseline)}</em>
              </span>
            ) : null}
          </div>
        </div>

        <div className="rd-winbar">
          <div className="rd-winbar-track-wrap">
            <div className="rd-winbar-track" aria-hidden="true">
              <span className="rd-winbar-win" style={{ width: `${winShare * 100}%` }} />
              <span className="rd-winbar-loss" style={{ width: `${(1 - winShare) * 100}%` }} />
              <span className="rd-winbar-tick" />
            </div>
            {mine ? (
              <span
                className="rd-winbar-me"
                style={{ left: `${myShare * 100}%` }}
                title={`我的同模式胜率 ${pct(mine.baseline)}`}
                aria-hidden="true"
              >
                <i />
              </span>
            ) : null}
          </div>
          <div className="rd-winbar-legend">
            <span><i className="rd-dot-win" /> 胜 <b>{summary.wins ?? 0}</b></span>
            <span className="rd-winbar-mid">
              <span className="rd-winbar-50">50%</span>
              {mine ? <span className="rd-winbar-me-legend"><i aria-hidden="true" />我</span> : null}
            </span>
            <span>负 <b>{summary.losses ?? 0}</b> <i className="rd-dot-loss" /></span>
          </div>
        </div>
      </div>

      <div className="rd-metrics-sub">
        <div className="rd-submetric">
          <div className="rd-submetric-label">
            <span>KDA 比值</span>
            <small>Σ(K+A) / ΣD</small>
          </div>
          <div className="rd-submetric-value">
            <AnimatedNumber value={kdaRatio} duration={680} format={(v) => v.toFixed(2)} />
          </div>
          <span className="rd-submetric-en">KDA RATIO</span>
          {mine ? <span className="rd-submetric-me">我 <b>{mineKda}</b></span> : null}
        </div>
        <div className="rd-submetric">
          <div className="rd-submetric-label">
            <span>场均参团率</span>
            <small>KILL PARTICIPATION</small>
          </div>
          <div className="rd-submetric-value">
            {avgKp == null ? '—' : <><AnimatedNumber value={avgKp * 100} duration={680} format={(v) => v.toFixed(1)} /><em>%</em></>}
          </div>
          <span className="rd-submetric-en">AVG KP</span>
          {mine ? <span className="rd-submetric-me">我 <b>{mineKp}</b></span> : null}
        </div>
        <div className="rd-submetric">
          <div className="rd-submetric-label">
            <span>场均伤害占比</span>
            <small>DAMAGE SHARE</small>
          </div>
          <div className="rd-submetric-value">
            {avgDamageShare == null ? '—' : <><AnimatedNumber value={avgDamageShare * 100} duration={680} format={(v) => v.toFixed(1)} /><em>%</em></>}
          </div>
          <span className="rd-submetric-en">AVG DAMAGE</span>
          {mine ? <span className="rd-submetric-me">我 <b>{mineDamage}</b></span> : null}
        </div>
      </div>
      <p className="rd-panel-footnote">
        胜率以当前模式窗口的 {total} 场有效对局为分母；胜/负拆分只在这里展示一次。相对基线差值统一写作“个百分点”。
        {mine ? ' 紫色标记为我的同模式数据，便于直接对比。' : ''}
      </p>
    </Panel>
  )
}
