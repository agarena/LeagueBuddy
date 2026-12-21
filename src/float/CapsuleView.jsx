import React, { useEffect, useMemo, useState } from 'react'

function champIconCandidates(id) {
  if (!id) return []
  return [
    `lcu://lol-game-data/assets/v1/champion-icons/${id}.png`,
    `./champion-icons/${id}.png`,
    `https://cdn.communitydragon.org/latest/champion/${id}/square`,
  ]
}

export function ChampImg({ id, size = 18, className = '' }) {
  const candidates = useMemo(() => champIconCandidates(id), [id])
  const [index, setIndex] = useState(0)
  useEffect(() => { setIndex(0) }, [id])
  if (!id || index >= candidates.length) {
    return <span className={'fl-champ-fallback ' + className} style={{ width: size, height: size }} aria-hidden="true" />
  }
  return (
    <img
      className={'fl-champ-img ' + className}
      style={{ width: size, height: size }}
      src={candidates[index]}
      width={size}
      height={size}
      alt=""
      draggable={false}
      onError={() => setIndex((value) => value + 1)}
    />
  )
}

function pct(value) {
  return `${Math.round((Number(value) || 0) * 100)}%`
}

function formatTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function tierClass(tier) {
  const n = Number(String(tier || '').replace(/[^0-9]/g, ''))
  if (n === 1) return 'is-t1'
  if (n === 2) return 'is-t2'
  if (n === 3) return 'is-t3'
  if (n === 4) return 'is-t4'
  return 'is-t5'
}

function capsuleSummary(state) {
  const pb = state.pickBan || {}
  if (state.phase !== 'ChampSelect') return ''
  const picks = (pb.picks || []).slice(0, 2).map((row) => `${row.roleLabel} ${row.champions.slice(0, 2).join('/')}`).join(' · ')
  const bans = (pb.bans || []).slice(0, 2).join('、')
  return `预选 ${picks || '未配置'}${bans ? ` · 预搬 ${bans}` : ''}`
}

function TeammateRow({ member, settings }) {
  const sample = member.sample
  const selfTag = member.isSelf ? <i className="fl-me">我</i> : null
  if (!sample) {
    return (
      <article className="fl-mate is-loading">
        <div className="fl-mate-head">
          {selfTag}
          <span className="fl-record is-dim">…</span>
          <span className="fl-scope">{member.puuid ? '读取近期战绩…' : '无玩家信息'}</span>
        </div>
      </article>
    )
  }
  const limit = Number(sample.limit) || 50
  const games = Number(sample.games) || 0
  const wins = Number(sample.wins) || 0
  const losses = Number(sample.losses) || 0
  const positions = Array.isArray(sample.positions) ? sample.positions : []
  const common = Array.isArray(member.commonChampions) && member.commonChampions.length
    ? member.commonChampions
    : (Array.isArray(sample.commonChampions) ? sample.commonChampions : [])
  const tendency = sample.buildTendency
  const current = sample.currentChampion
  if (games <= 0) {
    return (
      <article className="fl-mate is-empty">
        <div className="fl-mate-head">
          {selfTag}
          <span className="fl-record is-dim">—</span>
          <span className="fl-scope">近 <b>{limit}</b> 场<span className="fl-scope-note">暂无记录</span></span>
        </div>
        <div className="fl-pos"><span className="fl-note">位置未知</span></div>
        <div className="fl-champ">
          {member.currentChampionName
            ? <><b>{member.currentChampionName}</b><span className="fl-note">暂无近期战绩</span></>
            : <span className="fl-note">等待选择英雄</span>}
        </div>
      </article>
    )
  }
  let champContent
  if (!member.currentChampionName) {
    champContent = <span className="fl-note">等待选择英雄</span>
  } else if (!current || Number(current.games) <= 0) {
    champContent = <><b>{member.currentChampionName}</b><span className="fl-note">近 {limit} 场未玩</span></>
  } else {
    const cw = Number(current.wins) || 0
    const cl = Number(current.losses) || 0
    champContent = (
      <>
        <b>{member.currentChampionName}</b>
        <span>{Number(current.games)}场</span>
        <span className="fl-sep">·</span>
        <span className={cw >= cl ? 'up' : 'down'}>{cw}胜{cl}负</span>
        <span className="fl-sep">·</span>
        <span className="fl-score">{Number(current.akariScore || 0).toFixed(1)}分</span>
      </>
    )
  }
  const shownPositions = positions.slice(0, 2)
  const showBuild = settings.showItems !== false && tendency && !tendency.empty
  const showCommon = settings.showCommonChampions !== false && common.length > 0
  return (
    <article className={'fl-mate' + (losses > wins ? ' is-down' : '')}>
      <div className="fl-mate-head">
        {selfTag}
        <span className="fl-record"><b className={wins > 0 ? 'up' : 'is-dim'}>{wins}胜</b><b className={losses > 0 ? 'down' : 'is-dim'}>{losses}负</b></span>
        <span className="fl-scope">近 <b>{limit}</b> 场</span>
      </div>
      <div className="fl-pos">
        {shownPositions.length
          ? shownPositions.map((pos, index) => (
              <React.Fragment key={pos.position || pos.label || index}>
                {index ? ' · ' : ''}{pos.label} {pct(pos.share)}
              </React.Fragment>
            ))
          : <span className="fl-note">位置未知</span>}
      </div>
      <div className="fl-champ">{champContent}</div>
      {showBuild ? (
        <div className="fl-build" title={`出装倾向：AD ${tendency.ad}% · AP ${tendency.ap}% · 肉 ${tendency.tank}%（仅当前英雄）`}>
          <span className="ad">AD {tendency.ad}</span>
          <span className="ap">AP {tendency.ap}</span>
          <span className="tank">肉 {tendency.tank}</span>
          <span className="fl-bbar"><i className="ad" style={{ width: `${tendency.ad}%` }} /><i className="ap" style={{ width: `${tendency.ap}%` }} /><i className="tank" style={{ width: `${tendency.tank}%` }} /></span>
        </div>
      ) : null}
      {showCommon ? (
        <div className="fl-common">
          {common.slice(0, 3).map((c) => (
            <span key={c.championId} className="fl-common-item" title={c.name}>
              <ChampImg id={c.championId} size={18} />
              <em>{c.games}场</em>
            </span>
          ))}
        </div>
      ) : null}
    </article>
  )
}

