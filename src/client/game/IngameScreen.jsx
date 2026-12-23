// 对局中：双方阵容 + 局内计时 + 投降投票手动记录。阵容优先取局内实时数据，取不到时用选人结束时留下的快照。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatGameClock, loadLiveGame, loadPlayerStats } from '../../lib/matchStats.js'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { computeSurrenderMarks, surrenderRateFromStats } from '../../lib/surrenderVotes.js'
import { Backdrop, ChampIcon, PositionIcon, artChampionFor } from '../ui.jsx'

const mask = (showName, text) => (showName ? text : '●●●●●●')

function formatGold(value) {
  const n = Number(value) || 0
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n))
}

// 一侧的阵容面板：英雄（或位置图标）、名字，右侧是位置与实时 KDA
function Lineup({ title, side, rows }) {
  return (
    <div className="lb-lineup lb-glass">
      <div className={'lb-col-head' + (side === 'r' ? ' enemy' : '')}><span>{title}</span><span className="side">{side === 'b' ? 'BLUE SIDE' : 'RED SIDE'}</span></div>
      {rows.map((row, index) => (
        <div key={(row.puuid || index) + ''} className={'lb-lrow ' + side + (row.isSelf ? ' me' : '')}>
          {row.championId ? <ChampIcon id={row.championId} size={32} /> : <PositionIcon role={row.role} className="role" />}
          <span className="nm">{row.name}{row.isSelf ? <span className="lb-tag gold">你</span> : null}{row.economy ? <span className="lb-econ-tag" title={row.valueTitle}>≈{formatGold(row.economy.totalValue)}</span> : null}</span>
          <span className="st">{ROLE_LABELS[row.role] || '任意位置'}{row.kda ? <small>{row.kda}</small> : null}</span>
        </div>
      ))}
      {!rows.length ? <div className="lb-pool-empty">等待对局数据</div> : null}
    </div>
  )
}

function percentText(rate) {
  if (rate == null || !Number.isFinite(Number(rate))) return '暂无历史'
  return `${Math.round(Number(rate) * 100)}%`
}

