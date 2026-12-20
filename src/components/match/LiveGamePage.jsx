import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StateView } from '../deck/index.js'
import { IconRefresh } from '../Icon.jsx'
import { championIconUrl, loadLiveGame, positionLabel, queueLabel } from '../../lib/matchStats.js'
import {
  championMeta,
  formatClockTime,
  historyChampions,
  historyCountLabel,
  liveEmptyCopy,
  liveStageLabel,
  liveStageTone,
  playerDisplayName,
  playerPositionText,
  playerRankRows,
  recentMatchRows,
  teamWinRateTone,
} from '../../lib/liveGame.js'
import { pct } from '../../lib/matchDeck.js'
import { HIDDEN_SUMMONER_NAME, useShowSummonerName } from '../../lib/nameVisibility.js'

function ChampImg({ assets, championId, size = 40, className = '', ring = '' }) {
  const candidates = useMemo(() => {
    if (!assets) return []
    const list = [
      assets.champions && assets.champions[championId] && assets.champions[championId].icon,
      championIconUrl(championId),
    ].filter(Boolean)
    return [...new Set(list)]
  }, [assets, championId])
  const [index, setIndex] = useState(0)
  useEffect(() => {
    setIndex(0)
  }, [championId])
  const style = { width: size, height: size }
  if (!championId || !candidates.length || index >= candidates.length) {
    return (
      <span
        className={`rd-live-art rd-live-art-fallback ${className}`.trim()}
        style={style}
        aria-hidden="true"
      >
        <i />
      </span>
    )
  }
  return (
    <img
      className={`rd-live-art ${ring ? `is-${ring}` : ''} ${className}`.trim()}
      style={style}
      src={candidates[index]}
      alt=""
      draggable={false}
      onError={() => setIndex((value) => value + 1)}
    />
  )
}

function RankRow({ player }) {
  const rows = playerRankRows(player)
  return (
    <div className="rd-live-ranks">
      {rows.map((row) => (
        <span key={row.key} className={'rd-live-rank' + (row.empty ? ' is-empty' : '') + (row.tier ? ` tier-${row.tier.toLowerCase()}` : '')}>
          <label>{row.label}</label>
          <b>{row.text}</b>
        </span>
      ))}
    </div>
  )
}

function ChampionUsage({ player, assets }) {
  const history = player.history
  const rows = historyChampions(history, assets, 5)
  if (!rows.length) return null
  return (
    <div className="rd-live-champs" aria-label="常用英雄">
      {rows.map((row) => (
        <span
          key={row.championId}
          className={'rd-live-champ-chip' + (Number(row.championId) === Number(player.championId) ? ' is-current' : '')}
          title={`${row.name} · ${row.games} 场 · 胜率 ${pct(row.winRate)}`}
        >
          <ChampImg assets={assets} championId={row.championId} size={24} ring={row.tone} />
        </span>
      ))}
    </div>
  )
}

function RecentMatches({ player, assets }) {
  const history = player.history
  const rows = useMemo(() => recentMatchRows(history, assets, 5), [history, assets])
  if (!history || history.error && !history.count) {
    return (
      <div className="rd-live-recent-empty">
        {history && history.error ? '近期战绩无法加载' : '近期战绩加载中…'}
      </div>
    )
  }
  if (!rows.length) {
    return <div className="rd-live-recent-empty">{historyCountLabel(history)}</div>
  }
  return (
    <div className="rd-live-recent" aria-label="近期对局">
      {rows.map((row) => (
        <div
          key={row.key}
          className={'rd-live-match' + (row.neutral ? ' is-neutral' : row.win ? ' is-win' : ' is-loss')}
          title={`${row.queue} · ${row.time} · ${row.kda}`}
        >
          <ChampImg assets={assets} championId={row.championId} size={22} />
          <div className="rd-live-match-info">
            <b>{row.queue}</b>
            <small>{row.time}</small>
          </div>
          <span className="rd-live-match-kda">{row.kdaShort}</span>
          <em className="rd-live-match-result">{row.resultLabel}</em>
        </div>
      ))}
    </div>
  )
}