function EnemyRow({ member, pending, onSend, settings }) {
  if (!member.championId) {
    return (
      <article className="fl-enemy is-empty">
        <span className="fl-note">尚未选择英雄</span>
      </article>
    )
  }
  const roles = member.opgg && Array.isArray(member.opgg.roles) ? member.opgg.roles : []
  const primary = roles[0] || null
  const counters = primary ? (primary.counters || []) : []
  const ready = !!(member.suggestionReady && primary)
  const showSend = settings.suggestButton !== false
  const roleText = roles.length
    ? (roles.length > 1
      ? roles.slice(0, 2).map((r) => `${r.roleLabel}${r.tier ? ` ${r.tier}` : ''} ${pct(r.roleRate)}`).join(' · ')
      : `常用 ${primary.roleLabel} ${pct(primary.roleRate)}`)
    : ''
  return (
    <article className="fl-enemy">
      <div className="fl-enemy-head">
        <ChampImg id={member.championId} size={20} />
        <b title={member.championName}>{member.championName}</b>
        {primary && primary.tier ? <span className={'fl-tier ' + tierClass(primary.tier)}>{primary.tier}</span> : null}
        <span className="fl-grow" />
        {showSend ? (
          <button
            type="button"
            className="fl-send-btn"
            disabled={!ready || pending}
            title={ready ? `发送：${member.championName}，${primary.roleLabel}${primary.tier || ''}，建议选择：${counters.map((c) => c.name).join('、') || '暂无克制数据'}` : '暂无可用数据'}
            onClick={() => onSend && onSend(member)}
          >
            {pending ? '发送中…' : '发送建议'}
          </button>
        ) : null}
      </div>
      {!member.opgg ? (
        <div className="fl-eline fl-loading">读取韩服数据…</div>
      ) : roles.length ? (
        <>
          <div className="fl-eline fl-pos">{roleText}</div>
          <div className="fl-counters">
            <span className="fl-counter-label">克制</span>
            {counters.length ? counters.map((counter) => (
              <span key={counter.championId || counter.name} className="fl-counter" title={counter.name}>
                <ChampImg id={counter.championId} size={18} />
              </span>
            )) : <span className="fl-eline fl-note">暂无</span>}
          </div>
        </>
      ) : (
        <div className="fl-eline fl-note">暂无韩服数据</div>
      )}
    </article>
  )
}

