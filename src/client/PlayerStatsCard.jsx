// 共用战绩卡：BP「战绩查询」与进入游戏「历史」页签都用这一套。
// 数据由 cardFromStats / cardFromLiveHistory 提供；没有数字时如实显示占位，不编数字。
import { useEffect, useRef, useState } from 'react'
import { Avatar, ChampIcon, championNameOf } from './ui.jsx'
import { fmtGameTime, pctText, positionLabel, wrClass } from '../lib/playerCardStats.js'
import { queueLabel } from '../lib/matchStats.js'
import { hiddenNameCode } from '../lib/nameVisibility.js'

const RECENT_GAP_PX = 3
const RECENT_MIN_ROW_PX = 27
const RECENT_MAX_ROWS = 8

export function recentRowLimitFor(height, max = RECENT_MAX_ROWS) {
  const h = Number(height)
  if (!Number.isFinite(h) || h <= 0) return Math.min(6, max)
  return Math.max(1, Math.min(max, Math.floor((h + RECENT_GAP_PX) / RECENT_MIN_ROW_PX)))
}

// 与稿子一致：宽 <=1599 最多 5 行，其余最多 6 行；可用高度 >=1100（按应用顶栏 58px 折算）才放开到 8 行
export function recentRowCapFor(width, height) {
  const w = Number(width) || 0
  const avail = (Number(height) || 0) - 58
  if (avail >= 1100) return RECENT_MAX_ROWS
  return w <= 1599 ? 5 : 6
}

function useRecentRowLimit(ref, count) {
  const [limit, setLimit] = useState(6)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => {
      const cap = typeof window !== 'undefined' ? recentRowCapFor(window.innerWidth, window.innerHeight) : RECENT_MAX_ROWS
      setLimit(Math.min(recentRowLimitFor(el.clientHeight, cap), cap))
    }
    measure()
    let observer = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(measure)
      observer.observe(el)
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', measure)
    return () => {
      if (observer) observer.disconnect()
      if (typeof window !== 'undefined') window.removeEventListener('resize', measure)
    }
  }, [count])
  return limit
}

function avgText(value, digits = 1) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return digits > 0 ? num.toFixed(digits) : String(Math.round(num))
}

function recentRow(game, index, labelOf) {
  const win = game && game.win === true
  const championName = labelOf ? labelOf(game && game.championId) : ''
  const title = `${championName ? championName + ' · ' : ''}${queueLabel(game && game.queueId)} · ${fmtGameTime(game && game.creation)} · ${win ? '胜利' : '失败'}`
  return (
    <span key={(game && game.gameId) || index} className={'d-tr ' + (win ? 'w' : 'l')} title={title}>
      <ChampIcon id={game && game.championId} size={null} className="tr-icon" />
      <span className="tr-main">
        <span className="tr-mode">{queueLabel(game && game.queueId)}</span>
        <span className="tr-sub">
          <span className="tr-time">{fmtGameTime(game && game.creation)}</span>
          <em className="tr-res">{win ? '胜' : '负'}</em>
        </span>
      </span>
      <span className="tr-kda">{Number(game && game.kills) || 0}<i>/</i>{Number(game && game.deaths) || 0}<i>/</i>{Number(game && game.assists) || 0}</span>
    </span>
  )
}

export function HiddenPlayerCard({ index = 0 }) {
  return (
    <div className="d-tcard is-hidden" aria-label={`敌方玩家 ${index + 1} 未公开`}>
      <span className="d-tc-hidden-q">?</span>
      <b>未公开</b>
      <span>进入游戏后可见</span>
    </div>
  )
}

