import { pct } from '../data.js'
import Panel from './Panel.jsx'

export default function TeammatesPanel({ dash }) {
  const { teammates, total, baseline } = dash
  const maxShare = Math.max(0.0001, ...teammates.top.map((row) => row.share))

  return (
    <Panel
      code="M5"
      title="常驻队友"
      en="RECURRING DUOS"
      className="rd-panel-duos"
      delay={380}
      meta={
        <>
          <span className="rd-chip is-line">同队 ≥5 场</span>
          <span className="rd-meta-mono">按同队场次排序 · 前 4</span>
        </>
      }
    >
      {teammates.top.length ? (
        <div className="rd-duo-grid">
          {teammates.top.map((row, index) => {
            const tone = row.delta > 1 ? 'up' : row.delta < -1 ? 'down' : 'flat'
            return (
              <div className="rd-duo-card" key={row.puuid} style={{ '--rd-i': index }}>
                <div className="rd-duo-head">
                  <span className="rd-duo-rank">{String(index + 1).padStart(2, '0')}</span>
                  <div className="rd-duo-name">
                    <b title={row.displayName}>{row.name}</b>
                    <span>{row.tag}</span>
                  </div>
                  <span className={`rd-chip ${row.level === 'stable' ? 'is-ok' : 'is-warn'}`}>
                    {row.level === 'stable' ? '稳定' : '参考'}
                  </span>
                </div>
                <div className="rd-duo-body">
                  <div className="rd-duo-metric">
                    <label>同队场次</label>
                    <b>{row.games}</b>
                    <small>场 · 占本模式 {pct(row.share)}</small>
                  </div>
                  <div className="rd-duo-metric">
                    <label>同队胜率</label>
                    <b className={`is-${tone}`}>{pct(row.winRate)}</b>
                    <small
                      className={`is-${tone}`}
                      title={`个人基线 ${pct(baseline)} · 同队胜率 ${pct(row.winRate)}`}
                    >
                      {Math.abs(row.delta) < 0.05
                        ? '与基线持平'
                        : `较基线${row.delta > 0 ? '高' : '低'}${Math.abs(row.delta).toFixed(1)}个百分点`}
                    </small>
                  </div>
                </div>
                <div className="rd-duo-bar" aria-hidden="true">
                  <i style={{ width: `${(row.share / maxShare) * 100}%` }} />
                </div>
              </div>
            )
          })}
          <div className="rd-duo-summary" style={{ '--rd-i': teammates.top.length }}>
            <span className="rd-field-label">筛选结果</span>
            <div className="rd-duo-summary-main">
              <b>{teammates.qualifiedCount}</b>
              <span>人达到同队 ≥5 场</span>
            </div>
            <small>
              其余 {teammates.otherPlayers} 人同队 1–4 场未列出 · 同队玩家共 {teammates.totalPlayers} 人
            </small>
            <div className="rd-duo-summary-base">
              <span>个人基线</span>
              <b>{pct(baseline)}</b>
              <em>{total} 场</em>
            </div>
          </div>
        </div>
      ) : (
        <div className="rd-duo-empty">
          <span className="rd-empty-mark">∅</span>
          <div>
            <b>当前模式没有同队 ≥5 场的常驻队友</b>
            <span>共 {teammates.totalPlayers} 名同队玩家，均为 1–4 场临时同队；样本过滤后不展示路人列表。</span>
          </div>
        </div>
      )}
    </Panel>
  )
}
