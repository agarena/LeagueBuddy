// 结算：胜负、击杀比、自己的数据卡与全员战绩表。
// 数据来自服务器战绩（经客户端查询，不限模式：人机、大乱斗、轮换模式同样有明细），对局结束后自动读取；
// 服务器战绩通道不可用时退回本机战绩归档（只收录常用模式），并在页面上写明数据来源。
import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatGameClock, itemIconUrls, loadGameDetail, loadGameList, loadSelfRecentGame, queueLabel } from '../../lib/matchStats.js'
import { normalizeRoleKey } from '../../lib/clientRoom.js'
import { hiddenNameCode } from '../../lib/nameVisibility.js'
import { AssetIcon, Avatar, Backdrop, ChampIcon, PositionIcon, artChampionFor } from '../ui.jsx'

const MAX_TRIES = 15
// 服务器战绩在结束后通常几十秒内出现：每 6 秒读一次，最多约一分半
const RETRY_MS = 6000
// 对局创建时间不会早于进入「对局中」的时刻太多；窗口留小一点，避免把上一局认成这一局
const LOOK_BACK_MS = 2 * 60 * 1000
const ROLE_ORDER = ['top', 'jungle', 'mid', 'bottom', 'utility']
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : null)
const pct = (value) => {
  const n = num(value)
  if (n == null) return null
  return Math.round(n > 0 && n <= 1 ? n * 100 : n)
}
const errorText = (err) => String((err && err.message) || err || '未知错误').replace(/\s+/g, ' ').trim().slice(0, 160)

// 对局开始时间：今天 / 昨天 / 几月几日
export function whenText(ms) {
  const t = Number(ms)
  if (!Number.isFinite(t) || t <= 0) return ''
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return ''
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const today = day(new Date())
  const diff = Math.round((today - day(d)) / 86400000)
  if (diff === 0) return `今天 ${hm}`
  if (diff === 1) return `昨天 ${hm}`
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
}

function Row({ row, isSelf, assets, maxDamage }) {
  const damage = row.damageDealt == null ? null : row.damageDealt
  return (
    <div className={'lb-brow ' + row.side + (isSelf ? ' me' : '')}>
      <PositionIcon role={row.role} className="role" />
      <ChampIcon id={row.championId} size={28} className="champ" />
      <span className="nm"><Avatar iconId={row.iconId} name={row.name} size={20} />{row.name}{isSelf ? <span className="lb-tag gold">你</span> : null}</span>
      <span className="num">{row.kills} <i>/</i> {row.deaths} <i>/</i> {row.assists}<i className="sub"> 参团 {row.kp == null ? '—' : `${row.kp}%`}</i></span>
      <span className="num">{row.cs == null ? '—' : row.cs}<i className="sub"> 补刀</i></span>
      <span className="num">{row.gold == null ? '—' : row.gold.toLocaleString('zh-CN')}<i className="sub"> 金币</i></span>
      <span className="num">{damage == null ? '—' : damage.toLocaleString('zh-CN')}<i className="sub"> 伤害</i></span>
      <span className="items">
        {(row.items || []).filter(Boolean).slice(0, 6).map((itemId, i) => <AssetIcon key={i} srcs={itemIconUrls(itemId, assets && assets.items)} size={22} />)}
      </span>
      <span className="dm"><i className={damage != null && maxDamage && damage >= maxDamage ? 'top' : ''} style={{ width: damage != null && maxDamage ? `${Math.max(4, Math.round((damage / maxDamage) * 100))}%` : '0%' }} /></span>
    </div>
  )
}