export default function PlayerStatsCard({
  card, loading = false, name = '', iconId = 0, roleLabel = '', championName = '', isSelf = false, squad = null,
  showName = true, modeLabel = '全部模式', assets = null, onClick = null, extra = null,
}) {
  const recentRef = useRef(null)
  const games = card && Array.isArray(card.recentGames) ? card.recentGames : []
  const limit = useRecentRowLimit(recentRef, games.length)
  const hasData = !!(card && card.hasData)
  const displayName = showName ? (name || '玩家') : hiddenNameCode(name || roleLabel || 'card')
  const sub = [roleLabel, championName].filter(Boolean).join(' · ')
  const recent = games.slice(0, limit)
  const winRate = card && card.recent && card.recent.games ? card.recent.winRate : (card ? card.total.winRate : null)
  const winGames = card && card.recent && card.recent.games ? card.recent.games : (card ? card.total.games : 0)
  const total = card && card.total ? card.total : { games: 0, winRate: null }
  const timeSlot = card && card.timeSlot ? card.timeSlot : { games: 0, winRate: null, label: '' }
  const lanes = card && Array.isArray(card.lanes) ? card.lanes.slice(0, 2) : []
  const champs = card && Array.isArray(card.champs) ? card.champs.slice(0, 5) : []
  const streak = card ? card.streak : null
  const labelOf = (id) => championNameOf(assets, id)
  const clickable = typeof onClick === 'function'
  const cls = 'd-tcard' + (squad ? ' ' + squad.cls : '')

  const tags = []
  if (squad) tags.push(<em key="squad" className={'party ' + squad.cls}>{squad.label}{squad.inferred ? ' · 疑似' : ''}</em>)
  if (isSelf) tags.push(<em key="self" className="self">自己</em>)
  if (streak && streak.n >= 2) tags.push(<em key="streak" className={streak.win ? 'streak-w' : 'streak-l'}>{streak.n}{streak.win ? '连胜' : '连跪'}</em>)
  tags.push(<em key="solo" className="solo">单杀 {avgText(card && card.avgSoloKills, 1)}</em>)
  tags.push(<em key="vision" className="vision">视野分 {avgText(card && card.avgVisionScore, 0)}</em>)

  return (
    <button
      type="button"
      className={cls + (hasData ? '' : ' is-empty')}
      title={name ? `查看 ${displayName} 的战绩详情` : undefined}
      aria-label={name ? `查看 ${displayName} 的战绩详情` : undefined}
      disabled={!clickable}
      onClick={clickable ? onClick : undefined}
    >
      <span className="d-tc-top">
        <Avatar iconId={iconId} name={name} size={null} className="avatar" />
        <span className="nm">
          <b>{displayName}</b>
          <span className="sub">{sub || roleLabel || '分路未知'}</span>
        </span>
      </span>

      {hasData ? (
        <>
          <span className="d-tc-metrics">
            <span className="d-tc-wr">
              <span className="k">近期胜率</span>
              <b className={wrClass(winRate)}>{pctText(winRate)}</b>
              <span className="cnt">
                <span className="cnt-full">（{winGames} 场）</span>
                <span className="cnt-short">（{winGames}）</span>
              </span>
            </span>
            <span className="d-tc-kda">
              <b>{card.kda != null && Number.isFinite(Number(card.kda)) ? Number(card.kda).toFixed(2) : '—'}</b>
              <span>KDA</span>
            </span>
          </span>
          {extra ? <span className="d-tc-extra">{extra}</span> : null}
          <span className="d-tc-boxes">
            <span className="d-tc-box">
              <span className="k">
                <span className="k-full">时段 {timeSlot.label || '—'}</span>
                <span className="k-short">当前时段</span>
              </span>
              <span className="v">
                <b className={wrClass(timeSlot.winRate)}>{pctText(timeSlot.winRate)}</b>
                <i>{Number(timeSlot.games) || 0} 场</i>
              </span>
            </span>
            <span className="d-tc-box">
              <span className="k">
                <span className="k-full">{modeLabel}总胜率</span>
                <span className="k-short">总胜率</span>
              </span>
              <span className="v">
                <b className={wrClass(total.winRate)}>{pctText(total.winRate)}</b>
                <i>{Number(total.games) || 0} 场</i>
              </span>
            </span>
          </span>
          <span className="d-tc-tags">{tags}</span>
          <span className="d-tc-lanes">
            <span className="k">常用分路</span>
            {lanes.length ? lanes.map((lane) => (
              <span key={lane.key || lane.label} className="lane" title={`${lane.label} · ${lane.games} 场 · 胜率 ${pctText(lane.winRate)}`}>
                <b>{positionLabel(lane.label) || lane.label}</b>
                <i className={wrClass(lane.winRate)}>{pctText(lane.winRate)}</i>
                <em>{lane.games} 场</em>
              </span>
            )) : <span className="none">暂无记录</span>}
          </span>
          <span className="d-tc-champs">
            {champs.map((champ) => (
              <ChampIcon
                key={champ.championId}
                id={champ.championId}
                size={null}
                title={`${championNameOf(assets, champ.championId)} · ${champ.games} 场 · 胜率 ${pctText(champ.winRate)}`}
              />
            ))}
            {!champs.length ? <span className="none">暂无记录</span> : null}
          </span>
          <span className="d-tc-recent" ref={recentRef}>
            {recent.length ? recent.map((game, index) => recentRow(game, index, labelOf)) : <span className="d-tc-empty">近期没有对局记录</span>}
          </span>
        </>
      ) : (
        <span className="d-tc-noData">{loading ? '正在读取战绩…' : '暂无记录'}</span>
      )}
    </button>
  )
}
