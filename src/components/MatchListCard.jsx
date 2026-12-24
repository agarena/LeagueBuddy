import { memo, useEffect, useRef, useState } from 'react'
import {
  championIconUrl,
  formatExtremeNumber,
  formatGameClock,
  formatRelativeTime,
  getChampionName,
  itemIconUrls,
  mapLabel,
  queueLabel,
} from '../lib/matchStats.js'
import MatchGameDetail from './MatchGameDetail.jsx'
import { buildDamageScale } from '../lib/damageColor.js'
import { summonerNameText, useShowSummonerName } from '../lib/nameVisibility.js'
import mvpMath from '../../core/matches/mvp.js'

const { pickTeamAward, isTeamWin } = mvpMath

// 对局卡片：按 LeagueAkari MatchCardOverview 的结构与口径移植，数据源换成本地 store 行。

function LcuImage({ src, srcs, size, className = '', title = '', radius = 2 }) {
  const candidates = [...new Set((srcs || [src]).filter(Boolean))]
  const [index, setIndex] = useState(0)
  if (!candidates.length || index >= candidates.length) {
    return <span className={`mc-empty-icon ${className}`} style={{ width: size, height: size, borderRadius: radius }} />
  }
  return (
    <img
      src={candidates[index]}
      className={`mc-lcu-image ${className}`}
      style={{ width: size, height: size, borderRadius: radius }}
      title={title || undefined}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((i) => i + 1)}
    />
  )
}

const POSITION_ICON_PATHS = {
  TOP: [
    { d: 'M19 3l-4 4H7v8l-4 4V3h16z', transform: 'translate(-72 -2030) translate(64 2022) translate(8 8)' },
    { d: 'M21 5l-4 4H9v8l-4 4V5h16z', opacity: '.2', transform: 'translate(-72 -2030) translate(64 2022) translate(8 8) rotate(-180 13 13)' },
    { d: 'M10 10H14V14H10z', opacity: '.2', transform: 'translate(-72 -2030) translate(64 2022) translate(8 8)' },
  ],
  MIDDLE: [
    { d: 'M15 3l-4 4H7v4l-4 4V3h12z', opacity: '.2', transform: 'translate(-506, -104) translate(0, 88) translate(420, 8) translate(86, 8)' },
    { d: 'M21 9l-4 4h-4v4l-4 4V9h12z', opacity: '.2', transform: 'translate(-506, -104) translate(0, 88) translate(420, 8) translate(86, 8) translate(15, 15) rotate(-180) translate(-15, -15)' },
    { d: 'M18 3L21 3 21 6 6 21 3 21 3 18z', transform: 'translate(-506, -104) translate(0, 88) translate(420, 8) translate(86, 8)' },
  ],
  BOTTOM: [
    { d: 'M19 3l-4 4H7v8l-4 4V3h16z', opacity: '.2', transform: 'translate(-545, -104) translate(0, 88) translate(420, 8) translate(125, 8)' },
    { d: 'M21 5l-4 4H9v8l-4 4V5h16z', transform: 'translate(-545, -104) translate(0, 88) translate(420, 8) translate(125, 8) translate(13, 13) rotate(-180) translate(-13, -13)' },
    { d: 'M10 10H14V14H10z', opacity: '.2', transform: 'translate(-545, -104) translate(0, 88) translate(420, 8) translate(125, 8)' },
  ],
  JUNGLE: [
    { d: 'M5.14 2c1.58 1.21 5.58 5.023 6.976 9.953s0 10.047 0 10.047c-2.749-3.164-5.893-5.2-6.18-5.382l-.02-.013C5.45 13.814 3 8.79 3 8.79c3.536.867 4.93 4.279 4.93 4.279C7.558 8.698 5.14 2 5.14 2zm14.976 5.907s-1.243 2.471-1.814 4.604c-.235.878-.285 2.2-.29 3.058v.282c.003.347.01.568.01.568s-1.738 2.397-3.38 3.678c.088-1.601.062-3.435-.208-5.334.928-2.023 2.846-5.454 5.682-6.856zm-2.124-5.331s-2.325 3.052-2.836 6.029c-.11.636-.201 1.194-.284 1.695-.379.584-.73 1.166-1.05 1.733-.033-.125-.06-.25-.095-.375-.302-1.07-.704-2.095-1.16-3.08.053-.146.103-.29.17-.438 0 0 1.814-3.78 5.255-5.564z', transform: 'translate(-467 -104) translate(0 88) translate(420 8) translate(47 8)' },
  ],
  UTILITY: [
    { d: 'M12.833 10.833L14.5 17.53v.804L12.833 20h-1.666L9.5 18.333v-.804l1.667-6.696h1.666zM7 7.5L9.5 10l-1.667 4.167-2.5-2.5L6.167 10h-2.5L2 7.5h5zm15 0L20.333 10h-2.5l.834 1.667-2.5 2.5L14.5 10 17 7.5h5zM13.743 5l.757.833v.834l-1.667 2.5h-1.666L9.5 6.667v-.834L10.257 5h3.486z', transform: 'translate(-584, -104) translate(0, 88) translate(420, 8) translate(164, 8)' },
  ],
}

