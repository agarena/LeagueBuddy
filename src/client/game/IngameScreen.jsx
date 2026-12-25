// 进入游戏：顶栏（对局状态 / 计时 / 经济估值差 / 历史·对局页签）+ 阿卡丽风格十人卡片墙 + 实时阵容 / 经济 / 事件 / 投降记录。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatGameClock, loadLiveGame, loadLocalStats, loadPlayerStats } from '../../lib/matchStats.js'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { computeSurrenderMarks, surrenderRateFromStats } from '../../lib/surrenderVotes.js'
import { cardFromLiveHistory, cardFromStats, pctText, teamSummaryOf, wrClass } from '../../lib/playerCardStats.js'
import { teamSummaryFromEntries } from '../../lib/akariPlayerCard.js'
import { squadChipsOf, squadOf } from '../../lib/squad.js'
import { Avatar, ChampIcon, championNameOf, splitDisplayName } from '../ui.jsx'
import PlayerOngoingCard, { SkeletonCard } from '../PlayerOngoingCard.jsx'
import { useOngoingCards } from '../useOngoingCards.js'
import { useIngameParty } from '../draft/useDraftData.js'
import { roomCardCache } from '../room/roomStats.js'
import { hiddenNameCode } from '../../lib/nameVisibility.js'

const mask = (showName, text, seed = '') => (showName ? text : hiddenNameCode(seed || text))

function formatGold(value) {
  const n = Number(value) || 0
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n))
}

function playerEconomyValue(economy) {
  return Number(economy && economy.totalValue) || 0
}

const LANE_ORDER = ['top', 'jungle', 'mid', 'bottom', 'utility']

function laneRowsOf(rows) {
  const slots = LANE_ORDER.map((lane) => ({ lane, row: null }))
  const pending = []
  for (const row of Array.isArray(rows) ? rows : []) {
    const index = row && row.role ? LANE_ORDER.indexOf(row.role) : -1
    if (index >= 0 && !slots[index].row) slots[index].row = row
    else pending.push(row)
  }
  let cursor = 0
  for (const row of pending) {
    while (cursor < slots.length && slots[cursor].row) cursor += 1
    if (cursor >= slots.length) break
    slots[cursor].row = row
    cursor += 1
  }
  return slots
}

function economyValueOf(row) {
  const economy = row && row.live && row.live.economy ? row.live.economy : null
  return economy ? Number(economy.totalValue) || 0 : null
}

function clockText(sec) {
  const text = formatGameClock(sec)
  const [m, s] = text.split(':')
  return `${String(m || '0').padStart(2, '0')}:${s || '00'}`
}

function percentText(rate) {
  if (rate == null || !Number.isFinite(Number(rate))) return '暂无历史'
  return `${Math.round(Number(rate) * 100)}%`
}

function normalizeLivePlayer(player, index) {
  const p = player && typeof player === 'object' ? player : {}
  const teamKey = String(p.teamKey || '')
  const econ = p.economy && typeof p.economy === 'object' ? p.economy : null
  const isBot = !!p.isBot
  const kills = Number(p.kills)
  const deaths = Number(p.deaths)
  const assists = Number(p.assists)
  const hasKda = p.kills != null && p.deaths != null && p.assists != null && [kills, deaths, assists].every(Number.isFinite)
  const rawLiveKda = p.liveKda && typeof p.liveKda === 'object' ? p.liveKda : null
  const liveKda = rawLiveKda
    ? { kills: Number(rawLiveKda.kills) || 0, deaths: Number(rawLiveKda.deaths) || 0, assists: Number(rawLiveKda.assists) || 0 }
    : (hasKda ? { kills, deaths, assists } : null)
  const economy = econ
    ? {
        level: Number(econ.level) || 0,
        itemGold: Number(econ.itemGold) || 0,
        levelGold: Number(econ.levelGold) || 0,
        totalValue: playerEconomyValue(econ),
        dead: !!econ.dead,
        respawnTimer: Math.max(0, Number(econ.respawnTimer) || 0),
      }
    : null
  return {
    puuid: String(p.puuid || ''),
    botKey: String(p.botKey || ''),
    isBot,
    side: teamKey.includes('200') ? 'red' : 'blue',
    name: isBot ? '电脑' : (p.displayName || p.name || `玩家 ${index + 1}`),
    gameName: p.gameName || '',
    tagLine: p.tagLine || '',
    level: Number(p.level) || 0,
    profileIconId: Number(p.profileIconId) || 0,
    championId: Number(p.championId) || 0,
    role: normalizeRoleKey(p.position),
    isSelf: !!p.isSelf,
    ranked: p.ranked && typeof p.ranked === 'object' ? p.ranked : null,
    history: p.history && typeof p.history === 'object' ? p.history : null,
    liveKda,
    live: {
      kills: hasKda ? kills : null,
      deaths: hasKda ? deaths : null,
      assists: hasKda ? assists : null,
      economy,
      alive: economy ? !economy.dead : null,
      respawnTimer: economy ? economy.respawnTimer : 0,
      valueTitle: economy
        ? `装备价值 ${economy.itemGold} + 等级 ${economy.level} 级折算 ${economy.levelGold} = 综合 ${economy.totalValue} 金币`
        : '',
    },
  }
}

