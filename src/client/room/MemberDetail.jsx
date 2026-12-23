// 选中队员的明细：当前模式总览四项指标 + 常用英雄 + 可滚动的最近战绩（字号不小于 12px）。
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { formatGameClock, itemIconUrls, queueLabel } from '../../lib/matchStats.js'
import { IconArrowRight } from '../../components/Icon.jsx'
import { AssetIcon, Avatar, ChampIcon, championNameOf, splitDisplayName } from '../ui.jsx'
import { ROOM_HISTORY_COUNT, kdaOf, seatSummary, shortHistoryTime } from './roomStats.js'

function Kpi({ value, label }) {
  return (
    <div className="lb-kpi">
      <b>{value == null ? '—' : value}</b>
      <span>{label}</span>
    </div>
  )
}

export default function MemberDetail({ member, stats, loading, displayName, showName, assets, modeLabel, scope, modeDisabled, onScope, onOpenStats, onOpenGame, showModeScope = true }) {
  const summary = seatSummary(stats)
  const roleKey = normalizeRoleKey(member.position)
  const { base, tag } = splitDisplayName(showName ? displayName : '●●●●●●')
  const list = summary ? (scope === 'mode' ? summary.recentMode : summary.recentAll).slice(0, ROOM_HISTORY_COUNT) : []
  const sample = summary ? `${modeLabel} · ${summary.games} 场` : ''
  const kdaText = summary && summary.kda != null ? summary.kda.toFixed(2) : null
  return (
    <div className="lb-glass lb-detail">
      <div className="lb-detail-head">
        <Avatar iconId={member.iconId} name={showName ? displayName : '?'} size={28} />
        <h2>{base}{member.isSelf ? ' · 你' : ''}</h2>
        <span className="meta">{[tag ? `#${tag}` : '', ROLE_LABELS[roleKey] || '任意位置', member.level ? `Lv.${member.level}` : ''].filter(Boolean).join(' · ')}</span>
        {showModeScope ? (
          <div className="lb-seg" role="tablist" aria-label="历史战绩范围">
            <button type="button" role="tab" aria-selected={scope === 'all'} className={scope === 'all' ? 'on' : ''} onClick={() => onScope('all')}>最近 50 场</button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'mode'}
              className={scope === 'mode' ? 'on' : ''}
              disabled={!!modeDisabled}
              title={modeDisabled ? '该模式没有独立的战绩归档，历史列表按全部模式展示' : `只看当前模式（${modeLabel}）最近的 50 场`}
              onClick={() => onScope('mode')}
            >当前模式</button>
          </div>
        ) : null}
        {onOpenStats ? (
          <button type="button" className="lb-btn-text go" onClick={() => onOpenStats(member, null)}>完整战绩<IconArrowRight size={14} /></button>
        ) : null}
      </div>
      <div className="lb-detail-body">
        <div className="lb-detail-stats">
          <div className="lb-kpis">
            <Kpi value={summary && summary.winRate != null ? `${Math.round(summary.winRate)}%` : null} label={sample ? `${modeLabel}胜率` : '胜率'} />
            <Kpi value={kdaText} label="平均 KDA" />
            <Kpi value={summary && summary.kp != null ? `${summary.kp}%` : null} label="平均参团率" />
            <Kpi value={summary && summary.damageShare != null ? `${summary.damageShare}%` : null} label="平均伤害占比" />
          </div>
          {sample ? <p className="lb-detail-sample">总览口径：{sample}{summary.games >= 1000 ? '（上限 1000 场）' : ''}</p> : null}
          <div className="lb-mains">
            <span>常用英雄</span>
            {summary && summary.champions.length
              ? summary.champions.map((id) => (
                <ChampIcon key={id} id={id} size={32} title={championNameOf(assets, id)} />
              ))
              : <em>{loading ? '读取中…' : '暂无'}</em>}
          </div>
        </div>
        <div className="lb-games" tabIndex={0} aria-label="最近战绩，可滚动">
          {list.map((game) => {
            const kills = Number(game.kills) || 0
            const deaths = Number(game.deaths) || 0
            const assists = Number(game.assists) || 0
            const items = Array.isArray(game.items) ? game.items.filter(Boolean).slice(0, 6) : []
            return (
              <button type="button" className="lb-game" key={game.gameId} title="查看这场对局的战绩详情" onClick={() => onOpenGame(member, game)}>
                <ChampIcon id={game.championId} size={34} className="champ" />
                <span className={'res ' + (game.win ? 'w' : 'l')}>{game.isSurrender ? '投降' : game.win ? '胜利' : '失败'}</span>
                <span className="kd">
                  <span className="kda">{kills} <em>/</em> {deaths} <em>/</em> {assists}</span>
                  <span className="sub">KDA {kdaOf(game)} · 参团 {Math.round((Number(game.killParticipation) || 0) * 100)}%</span>
                </span>
                <span className="items">
                  {items.map((itemId, i) => <AssetIcon key={i} srcs={itemIconUrls(itemId, assets && assets.items)} size={22} />)}
                </span>
                <span className="info">{queueLabel(game.queueId) || game.gameMode || '对局'} · {formatGameClock(game.durationSec)}<br />{shortHistoryTime(game.creation)}</span>
              </button>
            )
          })}
          {!list.length ? <div className="lb-games-empty">{loading ? '正在读取战绩…' : '暂无历史战绩'}</div> : null}
        </div>
      </div>
    </div>
  )
}
