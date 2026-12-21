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

export const LANES = [
  { key: 'top', label: '上路' },
  { key: 'jungle', label: '打野' },
  { key: 'mid', label: '中路' },
  { key: 'bottom', label: '下路' },
  { key: 'utility', label: '辅助' },
]

const LANE_KEYS = LANES.map((lane) => lane.key)

const POSITION_TO_LANE = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MIDDLE: 'mid',
  MID: 'mid',
  BOTTOM: 'bottom',
  ADC: 'bottom',
  BOT: 'bottom',
  UTILITY: 'utility',
  SUPPORT: 'utility',
  SUP: 'utility',
  上路: 'top',
  打野: 'jungle',
  中路: 'mid',
  下路: 'bottom',
  辅助: 'utility',
}

const OPGG_ROLE_TO_LANE = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MID: 'mid',
  ADC: 'bottom',
  SUPPORT: 'utility',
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

export function capsuleSummary(state) {
  const pb = (state && state.pickBan) || {}
  if (!state || state.phase !== 'ChampSelect') return ''
  const picks = (pb.picks || []).slice(0, 2).map((row) => `${row.roleLabel} ${row.champions.slice(0, 2).join('/')}`).join(' · ')
  const bans = (pb.bans || []).slice(0, 2).join('、')
  return `预选 ${picks || '未配置'}${bans ? ` · 预搬 ${bans}` : ''}`
}

function laneFromRaw(raw) {
  if (!raw) return ''
  const text = String(raw).trim()
  return POSITION_TO_LANE[text.toUpperCase()] || POSITION_TO_LANE[text] || ''
}

export function laneOfAlly(member) {
  if (!member) return ''
  const direct = laneFromRaw(member.roleKey || member.assignedPosition || member.assignedPositionLabel)
  if (direct) return direct
  const position = member.sample && Array.isArray(member.sample.positions) ? member.sample.positions[0] : null
  if (position) return laneFromRaw(position.position || position.label)
  return ''
}

export function laneOfEnemy(member) {
  if (!member) return ''
  const direct = laneFromRaw(member.roleKey || member.assignedPosition || member.assignedPositionLabel)
  if (direct) return direct
  const roles = member.opgg && Array.isArray(member.opgg.roles) ? member.opgg.roles : []
  const primary = roles[0]
  if (!primary) return ''
  return OPGG_ROLE_TO_LANE[String(primary.role || '').toUpperCase()] || laneFromRaw(primary.roleLabel) || ''
}

function memberKey(member, index, side) {
  if (member && member.puuid) return String(member.puuid)
  if (member && member.cellId != null && member.cellId !== '') return `${side}-cell-${member.cellId}`
  if (member && member.championId) return `${side}-champ-${member.championId}-${index}`
  return `${side}-idx-${index}`
}

export function buildLaneSlots(members, side, manual = {}) {
  const slots = {}
  for (const key of LANE_KEYS) slots[key] = null
  const list = (Array.isArray(members) ? members : []).slice(0, 5)
  const placed = new Set()
  const items = list.map((member, index) => ({ key: memberKey(member, index, side), member, index }))
  for (const item of items) {
    const role = manual && manual[item.key]
    if (role && slots[role] == null) {
      slots[role] = item
      placed.add(item.key)
    }
  }
  for (const item of items) {
    if (placed.has(item.key)) continue
    const role = side === 'ally' ? laneOfAlly(item.member) : laneOfEnemy(item.member)
    if (role && slots[role] == null) {
      slots[role] = item
      placed.add(item.key)
    }
  }
  for (const item of items) {
    if (placed.has(item.key)) continue
    const empty = LANE_KEYS.find((key) => slots[key] == null)
    if (!empty) break
    slots[empty] = item
    placed.add(item.key)
  }
  return slots
}

function partyIdOf(member) {
  const group = member && member.partyGroup
  const id = Number(group && group.id) || 0
  return id > 0 ? Math.min(4, id) : 0
}

