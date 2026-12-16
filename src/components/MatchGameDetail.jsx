import { useMemo, useState } from 'react'
import {
  championIconUrl,
  formatGameClock,
  formatKdaRow,
  getChampionName,
  itemIconUrl,
  positionLabel,
  queueLabel,
} from '../lib/matchStats.js'

// 中性图标占位：几何纹样，不使用文字（避免"汉字头像"式占位）
export function IconTile({ size = 24, radius = 4 }) {
  return <span className="mg-icon-tile" style={{ width: size, height: size, borderRadius: radius }} aria-hidden="true" />
}

// 图标加载链：主地址失败自动切换备用地址，全部失败落到中性占位
export function MatchIcon({ srcs = [], size = 24, radius = 4, title = '', className = '' }) {
  const candidates = srcs.filter(Boolean)
  return (
    <FallbackImg candidates={candidates} size={size} radius={radius} title={title} className={className} />
  )
}

function FallbackImg({ candidates, size, radius, title, className }) {
  const [index, setIndex] = useState(0)
  const style = { width: size, height: size, borderRadius: radius }
  if (index >= candidates.length) {
    return <IconTile size={size} radius={radius} />
  }
  return (
    <img
      className={className}
      src={candidates[index]}
      alt=""
      title={title || undefined}
      style={style}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((v) => v + 1)}
    />
  )
}

const MULTIKILL_LABELS = { doubleKills: '双杀', tripleKills: '三杀', quadraKills: '四杀', pentaKills: '五杀' }

function formatGold(gold) {
  const value = Number(gold) || 0
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value)
}

function formatDamage(value) {
  const num = Number(value) || 0
  return num >= 10000 ? `${(num / 1000).toFixed(0)}k` : String(num)
}

function PlayerRow({ player, assets, isSelf }) {
  const championName = getChampionName(assets, player.championId)
  const name = player.gameName
    ? `${player.gameName}${player.tagLine ? '#' + player.tagLine : ''}`
    : championName || `召唤师 ${String(player.puuid || '').slice(0, 6)}`
  const perkStyles = player.perks?.styles || []
  const primaryStyle = perkStyles[0]
  const subStyle = perkStyles[1]
  const keystone = primaryStyle?.selections?.[0]
  const augments = (player.augments || []).filter(Boolean)
  const multikill = Object.entries(MULTIKILL_LABELS).find(([key]) => (player[key] || 0) > 0)
  const spells = (player.spells || []).slice(0, 2)

  return (
    <div className={'mg-player' + (isSelf ? ' self' : '')} data-result={player.result || (player.win ? 'win' : 'loss')}>
      <div className="mg-player-champ">
        <MatchIcon
          srcs={[assets?.champions?.[player.championId]?.icon, championIconUrl(player.championId)]}
          size={34}
          radius={7}
          title={championName}
        />
        <div className="mg-player-names">
          <span className="mg-player-name" title={player.puuid}>{name}</span>
          <span className="mg-player-sub">
            {[championName, positionLabel(player.position)].filter(Boolean).join(' · ') || '—'}
          </span>
        </div>
      </div>
      <div className="mg-player-kda">
        <span className="mg-kda-line">{formatKdaRow(player)}</span>
        <span className="mg-player-sub">KDA</span>
      </div>
      <div className="mg-player-spells">
        {spells.map((spellId, index) => (
          <MatchIcon key={index} srcs={[assets?.spells?.[spellId]?.icon]} size={20} radius={4} title={assets?.spells?.[spellId]?.name} />
        ))}
      </div>
      <div className="mg-player-runes">
        {primaryStyle ? (
          <>
            <MatchIcon srcs={[assets?.perkStyles?.[primaryStyle.style]?.icon]} size={20} radius={4} title={assets?.perkStyles?.[primaryStyle.style]?.name} />
            {keystone ? <MatchIcon srcs={[assets?.perks?.[keystone]?.icon]} size={20} radius={4} title={assets?.perks?.[keystone]?.name} className="mg-keystone" /> : null}
          </>
        ) : null}
        {subStyle ? <MatchIcon srcs={[assets?.perkStyles?.[subStyle.style]?.icon]} size={20} radius={4} title={assets?.perkStyles?.[subStyle.style]?.name} /> : null}
      </div>
      <div className="mg-player-items">
        {(player.items || []).slice(0, 7).map((itemId, index) => (
          itemId
            ? <MatchIcon key={index} srcs={[itemIconUrl(itemId)]} size={22} radius={4} />
            : <IconTile key={index} size={22} radius={4} />
        ))}
      </div>
      <div className="mg-player-augments">
        {augments.length
          ? augments.map((augmentId, index) => (
            <MatchIcon key={index} srcs={[assets?.augments?.[augmentId]?.icon]} size={20} radius={4} title={assets?.augments?.[augmentId]?.name} />
          ))
          : null}
      </div>
      <div className="mg-player-stats">
        <span>补刀 {player.cs ?? '—'}</span>
        <span>{formatGold(player.goldEarned)} 金</span>
        <span>输出 {formatDamage(player.damageDealt)}</span>
        <span>视野 {player.visionScore ?? '—'}</span>
      </div>
      <div className="mg-player-badges">
        {multikill ? <span className="mg-badge kill">{multikill[1]}</span> : null}
        {(player.soloKills || 0) > 0 ? <span className="mg-badge solo">单杀×{player.soloKills}</span> : null}
        {player.remake ? <span className="mg-badge warn">重开</span> : null}
      </div>
    </div>
  )
}