export default function IngameScreen({ api, visible, queue, snapshot, startedAt, showName, assets, onOpenStats }) {
  // live = { data, at }：at 是这次读取的时刻，计时在两次读取之间按经过时间推算
  const [live, setLive] = useState(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [rulesState, setRulesState] = useState(null)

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
    const id = setInterval(pull, 5000)
    return () => { alive = false; clearInterval(id) }
  }, [visible, api])

  const baseTime = live && live.data && live.data.game && Number.isFinite(Number(live.data.game.time)) ? Number(live.data.game.time) : null
  const liveAt = live ? live.at : 0
  useEffect(() => {
    if (!visible) return undefined
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [visible])

  const liveRows = useMemo(() => {
    const players = Array.isArray(live && live.data && live.data.players) ? live.data.players : []
    const blue = []
    const red = []
    players.forEach((player, index) => {
      const econ = player.economy && typeof player.economy === 'object' ? player.economy : null
      const row = {
        puuid: player.puuid,
        name: mask(showName, player.displayName || player.name || `玩家 ${index + 1}`),
        championId: Number(player.championId) || 0,
        role: normalizeRoleKey(player.position),
        isSelf: !!player.isSelf,
        kda: [player.kills, player.deaths, player.assists].every((n) => Number.isFinite(Number(n))) ? `${player.kills}/${player.deaths}/${player.assists}` : '',
        economy: econ ? { level: econ.level, itemGold: econ.itemGold, levelGold: econ.levelGold, totalValue: econ.totalValue, dead: !!econ.dead } : null,
        valueTitle: econ ? `装备价值 ${econ.itemGold} + 等级 ${econ.level} 级折算 ${econ.levelGold} = 综合 ${econ.totalValue} 金币` : '',
      }
      ;(String(player.teamKey || '').includes('200') ? red : blue).push(row)
    })
    return { blue, red }
  }, [live, showName])

  const snapshotRows = useMemo(() => {
    const toRows = (list, fallback) => (Array.isArray(list) ? list : []).map((member, index) => ({
      puuid: member.puuid,
      name: mask(showName, member.name || `${fallback} ${index + 1}`),
      championId: Number(member.championId || member.revealedChampionId || member.pickIntentId) || 0,
      role: normalizeRoleKey(member.roleKey || member.assignedPosition),
      isSelf: !!member.isSelf,
      kda: '',
    }))
    return {
      blue: toRows(snapshot && snapshot.myTeam, '玩家').map((row, i) => ({ ...row, name: mask(showName, (snapshot && snapshot.myTeam[i] && snapshot.myTeam[i].name) || `玩家 ${i + 1}`) })),
      red: toRows(snapshot && snapshot.theirTeam, '敌方'),
    }
  }, [snapshot, showName])

  const useLive = liveRows.blue.length + liveRows.red.length > 0
  const rows = useLive ? liveRows : snapshotRows
  // 计时：优先用局内实时时长；拿不到时用进入「对局中」时记下的开始时间（页面会写明这是估算）
  const beginAt = Number(snapshot && snapshot.startedAt) || Number(startedAt) || 0
  let clock = null
  let clockNote = ''
  if (baseTime != null) clock = formatGameClock(baseTime + Math.max(0, Math.floor((now - liveAt) / 1000)))
  else if (beginAt > 0 && now >= beginAt) {
    clock = formatGameClock((now - beginAt) / 1000)
    clockNote = ' · 计时从检测到对局开始算起'
  }
  const selfRow = [...rows.blue, ...rows.red].find((row) => row.isSelf)
  const groupKey = (queue && queue.group) || 'sr'
  const queueName = (queue && queue.name) || ''

  // 我方 5 人：优先按实时数据判断自己在蓝/红哪一侧；取不到实时数据时用选人快照的 myTeam
  const mySide = rows.blue.some((row) => row.isSelf) ? 'blue' : (rows.red.some((row) => row.isSelf) ? 'red' : 'blue')
  const teamRows = useMemo(() => {
    const source = useLive ? (mySide === 'blue' ? rows.blue : rows.red) : rows.blue
    return (Array.isArray(source) ? source : []).filter((row) => row.puuid).slice(0, 5)
  }, [useLive, mySide, rows])
  const teamPuuids = teamRows.map((row) => row.puuid).join(',')
  const voteKey = String(startedAt || (snapshot && snapshot.startedAt) || 0)

  const [surrenderStats, setSurrenderStats] = useState({})
  const [agreedCount, setAgreedCount] = useState('')
  const [voteSavedAt, setVoteSavedAt] = useState(0)
  const [voteNote, setVoteNote] = useState('')
  const savedVoteKeyRef = useRef('')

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

  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerStats !== 'function' || !teamPuuids) return undefined
    let alive = true
    const puuids = teamPuuids.split(',')
    setSurrenderStats((prev) => {
      const next = { ...prev }
      for (const puuid of puuids) if (!next[puuid] || next[puuid].stale) next[puuid] = { loading: true }
      return next
    })
    for (const puuid of puuids) {
      loadPlayerStats(api, { puuid, mode: 'all', count: 50 })
        .then((stats) => {
          if (!alive) return
          const summary = surrenderRateFromStats(stats)
          setSurrenderStats((prev) => ({ ...prev, [puuid]: { ...summary, loading: false, stale: false } }))
        })
        .catch(() => {
          if (!alive) return
          setSurrenderStats((prev) => ({ ...prev, [puuid]: { rate: null, games: 0, surrenders: 0, loading: false, error: true, stale: false } }))
        })
    }
    return () => { alive = false }
    // 只在进入对局 / 我方名单变化时重新统计
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, teamPuuids, voteKey])

  const surrenderPlayers = useMemo(() => {
    const base = teamRows.map((row) => {
      const info = surrenderStats[row.puuid] || {}
      return {
        puuid: row.puuid,
        name: row.name,
        championId: row.championId,
        rate: info.loading ? null : info.rate,
        games: Number(info.games) || 0,
        surrenders: Number(info.surrenders) || 0,
        loading: !!info.loading,
      }
    })
    return computeSurrenderMarks(base, agreedCount === '' ? null : agreedCount)
  }, [teamRows, surrenderStats, agreedCount])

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

  return (
    <section className="cl-page lb-screen lb-center-screen lb-ingame">
      <Backdrop championId={(selfRow && selfRow.championId) || artChampionFor(groupKey, assets)} assets={assets} />
      <div className="lb-found" style={{ flexDirection: 'column' }}>
        <span className="lb-pill neutral"><i />对局进行中</span>
        {queueName ? <h2 className="lb-h2">{queueName}</h2> : null}
        <div className="lb-clock" role="timer" aria-label="对局已进行时间">{clock || '--:--'}</div>
        <p className="lb-found-sub">{useLive ? '局内实时阵容' : '阵容来自选人结果'} · 对局结束后会自动进入结算画面{clockNote}</p>
        {error ? <p className="lb-found-sub lb-ingame-error">局内实时数据暂时读取失败：{error}</p> : null}
        <div className="lb-lineups">
          <Lineup title="我方 · 蓝色方" side="b" rows={rows.blue} />
          <Lineup title="敌方 · 红色方" side="r" rows={rows.red} />
        </div>
        {live && live.data && live.data.economy && live.data.economy.available ? (
          <div className="lb-econ-summary lb-glass" aria-label="经济估值差">
            <b>经济估值差</b>
            <span>我方 {formatGold(live.data.economy.allyValue)} · 敌方 {formatGold(live.data.economy.enemyValue)}</span>
            <strong className={Number(live.data.economy.diff) >= 0 ? 'lead' : 'behind'}>{Number(live.data.economy.diff) >= 0 ? '领先' : '落后'} {formatGold(Math.abs(Number(live.data.economy.diff) || 0))}</strong>
            <small>{live.data.economy.note}</small>
          </div>
        ) : null}
        {rulesState && ((rulesState.watched && rulesState.watched.length) || (rulesState.recent && rulesState.recent.length)) ? (
          <div className="lb-rules lb-glass" aria-label="局内事件提醒">
            <div className="lb-rules-head">
              <b>局内事件提醒</b>
              <span>{rulesState.enabled ? '按「对局助手 → 局内事件提醒」里的规则自动触发' : '规则总开关已在设置中关闭'}</span>
            </div>
            {rulesState.watched && rulesState.watched.length ? (
              <div className="lb-rules-list">
                {rulesState.watched.map((row, index) => (
                  <div key={(row.puuid || row.name || index) + ''} className="lb-rules-row">
                    {row.championId ? <ChampIcon id={row.championId} size={26} /> : <span className="lb-surrender-empty" />}
                    <span className="nm">{mask(showName, row.name || `玩家 ${index + 1}`)}{row.championName ? ` · ${row.championName}` : ''}</span>
                    <span className={'lb-rules-tag ' + (row.alive ? 'alive' : 'dead')}>{row.alive ? '存活' : `阵亡${row.respawnTimer ? ` ${row.respawnTimer}s` : ''}`}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {rulesState.recent && rulesState.recent.length ? (
              <div className="lb-rules-hits">
                {rulesState.recent.slice(0, 4).map((hit, index) => (
                  <div key={(hit.key || hit.at || index) + ':' + index} className="lb-rules-hit">
                    <time>{hit.gameTime != null ? formatGameClock(hit.gameTime) : ''}</time>
                    <span>{hit.text || hit.ruleName || '规则已触发'}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="lb-surrender lb-glass" aria-label="谁没投降">
          <div className="lb-surrender-head">
            <b>谁没投降</b>
            <span>自动票型拿不到：输入本局同意投降的人数，按历史投降率从低到高把最低的 {Math.max(0, surrenderPlayers.length - (Number(agreedCount) || 0))} 人标记为「未投降」</span>
          </div>
          <div className="lb-surrender-ctrl">
            <label htmlFor="lb-surrender-count">同意投降人数（0-5）</label>
            <input
              id="lb-surrender-count"
              type="number"
              min="0"
              max="5"
              inputMode="numeric"
              value={agreedCount}
              onChange={(event) => setAgreedCount(String(event.target.value).replace(/[^\d]/g, '').slice(0, 1))}
              placeholder="0-5"
            />
            <button type="button" className="lb-btn" disabled={agreedCount === ''} onClick={saveVote}>保存本局</button>
            {voteSavedAt ? <small>已保存于 {new Date(voteSavedAt).toLocaleTimeString('zh-CN', { hour12: false })}</small> : null}
            {voteNote ? <small className="lb-surrender-note">{voteNote}</small> : null}
          </div>
          <div className="lb-surrender-list">
            {surrenderPlayers.map((player) => (
              <div key={player.puuid} className={'lb-surrender-row' + (player.marked === 'agree' ? ' is-agree' : '') + (player.marked === 'not_surrender' ? ' is-no' : '')}>
                {player.championId ? <ChampIcon id={player.championId} size={26} /> : <span className="lb-surrender-empty" />}
                <span className="nm">{player.name}</span>
                <span className="rate">
                  {player.loading
                    ? '统计历史投降率中…'
                    : player.rate == null
                      ? '暂无历史数据'
                      : `投降率 ${percentText(player.rate)}（${player.surrenders}/${player.games} 场）`}
                </span>
                <span className={'tag' + (player.marked === 'agree' ? ' agree' : '')}>
                  {player.marked === 'agree' ? '同意' : player.marked === 'not_surrender' ? '未投降' : '待输入'}
                </span>
              </div>
            ))}
            {!surrenderPlayers.length ? <div className="lb-pool-empty">等待我方阵容数据</div> : null}
          </div>
        </div>
        {onOpenStats ? <button type="button" className="lb-btn" style={{ marginTop: 22 }} onClick={() => onOpenStats()}>查看详细战绩</button> : null}
      </div>
    </section>
  )
}
