import { useEffect, useMemo, useRef, useState } from 'react'
import {
  championOf,
  fmtDateTime,
  formatClock,
  formatExtremeNumber,
  formatRelativeTime,
  mapLabel,
  matchQueueLabel,
  matchTagColor,
} from '../data.js'
import { IconChevron } from './Icons.jsx'
import MatchDetail, { MatchDetailSkeleton } from './MatchDetail.jsx'

const MIN_DETAIL_LOAD_MS = 260

function hideBroken(event) {
  event.currentTarget.style.visibility = 'hidden'
}

function buildLineup(game, assets, selfPuuid) {
  const players = game.players || []
  if (!players.length) return []
  const groups = new Map()
  for (const player of players) {
    const key = game.isCherrySubteam ? `S${player.playerSubteamId ?? 0}` : `T${player.teamId}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(player)
  }
  const keys = [...groups.keys()]
  const selfPlayer = players.find((player) => player.isSelf || player.puuid === selfPuuid)
  const selfKey = selfPlayer
    ? game.isCherrySubteam
      ? `S${selfPlayer.playerSubteamId ?? 0}`
      : `T${selfPlayer.teamId}`
    : keys[0]
  keys.sort((a, b) => (a === selfKey ? -1 : b === selfKey ? 1 : String(a).localeCompare(String(b))))
  return keys.slice(0, 2).map((key, index) => ({
    key,
    ally: index === 0,
    players: groups.get(key).slice(0, 5).map((player) => {
      const champ = championOf(assets, player.championId)
      return {
        ...player,
        displayName: player.gameName || champ.name,
        champName: champ.name,
        icon: champ.icon,
        isSelf: player.isSelf || player.puuid === selfPuuid,
      }
    }),
  }))
}

function MatchKit({ game, assets }) {
  const spells = (game.spells || [])
    .map((id) => assets?.spells?.[id])
    .filter((entry) => entry && entry.icon)
    .slice(0, 2)
  const styles = game.perks?.styles || []
  const keystoneId = Number(styles[0]?.selections?.[0]) || 0
  const subStyleId = Number(styles[1]?.style) || 0
  const runes = [assets?.perks?.[keystoneId], assets?.perkStyles?.[subStyleId]].filter((entry) => entry && entry.icon)
  const augments = runes.length
    ? []
    : (game.augments || [])
        .map((id) => assets?.augments?.[id])
        .filter((entry) => entry && entry.icon)
        .slice(0, 2)
  const icons = [...spells, ...(runes.length ? runes : augments)].slice(0, 4)
  while (icons.length < 4) icons.push(null)
  return (
    <span className="rd-match-kit" aria-label="召唤师技能与符文">
      {icons.map((entry, index) => (
        <span className="rd-kit-slot" key={index} title={entry?.name || undefined}>
          {entry?.icon ? (
            <img src={entry.icon} alt="" loading="lazy" draggable={false} onError={hideBroken} />
          ) : null}
        </span>
      ))}
    </span>
  )
}

export default function MatchRow({ game, index = 0, assets, selfPuuid, loadDetail, compact = false }) {
  const [expanded, setExpanded] = useState(false)
  const [state, setState] = useState({ status: 'idle', detail: null, error: '' })
  const tokenRef = useRef(0)

  const champ = championOf(assets, game.championId)
  const kp = Math.round((Number(game.killParticipation) || 0) * 100)
  const damageShare = Math.round(Number(game.damageShare) || 0)
  const cs = Number(game.cs) || 0
  const minutes = Math.max(1, (Number(game.durationSec) || 0) / 60)
  const csPerMin = (cs / minutes).toFixed(1)
  const tags = (game.tags || []).slice(0, 4)
  const extraTags = Math.max(0, (game.tags || []).length - 4)
  const items = (game.items || []).slice(0, 7)
  const lineup = useMemo(() => buildLineup(game, assets, selfPuuid), [game, assets, selfPuuid])
  const queue = matchQueueLabel(game)
  const map = mapLabel(game.mapId, game.gameMode)
  const relative = formatRelativeTime(game.creation)

  useEffect(() => () => {
    tokenRef.current += 1
  }, [])

  const beginLoad = () => {
    const token = ++tokenRef.current
    setState({ status: 'loading', detail: null, error: '' })
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    Promise.resolve()
      .then(() => loadDetail(game.gameId))
      .then(async (detail) => {
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
        if (elapsed < MIN_DETAIL_LOAD_MS) await new Promise((resolve) => setTimeout(resolve, MIN_DETAIL_LOAD_MS - elapsed))
        if (token !== tokenRef.current) return
        setState({ status: 'ready', detail, error: '' })
      })
      .catch((error) => {
        if (token !== tokenRef.current) return
        setState({ status: 'error', detail: null, error: error?.message || '详情读取失败' })
      })
  }

  const toggle = () => {
    if (expanded) {
      setExpanded(false)
      return
    }
    setExpanded(true)
    if (state.status === 'idle' || state.status === 'error') beginLoad()
  }

  const retry = () => beginLoad()

  return (
    <div
      className={
        'rd-match' +
        (expanded ? ' is-open' : '') +
        (game.win ? ' is-win' : ' is-loss') +
        (compact ? ' is-compact' : '')
      }
      style={{ '--rd-i': index }}
    >
      <button type="button" className="rd-match-card" onClick={toggle} aria-expanded={expanded}>
        <span className="rd-match-body">
          <span className="rd-match-hero">
            <span className="rd-match-portrait">
              <img
                src={champ.icon}
                alt={champ.name}
                loading="lazy"
                draggable={false}
                onError={hideBroken}
              />
            </span>
            <span className={`rd-match-verdict ${game.win ? 'is-win' : 'is-loss'}`}>{game.win ? '胜利' : '失败'}</span>
          </span>

          <MatchKit game={game} assets={assets} />

          <span className="rd-match-stat rd-match-kda">
            <b>
              {game.kills}
              <i>/</i>
              {game.deaths}
              <i>/</i>
              {game.assists}
            </b>
            <small>
              KDA {Number(game.kda || 0).toFixed(2)} · 参团 {kp}%
            </small>
          </span>

          <span className="rd-match-stat rd-match-dmg">
            <b>{damageShare}%</b>
            <small>{formatExtremeNumber(game.damageDealt)} 伤害</small>
          </span>

          <span className="rd-match-stat rd-match-cs">
            <b>
              {cs}
              <em> 补兵</em>
            </b>
            <small>{csPerMin} / 分钟</small>
          </span>

          <span className="rd-match-kitrow">
            <span className="rd-match-items" aria-label="装备">
              {Array.from({ length: 7 }).map((_, slot) => {
                const itemId = items[slot]
                return (
                  <span className={`rd-item-slot${itemId ? '' : ' is-empty'}`} key={slot}>
                    {itemId ? (
                      <img
                        src={`/game-assets/v1/item-icons/${itemId}.png`}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        onError={hideBroken}
                      />
                    ) : null}
                  </span>
                )
              })}
            </span>
            <span className="rd-match-tags">
              {tags.map((tag, tagIndex) => (
                <span
                  key={`${tag.label}-${tagIndex}`}
                  className={`rd-tag is-${matchTagColor(tag, tagIndex)}`}
                  title={tag.content || undefined}
                >
                  {tag.label}
                </span>
              ))}
              {extraTags > 0 ? <span className="rd-tag is-more">+{extraTags}</span> : null}
            </span>
          </span>

          <span className="rd-match-lineup" aria-label="双方 10 人阵容">
            {lineup.map((team) => (
              <span className={`rd-lineup-team ${team.ally ? 'is-ally' : 'is-enemy'}`} key={team.key}>
                {team.players.map((player) => (
                  <span
                    className={`rd-lineup-player${player.isSelf ? ' is-self' : ''}`}
                    key={player.puuid || player.displayName}
                    title={`${player.displayName}${player.isSelf ? '（我）' : ''} · ${player.champName}`}
                  >
                    <img src={player.icon} alt="" loading="lazy" draggable={false} onError={hideBroken} />
                    <span>{player.displayName}</span>
                  </span>
                ))}
              </span>
            ))}
          </span>

          <span className="rd-match-chevron" aria-hidden="true">
            <IconChevron className={expanded ? 'is-open' : ''} />
          </span>
        </span>

        <span className="rd-match-meta">
          <span className="rd-match-champ-name">{champ.name}</span>
          <i aria-hidden="true" />
          <span className="rd-match-queue">{queue}</span>
          <i aria-hidden="true" />
          <span>{formatClock(game.durationSec)}</span>
          <i aria-hidden="true" />
          <span title={fmtDateTime(game.creation)}>{relative}</span>
          {map ? (
            <>
              <i aria-hidden="true" />
              <span>{map}</span>
            </>
          ) : null}
        </span>
      </button>

      <div className="rd-match-expand" aria-hidden={!expanded}>
        <div className="rd-match-expand-inner">
          {expanded || state.status !== 'idle' ? (
            state.status === 'loading' ? (
              <MatchDetailSkeleton />
            ) : state.status === 'error' ? (
              <div className="rd-detail-error" role="alert">
                <span>对局详情读取失败：{state.error}</span>
                <button type="button" className="rd-mini-btn" onClick={retry}>
                  重试
                </button>
              </div>
            ) : state.status === 'ready' ? (
              <MatchDetail detail={state.detail} assets={assets} selfPuuid={selfPuuid} />
            ) : null
          ) : null}
        </div>
      </div>
    </div>
  )
}
