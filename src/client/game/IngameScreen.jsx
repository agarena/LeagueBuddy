// 对局中：双方阵容 + 局内计时。阵容优先取局内实时数据，取不到时用选人结束时留下的快照。
import { useEffect, useMemo, useState } from 'react'
import { formatGameClock, loadLiveGame } from '../../lib/matchStats.js'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { Backdrop, ChampIcon, PositionIcon, artChampionFor } from '../ui.jsx'

const mask = (showName, text) => (showName ? text : '●●●●●●')

function Lineup({ title, side, rows }) {
  return (
    <div className="lb-lineup">
      <div className={'lb-col-head' + (side === 'r' ? ' enemy' : '')}><span>{title}</span><span className="side">{side === 'b' ? 'BLUE SIDE' : 'RED SIDE'}</span></div>
      {rows.map((row, index) => (
        <div key={(row.puuid || index) + ''} className={'lb-lrow ' + side + (row.isSelf ? ' me' : '')}>
          {row.championId ? <ChampIcon id={row.championId} size={32} /> : <PositionIcon role={row.role} className="role" />}
          <span style={{ minWidth: 0 }}>
            <span className="nm">{row.name}{row.isSelf ? <span className="lb-tag gold">你</span> : null}</span>
            <span className="st">{ROLE_LABELS[row.role] || '—'}{row.kda ? ` · ${row.kda}` : ''}</span>
          </span>
        </div>
      ))}
      {!rows.length ? <div className="lb-pool-empty">等待对局数据</div> : null}
    </div>
  )
}

export default function IngameScreen({ api, visible, queue, snapshot, showName, assets, onOpenStats }) {
  // live = { data, at }：at 是这次读取的时刻，计时在两次读取之间按经过时间推算
  const [live, setLive] = useState(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())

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
      const row = {
        puuid: player.puuid,
        name: mask(showName, player.displayName || player.name || `玩家 ${index + 1}`),
        championId: Number(player.championId) || 0,
        role: normalizeRoleKey(player.position),
        isSelf: !!player.isSelf,
        kda: [player.kills, player.deaths, player.assists].every((n) => Number.isFinite(Number(n))) ? `${player.kills}/${player.deaths}/${player.assists}` : '',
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
  let clock = null
  if (baseTime != null) clock = formatGameClock(baseTime + Math.max(0, Math.floor((now - liveAt) / 1000)))
  else if (snapshot && snapshot.startedAt) clock = formatGameClock((now - snapshot.startedAt) / 1000)
  const selfRow = [...rows.blue, ...rows.red].find((row) => row.isSelf)
  const groupKey = (queue && queue.group) || 'sr'

  return (
    <section className="cl-page lb-screen lb-center-screen lb-ingame">
      <Backdrop championId={(selfRow && selfRow.championId) || artChampionFor(groupKey, assets)} assets={assets} />
      <div className="lb-found" style={{ flexDirection: 'column' }}>
        <span className="lb-pill neutral"><i />对局进行中{(queue && queue.name) ? ` · ${queue.name}` : ''}</span>
        <div className="lb-clock" role="timer" aria-label="对局已进行时间">{clock || '--:--'}</div>
        <p className="lb-found-sub">{useLive ? '局内实时阵容' : '阵容来自选人结果'} · 对局结束后会自动进入结算画面</p>
        {error ? <p className="lb-found-sub lb-ingame-error">局内实时数据暂时读取失败：{error}</p> : null}
        <div className="lb-lineups">
          <Lineup title="我方 · 蓝色方" side="b" rows={rows.blue} />
          <Lineup title="敌方 · 红色方" side="r" rows={rows.red} />
        </div>
        {onOpenStats ? <button type="button" className="lb-btn" style={{ marginTop: 22 }} onClick={() => onOpenStats()}>查看详细战绩</button> : null}
      </div>
    </section>
  )
}