export default function MatchGameDetail({ detail, assets, selfPuuid, error, loading, onRetry }) {
  const teams = useMemo(() => {
    if (!detail?.participants) return []
    const game = detail.game
    const self = detail.participants.find((p) => p.puuid === detail.puuid) || null
    const groups = new Map()
    for (const player of detail.participants) {
      const key = game.isCherrySubteam && player.playerSubteamId ? `S${player.playerSubteamId}` : `T${player.teamId}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(player)
    }
    const keys = [...groups.keys()]
    const selfKey = self
      ? (game.isCherrySubteam && self.playerSubteamId ? `S${self.playerSubteamId}` : `T${self.teamId}`)
      : keys[0]
    keys.sort((a, b) => (a === selfKey ? -1 : b === selfKey ? 1 : String(a).localeCompare(String(b))))
    return keys.map((key, index) => ({
      key,
      label: key === selfKey ? '我方' : '敌方',
      side: index === 0 ? 'ally' : 'enemy',
      players: groups.get(key),
    }))
  }, [detail])

  if (loading) {
    return <div className="mg-detail loading"><span className="spin" aria-label="加载中" /> 正在读取对局详情…</div>
  }
  if (error) {
    return (
      <div className="mg-detail error" role="alert">
        <span>对局详情读取失败：{error}</span>
        {onRetry ? <button className="btn" onClick={onRetry}>重试</button> : null}
      </div>
    )
  }
  if (!detail?.game) return null
  const game = detail.game
  const self = detail.participants.find((p) => p.puuid === selfPuuid) || null
  const selfLp = game.selfLp || null
  const lpDelta = selfLp && Number.isFinite(selfLp.lpDelta) ? selfLp.lpDelta : null

  return (
    <div className="mg-detail">
      <div className="mg-detail-head">
        <span className="mg-detail-title">
          {queueLabel(game.queueId) || game.gameMode}
          {game.isRanked ? ' · 排位' : ''}
        </span>
        <span>时长 {formatGameClock(game.durationSec)}</span>
        {game.side ? <span className="mg-side" data-side={game.side}>{game.side === 'blue' ? '蓝方' : '红方'}</span> : null}
        {lpDelta != null ? (
          <span className="mg-lp-chip" data-positive={lpDelta > 0} data-zero={lpDelta === 0}>
            {lpDelta > 0 ? `+${lpDelta}` : lpDelta} LP{selfLp.estimated ? '（推算）' : ''}
          </span>
        ) : null}
        {self?.result ? <span className="mg-badge" data-result={self.result}>{self.result === 'win' ? '胜利' : self.result === 'remake' ? '重开' : self.result === 'abort' ? '中断' : '失败'}</span> : null}
      </div>
      {teams.map((team) => (
        <div className="mg-team" key={team.key} data-side={team.side}>
          <div className="mg-team-head">
            <b>{team.label}</b>
            <span>{team.players.length} 人</span>
          </div>
          {team.players.map((player) => (
            <PlayerRow key={player.puuid || player.participantId} player={player} assets={assets} isSelf={player.puuid === selfPuuid} />
          ))}
        </div>
      ))}
    </div>
  )
}