function PositionIcon({ position }) {
  const key = String(position || '').toUpperCase()
  const mapped = { BOT: 'BOTTOM', ADC: 'BOTTOM', SUPPORT: 'UTILITY', JUG: 'JUNGLE', MID: 'MIDDLE', FILL: 'TOP' }[key] || key
  const paths = POSITION_ICON_PATHS[mapped] || POSITION_ICON_PATHS.TOP
  return (
    <svg className="mc-pos-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
      <g fill="none" fillRule="evenodd">
        <g fill="currentColor" fillRule="nonzero">
          {paths.map((p, index) => <path key={index} d={p.d} opacity={p.opacity} transform={p.transform} fill="currentColor" />)}
        </g>
      </g>
    </svg>
  )
}

const TAG_RESERVED_WIDTH = 44

function ManyTags({ tags }) {
  const list = tags || []
  const containerRef = useRef(null)
  const tagRefs = useRef([])
  const [overflow, setOverflow] = useState({ isOverflow: false, firstHidden: -1, offsetLeft: 0 })

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current
      const els = tagRefs.current.filter(Boolean)
      if (!container || !els.length) {
        setOverflow({ isOverflow: false, firstHidden: -1, offsetLeft: 0 })
        return
      }
      const lastEl = els[els.length - 1]
      if (lastEl.offsetLeft + lastEl.offsetWidth <= container.offsetWidth) {
        setOverflow({ isOverflow: false, firstHidden: -1, offsetLeft: 0 })
        return
      }
      let firstHidden = els.length - 1
      for (let i = 0; i < els.length; i += 1) {
        if (els[i].offsetLeft + els[i].offsetWidth + TAG_RESERVED_WIDTH > container.offsetWidth) {
          firstHidden = i
          break
        }
      }
      setOverflow({ isOverflow: true, firstHidden, offsetLeft: els[firstHidden]?.offsetLeft || 0 })
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !containerRef.current) return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(containerRef.current)
    tagRefs.current.filter(Boolean).forEach((el) => ro.observe(el))
    return () => ro.disconnect()
  }, [tags])

  const hiddenCount = overflow.isOverflow ? Math.min(list.length - overflow.firstHidden, 99) : 0
  return (
    <div className="mc-tags" ref={containerRef}>
      {list.map((tag, index) => {
        const invisible = overflow.isOverflow && index >= overflow.firstHidden
        return (
          <span
            key={`${tag.label}-${index}`}
            ref={(el) => { tagRefs.current[index] = el }}
            className="mc-tag"
            style={{ backgroundColor: tag.color, color: '#fff', visibility: invisible ? 'hidden' : 'visible' }}
            title={tag.content || undefined}
            data-tag-index={index}
          >
            {tag.label}
          </span>
        )
      })}
      {overflow.isOverflow ? (
        <span
          className="mc-tag-more"
          style={{ left: `${overflow.offsetLeft}px` }}
          title={list.slice(overflow.firstHidden).map((tag) => tag.label).join('、')}
        >
          +{hiddenCount}
        </span>
      ) : null}
    </div>
  )
}

