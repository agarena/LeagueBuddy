// 结算：胜负、击杀比、自己的数据卡与十人战绩表。数据来自本机归档（对局结束后自动同步写入），同步完成前显示读取状态。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatGameClock, itemIconUrls, loadGameDetail, loadGameList, queueLabel } from '../../lib/matchStats.js'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { AssetIcon, Avatar, Backdrop, ChampIcon, PositionIcon, artChampionFor } from '../ui.jsx'

// 本机战绩归档只收录这些队列（与 core/matches/mode-sync.js 的 MODE_QUEUES 一致）；其它模式不提供结算明细
export const ARCHIVED_QUEUES = [420, 440, 430, 480, 450, 2400, 2410, 2450]
export function isArchivedQueue(queueId) {
  const id = Number(queueId) || 0
  // 拿不到当前队列时按「可能收录」处理，交给轮询与超时说明
  return id === 0 || ARCHIVED_QUEUES.includes(id)
}

const MAX_TRIES = 15
const RETRY_MS = 4000
// 对局创建时间不会早于进入「对局中」的时刻太多；窗口留小一点，避免把上一局认成这一局
const LOOK_BACK_MS = 2 * 60 * 1000
const ROLE_ORDER = ['top', 'jungle', 'mid', 'bottom', 'utility']
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : null)
const pct = (value) => {
  const n = num(value)
  if (n == null) return null
  return Math.round(n > 0 && n <= 1 ? n * 100 : n)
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

export default function ResultScreen({ api, visible, phase, startedAt, summoner, showName, assets, queue, queueId, busy, onPlayAgain, onOpenStats }) {
  const [game, setGame] = useState(null)
  const [participants, setParticipants] = useState([])
  const [status, setStatus] = useState('waiting')
  const [tries, setTries] = useState(0)
  const [reloadNonce, setReloadNonce] = useState(0)
  const selfPuuid = (summoner && summoner.puuid) || ''
  const finished = phase === 'EndOfGame'
  const archived = isArchivedQueue(queueId != null ? queueId : (queue && queue.queueId))

  const findGame = useCallback(async () => {
    const doc = await loadGameList(api, { mode: 'all', count: 5 })
    const games = (doc && Array.isArray(doc.games) ? doc.games : []).slice()
    if (!games.length) return null
    // 只认开局之后产生的最新一局；拿不到开局时间时取归档里最新的一局
    const hit = startedAt
      ? games.filter((g) => Number(g.creation) >= startedAt - LOOK_BACK_MS).sort((x, y) => Number(y.creation) - Number(x.creation))[0]
      : games.slice().sort((x, y) => Number(y.creation) - Number(x.creation))[0]
    if (!hit) return null
    const detail = await loadGameDetail(api, hit.gameId)
    return { game: { ...hit, ...(detail && detail.game ? detail.game : {}) }, participants: (detail && Array.isArray(detail.participants) ? detail.participants : []) }
  }, [api, startedAt])

  useEffect(() => {
    if (!visible || !api || !finished || typeof api.matchGames !== 'function') return undefined
    if (!archived) { setStatus('unsupported'); return undefined }
    let alive = true
    let timer = null
    setStatus('loading')
    const attempt = async () => {
      try {
        const found = await findGame()
        if (!alive) return
        if (found) { setGame(found.game); setParticipants(found.participants); setStatus('ready'); return }
      } catch {
        /* 归档还没写完或读取瞬时失败：下一轮再试 */
      }
      if (!alive) return
      setTries((n) => {
        const next = n + 1
        if (next >= MAX_TRIES) setStatus('missing')
        else timer = setTimeout(attempt, RETRY_MS)
        return next
      })
    }
    attempt()
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [visible, api, finished, archived, findGame, reloadNonce])

  const view = useMemo(() => {
    if (!game) return null
    const list = participants.map((p, index) => {
      const sideRaw = String(p.side || '').toLowerCase()
      const side = sideRaw.includes('red') ? 'r' : sideRaw.includes('blue') ? 'b' : (index < Math.ceil(participants.length / 2) ? 'b' : 'r')
      return {
        puuid: p.puuid,
        side,
        role: normalizeRoleKey(p.position),
        championId: Number(p.championId) || 0,
        iconId: Number(p.profileIconId) || 0,
        name: showName ? [p.gameName, p.tagLine ? `#${p.tagLine}` : ''].join('') || `玩家 ${index + 1}` : '●●●●●●',
        kills: num(p.kills), deaths: num(p.deaths), assists: num(p.assists),
        kp: pct(p.killParticipation),
        cs: num(p.cs), gold: num(p.goldEarned), damageDealt: num(p.damageDealt),
        items: Array.isArray(p.items) ? p.items : [],
      }
    })
    const byRole = (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)
    const blue = list.filter((p) => p.side === 'b').sort(byRole)
    const red = list.filter((p) => p.side === 'r').sort(byRole)
    const killsOf = (rows) => rows.reduce((sum, p) => sum + (p.kills || 0), 0)
    const me = list.find((p) => p.puuid && p.puuid === selfPuuid) || null
    const maxDamage = list.reduce((max, p) => Math.max(max, p.damageDealt || 0), 0)
    return {
      win: game.win === true,
      blue, red,
      blueKills: killsOf(blue), redKills: killsOf(red),
      me,
      maxDamage,
      duration: num(game.durationSec),
      surrender: game.isSurrender === true,
    }
  }, [game, participants, selfPuuid, showName])

  const title = !finished ? '本局即将结束' : status === 'ready' && view ? (view.win ? '胜利' : view.surrender ? '失败 · 有玩家投降' : '失败') : '本局已结束'
  const heroChampion = (view && view.me && view.me.championId) || artChampionFor((queue && queue.group) || 'sr', assets)

  return (
    <section className={'cl-page lb-screen lb-result' + (view && !view.win ? ' loss' : '')}>
      <Backdrop championId={heroChampion} assets={assets} />
      <div className="lb-result-top">
        <div className="lb-result-hero">
          <div className="lbl">{queueLabel(game ? game.queueId : (queue && queue.queueId)) || (queue && queue.name) || '对局'}{view && view.duration ? ` · ${formatGameClock(view.duration)}` : ''}</div>
          <h1>{title}</h1>
          <div className="score">
            {view ? <><span className="b">{view.blueKills}</span><i>:</i><span className="r">{view.redKills}</span><span>{finished ? '' : '正在结算'}</span></> : <span className="lb-sk"><i /></span>}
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
            <div className="lb-brow team b">我方 · 蓝色方</div>
            {view.blue.map((row) => <Row key={row.puuid || row.name} row={row} isSelf={!!row.puuid && row.puuid === selfPuuid} assets={assets} maxDamage={view.maxDamage} />)}
            {!view.blue.length && !view.red.length ? <div className="lb-pool-empty">这一局的十人明细还没有写入本机归档</div> : null}
            <div className="lb-brow team r">敌方 · 红色方</div>
            {view.red.map((row) => <Row key={row.puuid || row.name} row={row} isSelf={!!row.puuid && row.puuid === selfPuuid} assets={assets} maxDamage={view.maxDamage} />)}
          </>
        ) : (
          <div className="lb-pool-empty">
            {status === 'unsupported'
              ? '本机战绩归档只收录 单排/双排、灵活排位、匹配和大乱斗，这个模式的对局没有结算明细；可以到客户端里查看战绩。'
              : status === 'missing'
              ? <>暂时没在本机战绩里找到这一局。<button type="button" className="lb-btn" style={{ marginLeft: 10 }} onClick={() => { setTries(0); setReloadNonce((n) => n + 1) }}>重新读取</button></>
              : status === 'error' ? '结算数据读取失败，可以到「战绩」页查看。'
                : <span className="lb-sk"><i /> {finished ? '对局已结束，正在等待本机战绩写入…' : '对局结束后自动读取结算数据…'}</span>}
          </div>
        )}
      </div>

      <div className="lb-result-foot">
        <span className="note">数据来源：本机战绩归档（对局结束后自动同步）</span>
        <button type="button" className="lb-btn lb-btn-gold" disabled={!!busy} onClick={onPlayAgain}>{busy === 'playAgain' ? '正在返回…' : '返回房间 / 再来一局'}</button>
        {onOpenStats ? <button type="button" className="lb-btn" onClick={() => onOpenStats()}>查看详细战绩</button> : null}
      </div>
    </section>
  )
}
