import { useMemo, useState } from 'react'
import {
  championOf,
  fmtFullDateTime,
  fmtDateTime,
  formatClock,
  formatDamageCompact,
  formatGoldCompact,
  matchQueueLabel,
  positionLabel,
} from '../data.js'

function hideBroken(event) {
  event.currentTarget.style.display = 'none'
}

function SmallIcon({ src, title, className = '' }) {
  if (!src) return null
  return <img className={'rd-mini-icon ' + className} src={src} alt="" title={title || undefined} loading="lazy" onError={hideBroken} />
}

function PlayerLine({ player, assets, isSelf }) {
  const champ = championOf(assets, player.championId)
  const name = player.gameName ? `${player.gameName}${player.tagLine ? `#${player.tagLine}` : ''}` : champ.name
  const items = (player.items || []).filter(Boolean).slice(0, 7)
  const spells = (player.spells || []).filter(Boolean).slice(0, 2)
  const styles = player.perks?.styles || []
  const keystone = Number(styles[0]?.selections?.[0]) || 0
  const subStyle = Number(styles[1]?.style) || 0
  const augments = (player.augments || []).filter(Boolean).slice(0, 2)

  return (
    <div className={'rd-player' + (isSelf ? ' is-self' : '')}>
      <img className="rd-player-champ" src={champ.icon} alt="" loading="lazy" onError={hideBroken} />
      <div className="rd-player-id">
        <b title={name}>{name}</b>
        <span>
          {champ.name}
          {player.position ? ` · ${positionLabel(player.position)}` : ''}
          {isSelf ? ' · 我' : ''}
        </span>
      </div>
      <div className="rd-player-kda">
        <b>
          {player.kills}/{player.deaths}/{player.assists}
        </b>
        <span>KDA {Number(player.kda || 0).toFixed(2)}</span>
      </div>
      <div className="rd-player-stats">
        <span>补刀 {player.cs ?? '—'}</span>
        <span>经济 {formatGoldCompact(player.goldEarned)}</span>
        <span>伤害 {formatDamageCompact(player.damageDealt)}</span>
        <span>视野 {player.visionScore ?? '—'}</span>
      </div>
      <div className="rd-player-icons">
        {items.map((itemId, index) => (
          <SmallIcon key={`item-${index}`} src={`/game-assets/v1/item-icons/${itemId}.png`} className="is-item" />
        ))}
        {spells.map((spellId) => (
          <SmallIcon key={`spell-${spellId}`} src={assets?.spells?.[spellId]?.icon} title={assets?.spells?.[spellId]?.name} />
        ))}
        {keystone ? (
          <SmallIcon key={`perk-${keystone}`} src={assets?.perks?.[keystone]?.icon} title={assets?.perks?.[keystone]?.name} />
        ) : null}
        {subStyle ? (
          <SmallIcon key={`style-${subStyle}`} src={assets?.perkStyles?.[subStyle]?.icon} title={assets?.perkStyles?.[subStyle]?.name} />
        ) : null}
        {augments.map((augmentId) => (
          <SmallIcon
            key={`aug-${augmentId}`}
            src={assets?.augments?.[augmentId]?.icon}
            title={assets?.augments?.[augmentId]?.name}
            className="is-augment"
          />
        ))}
      </div>
    </div>
  )
}

export function MatchDetailSkeleton() {
  return (
    <div className="rd-detail rd-detail-skeleton" role="status" aria-label="正在读取对局详情">
      <div className="rd-detail-head">
        <span className="rd-skeleton-line w-160" />
        <span className="rd-skeleton-line w-220" />
      </div>
      <div className="rd-detail-loading-label">
        <i className="rd-sample-dot" aria-hidden="true" />
        LOADING DETAIL · 正在读取 10 人复盘数据…
      </div>
      <div className="rd-teams">
        {[0, 1].map((team) => (
          <div className="rd-team" key={team}>
            <span className="rd-skeleton-line w-100" />
            {[0, 1, 2, 3, 4].map((row) => (
              <div className="rd-skeleton-row" key={row}>
                <i className="rd-skeleton-square" />
                <div>
                  <span className="rd-skeleton-line w-120" />
                  <span className="rd-skeleton-line w-80" />
                </div>
                <span className="rd-skeleton-line w-50" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function MatchDetail({ detail, assets, selfPuuid }) {
  const teams = useMemo(() => {
    if (!detail?.participants) return []
    const game = detail.game || {}
    const self = detail.participants.find((p) => p.puuid === selfPuuid)
    const groups = new Map()
    for (const player of detail.participants) {
      const key = game.isCherrySubteam && player.playerSubteamId ? `S${player.playerSubteamId}` : `T${player.teamId}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(player)
    }
    const selfKey = self
      ? game.isCherrySubteam && self.playerSubteamId
        ? `S${self.playerSubteamId}`
        : `T${self.teamId}`
      : [...groups.keys()][0]
    const keys = [...groups.keys()].sort((a, b) => (a === selfKey ? -1 : b === selfKey ? 1 : String(a).localeCompare(String(b))))
    const selfWin = self ? !!self.win : !!game.win
    return keys.map((key, index) => ({
      key,
      label: index === 0 ? '我方' : keys.length > 2 ? `队伍 ${index + 1}` : '敌方',
      ally: index === 0,
      win: index === 0 ? selfWin : !selfWin,
      players: groups.get(key),
    }))
  }, [detail, selfPuuid])

  if (!detail?.game) return null
  const game = detail.game

  return (
    <div className="rd-detail">
      <div className="rd-detail-head">
        <div className="rd-detail-title">
          <b>对局复盘</b>
          <span className="rd-meta-mono">GAME #{game.gameId}</span>
        </div>
        <div className="rd-detail-meta">
          <span>{matchQueueLabel(game)}</span>
          <i aria-hidden="true" />
          <span>时长 {formatClock(game.durationSec)}</span>
          <i aria-hidden="true" />
          <span title={fmtFullDateTime(game.creation)}>{fmtDateTime(game.creation)}</span>
          <i aria-hidden="true" />
          <span>10 名参战者</span>
        </div>
      </div>
      <div className={`rd-teams ${teams.length > 2 ? 'is-multi' : ''}`}>
        {teams.map((team) => (
          <div className={`rd-team ${team.ally ? 'is-ally' : 'is-enemy'}`} key={team.key}>
            <div className="rd-team-head">
              <span className="rd-team-label">{team.label}</span>
              <span className={`rd-team-result ${team.win ? 'is-win' : 'is-loss'}`}>{team.win ? '胜利' : '失败'}</span>
              <span className="rd-team-count">{team.players.length} 人</span>
            </div>
            {team.players.map((player) => (
              <PlayerLine key={player.puuid || player.participantId} player={player} assets={assets} isSelf={player.puuid === selfPuuid} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