function playerDisplayName(player, assets, showName = true) {
  return summonerNameText(showName, player.gameName || getChampionName(assets, player.championId), '未知玩家', player.puuid || player.gameName)
}

function championImg(assets, championId) {
  if (!assets) return ''
  const entry = assets.champions && assets.champions[championId]
  return (entry && entry.icon) || championIconUrl(championId)
}

export function formatDamageK(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return `${(Math.max(0, num) / 1000).toFixed(1)}k`
}

function SwordIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 17.5 3 6V3h3l11.5 11.5" />
      <path d="M13 19l6-6" />
      <path d="M16 16l4 4" />
      <path d="M19 21l2-2" />
    </svg>
  )
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  )
}

function pad2(v) {
  return String(v).padStart(2, '0')
}

function MatchListCard({
  row,
  assets,
  selfPuuid,
  subjectPuuid = null,
  friends = null,
  expanded = false,
  onToggle,
  onPlayerClick = null,
  detail,
  detailState,
  onRetryDetail,
}) {
  const showName = useShowSummonerName()
  const friendOf = (player) => {
    if (!player || !player.puuid || !friends) return null
    return friends[player.puuid] || null
  }
  const result = row.result || (row.win ? 'win' : 'loss')
  const isNeutral = row.gameMode === 'PRACTICETOOL' || result === 'remake' || result === 'abort'
  const winStyleType = isNeutral ? 'neutral' : result === 'win' ? 'win' : 'loss'
  const resultName = (() => {
    if (row.isSurrender && result !== 'remake') return '投降'
    return { win: '胜利', loss: '失败', remake: '重开', abort: '被终止' }[result] || result
  })()

  const spells = row.spells || []
  const showSpells = !!(spells[0] || spells[1])
  const styles = row.perks?.styles || []
  const primaryPerkId = Number(styles[0]?.selections?.[0]) || 0
  const subPerkStyleId = Number(styles[1]?.style) || 0
  const perks = primaryPerkId && subPerkStyleId ? { primaryPerkId, subPerkStyleId } : null
  const isCherryLike = ['CHERRY', 'KIWI', 'KIWI_JADE'].includes(row.gameMode)
  const showRunes = !isCherryLike
  const showAugments = isCherryLike
  const showCs = row.gameMode === 'CLASSIC'

  const kp = Math.round((Number(row.killParticipation) || 0) * 100)
  const perfect = Number(row.deaths) === 0 && (Number(row.kills) > 0 || Number(row.assists) > 0)
  const kdaText = Number.isFinite(Number(row.kda)) ? Number(row.kda).toFixed(2) : '0.00'
  const damageShare = row.damageShare ?? 0
  const minutes = Math.max(1, (Number(row.durationSec) || 0) / 60)
  const csPerMin = ((Number(row.cs) || 0) / minutes).toFixed(1)
  const items = row.items || []

  const players = row.players || []
  const twoTeams = (() => {
    if (row.isCherrySubteam) return []
    const ids = [...new Set(players.map((p) => p.teamId))].sort((a, b) => a - b).slice(0, 2)
    return ids.map((id) => players.filter((p) => p.teamId === id).slice(0, 5))
  })()
  const cherryTeams = (() => {
    if (!row.isCherrySubteam) return []
    const ids = [...new Set(players.map((p) => p.playerSubteamId ?? 0))].sort((a, b) => a - b)
    return ids.map((id) => players.filter((p) => (p.playerSubteamId ?? 0) === id))
  })()

  const creation = new Date(Number(row.creation) || 0)
  const creationTitle = `${creation.getFullYear()}-${pad2(creation.getMonth() + 1)}-${pad2(creation.getDate())} ${pad2(creation.getHours())}:${pad2(creation.getMinutes())}:${pad2(creation.getSeconds())}:${String(creation.getMilliseconds()).padStart(3, '0')}`

  const championName = getChampionName(assets, row.championId)

  return (
    <div className="mc-item" role="listitem" data-game-id={row.gameId}>
      <div className={`mc-card mc-${winStyleType}`} data-result={winStyleType}>
        <div className="mc-bgtint" aria-hidden="true" />
        <div className="mc-main">
          <div className="mc-content">
            <div className="mc-top">
              <div className="mc-champ-wrap">
                <div className="mc-champ">
                  <img
                    className="mc-champ-img"
                    src={championImg(assets, row.championId) || undefined}
                    alt=""
                    title={championName}
                    draggable={false}
                    loading="lazy"
                    onError={(event) => { event.currentTarget.style.visibility = 'hidden' }}
                  />
                  {row.position ? (
                    <span className="mc-position"><PositionIcon position={row.position} /></span>
                  ) : null}
                </div>
              </div>

              <div className="mc-stats">
                {(showSpells || (showRunes && perks)) ? (
                  <div className="mc-icons">
                    {showSpells ? (
                      <div className="mc-icon-col">
                        <LcuImage src={assets?.spells?.[spells[0]]?.icon} size={20} title={assets?.spells?.[spells[0]]?.name || ''} />
                        <LcuImage src={assets?.spells?.[spells[1]]?.icon} size={20} title={assets?.spells?.[spells[1]]?.name || ''} />
                      </div>
                    ) : null}
                    {showRunes && perks ? (
                      <div className="mc-icon-col">
                        <LcuImage src={assets?.perks?.[perks.primaryPerkId]?.icon} size={20} title={assets?.perks?.[perks.primaryPerkId]?.name || ''} />
                        <LcuImage src={assets?.perkStyles?.[perks.subPerkStyleId]?.icon} size={20} title={assets?.perkStyles?.[perks.subPerkStyleId]?.name || ''} />
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {showAugments ? (
                  <div className="mc-augments">
                    {(row.augments || []).map((augmentId) => (
                      <LcuImage key={augmentId} src={assets?.augments?.[augmentId]?.icon} size={20} title={assets?.augments?.[augmentId]?.name || ''} />
                    ))}
                  </div>
                ) : null}

                <div className="mc-spacer" />

                <div className="mc-numbers">
                  <div className="mc-kda">
                    <div className="mc-kda-line">
                      <span className="mc-kills">{row.kills}</span>
                      <span className="mc-slash">/</span>
                      <span className="mc-deaths">{row.deaths}</span>
                      <span className="mc-slash">/</span>
                      <span className="mc-assists">{row.assists}</span>
                    </div>
                    {perfect ? (
                      <div className="mc-kda-sub mc-kda-perfect">完美 ({kp}%)</div>
                    ) : (
                      <div className="mc-kda-sub"><span>{kdaText}</span><span>({kp}%)</span></div>
                    )}
                  </div>

                  <div className="mc-mini">
                    <div className="mc-mini-top">{damageShare}%</div>
                    <div className="mc-mini-sub">
                      <span>{formatExtremeNumber(row.damageDealt)}</span>
                      <span className="mc-dim">伤害</span>
                    </div>
                  </div>

                  {showCs ? (
                    <div className="mc-mini">
                      <div className="mc-mini-top">
                        {formatExtremeNumber(row.cs)}
                        <span className="mc-mini-suffix">补兵</span>
                      </div>
                      <div className="mc-mini-sub">
                        <span>{csPerMin}</span>
                        <span className="mc-dim">/ 分钟</span>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mc-bottom">
              <div className="mc-result-wrap">
                <div className={`mc-result mc-result-${winStyleType}`}>{resultName}</div>
              </div>

              <div className="mc-items">
                {items.slice(0, 6).map((itemId, index) => (
                  <LcuImage key={`item-${index}`} srcs={itemIconUrls(itemId, assets?.items)} size={20} />
                ))}
                <LcuImage srcs={itemIconUrls(items[6], assets?.items)} size={20} />
              </div>

              <div className="mc-tags-wrap">
                <ManyTags tags={row.tags} />
              </div>
            </div>

            <div className="mc-info">
              <span className="mc-info-queue">{queueLabel(row.queueId) || row.gameMode}</span>
              <span className="mc-dot">·</span>
              <span>{formatGameClock(row.durationSec)}</span>
              <span className="mc-dot">·</span>
              <span title={creationTitle}>{formatRelativeTime(row.creation)}</span>
              <span className="mc-dot">·</span>
              <span className="mc-map">{mapLabel(row.mapId, row.gameMode)}</span>
            </div>
          </div>

          {!row.isCherrySubteam && twoTeams.length ? (
            <div className="mc-roster">
              {twoTeams.map((team, teamIndex) => {
                const maxDamage = Math.max(0, ...team.map((p) => Number(p.damageDealt) || 0))
                const maxTaken = Math.max(0, ...team.map((p) => Number(p.damageTaken) || 0))
                const damageScale = buildDamageScale(team.map((p) => p && p.damageDealt))
                const rowWin = row.win === true || row.result === 'win'
                const teamHasSelf = team.some((p) => p && p.puuid === selfPuuid)
                const teamWon = isNeutral ? null : isTeamWin(team, teamHasSelf ? rowWin : !rowWin)
                const award = isNeutral ? null : pickTeamAward(team, { durationSec: row.durationSec })
                return (
                  <div className="mc-roster-col" key={teamIndex}>
                    {Array.from({ length: 5 }).map((_, index) => {
                      const player = team[index]
                      if (!player) return <span className="mc-player mc-player-empty" key={`empty-${index}`} />
                      const isSelf = player.isSelf || player.puuid === selfPuuid
                      const isFriend = !isSelf && !!friendOf(player)
                      const isSubject = !isSelf && !!subjectPuuid && player.puuid === subjectPuuid
                      const playerClass = 'mc-player' + (isSelf ? ' is-self' : isFriend ? ' is-friend' : '') + (isSubject ? ' is-focus' : '')
                      const hasStats = player.kills != null || player.deaths != null || player.assists != null || player.damageDealt != null
                      const kills = Number(player.kills) || 0
                      const deaths = Number(player.deaths) || 0
                      const assists = Number(player.assists) || 0
                      const damageDealt = Number(player.damageDealt) || 0
                      const damageTaken = Number(player.damageTaken) || 0
                      const topDamage = maxDamage > 0 && damageDealt > 0 && damageDealt === maxDamage
                      const topTaken = maxTaken > 0 && damageTaken > 0 && damageTaken === maxTaken
                      const isMvp = !!award && award.index === index && teamWon === true
                      const isSvp = !!award && award.index === index && teamWon === false
                      const kdaText = hasStats ? `${kills}/${deaths}/${assists}` : '—'
                      const damageText = player.damageDealt != null ? formatDamageK(damageDealt) : '—'
                      const damageInfo = player.damageDealt != null ? damageScale.get(damageDealt) || null : null
                      const dmgNumClass = 'mc-player-dmg-num' + (damageInfo && damageInfo.top ? ' is-hot' : '')
                      const dmgNumStyle = damageInfo
                        ? (damageInfo.top
                          ? { '--dmg-ramp': damageInfo.ramp, '--dmg-glow': damageInfo.glow, fontWeight: damageInfo.weight }
                          : { color: damageInfo.color, fontWeight: damageInfo.weight })
                        : undefined
                      const dmgBarStyle = {
                        width: `${damageInfo ? Math.round(damageInfo.ratio * 100) : 0}%`,
                        background: damageInfo ? damageInfo.barFill : 'transparent',
                        boxShadow: damageInfo && damageInfo.barGlow ? `0 0 6px ${damageInfo.barGlow}` : undefined
                      }
                      const nameTitle = showName
                        ? `${player.gameName || ''}${player.tagLine ? '#' + player.tagLine : ''}${isSelf ? ' · 当前账号' : isFriend ? ' · 我的好友' : isSubject ? ' · 当前查看的玩家' : ''}${onPlayerClick ? ' · 点击查看资料页' : ''}`
                        : '召唤师名已隐藏'
                      return (
                        <span
                          className={playerClass}
                          key={player.puuid || index}
                          title={nameTitle}
                          role={onPlayerClick ? 'button' : undefined}
                          tabIndex={onPlayerClick ? 0 : undefined}
                          onClick={onPlayerClick ? (event) => { event.stopPropagation(); onPlayerClick(player) } : undefined}
                          onKeyDown={onPlayerClick ? (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              event.stopPropagation()
                              onPlayerClick(player)
                            }
                          } : undefined}
                        >
                          <img
                            className="mc-player-icon"
                            src={championImg(assets, player.championId) || undefined}
                            alt=""
                            draggable={false}
                            loading="lazy"
                            onError={(event) => { event.currentTarget.style.visibility = 'hidden' }}
                          />
                          <span className="mc-player-id">
                            <span className={'mc-player-name' + (isSelf ? ' self' : '')}>{playerDisplayName(player, assets, showName)}</span>
                            {isMvp || isSvp ? (
                              <span
                                className={'mc-award-badge ' + (isMvp ? 'is-mvp' : 'is-svp')}
                                title={(isMvp ? '胜方最佳' : '败方最佳') + '（综合评分最高）'}
                                aria-label={isMvp ? '胜方最佳 MVP' : '败方最佳 SVP'}
                              >
                                {isMvp ? 'MVP' : 'SVP'}
                              </span>
                            ) : null}
                            {topDamage ? (
                              <span className="mc-stat-badge is-damage" title={`全队最高伤害 ${formatDamageK(damageDealt)}`} aria-label="全队最高伤害">
                                <SwordIcon />
                              </span>
                            ) : null}
                            {topTaken ? (
                              <span className="mc-stat-badge is-taken" title={`全队最高承伤 ${formatDamageK(damageTaken)}`} aria-label="全队最高承伤">
                                <ShieldIcon />
                              </span>
                            ) : null}
                          </span>
                          <span className="mc-player-kda" title={`KDA ${kdaText}`}>{kdaText}</span>
                          <span
                            className="mc-player-dmg"
                            title={player.damageDealt != null ? `本场伤害 ${formatDamageK(damageDealt)}` : '本场伤害'}
                          >
                            <span className={dmgNumClass} style={dmgNumStyle}>{damageText}</span>
                            <span className="mc-player-dmg-bar" aria-hidden="true" style={player.damageDealt != null ? undefined : { visibility: 'hidden' }}>
                              <i style={dmgBarStyle} />
                            </span>
                          </span>
                        </span>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          ) : null}

          {row.isCherrySubteam && cherryTeams.length ? (
            <div className="mc-cherry">
              {cherryTeams.map((team, teamIndex) => (
                <div className="mc-cherry-team" key={teamIndex}>
                  {team.map((player, index) => (
                    <span className="mc-player" key={player.puuid || index} title={showName ? (player.gameName || '') : '召唤师名已隐藏'}>
                      <img className="mc-player-icon" src={championImg(assets, player.championId) || undefined} alt="" draggable={false} loading="lazy" />
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <button className="mc-expand" onClick={() => onToggle && onToggle(row.gameId)} aria-expanded={expanded} aria-label="展开对局详情">
          <svg className={'mc-arrow' + (expanded ? ' open' : '')} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path fill="currentColor" d="M15.7 3.3a1 1 0 0 1 0 1.4L8.4 12l7.3 7.3a1 1 0 1 1-1.4 1.4l-8-8a1 1 0 0 1 0-1.4l8-8a1 1 0 0 1 1.4 0z" />
          </svg>
        </button>
      </div>

      {expanded ? (
        <MatchGameDetail
          detail={detail}
          assets={assets}
          selfPuuid={selfPuuid}
          subjectPuuid={subjectPuuid}
          friends={friends}
          loading={detailState?.loading}
          error={detailState?.error}
          onRetry={onRetryDetail ? () => onRetryDetail(row.gameId) : undefined}
          onPlayerClick={onPlayerClick}
        />
      ) : null}
    </div>
  )
}

export default memo(MatchListCard)
