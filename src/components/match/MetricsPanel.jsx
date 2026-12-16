import { AnimatedNumber, Panel } from '../deck/index.js'
import { pct, comparePoints } from '../../lib/matchDeck.js'

export default function MetricsPanel({ dash }) {
  const { baseline, summary, total, kdaRatio, avgKp, avgDamageShare } = dash
  const delta50 = baseline - 0.5
  const tone = delta50 > 0.0005 ? 'up' : delta50 < -0.0005 ? 'down' : 'flat'
  const winShare = Math.max(0.02, Math.min(0.98, baseline))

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
          <span className={`rd-delta-chip is-${tone}`}>
            {tone === 'flat' ? '等于 50%' : `${delta50 > 0 ? '高于' : '低于'} 50% ${Math.abs(delta50 * 100).toFixed(1)} 个百分点`}
          </span>
        </div>

        <div className="rd-winbar" aria-hidden="true">
          <div className="rd-winbar-track">
            <span className="rd-winbar-win" style={{ width: `${winShare * 100}%` }} />
            <span className="rd-winbar-loss" style={{ width: `${(1 - winShare) * 100}%` }} />
            <span className="rd-winbar-tick" />
          </div>
          <div className="rd-winbar-legend">
            <span><i className="rd-dot-win" /> 胜 <b>{summary.wins ?? 0}</b></span>
            <span className="rd-winbar-50">50%</span>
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
        </div>
      </div>
      <p className="rd-panel-footnote">胜率以当前模式窗口的 {total} 场有效对局为分母；胜/负拆分只在这里展示一次。相对基线差值统一写作“个百分点”。</p>
    </Panel>
  )
}