function GameRow({ member, side, index }) {
  const sample = member.sample
  const limit = Number(sample && sample.limit) || 50
  const games = Number(sample && sample.games) || 0
  const wins = Number(sample && sample.wins) || 0
  const losses = Number(sample && sample.losses) || 0
  const live = member.live
  const hasRecord = games > 0
  let recordNode
  if (!sample) recordNode = <span>近 <b>{limit}</b> 场 <span className="fl-note">{member.loading === false ? '暂无记录' : '读取中…'}</span></span>
  else if (!hasRecord) recordNode = <span>近 <b>{limit}</b> 场 <span className="fl-note">暂无记录</span></span>
  else recordNode = <span>近 <b>{limit}</b> 场 <b className={wins >= losses ? 'up' : 'down'}>{wins}胜{losses}负</b></span>
  return (
    <article className={'fl-gamerow' + (side === 'red' ? ' is-red' : '') + (member.isSelf ? ' is-self' : '') + (live && live.dead ? ' is-dead' : '')} style={{ '--i': index }}>
      <i className="fl-gamerow-bar" />
      <ChampImg id={member.championId} size={26} />
      <div className="fl-gamerow-main">
        <div className="fl-gamerow-l1">
          <b>{member.championName || '未知英雄'}</b>
          {member.playerName ? <span className="fl-player" title={member.playerName}>{member.playerName}</span> : null}
          {member.isSelf ? <i className="fl-me">我</i> : null}
        </div>
        <div className="fl-gamerow-l2">
          {member.rankText ? <span className="fl-rank">{member.rankText}</span> : null}
          {member.rankText ? <span>·</span> : null}
          {recordNode}
        </div>
      </div>
      <div className="fl-gamerow-kda">
        <b>{live ? `${live.kills}/${live.deaths}/${live.assists}` : '—'}</b>
        <small>KDA</small>
      </div>
      <div className="fl-gamerow-cs">
        <b>{live ? live.cs : '—'}</b>
        <small>补刀</small>
      </div>
    </article>
  )
}

function SelectPanel({ state, panel, settings, onSend, pendingChampionId }) {
  const myTeam = (panel && panel.myTeam) || []
  const theirTeam = (panel && panel.theirTeam) || []
  const limit = Math.max(...myTeam.map((m) => Number(m.sample && m.sample.limit) || 0), 0) || 50
  const pickBan = state.pickBan || {}
  const showSide = settings.showSide !== false
  const showTeammates = settings.showTeammates !== false
  const showEnemies = settings.showEnemies !== false
  const active = !!(panel && panel.active)
  return (
    <>
      <div className="fl-meta">
        <span>{showSide && state.sideLabel ? `我方：${state.sideLabel}` : '我方队伍'}</span>
        <span>预选预搬：{pickBan.enabled ? pickBan.modeLabel : '未开启'}</span>
        <span>口径：最近 <b>{limit}</b> 场</span>
      </div>
      {!active ? (
        <div className="fl-panel-empty">{state.phase === 'ChampSelect' ? '正在读取双方信息…' : '进入选人后显示双方 5 人信息'}</div>
      ) : (
        <div className="fl-columns">
          <section className="fl-col">
            <h4><span className="fl-side-dot" />我方 <small>{myTeam.length} 人</small></h4>
            <div className="fl-list">
              {!showTeammates
                ? <div className="fl-col-note">已关闭「队友近期战绩」，展开面板只保留空位。</div>
                : myTeam.map((member) => (
                    <TeammateRow key={member.cellId || member.puuid} member={member} settings={settings} />
                  ))}
            </div>
          </section>
          <section className="fl-col">
            <h4><span className="fl-side-dot is-red" />敌方 <small>{theirTeam.length} 人</small></h4>
            <div className="fl-list">
              {!showEnemies
                ? <div className="fl-col-note">已关闭「敌方梯度与克制」。</div>
                : theirTeam.map((member, index) => (
                    <EnemyRow
                      key={member.cellId || member.championId || index}
                      member={member}
                      settings={settings}
                      pending={!!member.championId && pendingChampionId === member.championId}
                      onSend={onSend}
                    />
                  ))}
            </div>
          </section>
        </div>
      )}
    </>
  )
}

function GamePanel({ state, panel }) {
  const myTeam = (panel && panel.myTeam) || []
  const theirTeam = (panel && panel.theirTeam) || []
  const game = (panel && panel.game) || state.inGame || {}
  const allyBlue = game.allyIsBlue !== false
  const allyLabel = allyBlue ? '蓝方' : '红方'
  const enemyLabel = allyBlue ? '红方' : '蓝方'
  const queueLabel = game.queueLabel || (state.inGame && state.inGame.queueLabel) || ''
  const active = !!(panel && panel.active)
  return (
    <>
      <div className="fl-meta">
        <span>{queueLabel || '对局中'}</span>
        <span className="fl-scoreline">{allyLabel} <b>{Number(game.allyKills) || 0}</b> : <b>{Number(game.enemyKills) || 0}</b> {enemyLabel}</span>
        <span>已进行 {formatTime(game.time)}</span>
      </div>
      {!active ? (
        <div className="fl-panel-empty">正在读取双方 10 人信息…</div>
      ) : (
        <div className="fl-columns">
          <section className="fl-col">
            <h4><span className="fl-side-dot" />我方 <small>{myTeam.length} 人</small></h4>
            <div className="fl-list">
              {myTeam.map((member, index) => <GameRow key={member.puuid || member.cellId || index} member={member} side="blue" index={index} />)}
            </div>
          </section>
          <section className="fl-col">
            <h4><span className="fl-side-dot is-red" />敌方 <small>{theirTeam.length} 人</small></h4>
            <div className="fl-list">
              {theirTeam.map((member, index) => <GameRow key={member.puuid || member.cellId || index} member={member} side="red" index={index} />)}
            </div>
          </section>
        </div>
      )}
    </>
  )
}

