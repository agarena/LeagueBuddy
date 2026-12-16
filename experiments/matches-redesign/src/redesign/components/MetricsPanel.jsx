import { pct, compareShort } from '../data.js'
import AnimatedNumber from './AnimatedNumber.jsx'
import Panel from './Panel.jsx'

export default function MetricsPanel({ dash }) {
  const { baseline, summary, sampleLevel, kdaRatio, avgKp } = dash
  const delta50 = (baseline - 0.5) * 100
  const tone = delta50 > 0.05 ? 'up' : delta50 < -0.05 ? 'down' : 'flat'
  const winShare = Math.max(0.02, Math.min(0.98, baseline))

  return (
    <Panel
      code="M1"
      title="核心指标"
      en="CORE READOUTS"
      className="rd-panel-metrics"
      delay={60}
      meta={
        <>
          <span className={`rd-chip is-${sampleLevel.key}`}>{sampleLevel.label}</span>
          <span className="rd-meta-mono">BASELINE {pct(baseline)}</span>
        </>
      }
    >
      <div className="rd-winrate-block">
        <div className="rd-winrate-head">
          <div>
            <span className="rd-field-label">总体胜率</span>
            <div className="rd-winrate-value">
              <AnimatedNumber value={baseline * 100} duration={820} delay={120} format={(v) => v.toFixed(1)} />
              <span className="rd-unit">%</span>
            </div>
          </div>
          <span className={`rd-delta-chip is-${tone}`}>
            {Math.abs(delta50) < 0.05
              ? '等于 50%'
              : `${delta50 > 0 ? '高于' : '低于'} 50% ${Math.abs(delta50).toFixed(1)} 个百分点`}
          </span>
        </div>

        <div className="rd-winbar" aria-hidden="true">
          <div className="rd-winbar-track">
            <span className="rd-winbar-win" style={{ width: `${winShare * 100}%` }} />
            <span className="rd-winbar-loss" style={{ width: `${(1 - winShare) * 100}%` }} />
            <span className="rd-winbar-tick" />
          </div>
          <div className="rd-winbar-legend">
            <span>
              <i className="dot-win" />
              胜 <b>{summary.wins}</b>
            </span>
            <span className="rd-winbar-50">50%</span>
            <span>
              负 <b>{summary.losses}</b>
              <i className="dot-loss" />
            </span>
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
            <AnimatedNumber value={kdaRatio} duration={760} delay={220} format={(v) => v.toFixed(2)} />
          </div>
          <span className="rd-submetric-en">KDA RATIO</span>
        </div>
        <div className="rd-submetric">
          <div className="rd-submetric-label">
            <span>场均参团率</span>
            <small>KILL PARTICIPATION</small>
          </div>
          <div className="rd-submetric-value">
            <AnimatedNumber value={(avgKp || 0) * 100} duration={760} delay={300} format={(v) => v.toFixed(1)} />
            <em>%</em>
          </div>
          <span className="rd-submetric-en">AVG KP</span>
        </div>
      </div>
    </Panel>
  )
}