function PlayerCard({ player, assets, index = 0 }) {
  const showName = useShowSummonerName()
  const isSelf = !!player.isSelf
  const rawName = playerDisplayName(player)
  const name = player.hidden ? rawName : (showName ? rawName : HIDDEN_SUMMONER_NAME)
  const champ = championMeta(assets, player.championId)
  const posText = playerPositionText(player, player.history)
  const history = player.history
  const tone = teamWinRateTone(history && history.winRate)

  return (
    <article
      className={
        'rd-live-card' +
        (isSelf ? ' is-self' : '') +
        (player.hidden ? ' is-hidden' : '')
      }
      style={{ '--rd-i': index }}
    >
      <header className="rd-live-card-head">
        <div className="rd-live-champ">
          <ChampImg assets={assets} championId={player.championId} size={42} />
          {player.level ? <span className="rd-live-level">{player.level}</span> : null}
        </div>
        <div className="rd-live-name-wrap">
          <b className="rd-live-name" title={name}>
            {name}
            {isSelf ? <em className="rd-live-self">自己</em> : null}
          </b>
          <span className="rd-live-champ-name" title={champ.name}>
            {champ.name}
            {player.position ? ` · ${positionLabel(player.position) || player.position}` : ''}
            {player.isAutofilled ? ' · 补位' : ''}
          </span>
        </div>
      </header>

      {player.hidden ? (
        <div className="rd-live-hidden-note">
          选人阶段对手信息被隐藏
          <small>进入对局后会自动显示召唤师名、段位与近期战绩。</small>
        </div>
      ) : (
        <>
          <RankRow player={player} />
          <div className="rd-live-stats">
            <div className="rd-live-stat">
              <small>近期胜率</small>
              <b className={`is-${tone}`}>
                {history && history.winRate != null ? pct(history.winRate) : '—'}
              </b>
              <em>{history && history.count ? `${history.count} 场` : history && history.error ? '加载失败' : '—'}</em>
            </div>
            <div className="rd-live-stat">
              <small>场均 KDA</small>
              <b>{history && history.count ? Number(history.avgKda || 0).toFixed(2) : '—'}</b>
              <em>
                {history && history.count
                  ? `${Number(history.kills || 0).toFixed(1)} / ${Number(history.deaths || 0).toFixed(1)} / ${Number(history.assists || 0).toFixed(1)}`
                  : '—'}
              </em>
            </div>
          </div>
          {posText ? <div className="rd-live-pos">{posText}</div> : null}
          <ChampionUsage player={player} assets={assets} />
          <RecentMatches player={player} assets={assets} />
        </>
      )}
    </article>
  )
}

function TeamBlock({ team, assets }) {
  const tone = teamWinRateTone(team.summary && team.summary.winRate)
  return (
    <section className={`rd-live-team is-${team.side}`} data-side-color={team.sideColor || 'blue'}>
      <header className="rd-live-team-head">
        <span className="rd-live-side-dot" aria-hidden="true" />
        <h2>{team.label}</h2>
        <span className="rd-live-team-count">{team.players.length} 人</span>
        <div className="rd-live-team-metrics">
          <span>队伍胜率 <b className={`is-${tone}`}>{team.summary && team.summary.winRate != null ? pct(team.summary.winRate) : '—'}</b></span>
          <span>平均 KDA <b>{team.summary && team.summary.avgKda != null ? Number(team.summary.avgKda).toFixed(2) : '—'}</b></span>
        </div>
      </header>
      <div className="rd-live-team-grid">
        {team.players.map((player, index) => (
          <PlayerCard key={player.puuid || `${team.key}-${player.cellId || player.championId}`} player={player} assets={assets} index={index} />
        ))}
      </div>
    </section>
  )
}