function snapshotRow(member, index, side, fallback) {
  const m = member && typeof member === 'object' ? member : {}
  const rawName = m.name || `${fallback} ${index + 1}`
  return {
    puuid: String(m.puuid || ''),
    botKey: '',
    isBot: !!m.isBot,
    side,
    name: rawName,
    gameName: '',
    tagLine: '',
    level: 0,
    profileIconId: Number(m.profileIconId) || 0,
    championId: Number(m.championId || m.revealedChampionId || m.pickIntentId) || 0,
    role: normalizeRoleKey(m.roleKey || m.assignedPosition),
    isSelf: !!m.isSelf,
    ranked: null,
    history: null,
    liveKda: null,
    live: null,
  }
}

function squadChipsOfRows(rows) {
  const list = []
  for (const row of Array.isArray(rows) ? rows : []) if (row && row.squad) list.push(row.squad)
  return squadChipsOf(list)
}

function OngoingTeamBlock({ side, label, list, showName, assets, onOpen, ongoingOf, queueInfo, queueId, gameMode, kdaOutliers, selfPuuid, batchLoading, onRetry }) {
  const summary = teamSummaryFromEntries(list.map((row) => ongoingOf(row)))
  const chips = squadChipsOfRows(list)
  const placeholders = Math.max(0, 5 - list.length)
  const wrPct = summary.winRate != null ? summary.winRate * 100 : null
  return (
    <section className={'ig-team-block ' + side} aria-label={`${label}五人战绩`}>
      <header className="ig-team-head">
        <span className="ig-team-dot" />
        <b className="ig-team-name">{label}</b>
        <span className={'ig-team-wr ' + wrClass(wrPct)}>{summary.winRate != null ? pctText(summary.winRate) : '—'}</span>
        <span className="ig-team-kda">{summary.kda != null ? summary.kda.toFixed(2) : '—'}</span>
        <span className="ig-team-label">近期胜率 / 平均 KDA</span>
        <span className="ig-team-spacer" />
        {chips.length ? (
          <span className="party-list ig-team-chips">
            {chips.map((squad) => (
              <span key={squad.letter} className={'party ' + squad.cls}>
                <i />小队 {squad.letter}{squad.inferred ? ' · 疑似' : ''} {squad.count} 人
              </span>
            ))}
          </span>
        ) : null}
      </header>
      <div className="ig-team-cards">
        {list.map((row, index) => {
          const entry = row.puuid ? ongoingOf(row) : null
          return (
            <PlayerOngoingCard
              key={(row.botKey || row.puuid || side + index) + ''}
              row={row}
              showName={showName}
              assets={assets}
              loading={!row.isBot && !entry && batchLoading}
              onOpen={row.puuid && !row.isBot ? () => onOpen(row) : null}
              index={index}
              ongoing={entry}
              queueInfo={queueInfo}
              queueId={queueId}
              gameMode={gameMode}
              kdaOutlier={row.puuid ? kdaOutliers[row.puuid] || null : null}
              selfPuuid={selfPuuid}
              onRetry={onRetry}
            />
          )
        })}
        {Array.from({ length: placeholders }).map((_, index) => <SkeletonCard key={'skel-' + side + index} />)}
      </div>
    </section>
  )
}

function LaneDiffPanel({ allySlots, enemySlots, laneLabels, hasRows }) {
  return (
    <section className="ig-lineup ig-lane-diff" aria-label="对位经济差">
      <div className="ig-panel-head">
        <b>对位经济差</b>
        <span title="我方经济估值领先显示红色加号，敌方领先显示绿色减号">红 + · 绿 -</span>
      </div>
      <div className="ig-lrows">
        {hasRows ? allySlots.map((slot, index) => {
          const allyRow = slot.row
          const enemyRow = enemySlots[index] ? enemySlots[index].row : null
          const allyValue = economyValueOf(allyRow)
          const enemyValue = economyValueOf(enemyRow)
          const diff = allyValue != null && enemyValue != null ? allyValue - enemyValue : null
          const tone = diff == null ? 'na' : (diff > 0 ? 'up' : (diff < 0 ? 'down' : 'even'))
          const note = diff == null
            ? (allyRow && enemyRow ? '暂无经济数据' : '缺少对位玩家')
            : (diff > 0 ? '我方领先' : (diff < 0 ? '敌方领先' : '持平'))
          const title = diff != null
            ? `我方 ${allyRow.name} ${formatGold(allyValue)} · 敌方 ${enemyRow.name} ${formatGold(enemyValue)}`
            : undefined
          return (
            <div key={`lane-diff-${index}`} className={'ig-lane-row ' + tone} title={title}>
              <span className="lane">{laneLabels[index]}</span>
              <b className="num">{diff == null ? '—' : `${diff > 0 ? '+' : diff < 0 ? '-' : ''}${formatGold(Math.abs(diff))}`}</b>
              <span className="note">{note}</span>
            </div>
          )
        }) : <div className="ig-empty">等待对局数据</div>}
      </div>
    </section>
  )
}

