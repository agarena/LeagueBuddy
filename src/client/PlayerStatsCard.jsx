// 共用战绩卡：BP「战绩查询」与进入游戏「历史」页签都用这一套。
// 固定骨架：头部身份 / 主指标（近期胜率）/ 次级指标（时段与总胜率）/ 标签 / 常用分路 / 常用英雄 / 近期战绩。
// 点名字或头像跳到战绩详情页；点单条近期战绩在当前页弹浮窗看详情。
// 数据由 cardFromStats / cardFromLiveHistory 提供；没有数字时如实显示占位，不编数字。
import { useState } from 'react'
import { Avatar, ChampIcon, PositionIcon, championNameOf } from './ui.jsx'
import { fmtGameTime, pctText, positionLabel, wrClass } from '../lib/playerCardStats.js'
import { queueLabel } from '../lib/matchStats.js'
import { hiddenNameCode } from '../lib/nameVisibility.js'
import MatchDetailModal from './MatchDetailModal.jsx'

function avgText(value, digits = 1) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return digits > 0 ? num.toFixed(digits) : String(Math.round(num))
}

function recentRow(game, index, labelOf, onOpen) {
  const win = game && game.win === true
  const championName = labelOf ? labelOf(game && game.championId) : ''
  const mode = queueLabel(game && game.queueId)
  const clock = fmtGameTime(game && game.creation)
  const [datePart, timePart] = clock.split(' ')
  const title = `${championName ? championName + ' · ' : ''}${mode} · ${clock} · ${win ? '胜利' : '失败'}（点击查看详情）`
  const clickable = typeof onOpen === 'function' && !!(game && game.gameId)
  return (
    <button
      key={(game && game.gameId) || index}
      type="button"
      className={'d-tr ' + (win ? 'w' : 'l')}
      title={title}
      disabled={!clickable}
      onClick={clickable ? () => onOpen(game) : undefined}
    >
      <ChampIcon id={game && game.championId} size={null} className="tr-icon" />
      <span className="tr-main">
        <span className="tr-line">
          <span className="tr-time">{datePart ? <span className="tr-date">{datePart} </span> : null}{timePart || clock}</span>
          <em className="tr-res">{win ? '胜' : '负'}</em>
        </span>
        <span className="tr-mode">{mode}</span>
      </span>
      <span className="tr-kda">{Number(game && game.kills) || 0}<i>/</i>{Number(game && game.deaths) || 0}<i>/</i>{Number(game && game.assists) || 0}</span>
    </button>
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
  api = null, puuid = '', selfPuuid = null, count = 50,
}) {
  const [openGame, setOpenGame] = useState(null)
  const games = card && Array.isArray(card.recentGames) ? card.recentGames : []
  const hasData = !!(card && card.hasData)
  const displayName = showName ? (name || '玩家') : hiddenNameCode(name || roleLabel || 'card')
  const sub = [roleLabel, championName].filter(Boolean).join(' · ')
  const winRate = card && card.recent && card.recent.games ? card.recent.winRate : (card ? card.total.winRate : null)
  const winGames = card && card.recent && card.recent.games ? card.recent.games : (card ? card.total.games : 0)
  const total = card && card.total ? card.total : { games: 0, winRate: null }
  const timeSlot = card && card.timeSlot ? card.timeSlot : { games: 0, winRate: null, label: '' }
  const lanes = card && Array.isArray(card.lanes) ? card.lanes.slice(0, 2) : []
  const champs = card && Array.isArray(card.champs) ? card.champs.slice(0, 3) : []
  const streak = card ? card.streak : null
  const labelOf = (id) => championNameOf(assets, id)
  const clickable = typeof onClick === 'function'
  const cls = 'd-tcard' + (squad ? ' ' + squad.cls : '') + (hasData ? '' : ' is-empty')
  const kda = card && card.kda != null && Number.isFinite(Number(card.kda)) ? Number(card.kda).toFixed(2) : '—'

  const statusTags = []
  if (squad) statusTags.push(<em key="squad" className={'party ' + squad.cls}>{squad.label}{squad.inferred ? ' · 疑似' : ''}</em>)
  if (isSelf) statusTags.push(<em key="self" className="self">自己</em>)
  if (streak && streak.n >= 2) statusTags.push(<em key="streak" className={streak.win ? 'streak-w' : 'streak-l'}>{streak.n}{streak.win ? '连胜' : '连跪'}</em>)
  const metaTags = [
    <em key="solo" className="meta">单杀 {avgText(card && card.avgSoloKills, 1)}</em>,
    <em key="vision" className="meta">视野 {avgText(card && card.avgVisionScore, 0)}</em>,
  ]

  const openMatch = (game) => {
    if (!game || !game.gameId) return
    setOpenGame({ gameId: game.gameId, puuid })
  }

  return (
    <div className={cls}>
      <div className="d-tc-top">
        <button
          type="button"
          className="d-tc-id"
          disabled={!clickable}
          title={name ? `查看 ${displayName} 的战绩详情` : undefined}
          aria-label={name ? `查看 ${displayName} 的战绩详情` : undefined}
          onClick={clickable ? onClick : undefined}
        >
          <Avatar iconId={iconId} name={name} size={null} className="avatar" />
          <span className="nm">
            <b>{displayName}</b>
            <span className="sub">{sub || roleLabel || '分路未知'}</span>
          </span>
        </button>
      </div>

      {hasData ? (
        <>
          <div className="d-tc-main">
            <div className="d-tc-wr">
              <span className="k">近期胜率</span>
              <span className="v">
                <b className={wrClass(winRate)}>{pctText(winRate)}</b>
                <i>近 {winGames} 场</i>
              </span>
            </div>
            <div className="d-tc-kda">
              <span className="k">KDA</span>
              <b>{kda}</b>
            </div>
          </div>
          <div className="d-tc-stats">
            <div className="d-tc-stat">
              <span className="k" title={timeSlot.label ? `时段 ${timeSlot.label}` : '当前时段'}>
                <span className="k-full">{timeSlot.label ? `时段 ${timeSlot.label}` : '当前时段'}</span>
                <span className="k-short">时段</span>
              </span>
              <span className="v">
                <b className={wrClass(timeSlot.winRate)}>{pctText(timeSlot.winRate)}</b>
                <i>{Number(timeSlot.games) || 0} 场</i>
              </span>
            </div>
            <div className="d-tc-stat">
              <span className="k">
                <span className="k-full">{modeLabel}总胜率</span>
                <span className="k-short">总胜率</span>
              </span>
              <span className="v">
                <b className={wrClass(total.winRate)}>{pctText(total.winRate)}</b>
                <i>{Number(total.games) || 0} 场</i>
              </span>
            </div>
          </div>
          {extra ? <div className="d-tc-extra">{extra}</div> : null}
          <div className="d-tc-tags">{[...statusTags, ...metaTags]}</div>
          <div className="d-tc-inline d-tc-lanes">
            <span className="k">分路</span>
            {lanes.length ? lanes.map((lane) => (
              <span key={lane.key || lane.label} className="lane" title={`${lane.label} · ${lane.games} 场 · 胜率 ${pctText(lane.winRate)}`}>
                <PositionIcon role={lane.key || lane.label} />
                <b>{positionLabel(lane.label) || lane.label}</b>
                <i className={wrClass(lane.winRate)}>{pctText(lane.winRate)}</i>
                <em>{lane.games} 场</em>
              </span>
            )) : <span className="none">暂无记录</span>}
          </div>
          <div className="d-tc-inline d-tc-champs">
            <span className="k">英雄</span>
            {champs.length ? champs.map((champ) => (
              <span key={champ.championId} className="ch" title={`${championNameOf(assets, champ.championId)} · ${champ.games} 场 · 胜率 ${pctText(champ.winRate)}`}>
                <ChampIcon id={champ.championId} size={null} />
                <span className="ch-txt">
                  <b>{championNameOf(assets, champ.championId)}</b>
                  <span><i className={wrClass(champ.winRate)}>{pctText(champ.winRate)}</i><em>{champ.games} 场</em></span>
                </span>
              </span>
            )) : <span className="none">暂无记录</span>}
          </div>
          <div className="d-tc-recent-wrap">
            <div className="d-tc-recent-head">
              <span className="k">近期战绩</span>
              <span className="hint">点击单局看详情</span>
            </div>
            <div className="d-tc-recent">
              {games.length ? games.map((game, index) => recentRow(game, index, labelOf, openMatch)) : <span className="d-tc-empty">近期没有对局记录</span>}
            </div>
          </div>
        </>
      ) : (
        <div className="d-tc-empty-state">{loading ? '正在读取战绩…' : '暂无记录'}</div>
      )}
      {openGame ? (
        <MatchDetailModal
          api={api}
          gameId={openGame.gameId}
          puuid={openGame.puuid}
          isSelf={isSelf}
          selfPuuid={selfPuuid || (isSelf ? puuid : null)}
          assets={assets}
          count={count}
          onClose={() => setOpenGame(null)}
        />
      ) : null}
    </div>
  )
}
