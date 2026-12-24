import { Panel, StatusChip } from '../deck/index.js'
import { pct, comparePoints } from '../../lib/matchDeck.js'
import { summonerNameText, useShowSummonerName } from '../../lib/nameVisibility.js'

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
  const showName = useShowSummonerName()
  const { teammates } = dash
  const rows = teammates.all || []
  const friendsSource = teammates.friendsSource || 'none'
  const friendsUnavailable = friendsSource === 'none'
  const friendsCount = Number(teammates.friendCount) || 0
  const progress = teammateSync?.progress || null
  const busy = !!teammateSync?.busy
  const progressText = busy
    ? progress
      ? progress.stage === 'teammate-start'
        ? `正在拉取 ${progress.name ? summonerNameText(showName, progress.name, '', progress.puuid || progress.name) : '常驻队友'} 的单排数据…`
        : progress.stage === 'teammate-done'
          ? `${progress.name ? summonerNameText(showName, progress.name) : '常驻队友'}：${progress.soloGames} 场单排已更新`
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
          <span className="rd-meta-mono">客户端好友 {friendsCount} 人 · 同队 ≥{teammates.minDuoGames} 场 {teammates.qualifiedCount} 人</span>
          {onSyncTeammates ? (
            <button type="button" className="btn ghost rd-mini-btn" onClick={() => onSyncTeammates(false)} disabled={busy || !rows.length}>
              {busy ? <span className="spin" /> : null} {busy ? '同步中…' : '补全单排数据'}
            </button>
          ) : null}
        </div>
      }
    >
      <div className="rd-duo-head-note">
        <span>常驻队友 = 客户端好友列表中，当前模式与你同队 ≥{teammates.minDuoGames} 场的好友；非好友不参与统计。</span>
        <span>标签按“好友单排胜率 − 与我同队胜率”比较，差值严格超过 1 个百分点才标「内鬼」或「混子」；其余不标。</span>
      </div>

      {teammateSync?.error ? <div className="rd-notice is-error">单排数据同步失败：{teammateSync.error}</div> : null}
      {progressText ? <div className="rd-duo-progress" role="status"><span className="spin" /> {progressText}</div> : null}

      {rows.length ? (
        <>
          <div className="rd-duo-table" role="table" aria-label="常驻队友同队与单排对比">
            <div className="rd-duo-row is-head" role="row">
              <span role="columnheader">好友</span>
              <span role="columnheader">与我同队</span>
              <span role="columnheader">好友单排</span>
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
                      <b title={showName ? row.name : '召唤师名已隐藏'}>{summonerNameText(showName, row.name || row.gameName || String(row.puuid).slice(0, 8), '', row.puuid || row.name)}</b>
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
            <span>共 {teammates.qualifiedCount} 名常驻好友全部展示，不截断。</span>
            {teammates.excludedCount > 0 ? <span>另有 {teammates.excludedCount} 名好友同队不足 {teammates.minDuoGames} 场未入列。</span> : null}
            {friendsSource === 'cache' ? <span>好友列表来自上次缓存。</span> : null}
          </div>
        </>
      ) : (
        <div className="rd-duo-empty">
          <span className="rd-empty-mark">∅</span>
          <div>
            {friendsUnavailable ? (
              <>
                <b>好友列表暂不可用，无法按好友口径统计</b>
                <span>连接英雄联盟客户端并打开战绩页后会读取好友列表；离线时使用上次缓存。</span>
              </>
            ) : (
              <>
                <b>当前模式没有同队 ≥{teammates.minDuoGames} 场的常驻好友</b>
                <span>{teammates.excludedCount > 0 ? `另有 ${teammates.excludedCount} 名好友同队 1–${teammates.minDuoGames - 1} 场，样本过滤后不列出。` : `客户端好友 ${friendsCount} 人里，当前模式还没有人与你同队达到 ${teammates.minDuoGames} 场；同步更多对局后再查看。`}</span>
              </>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}