function eventRowsOf(rulesState) {
  const watched = Array.isArray(rulesState && rulesState.watched) ? rulesState.watched : []
  const recent = Array.isArray(rulesState && rulesState.recent) ? rulesState.recent : []
  const hitOf = (row) => recent.find((hit) => {
    const player = hit && hit.player
    if (!player || !row) return false
    if (row.puuid && player.puuid && String(player.puuid) === String(row.puuid)) return true
    const pn = player.displayName || player.name || ''
    return !!pn && !!row.name && String(pn) === String(row.name)
  })
  const rows = watched.map((row) => {
    const hit = hitOf(row)
    return {
      key: row.puuid || row.name || Math.random().toString(36),
      puuid: row.puuid || '',
      name: row.name || '玩家',
      championId: Number(row.championId) || 0,
      alive: row.alive === true ? true : (row.alive === false ? false : null),
      respawnTimer: Number(row.respawnTimer) || 0,
      text: (hit && hit.text) || '',
    }
  })
  for (const hit of recent) {
    const player = hit && hit.player
    const puuid = player && player.puuid ? String(player.puuid) : ''
    const name = (player && (player.displayName || player.name)) || (hit && hit.ruleName) || '局内事件'
    if (rows.some((row) => (puuid && row.puuid === puuid) || row.name === name)) continue
    rows.push({
      key: (hit && (hit.key || hit.at)) || name,
      puuid,
      name,
      championId: Number(player && player.championId) || 0,
      alive: null,
      respawnTimer: 0,
      text: (hit && hit.text) || '',
    })
  }
  return rows
}

function EconPanel({ economy, blueValue, redValue, allyIsBlue }) {
  const has = !!(economy && economy.available)
  const diff = blueValue - redValue
  const max = Math.max(blueValue, redValue, 1)
  const leadText = diff > 0 ? `蓝方领先约 ${formatGold(Math.abs(diff))} 金币` : (diff < 0 ? `红方领先约 ${formatGold(Math.abs(diff))} 金币` : '双方经济估值持平')
  return (
    <section className="ig-panel lb-econ-summary" aria-label="经济估值差">
      <div className="ig-panel-head"><b>经济估值差</b><span>装备价值 + 等级折算</span></div>
      {has ? (
        <div className="ig-econ-bars">
          <div className="ig-ebar blue">
            <span className="lbl">蓝方</span>
            <span className="track"><i style={{ width: `${Math.round((blueValue / max) * 100)}%` }} /></span>
            <span className="val">{formatGold(blueValue)}</span>
          </div>
          <div className="ig-ebar red">
            <span className="lbl">红方</span>
            <span className="track"><i style={{ width: `${Math.round((redValue / max) * 100)}%` }} /></span>
            <span className="val">{formatGold(redValue)}</span>
          </div>
          <div className="ig-econ-note">{leadText}{allyIsBlue ? '' : '（按蓝 / 红方展示）'}</div>
        </div>
      ) : (
        <div className="ig-empty">当前对局暂时拿不到经济数据{economy && economy.note ? `：${economy.note}` : ''}</div>
      )}
    </section>
  )
}