// 把一局的参与者整理成表格行；名字按隐私设置显示
export function resultRows(participants, showName) {
  return (Array.isArray(participants) ? participants : []).map((p, index) => {
    const sideRaw = String(p.side || '').toLowerCase()
    return {
      puuid: p.puuid || '',
      teamId: p.teamId == null ? null : Number(p.teamId),
      side: sideRaw.includes('red') ? 'r' : sideRaw.includes('blue') ? 'b' : null,
      role: normalizeRoleKey(p.position),
      championId: Number(p.championId) || 0,
      iconId: Number(p.profileIconId) || 0,
      name: showName ? [p.gameName, p.tagLine ? `#${p.tagLine}` : ''].join('') || `玩家 ${index + 1}` : hiddenNameCode(p.puuid || index),
      kills: num(p.kills), deaths: num(p.deaths), assists: num(p.assists),
      kp: pct(p.killParticipation),
      cs: num(p.cs), gold: num(p.goldEarned), damageDealt: num(p.damageDealt),
      items: Array.isArray(p.items) ? p.items : [],
    }
  })
}

// 分成「我方 / 对方」两组：两队模式按蓝红方（自己所在的一侧是我方），多队伍模式（斗魂竞技场等）按队伍
export function groupResultTeams(rows, selfPuuid) {
  const list = Array.isArray(rows) ? rows : []
  const me = list.find((p) => p.puuid && p.puuid === selfPuuid) || null
  const byRole = (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)
  const twoTeam = list.length > 0 && list.every((p) => p.side)
  let ally, enemy, allyLabel, enemyLabel
  if (twoTeam) {
    const allySide = me ? me.side : list[0].side
    const other = allySide === 'b' ? 'r' : 'b'
    const name = (side) => (side === 'b' ? '蓝色方' : '红色方')
    ally = list.filter((p) => p.side === allySide).sort(byRole).map((p) => ({ ...p, side: 'b' }))
    enemy = list.filter((p) => p.side !== allySide).sort(byRole).map((p) => ({ ...p, side: 'r' }))
    allyLabel = `我方 · ${name(allySide)}`
    enemyLabel = `敌方 · ${name(other)}`
  } else {
    // 多队伍：自己的队伍在前，其余玩家按队伍排在一起
    const myTeam = me && me.teamId != null ? me.teamId : (list[0] ? list[0].teamId : null)
    const mine = (p) => (myTeam == null ? list.indexOf(p) < Math.max(1, Math.ceil(list.length / 2)) : p.teamId === myTeam)
    const byTeam = (a, b) => (a.teamId == null ? 1 : 0) - (b.teamId == null ? 1 : 0) || (a.teamId || 0) - (b.teamId || 0) || byRole(a, b)
    ally = list.filter(mine).sort(byTeam).map((p) => ({ ...p, side: 'b' }))
    enemy = list.filter((p) => !mine(p)).sort(byTeam).map((p) => ({ ...p, side: 'r' }))
    allyLabel = '我方'
    enemyLabel = new Set(list.filter((p) => !mine(p)).map((p) => p.teamId)).size > 1 ? '其他队伍' : '对方'
  }
  const killsOf = (group) => group.reduce((sum, p) => sum + (p.kills || 0), 0)
  return {
    ally, enemy, allyLabel, enemyLabel,
    allyKills: killsOf(ally), enemyKills: killsOf(enemy),
    me,
    maxDamage: list.reduce((max, p) => Math.max(max, p.damageDealt || 0), 0),
  }
}

// 本机战绩归档里找这一局（服务器战绩通道不可用时的退路；归档只收录常用模式）
async function findGameInLocalArchive(api, startedAt) {
  const doc = await loadGameList(api, { mode: 'all', count: 5 })
  const games = (doc && Array.isArray(doc.games) ? doc.games : []).slice()
  if (!games.length) return null
  const sorted = games.slice().sort((x, y) => Number(y.creation) - Number(x.creation))
  // 只认开局之后产生的最新一局；拿不到开局时间时取归档里最新的一局
  const hit = startedAt ? sorted.find((g) => Number(g.creation) >= startedAt - LOOK_BACK_MS) : sorted[0]
  if (!hit) return null
  const detail = await loadGameDetail(api, hit.gameId)
  if (!detail || !Array.isArray(detail.participants) || !detail.participants.length) return null
  return { game: { ...hit, ...(detail.game || {}) }, participants: detail.participants, source: 'local' }
}

