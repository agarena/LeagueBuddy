import {
  championIconUrl,
  formatGameClock,
  formatRelativeTime,
  getChampionName,
  itemIconUrl,
  mapLabel,
  queueLabel,
} from '../lib/matchStats.js'
import MatchGameDetail, { IconTile, MatchIcon } from './MatchGameDetail.jsx'

const RESULT_LABELS = { win: '胜利', loss: '失败', remake: '重开', abort: '中断' }

function formatDamage(value) {
  const num = Number(value) || 0
  return num >= 10000 ? `${(num / 1000).toFixed(1)}k` : String(num)
}

function playerLabel(player, assets) {
  if (player.gameName) return player.gameName
  return getChampionName(assets, player.championId) || '未知玩家'
}

function rosterColumns(row) {
  const players = row.players || []
  if (row.isCherrySubteam) return [players.slice(0, 5), players.slice(5, 10)]
  const self = players.find((p) => p.isSelf)
  const myTeam = self ? self.teamId : 100
  return [
    players.filter((p) => p.teamId === myTeam),
    players.filter((p) => p.teamId !== myTeam),
  ]
}

export default function MatchListCard({
  row,
  assets,
  selfPuuid,
  expanded = false,
  onToggle,
  detail,
  detailState,
  onRetryDetail,
}) {
  const result = row.result || (row.win ? 'win' : 'loss')
  const resultLabel = result === 'loss' && row.isSurrender ? '投降' : (RESULT_LABELS[result] || '—')
  const spells = (row.spells || []).slice(0, 2)
  const primaryStyle = row.perks?.styles?.[0]
  const subStyle = row.perks?.styles?.[1]
  const primaryStyleId = Number(primaryStyle?.style) || 0
  const subStyleId = Number(subStyle?.style) || 0
  const keystone = Number(primaryStyle?.selections?.[0]) || 0
  const items = (row.items || []).slice(0, 7)
  const augments = (row.augments || []).filter(Boolean)
  const columns = rosterColumns(row)
  const minutes = Math.max(1, (Number(row.durationSec) || 0) / 60)
  const csPerMin = row.cs != null ? (Number(row.cs) / minutes).toFixed(1) : '—'
  const kda = Number.isFinite(Number(row.kda)) ? Number(row.kda).toFixed(2) : '—'
  const kdaLabel = Number(row.deaths) === 0 ? '完美' : `KDA ${kda}`

  return (
    <div className="mh-item" data-result={result} role="listitem">
      <button className="mh-card" onClick={onToggle} aria-expanded={expanded}>
        <span className="mh-champ">
          <MatchIcon srcs={[assets?.champions?.[row.championId]?.icon, championIconUrl(row.championId)]} size={46} radius={8} title={getChampionName(assets, row.championId)} />
          <span className="mh-result" data-result={result}>{resultLabel}</span>
        </span>
        <span className="mh-runes">
          {spells.map((spellId, index) => (
            <MatchIcon key={`spell-${index}`} srcs={[assets?.spells?.[spellId]?.icon]} size={18} radius={4} title={assets?.spells?.[spellId]?.name || ''} />
          ))}
          {primaryStyleId > 0 ? (
            <MatchIcon srcs={[assets?.perkStyles?.[primaryStyleId]?.icon]} size={18} radius={4} title={assets?.perkStyles?.[primaryStyleId]?.name || ''} />
          ) : null}
          {keystone > 0 ? (
            <MatchIcon srcs={[assets?.perks?.[keystone]?.icon]} size={18} radius={4} title={assets?.perks?.[keystone]?.name || ''} />
          ) : null}
          {subStyleId > 0 ? (
            <MatchIcon srcs={[assets?.perkStyles?.[subStyleId]?.icon]} size={18} radius={4} title={assets?.perkStyles?.[subStyleId]?.name || ''} />
          ) : null}
        </span>
        <span className="mh-main">
          <span className="mh-stats-line">
            <span className="mh-kda">
              <b>{row.kills} / {row.deaths} / {row.assists}</b>
              <small>{kdaLabel}</small>
            </span>
            <span className="mh-stat">
              <b>{formatDamage(row.damageDealt)}</b>
              <small>伤害</small>
            </span>
            <span className="mh-stat">
              <b>{row.cs ?? '—'}</b>
              <small>补刀 · {csPerMin}/分</small>
            </span>
          </span>
          <span className="mh-items">
            {items.map((itemId, index) => (
              itemId
                ? <MatchIcon key={index} srcs={[itemIconUrl(itemId)]} size={22} radius={4} />
                : <IconTile key={index} size={22} radius={4} />
            ))}
          </span>
          {augments.length ? (
            <span className="mh-augments">
              {augments.slice(0, 4).map((augmentId) => {
                const name = assets?.augments?.[augmentId]?.name
                return <span className="mh-augment" key={augmentId} title={name || ''}>{name || `海克斯 ${augmentId}`}</span>
              })}
              {augments.length > 4 ? <span className="mh-augment more">+{augments.length - 4}</span> : null}
            </span>
          ) : null}
          <span className="mh-foot">
            {queueLabel(row.queueId) || row.gameMode} · {formatGameClock(row.durationSec)} · {formatRelativeTime(row.creation)} · {mapLabel(row.mapId, row.gameMode)}
          </span>
        </span>
        <span className="mh-roster">
          {columns.map((team, teamIndex) => (
            <span className="mh-roster-col" key={teamIndex}>
              {team.map((player, index) => (
                <span
                  key={`${player.puuid || 'p'}-${index}`}
                  className={'mh-player' + (player.isSelf || player.puuid === selfPuuid ? ' self' : '')}
                  title={player.gameName ? `${player.gameName}${player.tagLine ? '#' + player.tagLine : ''}` : ''}
                >
                  <MatchIcon srcs={[championIconUrl(player.championId)]} size={16} radius={3} />
                  <span className="mh-player-name">{playerLabel(player, assets)}</span>
                </span>
              ))}
            </span>
          ))}
        </span>
        <span className={'mh-chevron' + (expanded ? ' open' : '')} aria-hidden="true">▾</span>
      </button>
      {expanded ? (
        <MatchGameDetail
          detail={detail}
          assets={assets}
          selfPuuid={selfPuuid}
          loading={detailState?.loading}
          error={detailState?.error}
          onRetry={onRetryDetail}
        />
      ) : null}
    </div>
  )
}