function EventsPanel({ rulesState, showName, assets }) {
  const rows = eventRowsOf(rulesState)
  const headNote = rulesState
    ? (rulesState.enabled ? '按规则自动触发' : '规则总开关已在设置中关闭')
    : '等待局内规则状态'
  return (
    <section className="ig-panel" aria-label="局内事件提醒">
      <div className="ig-panel-head"><b>局内事件提醒</b><span>{headNote}</span></div>
      {rows.length ? (
        <div className="ig-events-list">
          {rows.slice(0, 4).map((row, index) => (
            <div key={(row.key || index) + ':' + index} className="ig-ev" title={row.text || undefined}>
              {row.championId ? <ChampIcon id={row.championId} size={null} /> : <span className="lb-champ-fallback ig-ev-empty" aria-hidden="true" />}
              <b>{mask(showName, row.name, row.puuid || row.name)}</b>
              {row.alive === true ? <span className="tag alive">存活</span> : null}
              {row.alive === false ? <span className="tag dead">阵亡{row.respawnTimer ? ` ${row.respawnTimer}s` : ''}</span> : null}
              <span className="txt">{row.text || (row.alive === true ? '存活' : (row.alive === false ? '阵亡' : ''))}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="ig-empty">暂无局内事件提醒{assets ? '' : ''}</div>
      )}
    </section>
  )
}

function SurrenderPanel({
  players, agreedCount, onAgreedChange, onSave, voteSavedAt, voteNote,
}) {
  const n = agreedCount === '' ? null : Number(agreedCount)
  const valid = n != null && Number.isInteger(n) && n >= 0 && n <= 5
  const ctrlNote = agreedCount === ''
    ? '自动票型拿不到，需要手动输入'
    : (valid ? `同意 ${n} 人，标记 ${Math.max(0, players.length - n)} 人未投降` : '请输入 0 到 5 的整数')
  const savedTime = voteSavedAt ? new Date(voteSavedAt).toLocaleTimeString('zh-CN', { hour12: false }) : ''
  const noteText = voteNote
    ? `${voteNote}${savedTime ? ` · 已保存于 ${savedTime}` : ''}`
    : (savedTime ? `已保存于 ${savedTime}` : ctrlNote)
  return (
    <section className="ig-panel" aria-label="谁没投降">
      <div className="ig-panel-head"><b>谁没投降</b><span>输入同意人数，按历史投降率从低到高标记未投降</span></div>
      <div className="ig-sur-ctrl">
        <label htmlFor="lb-surrender-count">同意投降人数（0-5）</label>
        <input
          id="lb-surrender-count"
          type="number"
          min="0"
          max="5"
          inputMode="numeric"
          value={agreedCount}
          placeholder="0-5"
          onChange={(event) => onAgreedChange(String(event.target.value).replace(/[^\d]/g, '').slice(0, 1))}
        />
        <button type="button" className="btn" disabled={agreedCount === ''} onClick={onSave}>保存本局</button>
        <span className="note" title={noteText}>{noteText}</span>
      </div>
      <div className="ig-sur-list">
        {players.map((player) => (
          <div
            key={player.key || player.puuid}
            className={'ig-sur' + (player.marked === 'agree' ? ' is-agree' : '') + (player.marked === 'not_surrender' ? ' is-no' : '')}
            title={player.rate != null ? `投降率 ${percentText(player.rate)}（${player.surrenders}/${player.games} 场）` : '暂无历史数据'}
          >
            <Avatar iconId={player.iconId} name={player.name} size={null} className="ig-sur-avatar" />
            <b>{player.name}</b>
            <span>{player.loading ? '统计中…' : (player.rate == null ? '暂无历史' : `投降率 ${percentText(player.rate)}`)}</span>
            <em className={player.marked ? '' : 'idle'}>
              {player.marked === 'agree' ? '同意' : player.marked === 'not_surrender' ? '未投降' : '待输入'}
            </em>
          </div>
        ))}
        {!players.length ? <div className="ig-empty">等待我方阵容数据</div> : null}
      </div>
    </section>
  )
}

export default function IngameScreen({ api, visible, queue, snapshot, startedAt, showName, assets, onOpenStats }) {
  const [live, setLive] = useState(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [rulesState, setRulesState] = useState(null)
  const [tab, setTab] = useState('history')
  const [statsByPuuid, setStatsByPuuid] = useState({})

  const [agreedCount, setAgreedCount] = useState('')
  const [voteSavedAt, setVoteSavedAt] = useState(0)
  const [voteNote, setVoteNote] = useState('')
  const savedVoteKeyRef = useRef('')

  const partyState = useIngameParty({ api, visible })

  useEffect(() => {
    if (!visible || !api) return undefined
    let alive = true
    const apply = (res) => {
      if (!alive) return
      const data = res && res.data !== undefined ? res.data : res
      if (data && typeof data === 'object') setRulesState(data)
    }
    if (typeof api.ingameRulesState === 'function') {
      api.ingameRulesState().then(apply).catch(() => {})
    }
    const off = typeof api.onIngameRulesState === 'function' ? api.onIngameRulesState(apply) : null
    return () => {
      alive = false
      if (typeof off === 'function') off()
    }
  }, [visible, api])

  useEffect(() => {
    if (!visible || !api || typeof api.matchLive !== 'function') return undefined
    let alive = true
    const pull = () => {
      loadLiveGame(api)
        .then((data) => { if (alive) { setLive({ data, at: Date.now() }); setError('') } })
        .catch((err) => { if (alive) setError((err && err.message) || '当前对局读取失败') })
    }
    pull()
    const lowSpec = typeof document !== 'undefined' && document.documentElement.classList.contains('low-spec')
    const id = lowSpec ? null : setInterval(pull, 5000)
    return () => { alive = false; if (id) clearInterval(id) }
  }, [visible, api])

  useEffect(() => {
    if (!visible) return undefined
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [visible])

  const liveRows = useMemo(() => {
    const blue = []
    const red = []
    const players = Array.isArray(live && live.data && live.data.players) ? live.data.players : []
    players.forEach((player, index) => {
      const row = normalizeLivePlayer(player, index)
      ;(row.side === 'red' ? red : blue).push(row)
    })
    return { blue, red }
  }, [live])

  const snapshotRows = useMemo(() => ({
    blue: (Array.isArray(snapshot && snapshot.myTeam) ? snapshot.myTeam : []).map((m, i) => snapshotRow(m, i, 'blue', '玩家')),
    red: (Array.isArray(snapshot && snapshot.theirTeam) ? snapshot.theirTeam : []).map((m, i) => snapshotRow(m, i, 'red', '敌方')),
  }), [snapshot])

  const useLive = liveRows.blue.length + liveRows.red.length > 0
  const rows = useLive ? liveRows : snapshotRows
  const queueIdFromProp = Number(queue && typeof queue === 'object' ? (queue.id || queue.queueId) : queue) || 0
  const currentQueueId = Number((live && live.data && live.data.gameInfo && live.data.gameInfo.queueId) || (snapshot && snapshot.queueId) || queueIdFromProp) || 0
  const currentGameMode = String((live && live.data && live.data.gameInfo && live.data.gameInfo.gameMode) || '')
  const allPuuids = useMemo(() => [...rows.blue, ...rows.red].map((r) => r.puuid).filter(Boolean), [rows])
  const selfPuuid = (rows.blue.concat(rows.red).find((r) => r.isSelf) || {}).puuid || (live && live.data && live.data.selfPuuid) || ''
  const ongoingCards = useOngoingCards({
    api,
    puuids: allPuuids,
    queueId: currentQueueId,
    enabled: visible && currentQueueId > 0,
    intervalMs: 30000,
  })
  const ongoingOf = useCallback((row) => (row && row.puuid ? ongoingCards.players[row.puuid] || null : null), [ongoingCards.players])
  const mySide = rows.blue.some((row) => row.isSelf) ? 'blue' : (rows.red.some((row) => row.isSelf) ? 'red' : 'blue')
  const allyIsBlue = mySide === 'blue'
  const myTeamRows = useLive ? (mySide === 'blue' ? rows.blue : rows.red) : rows.blue
  const myTeamPuuids = myTeamRows.map((row) => row.puuid || '').join('|')

  const beginAt = Number(snapshot && snapshot.startedAt) || Number(startedAt) || 0
  const voteKey = String(startedAt || (snapshot && snapshot.startedAt) || 0)

  // 我方战绩：优先复用房间缓存；没有缓存时自己读本机归档、队友读公开战绩
  useEffect(() => {
    if (!visible || !api || !myTeamPuuids) return undefined
    let alive = true
    for (const row of myTeamRows) {
      const puuid = row && row.puuid
      if (!puuid) continue
      const cacheKey = `${puuid}|all`
      const cached = roomCardCache.get(cacheKey)
      if (cached) {
        setStatsByPuuid((prev) => (prev[puuid] === cached ? prev : { ...prev, [puuid]: cached }))
        continue
      }
      setStatsByPuuid((prev) => (prev[puuid] && prev[puuid].__loading ? prev : { ...prev, [puuid]: { __loading: true } }))
      const canLocal = row.isSelf && typeof api.matchLocal === 'function'
      const canRemote = typeof api.matchPlayerStats === 'function'
      if (!canLocal && !canRemote) {
        setStatsByPuuid((prev) => ({ ...prev, [puuid]: { __failed: true } }))
        continue
      }
      const task = canLocal
        ? loadLocalStats(api, { mode: 'all', count: 1000 })
        : loadPlayerStats(api, { puuid, mode: 'all', count: 1000 })
      Promise.resolve(task)
        .then((stats) => {
          if (!alive || !stats) return
          roomCardCache.set(cacheKey, stats)
          setStatsByPuuid((prev) => ({ ...prev, [puuid]: stats }))
        })
        .catch(() => {
          if (!alive) return
          setStatsByPuuid((prev) => ({ ...prev, [puuid]: { __failed: true } }))
        })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, myTeamPuuids, voteKey])

  const squads = useMemo(() => {
    const out = {}
    const ally = partyState && partyState.ally && typeof partyState.ally === 'object' ? partyState.ally : null
    const enemy = partyState && partyState.enemy && typeof partyState.enemy === 'object' ? partyState.enemy : null
    if (ally) {
      for (const [puuid, group] of Object.entries(ally)) {
        const squad = squadOf(group)
        if (squad) out[puuid] = squad
      }
    }
    if (enemy) {
      for (const [puuid, group] of Object.entries(enemy)) {
        const squad = squadOf(group)
        if (squad && !out[puuid]) out[puuid] = squad
      }
    }
    return out
  }, [partyState])

  const isMyTeam = (row) => (useLive ? row.side === mySide : row.side === 'blue')

  const loadingOf = (row) => {
    if (!isMyTeam(row) || !row.puuid || !api) return false
    const entry = statsByPuuid[row.puuid]
    return !entry || !!entry.__loading
  }

  const cardOf = (row) => {
    if (!row) return null
    if (isMyTeam(row) && row.puuid) {
      const entry = statsByPuuid[row.puuid]
      if (entry && !entry.__loading && !entry.__failed) {
        const card = cardFromStats(entry, { mode: 'all', scope: 'all', now })
        if (card && card.hasData) return card
        if (row.history) return cardFromLiveHistory(row.history, { mode: 'all', now })
        return card
      }
      if (entry && entry.__loading) return null
    }
    if (row.history) return cardFromLiveHistory(row.history, { mode: 'all', now })
    return null
  }

  const decorate = (row) => {
    const roleKey = row.role
    const card = cardOf(row)
    return {
      ...row,
      card,
      loading: loadingOf(row),
      displayName: row.name,
      iconId: row.profileIconId,
      roleLabel: ROLE_LABELS[roleKey] || '分路未知',
      championName: row.championId ? championNameOf(assets, row.championId) : '',
      squad: row.puuid ? squads[row.puuid] || null : null,
    }
  }

  const board = useMemo(() => ({
    blue: rows.blue.map(decorate),
    red: rows.red.map(decorate),
  }), [rows, statsByPuuid, assets, now, squads]) // eslint-disable-line react-hooks/exhaustive-deps

  const laneState = useMemo(() => {
    const allyRows = mySide === 'blue' ? board.blue : board.red
    const enemyRows = mySide === 'blue' ? board.red : board.blue
    const allySlots = laneRowsOf(allyRows)
    const enemySlots = laneRowsOf(enemyRows)
    const knownRoles = [...allySlots, ...enemySlots].some((slot) => slot.row && slot.row.role)
    const laneLabels = knownRoles
      ? LANE_ORDER.map((lane) => ROLE_LABELS[lane])
      : LANE_ORDER.map((_, index) => `对位 ${index + 1}`)
    return { allySlots, enemySlots, laneLabels, hasRows: allyRows.length + enemyRows.length > 0 }
  }, [board, mySide])

  const openStatsFor = useCallback((row) => {
    if (typeof onOpenStats !== 'function' || !row || !row.puuid) return
    const { base, tag } = splitDisplayName(row.name || '')
    onOpenStats({
      puuid: row.puuid,
      isSelf: !!row.isSelf,
      gameName: row.gameName || base,
      tagLine: row.tagLine || tag,
      profileIconId: row.profileIconId || 0,
      mode: 'all',
      gameId: null,
    })
  }, [onOpenStats])

  // 计时：优先用局内实时时长；拿不到时用进入「对局中」时记下的开始时间（页面会写明这是估算）
  const baseTime = live && live.data && live.data.game && Number.isFinite(Number(live.data.game.time)) ? Number(live.data.game.time) : null
  const liveAt = live ? live.at : 0
  let clock = null
  let clockNote = ''
  if (baseTime != null) clock = clockText(baseTime + Math.max(0, Math.floor((now - liveAt) / 1000)))
  else if (beginAt > 0 && now >= beginAt) {
    clock = clockText((now - beginAt) / 1000)
    clockNote = ' · 计时从检测到对局开始算起'
  }

  const economy = live && live.data && live.data.economy && live.data.economy.available ? live.data.economy : null
  const allyValue = economy ? Number(economy.allyValue) || 0 : 0
  const enemyValue = economy ? Number(economy.enemyValue) || 0 : 0
  const blueValue = allyIsBlue ? allyValue : enemyValue
  const redValue = allyIsBlue ? enemyValue : allyValue
  const diff = blueValue - redValue
  const queueName = (queue && queue.name) || ''

  // 投降记录：输入同意人数 → 按历史投降率从低到高标记未投降
  const surrenderBase = useMemo(() => myTeamRows.map((row, index) => {
    const puuid = row && row.puuid ? row.puuid : ''
    const entry = puuid ? statsByPuuid[puuid] : null
    const stats = entry && !entry.__loading && !entry.__failed ? entry : null
    let summary = stats ? surrenderRateFromStats(stats) : null
    if ((!summary || !summary.games) && row.history && Array.isArray(row.history.recent)) {
      const fallback = surrenderRateFromStats({ recentGames: row.history.recent })
      if (fallback.games) summary = fallback
    }
    const loading = isMyTeam(row) && !!puuid && (!entry || !!entry.__loading)
    return {
      key: puuid || `row-${index}`,
      puuid,
      name: mask(showName, row.name || `玩家 ${index + 1}`, row.puuid || row.name || index),
      championId: row.championId,
      iconId: row.profileIconId,
      rate: summary ? summary.rate : null,
      games: summary ? summary.games : 0,
      surrenders: summary ? summary.surrenders : 0,
      loading,
    }
  }), [myTeamRows, statsByPuuid, showName]) // eslint-disable-line react-hooks/exhaustive-deps

  const markedPlayers = useMemo(
    () => computeSurrenderMarks(surrenderBase, agreedCount === '' ? null : agreedCount),
    [surrenderBase, agreedCount]
  )
  const surrenderPlayers = useMemo(() => {
    const map = new Map(markedPlayers.map((player) => [player.key, player]))
    return surrenderBase.map((player) => map.get(player.key) || player)
  }, [markedPlayers, surrenderBase])

  useEffect(() => {
    if (!visible || !voteKey || savedVoteKeyRef.current === voteKey) return undefined
    savedVoteKeyRef.current = voteKey
    setAgreedCount('')
    setVoteSavedAt(0)
    setVoteNote('')
    if (!api || typeof api.surrenderVotesLoad !== 'function') return undefined
    let alive = true
    api.surrenderVotesLoad({ key: voteKey })
      .then((res) => {
        if (!alive) return
        const data = res && res.data !== undefined ? res.data : res
        if (!data || typeof data !== 'object') return
        if (data.agreedCount != null) setAgreedCount(String(data.agreedCount))
        if (Number(data.savedAt)) setVoteSavedAt(Number(data.savedAt))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [visible, voteKey, api])

  const saveVote = useCallback(async () => {
    if (agreedCount === '') {
      setVoteNote('请输入本局同意投降的人数（0-5）')
      return
    }
    const n = Number(agreedCount)
    if (!Number.isInteger(n) || n < 0 || n > 5) {
      setVoteNote('请输入 0 到 5 的整数')
      return
    }
    if (!api || typeof api.surrenderVotesSave !== 'function') {
      setVoteNote('本局记录接口不可用')
      return
    }
    try {
      const savedAt = Date.now()
      const record = {
        agreedCount: n,
        source: 'manual',
        savedAt,
        players: surrenderPlayers.map((player) => ({
          puuid: player.puuid,
          name: player.name,
          championId: player.championId,
          rate: player.rate,
          games: player.games,
          surrenders: player.surrenders,
          marked: player.marked,
        })),
      }
      await api.surrenderVotesSave({ key: voteKey, record })
      setVoteSavedAt(savedAt)
      setVoteNote('已保存本局结果')
    } catch (err) {
      setVoteNote((err && err.message) || '保存失败')
    }
  }, [agreedCount, surrenderPlayers, api, voteKey])

  const historyBoard = (
    <div className="ig-ongoing" aria-label="双方十人战绩">
      <OngoingTeamBlock
        side="blue"
        label="蓝队"
        list={board.blue}
        showName={showName}
        assets={assets}
        onOpen={openStatsFor}
        ongoingOf={ongoingOf}
        queueInfo={ongoingCards.queueInfo}
        queueId={currentQueueId}
        gameMode={currentGameMode}
        kdaOutliers={ongoingCards.kdaOutliers}
        selfPuuid={selfPuuid}
        batchLoading={ongoingCards.loading}
        onRetry={ongoingCards.refresh}
      />
      <OngoingTeamBlock
        side="red"
        label="红队"
        list={board.red}
        showName={showName}
        assets={assets}
        onOpen={openStatsFor}
        ongoingOf={ongoingOf}
        queueInfo={ongoingCards.queueInfo}
        queueId={currentQueueId}
        gameMode={currentGameMode}
        kdaOutliers={ongoingCards.kdaOutliers}
        selfPuuid={selfPuuid}
        batchLoading={ongoingCards.loading}
        onRetry={ongoingCards.refresh}
      />
    </div>
  )

  const lineupPanel = (side, slots, laneLabels) => {
    const list = slots.map((slot) => slot.row).filter(Boolean)
    const team = teamSummaryOf(list.map((row) => row.card))
    const ally = side === mySide
    const title = ally ? `我方 · ${side === 'blue' ? '蓝色方' : '红色方'}` : `敌方 · ${side === 'blue' ? '蓝色方' : '红色方'}`
    const sideEn = side === 'blue' ? 'BLUE SIDE' : 'RED SIDE'
    return (
      <section className={'ig-lineup ' + side} aria-label={title}>
        <div className="ig-panel-head">
          <b className={side}>{title}</b>
          <span>{sideEn} · 胜率 {pctText(team.winRate)} · 平均 KDA {team.kda != null && Number.isFinite(Number(team.kda)) ? Number(team.kda).toFixed(2) : '—'}</span>
        </div>
        <div className="ig-lrows">
          {slots.map((slot, index) => {
            const row = slot.row
            if (!row) {
              return (
                <div key={`empty-${side}-${slot.lane}`} className="ig-lrow ig-lrow-empty" aria-label={`${laneLabels[index]} 空位`}>
                  <span className="lane">{laneLabels[index]}</span>
                  <span className="empty-note">{ally ? '等待我方玩家' : '等待敌方玩家'}</span>
                </div>
              )
            }
            const liveInfo = row.live
            const econ = liveInfo && liveInfo.economy ? liveInfo.economy : null
            const kda = row.liveKda
              ? `${row.liveKda.kills}/${row.liveKda.deaths}/${row.liveKda.assists}`
              : (liveInfo && liveInfo.kills != null ? `${liveInfo.kills}/${liveInfo.deaths}/${liveInfo.assists}` : '—')
            const winRate = row.card && row.card.total ? pctText(row.card.total.winRate) : '—'
            const champs = row.card && Array.isArray(row.card.champs) ? row.card.champs.slice(0, 3) : []
            const clickable = typeof onOpenStats === 'function' && !!row.puuid
            return (
              <button
                key={(row.puuid || side + index) + ''}
                type="button"
                className="ig-lrow"
                disabled={!clickable}
                title={clickable ? `查看 ${mask(showName, row.name, row.puuid || row.name)} 的战绩详情` : undefined}
                onClick={clickable ? () => openStatsFor(row) : undefined}
              >
                {row.championId
                  ? <ChampIcon id={row.championId} size={null} className="champ" />
                  : <span className="lb-champ-fallback champ" aria-hidden="true" />}
                <span className="who">
                  <b>{mask(showName, row.name, row.puuid || row.name)}{row.isSelf ? <em>你</em> : null}</b>
                  <span>{[row.championName || '英雄未知', row.roleLabel, `历史胜率 ${winRate}`].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="ig-lchamps">
                  {champs.map((champ) => (
                    <ChampIcon
                      key={champ.championId}
                      id={champ.championId}
                      size={null}
                      title={`${championNameOf(assets, champ.championId)} · ${champ.games} 场 · 胜率 ${pctText(champ.winRate)}`}
                    />
                  ))}
                </span>
                <span className="kda"><b>{kda}</b><span>本局 KDA</span></span>
                <span className="meta" title={liveInfo && liveInfo.valueTitle ? liveInfo.valueTitle : undefined}>
                  <b>{econ && econ.level ? `Lv.${econ.level}` : 'Lv.—'}</b>
                  <span>{econ ? `${formatGold(econ.totalValue)} 经济` : '— 经济'}</span>
                </span>
                {liveInfo && liveInfo.alive === true ? <span className="tag alive">存活</span> : null}
                {liveInfo && liveInfo.alive === false ? <span className="tag dead">阵亡{econ && econ.respawnTimer ? ` ${econ.respawnTimer}s` : ''}</span> : null}
              </button>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <section className="cl-page lb-screen lb-ingame">
      <div className="ig-app">
        <header className="ig-head">
          <div className="ig-mode">
            <b>{queueName || '对局进行中'}</b>
            <span>5v5</span>
          </div>
          <span className="ig-pill"><i />对局进行中</span>
          <div className="ig-clock lb-clock" role="timer" aria-label="对局已进行时间" title={`局内计时${clockNote}`}>
            <b>{clock || '--:--'}</b>
            <span>局内计时</span>
          </div>
          <div className="seg ig-tabs" role="tablist" aria-label="对局页签">
            <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} data-tab="history" onClick={() => setTab('history')}>历史</button>
            <button type="button" role="tab" aria-selected={tab === 'live'} className={tab === 'live' ? 'on' : ''} data-tab="live" onClick={() => setTab('live')}>对局</button>
          </div>
          <span className="spacer" />
          {economy ? (
            <div className="ig-diff" title={`我方估值 ${formatGold(allyValue)} · 敌方估值 ${formatGold(enemyValue)}`}>
              经济估值差
              <b className={diff >= 0 ? 'blue' : 'red'}>{diff >= 0 ? '+' : '-'}{formatGold(Math.abs(diff))}</b>
              <span>{diff >= 0 ? '蓝方领先' : '红方领先'}</span>
            </div>
          ) : null}
        </header>

        <div className="ig-body">
          {error ? <p className="ig-error">局内实时数据暂时读取失败：{error}</p> : null}
          <div className="ig-view" hidden={tab !== 'history'}>
            {historyBoard}
          </div>
          <div className="ig-view" hidden={tab !== 'live'}>
            <div className="ig-live-grid lb-lineups">
              {lineupPanel(mySide, laneState.allySlots, laneState.laneLabels)}
              <LaneDiffPanel
                allySlots={laneState.allySlots}
                enemySlots={laneState.enemySlots}
                laneLabels={laneState.laneLabels}
                hasRows={laneState.hasRows}
              />
              {lineupPanel(mySide === 'blue' ? 'red' : 'blue', laneState.enemySlots, laneState.laneLabels)}
              <div className="ig-live-bottom">
                <EconPanel economy={economy} blueValue={blueValue} redValue={redValue} allyIsBlue={allyIsBlue} />
                <EventsPanel rulesState={rulesState} showName={showName} assets={assets} />
                <SurrenderPanel
                  players={surrenderPlayers}
                  agreedCount={agreedCount}
                  onAgreedChange={setAgreedCount}
                  onSave={saveVote}
                  voteSavedAt={voteSavedAt}
                  voteNote={voteNote}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