export default function ResultScreen({ api, visible, phase, startedAt, summoner, showName, assets, queue, queueId, busy, onPlayAgain, onOpenStats }) {
  const [game, setGame] = useState(null)
  const [participants, setParticipants] = useState([])
  const [source, setSource] = useState('sgp')
  const [status, setStatus] = useState('waiting')
  const [lastError, setLastError] = useState('')
  const [tries, setTries] = useState(0)
  const [reloadNonce, setReloadNonce] = useState(0)
  const selfPuuid = (summoner && summoner.puuid) || ''
  const finished = phase === 'EndOfGame'

  // 一次读取。返回 { game, participants, source }，或者 { pending, error } 表示这一轮还没拿到
  const findGame = useCallback(async () => {
    const minCreationMs = startedAt ? startedAt - LOOK_BACK_MS : 0
    try {
      const res = await loadSelfRecentGame(api, { puuid: selfPuuid, minCreationMs })
      if (res && res.found) {
        const rows = Array.isArray(res.participants) ? res.participants : []
        if (rows.length) return { game: res.game, participants: rows, source: 'sgp' }
      }
      // 服务器这次没响应、数据是缓存里的：不能当成「还没有战绩」
      if (res && res.offline) return { pending: true, error: '服务器战绩暂时读不到（客户端没有响应）' }
      return { pending: true, error: '' }
    } catch (err) {
      // 服务器战绩通道不可用（不支持的服务器、网络失败等）：退回本机归档，并把原因留在页面上
      const local = await findGameInLocalArchive(api, startedAt).catch(() => null)
      if (local) return { ...local, note: errorText(err) }
      return { pending: true, error: errorText(err) }
    }
  }, [api, startedAt, selfPuuid])

  useEffect(() => {
    if (!visible || !api || !finished) return undefined
    if (typeof api.matchSelfRecentGame !== 'function' && typeof api.matchGames !== 'function') return undefined
    let alive = true
    let timer = null
    setLastError('')
    setTries(0)
    if (!selfPuuid) {
      setStatus('error')
      setLastError('拿不到当前登录的账号，无法查询这一局的战绩')
      return undefined
    }
    setStatus('loading')
    const attempt = async () => {
      let outcome
      try {
        outcome = await findGame()
      } catch (err) {
        outcome = { pending: true, error: errorText(err) }
      }
      if (!alive) return
      if (outcome && outcome.game) {
        setGame(outcome.game)
        setParticipants(outcome.participants)
        setSource(outcome.source || 'sgp')
        setLastError(outcome.note || '')
        setStatus('ready')
        return
      }
      if (outcome && outcome.error) setLastError(outcome.error)
      setTries((n) => {
        const next = n + 1
        if (next >= MAX_TRIES) setStatus(outcome && outcome.error ? 'error' : 'missing')
        else timer = setTimeout(attempt, RETRY_MS)
        return next
      })
    }
    attempt()
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [visible, api, finished, findGame, reloadNonce, selfPuuid])

  const view = useMemo(() => {
    if (!game) return null
    const teams = groupResultTeams(resultRows(participants, showName), selfPuuid)
    return {
      ...teams,
      win: game.win === true,
      duration: num(game.durationSec),
      surrender: game.isSurrender === true,
    }
  }, [game, participants, selfPuuid, showName])

  const title = !finished ? '本局即将结束' : status === 'ready' && view ? (view.win ? '胜利' : view.surrender ? '失败 · 有玩家投降' : '失败') : '本局已结束'
  const heroChampion = (view && view.me && view.me.championId) || artChampionFor((queue && queue.group) || 'sr', assets)
  const retry = () => { setTries(0); setReloadNonce((n) => n + 1) }

  return (
    <section className={'cl-page lb-screen lb-result' + (view && !view.win ? ' loss' : '')}>
      <Backdrop championId={heroChampion} assets={assets} />
      <div className="lb-result-top">
        <div className="lb-result-hero">
          <div className="lbl">{queueLabel(game ? game.queueId : (queueId != null ? queueId : (queue && queue.queueId))) || (queue && queue.name) || '对局'}{view && view.duration ? ` · ${formatGameClock(view.duration)}` : ''}</div>
          <h1>{title}</h1>
          <div className="score">
            {view ? <><span className="b">{view.allyKills}</span><i>:</i><span className="r">{view.enemyKills}</span><span>{finished ? whenText(game && game.creation) : '正在结算'}</span></> : <span className="lb-sk"><i /></span>}
          </div>
        </div>
        {view && view.me ? (
          <div className="lb-glass lb-result-me">
            <ChampIcon id={view.me.championId} size={60} className="champ" />
            <div>
              <div className="kda">{view.me.kills} <em>/</em> {view.me.deaths} <em>/</em> {view.me.assists}</div>
              <div className="m">
                <span>参团 <b>{view.me.kp == null ? '—' : `${view.me.kp}%`}</b></span>
                <span>补刀 <b>{view.me.cs == null ? '—' : view.me.cs}</b></span>
                <span>伤害 <b>{view.me.damageDealt == null ? '—' : view.me.damageDealt.toLocaleString('zh-CN')}</b></span>
                <span>金币 <b>{view.me.gold == null ? '—' : view.me.gold.toLocaleString('zh-CN')}</b></span>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="lb-glass lb-board" aria-live="polite">
        <div className="lb-brow head">
          <span /><span /><span>玩家</span><span>KDA</span><span>补刀</span><span>金币</span><span>伤害</span><span>装备</span><span />
        </div>
        {status === 'ready' && view ? (
          <>
            <div className="lb-brow team b">{view.allyLabel}</div>
            {view.ally.map((row) => <Row key={row.puuid || row.name} row={row} isSelf={!!row.puuid && row.puuid === selfPuuid} assets={assets} maxDamage={view.maxDamage} />)}
            <div className="lb-brow team r">{view.enemyLabel}</div>
            {view.enemy.map((row) => <Row key={row.puuid || row.name} row={row} isSelf={!!row.puuid && row.puuid === selfPuuid} assets={assets} maxDamage={view.maxDamage} />)}
            {!view.ally.length && !view.enemy.length ? <div className="lb-pool-empty">这一局的玩家明细还没有写入战绩</div> : null}
          </>
        ) : (
          <div className="lb-pool-empty">
            {status === 'missing'
              ? <>服务器战绩里暂时没有这一局。自定义对局、练习工具这类模式不记录战绩，其它对局一般会在结束后一两分钟内出现。<button type="button" className="lb-btn" style={{ marginLeft: 10 }} onClick={retry}>重新读取</button></>
              : status === 'error'
                ? <>战绩读取失败{lastError ? `：${lastError}` : ''}。可以到「战绩」页或客户端里查看这一局。<button type="button" className="lb-btn" style={{ marginLeft: 10 }} onClick={retry}>重新读取</button></>
                : <span className="lb-sk"><i /> {finished ? '对局已结束，正在读取这一局的战绩…' : '对局结束后自动读取战绩…'}</span>}
          </div>
        )}
      </div>

      <div className="lb-result-foot">
        <span className="note" title={source === 'local' && lastError ? `服务器战绩读取失败：${lastError}` : undefined}>
          {status !== 'ready'
            ? '数据来源：服务器战绩（不限模式，对局结束后自动读取）'
            : source === 'local'
              ? `数据来源：本机战绩归档（服务器战绩暂时读不到${lastError ? `：${lastError}` : ''}）`
              : '数据来源：服务器战绩（不限模式）'}
        </span>
        <button type="button" className="lb-btn lb-btn-gold" disabled={!!busy} onClick={onPlayAgain}>{busy === 'playAgain' ? '正在返回…' : '返回房间 / 再来一局'}</button>
        {onOpenStats ? <button type="button" className="lb-btn" onClick={() => onOpenStats()}>查看详细战绩</button> : null}
      </div>
    </section>
  )
}