export default function LiveGamePage({ client, connected = false, active = false, assets = null, loadCount = 20 }) {
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const requestRef = useRef(0)
  const activeRef = useRef(active)
  const connectedRef = useRef(connected)
  const dataRef = useRef(null)
  activeRef.current = active
  connectedRef.current = connected
  dataRef.current = data

  const load = useCallback(async (silent = false) => {
    if (!client || typeof client.matchLive !== 'function' || !connectedRef.current) return
    const requestId = ++requestRef.current
    if (!silent || !dataRef.current) {
      if (!dataRef.current) setStatus('loading')
      else setRefreshing(true)
    }
    setError('')
    try {
      const result = await loadLiveGame(client, { count: loadCount })
      if (requestId !== requestRef.current) return
      if (result) setData(result)
      setStatus('success')
    } catch (err) {
      if (requestId !== requestRef.current) return
      setError(err.message || '当前对局读取失败')
      setStatus(dataRef.current ? 'success' : 'error')
    } finally {
      if (requestId === requestRef.current) setRefreshing(false)
    }
  }, [client, loadCount])

  useEffect(() => {
    if (!connected) {
      setData(null)
      setStatus('idle')
      setError('')
      return
    }
    if (active) load(!!dataRef.current)
  }, [connected, active, load, loadCount])

  useEffect(() => {
    if (!client || typeof client.onMatchLiveEvent !== 'function') return undefined
    let timer = null
    const off = client.onMatchLiveEvent(() => {
      if (!activeRef.current || !connectedRef.current) return
      clearTimeout(timer)
      timer = setTimeout(() => load(true), 320)
    })
    return () => {
      clearTimeout(timer)
      if (typeof off === 'function') off()
    }
  }, [client, load])

  useEffect(() => {
    if (!active || !connected) return undefined
    const timer = setInterval(() => {
      if (activeRef.current) load(true)
    }, 6000)
    return () => clearInterval(timer)
  }, [active, connected, load])

  const view = data && (data.connected || data.stage === 'disconnected') ? data : null
  const stageLabel = liveStageLabel(view)
  const stageTone = liveStageTone(view)
  const teams = (view && Array.isArray(view.teams)) ? view.teams : []
  const hasTeams = teams.some((team) => Array.isArray(team.players) && team.players.length > 0)
  if (!connected && !view) {
    return (
      <div className="rd-live-page">
        <StateView
          title="客户端未连接"
          hint="请先启动英雄联盟客户端并登录到大厅；连接建立后这里会自动读取当前对局。"
        />
      </div>
    )
  }

  if (status === 'error' && !view) {
    return (
      <div className="rd-live-page">
        <StateView
          tone="error"
          title="当前对局读取失败"
          hint={error || '未知错误'}
          action={<button type="button" className="btn" onClick={() => load(false)}>重试</button>}
        />
      </div>
    )
  }

  if (!view) {
    return (
      <div className="rd-live-page">
        <StateView title="正在读取当前对局" hint="会按大厅、英雄选择、对局中三个阶段自动显示双方阵容与玩家近期战绩。" />
      </div>
    )
  }

  const empty = liveEmptyCopy(view || { stage: connected ? 'idle' : 'disconnected' })
  const gameInfo = (view && view.gameInfo) || {}
  const queueName = gameInfo.queueId ? queueLabel(gameInfo.queueId) : ''
  const summary = (view && view.summary) || {}

  return (
    <div className="rd-live-page">
      <section className="rd-scope rd-live-head" aria-label="当前对局概况">
        <div className="rd-live-head-main">
          <div>
            <div className="cd-eyebrow">
              <i className="cd-eyebrow-tick" aria-hidden="true" />
              LIVE GAME <em>//</em> ONGOING
            </div>
            <div className="rd-live-head-title">
              <span className={'rd-live-stage-chip is-' + stageTone}>
                <i aria-hidden="true" /> {stageLabel}
              </span>
              {queueName ? <b>{queueName}</b> : null}
              {gameInfo.gameId ? <em>GAME #{gameInfo.gameId}</em> : null}
            </div>
            <p className="cd-page-sub rd-scope-desc">
              与原客户端同步识别大厅、英雄选择、对局中与结算阶段；每名玩家展示召唤师等级、单双 / 灵活段位、近期胜率与 KDA、常用英雄与最近对局。
            </p>
          </div>
          <div className="rd-scope-actions rd-live-actions">
            {summary.allyWinRate != null || summary.allyKda != null ? (
              <div className="rd-live-ally-sum">
                <span>我方平均胜率 <b className={teamWinRateTone(summary.allyWinRate) === 'up' ? 'is-up' : 'is-down'}>{pct(summary.allyWinRate)}</b></span>
                <span>平均 KDA <b>{summary.allyKda != null ? Number(summary.allyKda).toFixed(2) : '—'}</b></span>
              </div>
            ) : null}
            <button type="button" className="btn primary" onClick={() => load(false)} disabled={!connected || refreshing}>
              {refreshing ? <span className="spin" aria-label="刷新中" /> : <IconRefresh size={14} />}
              {refreshing ? '刷新中…' : '刷新对局'}
            </button>
          </div>
        </div>
        <div className="rd-live-meta-strip">
          <span>最近更新 <b>{view && view.fetchedAt ? formatClockTime(view.fetchedAt) : '—'}</b></span>
          <span>玩家 <b>{summary.playerCount ?? 0}</b> 人</span>
          <span>阶段 <b>{view && (view.phase || '—')}</b></span>
          {view && view.handoff ? <span className="is-amber">已沿用选人阶段阵容，等待对局会话就绪</span> : null}
          {view && summary.hasHiddenPlayers ? <span>选人阶段部分对手信息由客户端隐藏</span> : null}
        </div>
      </section>

      {error ? <div className="rd-notice is-error" role="alert">刷新当前对局失败：{error}</div> : null}

      {!view || !hasTeams ? (
        <div className="rd-live-empty-wrap">
          <StateView title={empty.title} hint={empty.hint} />
        </div>
      ) : (
        <div className="rd-live-teams">
          {teams.map((team) => (
            <TeamBlock key={team.key} team={team} assets={assets} />
          ))}
        </div>
      )}
    </div>
  )
}