function PartyTag({ member }) {
  const id = partyIdOf(member)
  if (!id) return null
  const group = member.partyGroup
  const inferred = group && group.kind === 'inferred'
  const size = Number(group && group.size) || 2
  const title = inferred ? '疑似组队开黑（近期多次同队）' : '同小队开黑'
  const label = inferred ? '疑似组队' : (size > 2 ? `组队 ${size}` : '组队')
  return <i className={`fl-party-tag is-g${id}`} title={title}>{label}</i>
}

function TeammateRow({ member, settings }) {
  const sample = member.sample
  const selfTag = member.isSelf ? <i className="fl-me">我</i> : null
  const partyId = partyIdOf(member)
  const partyClass = partyId ? ` is-party-${partyId}` : ''
  const championId = Number(member.revealedChampionId || member.championId || member.pickIntentId || member.championForStats) || 0
  const championName = member.revealedChampionName || member.currentChampionName || ''
  const source = member.revealedSource || (member.championId ? 'locked' : (member.pickIntentId ? 'intent' : ''))
  const avatarState = !championId ? ' is-none' : (source === 'locked' ? ' is-locked' : ' is-hover')
  const avatarTitle = championName
    ? `${championName}${source === 'locked' ? '（已锁定）' : '（预选/亮出）'}`
    : '尚未亮出英雄'
  const avatar = (
    <span className={'fl-mate-ava' + avatarState} title={avatarTitle}>
      {championId ? <ChampImg id={championId} size={40} /> : <i>?</i>}
    </span>
  )
  const playerName = member.playerName || ''
  const nameLine = (
    <div className="fl-player-name" title={playerName}>
      {playerName || (member.puuid ? '读取昵称中…' : '未知玩家')}
    </div>
  )
  const header = (rightNode) => (
    <div className="fl-mate-top">
      {avatar}
      <div className="fl-mate-info">
        <div className="fl-mate-line1">
          <b className="fl-mate-champ" title={championName}>{championName || '未亮出英雄'}</b>
          {selfTag}
          <PartyTag member={member} />
          <span className="fl-grow" />
          {rightNode}
        </div>
        {nameLine}
      </div>
    </div>
  )

  if (!sample) {
    const failed = member.loading === false
    return (
      <article className={'fl-mate ' + (failed ? 'is-empty' : 'is-loading') + partyClass}>
        {header(<span className="fl-scope">{failed ? '暂无近期战绩' : '读取近期战绩…'}</span>)}
        <div className="fl-champ" title={member.sampleError || ''}>
          <span className="fl-note">{failed ? '近期战绩读取失败' : '正在读取近期战绩…'}</span>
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
      <article className={'fl-mate is-empty' + partyClass}>
        {header(<span className="fl-scope">近 <b>{limit}</b> 场<span className="fl-scope-note">暂无记录</span></span>)}
        <div className="fl-champ">
          {championId
            ? <span className="fl-note">近期无该英雄战绩</span>
            : <span className="fl-note">等待亮出英雄</span>}
        </div>
      </article>
    )
  }
  let champContent
  if (!championName) {
    champContent = <span className="fl-note">等待亮出英雄</span>
  } else if (!current || Number(current.games) <= 0) {
    champContent = <span className="fl-note">近 {limit} 场未玩</span>
  } else {
    const cw = Number(current.wins) || 0
    const cl = Number(current.losses) || 0
    champContent = (
      <>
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
    <article className={'fl-mate' + (losses > wins ? ' is-down' : '') + partyClass}>
      {header(<span className="fl-scope">近 <b>{limit}</b> 场</span>)}
      <div className="fl-mate-stats">
        <span className="fl-record"><b className={wins > 0 ? 'up' : 'is-dim'}>{wins}胜</b><b className={losses > 0 ? 'down' : 'is-dim'}>{losses}负</b></span>
        <span className="fl-pos-inline">
          {shownPositions.length
            ? shownPositions.map((pos, index) => (
                <React.Fragment key={pos.position || pos.label || index}>
                  {index ? ' · ' : ''}{pos.label} {pct(pos.share)}
                </React.Fragment>
              ))
            : <span className="fl-note">位置未知</span>}
        </span>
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
  const partyId = partyIdOf(member)
  const partyClass = partyId ? ` is-party-${partyId}` : ''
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
  let recordNode = null
  const sample = member.sample
  if (sample && Number(sample.games) > 0) {
    const limit = Number(sample.limit) || 50
    const wins = Number(sample.wins) || 0
    const losses = Number(sample.losses) || 0
    const kda = Number(sample.avgKda) || 0
    recordNode = (
      <div className="fl-eline fl-enemy-sample">
        <span>近 {limit} 场</span>
        <b className={wins >= losses ? 'up' : 'down'}>{wins}胜{losses}负</b>
        {kda > 0 ? <><span className="fl-sep">·</span><span>KDA {kda.toFixed(1)}</span></> : null}
      </div>
    )
  } else if (sample && Number(sample.games) === 0) {
    recordNode = <div className="fl-eline fl-enemy-sample fl-note">近 {Number(sample.limit) || 50} 场暂无记录</div>
  } else if (member.puuid && member.loading !== false) {
    recordNode = <div className="fl-eline fl-enemy-sample fl-note">读取近期战绩…</div>
  } else if (member.puuid && member.sampleError) {
    recordNode = <div className="fl-eline fl-enemy-sample fl-note" title={member.sampleError}>近期战绩读取失败</div>
  }
  return (
    <article className={'fl-enemy' + partyClass}>
      <div className="fl-enemy-head">
        <ChampImg id={member.championId} size={20} />
        <b title={member.championName}>{member.championName}</b>
        {primary && primary.tier ? <span className={'fl-tier ' + tierClass(primary.tier)}>{primary.tier}</span> : null}
        <PartyTag member={member} />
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
      {recordNode}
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
  const roles = member.opgg && Array.isArray(member.opgg.roles) ? member.opgg.roles : []
  const primary = side === 'red' ? (roles[0] || null) : null
  const counters = primary ? (primary.counters || []) : []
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
          <b title={member.championName}>{member.championName || '未知英雄'}</b>
          {primary && primary.tier ? <span className={'fl-tier ' + tierClass(primary.tier)}>{primary.tier}</span> : null}
          {member.playerName ? <span className="fl-player" title={member.playerName}>{member.playerName}</span> : null}
          {member.isSelf ? <i className="fl-me">我</i> : null}
        </div>
        <div className="fl-gamerow-l2">
          {member.rankText ? <span className="fl-rank">{member.rankText}</span> : null}
          {member.rankText ? <span>·</span> : null}
          {recordNode}
        </div>
      </div>
      <div className="fl-gamerow-stats">
        <div className="fl-gamerow-kda">
          <b>{live ? `${live.kills}/${live.deaths}/${live.assists}` : '—'}</b>
          <small>KDA</small>
        </div>
        <div className="fl-gamerow-cs">
          <b>{live ? live.cs : '—'}</b>
          <small>补刀</small>
        </div>
      </div>
      {side === 'red' && primary ? (
        <div className="fl-gamerow-counters">
          <span className="fl-counter-label">克制</span>
          {counters.length ? counters.slice(0, 3).map((counter) => (
            <span key={counter.championId || counter.name} className="fl-counter" title={counter.name}>
              <ChampImg id={counter.championId} size={16} />
            </span>
          )) : <span className="fl-note">暂无</span>}
        </div>
      ) : null}
    </article>
  )
}

function LaneBoard({ myTeam, theirTeam, mode, settings, onSend, pendingChampionId }) {
  const [manual, setManual] = useState({ ally: {}, enemy: {} })
  const [drag, setDrag] = useState(null)
  const [over, setOver] = useState('')
  const signature = useMemo(() => {
    const part = (list, side) => list.slice(0, 5).map((member, index) => {
      const key = memberKey(member, index, side)
      return `${key}:${member && member.championId ? member.championId : 0}`
    }).join(',')
    return `${part(myTeam, 'ally')}|${part(theirTeam, 'enemy')}`
  }, [myTeam, theirTeam])

  useEffect(() => {
    setManual({ ally: {}, enemy: {} })
    setDrag(null)
    setOver('')
  }, [signature])

  const allySlots = useMemo(() => buildLaneSlots(myTeam, 'ally', manual.ally), [myTeam, manual.ally])
  const enemySlots = useMemo(() => buildLaneSlots(theirTeam, 'enemy', manual.enemy), [theirTeam, manual.enemy])
  const showTeammates = settings.showTeammates !== false
  const showEnemies = settings.showEnemies !== false

  const endDrag = () => { setDrag(null); setOver('') }

  const startDrag = (event, side, key) => {
    if (event.target && event.target.closest && event.target.closest('button, input, select, textarea, a')) {
      event.preventDefault()
      return
    }
    setDrag({ side, key })
    try {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', key)
    } catch { /* ignore */ }
  }

  const dropOn = (event, side, role) => {
    event.preventDefault()
    if (!drag || drag.side !== side) { endDrag(); return }
    const slots = side === 'ally' ? allySlots : enemySlots
    const sourceRole = LANE_KEYS.find((key) => slots[key] && slots[key].key === drag.key)
    if (!sourceRole || sourceRole === role) { endDrag(); return }
    const target = slots[role]
    const draggedKey = drag.key
    setManual((prev) => {
      const nextSide = { ...(prev[side] || {}) }
      nextSide[draggedKey] = role
      if (target && target.key && target.key !== draggedKey) nextSide[target.key] = sourceRole
      return { ...prev, [side]: nextSide }
    })
    endDrag()
  }

  const cellDragProps = (side, role) => ({
    onDragOver: (event) => {
      if (!drag || drag.side !== side) return
      event.preventDefault()
      const mark = `${side}:${role}`
      if (over !== mark) setOver(mark)
    },
    onDragLeave: (event) => {
      if (event.currentTarget.contains(event.relatedTarget)) return
      const mark = `${side}:${role}`
      if (over === mark) setOver('')
    },
    onDrop: (event) => dropOn(event, side, role),
  })

  const wrapCard = (side, role, item, children) => {
    if (!item) {
      const text = side === 'ally'
        ? (showTeammates ? '空位 · 可把队友拖到这里' : '已关闭队友信息')
        : (showEnemies ? '空位 · 可把敌方拖到这里' : '已关闭敌方信息')
      return <div className="fl-slot-empty">{text}</div>
    }
    const dragging = drag && drag.side === side && drag.key === item.key
    return (
      <div
        className={'fl-drag-wrap' + (dragging ? ' is-dragging' : '')}
        draggable
        title="按住拖动到其他分路，调整对位"
        onDragStart={(event) => startDrag(event, side, item.key)}
        onDragEnd={endDrag}
      >
        <i className="fl-grip" aria-hidden="true">⋮⋮</i>
        {children}
      </div>
    )
  }

  return (
    <div className="fl-board">
      <div className="fl-board-head">
        <span className="fl-side-title"><i className="fl-side-dot" />我方 <small>{myTeam.length} 人</small></span>
        <span className="fl-board-axis">对位</span>
        <span className="fl-side-title is-enemy">敌方 <small>{theirTeam.length} 人</small><i className="fl-side-dot is-red" /></span>
      </div>
      {LANES.map((lane) => {
        const ally = allySlots[lane.key]
        const enemy = enemySlots[lane.key]
        const allyOver = over === `ally:${lane.key}`
        const enemyOver = over === `enemy:${lane.key}`
        return (
          <div key={lane.key} className="fl-lane" data-lane={lane.key}>
            <div className={'fl-lane-cell is-ally' + (allyOver ? ' is-over' : '') + (ally && !allyOver ? '' : ' is-empty')} {...cellDragProps('ally', lane.key)}>
              {showTeammates
                ? wrapCard('ally', lane.key, ally, mode === 'game'
                  ? <GameRow member={ally.member} side="blue" index={ally.index} />
                  : <TeammateRow member={ally.member} settings={settings} />)
                : <div className="fl-slot-empty">已关闭队友信息</div>}
            </div>
            <div className="fl-lane-tag" title={`${lane.label}对位`}>{lane.label}</div>
            <div className={'fl-lane-cell is-enemy' + (enemyOver ? ' is-over' : '') + (enemy && !enemyOver ? '' : ' is-empty')} {...cellDragProps('enemy', lane.key)}>
              {showEnemies
                ? wrapCard('enemy', lane.key, enemy, mode === 'game'
                  ? <GameRow member={enemy.member} side="red" index={enemy.index} />
                  : <EnemyRow member={enemy.member} settings={settings} pending={!!enemy.member.championId && pendingChampionId === enemy.member.championId} onSend={onSend} />)
                : <div className="fl-slot-empty">已关闭敌方信息</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function LobbyMemberRow({ member, index, settings }) {
  const sample = member.sample
  const limit = Number((sample && sample.limit) || 50)
  const games = Number(sample && sample.games) || 0
  const wins = Number(sample && sample.wins) || 0
  const losses = Number(sample && sample.losses) || 0
  const positions = sample && Array.isArray(sample.positions) ? sample.positions : []
  const common = Array.isArray(member.commonChampions) && member.commonChampions.length
    ? member.commonChampions
    : ((sample && sample.commonChampions) || [])
  const showCommon = settings.showCommonChampions !== false && common.length > 0
  return (
    <article className={'fl-lobby-row' + (member.isSelf ? ' is-self' : '') + (games > 0 && losses > wins ? ' is-down' : '')} style={{ '--i': index }}>
      <i className="fl-lobby-bar" />
      <div className="fl-lobby-main">
        <div className="fl-lobby-l1">
          <b className="fl-lobby-name" title={member.playerName || ''}>{member.playerName || '读取昵称中…'}</b>
          {member.isSelf ? <i className="fl-me">我</i> : null}
          {member.rankText ? <span className="fl-rank">{member.rankText}</span> : null}
          <span className="fl-grow" />
          {sample && games > 0 ? (
            <span className="fl-lobby-kda"><b>{Number(sample.avgKda || 0).toFixed(1)}</b><small>场均 KDA</small></span>
          ) : null}
        </div>
        {!sample ? (
          <div className="fl-lobby-l2"><span className="fl-note">{member.loading === false ? '暂无近期记录' : '读取近期战绩…'}</span></div>
        ) : games <= 0 ? (
          <div className="fl-lobby-l2"><span className="fl-scope">近 <b>{limit}</b> 场</span><span className="fl-note">暂无记录</span></div>
        ) : (
          <>
            <div className="fl-lobby-l2">
              <span className="fl-lobby-record"><b className={wins >= losses ? 'up' : 'down'}>{wins}胜</b><b className={losses > 0 ? 'down' : 'is-dim'}>{losses}负</b></span>
              <span className="fl-scope">近 <b>{limit}</b> 场</span>
              <span className="fl-sep">·</span>
              <span className="fl-lobby-pos">{positions.length ? positions.slice(0, 2).map((pos) => `${pos.label} ${pct(pos.share)}`).join(' · ') : <span className="fl-note">位置未知</span>}</span>
            </div>
            {showCommon ? (
              <div className="fl-common fl-lobby-common">
                <span className="fl-counter-label">常用</span>
                {common.slice(0, 3).map((c) => (
                  <span key={c.championId} className="fl-common-item" title={c.name || ''}>
                    <ChampImg id={c.championId} size={18} />
                    <em>{c.games}场</em>
                  </span>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </article>
  )
}

function LobbyPanel({ state, panel, settings }) {
  const myTeam = panel && Array.isArray(panel.myTeam) ? panel.myTeam : []
  const limit = Math.max(...myTeam.map((m) => Number(m.sample && m.sample.limit) || 0), 0) || 50
  const active = !!(panel && panel.active)
  const phaseLabel = state.phase === 'Matchmaking' ? '匹配中' : (state.phase === 'ReadyCheck' ? '等待接受' : '大厅')
  const queueLabel = (panel && panel.queueLabel) || ''
  const showTeammates = settings.showTeammates !== false
  return (
    <>
      <div className="fl-meta">
        <span>{queueLabel ? `${phaseLabel} · ${queueLabel}` : phaseLabel}</span>
        <span>队伍 <b>{myTeam.length}</b> 人</span>
        <span>口径：最近 <b>{limit}</b> 场</span>
        {!active || myTeam.length < 5 ? <span className="fl-meta-hint">其余队友进入选人后显示</span> : null}
      </div>
      {!active ? (
        <div className="fl-panel-empty">正在读取队伍信息…</div>
      ) : !showTeammates ? (
        <div className="fl-panel-empty">已关闭「队友近期战绩」</div>
      ) : (
        <div className="fl-lobby-list">
          {myTeam.map((member, index) => (
            <LobbyMemberRow key={member.puuid || member.cellId || index} member={member} index={index} settings={settings} />
          ))}
        </div>
      )}
    </>
  )
}

function SelectPanel({ state, panel, settings, onSend, pendingChampionId }) {
  const myTeam = (panel && panel.myTeam) || []
  const theirTeam = (panel && panel.theirTeam) || []
  const limit = Math.max(...myTeam.map((m) => Number(m.sample && m.sample.limit) || 0), 0) || 50
  const pickBan = state.pickBan || {}
  const showSide = settings.showSide !== false
  const active = !!(panel && panel.active)
  const summary = capsuleSummary(state)
  return (
    <>
      <div className="fl-meta">
        <span>{showSide && state.sideLabel ? `我方：${state.sideLabel}` : '我方队伍'}</span>
        <span>预选预搬：{pickBan.enabled ? pickBan.modeLabel : '未开启'}</span>
        {summary ? <span className="fl-meta-summary" title={summary}>{summary}</span> : null}
        <span>口径：最近 <b>{limit}</b> 场</span>
      </div>
      {!active ? (
        <div className="fl-panel-empty">{state.phase === 'ChampSelect' ? '正在读取双方信息…' : '进入选人后显示双方 5 人信息'}</div>
      ) : (
        <LaneBoard myTeam={myTeam} theirTeam={theirTeam} mode="select" settings={settings} onSend={onSend} pendingChampionId={pendingChampionId} />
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
        <span className="fl-meta-hint">拖动卡片可调整分路对位</span>
      </div>
      {!active ? (
        <div className="fl-panel-empty">正在读取双方 10 人信息…</div>
      ) : (
        <LaneBoard myTeam={myTeam} theirTeam={theirTeam} mode="game" settings={{ showTeammates: true, showEnemies: true }} />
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
  const dotClass = state.phase === 'ReadyCheck' || state.readyCheckPending
    ? 'is-alert'
    : (state.phase === 'ChampSelect'
      ? 'is-select'
      : (isGame ? 'is-ingame' : (inLobby ? 'is-lobby' : 'is-idle')))
  const gameInfo = (panel && panel.game) || state.inGame || null
  const headerSettings = settings || {}
  const lobbyishPhase = ['Lobby', 'Matchmaking', 'ReadyCheck'].includes(state.phase)
  const isLobbyStage = !!(panel && panel.stage === 'lobby')
  const showLobbyPanel = !isGame && (isLobbyStage || lobbyishPhase)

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
        <button type="button" className="fl-expand" title={expanded ? '收起' : (isGame ? '展开双方 10 人信息' : (showLobbyPanel ? '展开队伍成员信息' : '展开双方 5 人信息'))} aria-label={expanded ? '收起' : '展开'} onClick={() => onToggleExpanded && onToggleExpanded(!expanded)}>
          {expanded ? '收起' : '展开'}
          <i>{expanded ? '▴' : '▾'}</i>
        </button>
      </header>
      {expanded ? (
        <div className="fl-panel" role="region" aria-label={isGame ? '双方 10 人信息' : (showLobbyPanel ? '队伍成员信息' : '双方 5 人信息')}>
          {isGame
            ? <GamePanel state={state} panel={panel} />
            : showLobbyPanel
              ? <LobbyPanel state={state} panel={isLobbyStage ? panel : null} settings={headerSettings} />
              : <SelectPanel state={state} panel={panel} settings={headerSettings} onSend={onSend} pendingChampionId={pendingChampionId} />}
        </div>
      ) : null}
    </div>
  )
}
