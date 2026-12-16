import { Panel, StatusChip } from '../deck/index.js'
import { pct, comparePoints } from '../../lib/matchDeck.js'

function sampleHint(row) {
  if (row.sampleState === 'pending') return '单排数据待同步'
  if (row.sampleState === 'unavailable') return row.soloError ? `单排数据不可用：${row.soloError}` : '单排数据不可用'
  if (row.sampleState === 'insufficient') return '单排样本不足（0 场）'
  return row.soloStale ? '使用上次缓存（刷新失败）' : ''
}

function LabelTag({ row }) {
  if (row.label === '内鬼') return <StatusChip tone="red">内鬼</StatusChip>
  if (row.label === '混子') return <StatusChip tone="amber">混子</StatusChip>
  if (row.sampleState !== 'ready') return <StatusChip>{row.sampleState === 'pending' ? '待同步' : '样本不足'}</StatusChip>
  return <StatusChip>不标记</StatusChip>
}

export default function TeammatesPanel({ dash, teammateSync, onSyncTeammates }) {
  const { teammates } = dash
  const rows = teammates.all || []
  const progress = teammateSync?.progress || null
  const busy = !!teammateSync?.busy
  const progressText = busy
    ? progress
      ? progress.stage === 'teammate-start'
        ? `正在拉取 ${progress.name || '常驻队友'} 的单排数据…`
        : progress.stage === 'teammate-done'
          ? `${progress.name || '常驻队友'}：${progress.soloGames} 场单排已更新`
          : progress.stage === 'teammates-start'
            ? `准备补全 ${progress.total} 名常驻队友的单排数据（已跳过 ${progress.skipped} 名缓存）…`
            : '正在同步常驻队友单排数据…'
      : '正在同步常驻队友单排数据…'
    : ''

  return (
    <Panel
      code="M5"
      title="常驻队友"
      en="RECURRING DUOS"
      className="rd-panel rd-panel-duos"
      delay={280}
      meta={
        <div className="rd-panel-meta-row">
          <span className="rd-meta-mono">同队 ≥{teammates.minDuoGames} 场 · 共 {teammates.qualifiedCount} 人</span>
          {onSyncTeammates ? (
            <button type="button" className="btn ghost rd-mini-btn" onClick={() => onSyncTeammates(false)} disabled={busy || !rows.length}>
              {busy ? <span className="spin" /> : null} {busy ? '同步中…' : '补全单排数据'}
            </button>
          ) : null}
        </div>
      }
    >
      <div className="rd-duo-head-note">
        <span>常驻队友 = 当前模式与你同队 ≥{teammates.minDuoGames} 场的玩家（不依赖好友关系，全部列出）。</span>
        <span>标签按“队友单排胜率 − 与我同队胜率”比较，差值严格超过 1 个百分点才标「内鬼」或「混子」；其余不标。</span>
      </div>

      {teammateSync?.error ? <div className="rd-notice is-error">单排数据同步失败：{teammateSync.error}</div> : null}
      {progressText ? <div className="rd-duo-progress" role="status"><span className="spin" /> {progressText}</div> : null}

      {rows.length ? (
        <>
          <div className="rd-duo-table" role="table" aria-label="常驻队友同队与单排对比">
            <div className="rd-duo-row is-head" role="row">
              <span role="columnheader">常驻队友</span>
              <span role="columnheader">与我同队</span>
              <span role="columnheader">队友单排</span>
              <span role="columnheader">单排 − 同队</span>
              <span role="columnheader">判定</span>
            </div>
            {rows.map((row) => {
              const hint = sampleHint(row)
              const deltaTone = row.delta == null ? '' : row.delta > 0.0001 ? 'is-up' : row.delta < -0.0001 ? 'is-down' : 'is-flat'
              return (
                <div className={`rd-duo-row${row.label === '内鬼' ? ' is-traitor' : row.label === '混子' ? ' is-fish' : ''}`} role="row" key={row.puuid}>
                  <div className="rd-duo-person" role="cell">
                    <span className="rd-duo-rank">{String(row.rank || 0).padStart(2, '0')}</span>
                    <div>
                      <b title={row.name}>{row.name || row.gameName || String(row.puuid).slice(0, 8)}</b>
                      <small title={hint || `队友单排样本 ${row.soloGames} 场`}>{hint || `单排样本 ${row.soloGames} 场`}</small>
                    </div>
                  </div>
                  <div className="rd-duo-stat" role="cell">
                    <b>{row.duoGames} 场</b>
                    <span>{pct(row.duoWinRate)} 胜率</span>
                  </div>
                  <div className="rd-duo-stat" role="cell">
                    {row.sampleState === 'ready' ? (
                      <>
                        <b>{row.soloGames} 场</b>
                        <span>{pct(row.soloWinRate)} 胜率</span>
                      </>
                    ) : (
                      <>
                        <b>—</b>
                        <span>{row.sampleState === 'pending' ? '待同步' : row.sampleState === 'unavailable' ? '不可用' : '样本不足'}</span>
                      </>
                    )}
                  </div>
                  <div className={`rd-duo-delta ${deltaTone}`} role="cell">
                    {row.delta == null ? '—' : comparePoints(row.delta)}
                  </div>
                  <div className="rd-duo-verdict" role="cell">
                    <LabelTag row={row} />
                  </div>
                </div>
              )
            })}
          </div>
          <div className="rd-duo-foot">
            <span>共 {teammates.qualifiedCount} 名合格常驻队友全部展示，不截断。</span>
            {teammates.excludedCount > 0 ? <span>另有 {teammates.excludedCount} 名同队不足 {teammates.minDuoGames} 场的玩家未入列。</span> : null}
          </div>
        </>
      ) : (
        <div className="rd-duo-empty">
          <span className="rd-empty-mark">∅</span>
          <div>
            <b>当前模式没有同队 ≥{teammates.minDuoGames} 场的常驻队友</b>
            <span>{teammates.excludedCount > 0 ? `另有 ${teammates.excludedCount} 名同队 1–${teammates.minDuoGames - 1} 场的临时队友，样本过滤后不列出。` : '同步更多对局后再查看。'}</span>
          </div>
        </div>
      )}
    </Panel>
  )
}