export default function CapsuleView({
  state,
  panel,
  expanded = false,
  settings = {},
  preview = false,
  onToggleExpanded,
  onToggleAutomation,
  onSend,
  pendingChampionId = 0,
}) {
  if (!state) return null
  const inGamePhase = ['GameStart', 'InProgress', 'Reconnect'].includes(state.phase)
  const isGame = inGamePhase || !!(panel && panel.stage === 'in-game')
  const inLobby = ['Lobby', 'Matchmaking', 'ReadyCheck'].includes(state.phase)
  const summary = capsuleSummary(state)
  const dotClass = state.phase === 'ReadyCheck' || state.readyCheckPending
    ? 'is-alert'
    : (state.phase === 'ChampSelect'
      ? 'is-select'
      : (isGame ? 'is-ingame' : (inLobby ? 'is-lobby' : 'is-idle')))
  const gameInfo = (panel && panel.game) || state.inGame || null
  const pickBan = state.pickBan || {}
  const headerSettings = settings || {}

  return (
    <div className={'fl-root' + (expanded ? ' is-expanded' : '') + (isGame ? ' is-ingame' : '') + (preview ? ' is-preview' : '')}>
      <header className="fl-pill">
        <span className={'fl-dot ' + dotClass} />
        <b className="fl-phase">{state.phaseLabel || '未连接'}</b>
        {state.phase === 'ChampSelect' && state.countdownSec > 0 ? <span className="fl-count">{state.countdownSec}s</span> : null}
        {isGame && gameInfo ? (
          <span className="fl-combat">
            <i>{formatTime(gameInfo.time)}</i>
            <b>{Number(gameInfo.allyKills) || 0} : {Number(gameInfo.enemyKills) || 0}</b>
            {gameInfo.self ? <em>{gameInfo.self.championName} {gameInfo.self.kills}/{gameInfo.self.deaths}/{gameInfo.self.assists}</em> : null}
          </span>
        ) : null}
        {state.phase === 'ChampSelect' && summary ? <span className="fl-summary" title={summary}>{summary}</span> : null}
        {inLobby ? (
          <>
            {state.queueSec > 0 ? <span className="fl-count">{formatTime(state.queueSec)}</span> : null}
            <div className="fl-toggles">
              <button
                type="button"
                className={'fl-chip' + (state.autoAccept && state.autoAccept.enabled ? ' is-on' : '') + (state.readyCheckPending ? ' is-alert' : '')}
                title="自动接受对局"
                onClick={() => onToggleAutomation && onToggleAutomation('autoAccept', !(state.autoAccept && state.autoAccept.enabled))}
              >
                <i />自动接受
              </button>
              <button
                type="button"
                className={'fl-chip' + (state.autoStart && state.autoStart.enabled ? ' is-on' : '')}
                title={state.autoStart && state.autoStart.leader ? '自动开始匹配（房主时生效）' : '自动开始匹配（仅房主生效）'}
                onClick={() => onToggleAutomation && onToggleAutomation('autoStartMatchmaking', !(state.autoStart && state.autoStart.enabled))}
              >
                <i />自动匹配
              </button>
            </div>
          </>
        ) : null}
        <span className="fl-grow" />
        <button type="button" className="fl-expand" title={expanded ? '收起' : (isGame ? '展开双方 10 人信息' : '展开双方 5 人信息')} onClick={() => onToggleExpanded && onToggleExpanded(!expanded)}>
          {expanded ? '收起' : '展开'}
          <i>{expanded ? '▴' : '▾'}</i>
        </button>
      </header>
      {expanded ? (
        <div className="fl-panel">
          {isGame
            ? <GamePanel state={state} panel={panel} />
            : <SelectPanel state={state} panel={panel} settings={headerSettings} onSend={onSend} pendingChampionId={pendingChampionId} />}
          {!isGame && state.phase === 'ChampSelect' && pickBan.enabled === false ? null : null}
        </div>
      ) : null}
    </div>
  )
}
