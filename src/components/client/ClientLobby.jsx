import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconGamepad,
  IconList,
  IconPlus,
  IconSearch,
  IconX,
} from '../Icon.jsx'
import {
  formatExtremeNumber,
  formatGameClock,
  formatRelativeTime,
  itemIconUrls,
  loadGameList,
  loadLocalStats,
  loadPlayerGames,
  loadPlayerStats,
  queueLabel,
} from '../../lib/matchStats.js'
import {
  CUSTOM_PRESETS,
  MODE_GROUPS,
  QUEUE_CATEGORIES,
  ROLE_LABELS,
  STATS_MODE_LABELS,
  championIconUrl,
  championSplashUrl,
  normalizeRoleKey,
  pctText,
  profileIconUrl,
  statsModeForQueue,
} from '../../lib/clientRoom.js'

const GROUP_GLYPHS = {
  sr: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 5 41 15v18L24 43 7 33V15L24 5z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M24 15 32 20v9l-8 5-8-5v-9l8-5z" fill="currentColor" opacity=".55" />
    </svg>
  ),
  classic: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 5 41 15v18L24 43 7 33V15L24 5z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M24 10v28M15 18l18 12M33 18 15 30" fill="none" stroke="currentColor" strokeWidth="1.8" opacity=".6" />
    </svg>
  ),
  aram: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M8 34 24 7l16 27-8-4-8 11-8-11-8 4z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M16 30l8-14 8 14" fill="none" stroke="currentColor" strokeWidth="2" opacity=".6" />
    </svg>
  ),
  arena: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="18" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M16 32 32 16M20 14l14 14M14 20l14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  ),
  tft: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M12 16h24l-3 8H15l-3-8zM17 24l-3 10h20l-3-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="19" cy="38" r="2" fill="currentColor" />
      <circle cx="29" cy="38" r="2" fill="currentColor" />
      <path d="M24 9v7M18 12l2 4M30 12l-2 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  training: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M20 7h8M24 7v13L13 37a3 3 0 0 0 2.6 4.5h16.8A3 3 0 0 0 35 37L24 20V7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M17 31h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".6" />
    </svg>
  ),
}

const ROOM_STATS_COUNT = 1000
const ROOM_HISTORY_COUNT = 50
// 卡片比例参考 LoL 加载界面卡片（官方皮肤加载图 308 × 560）
const roomCardCache = new Map()

function compactFallbackGame(game) {
  return {
    gameId: game.gameId,
    creation: game.creation,
    durationSec: game.durationSec,
    queueId: game.queueId,
    gameMode: game.gameMode,
    mapId: game.mapId ?? null,
    championId: game.championId,
    position: game.position || '',
    side: game.side || '',
    kills: game.kills,
    deaths: game.deaths,
    assists: game.assists,
    kda: game.kda,
    killParticipation: game.killParticipation,
    damageShare: game.damageShare,
    cs: game.cs,
    goldEarned: game.goldEarned,
    damageDealt: game.damageDealt,
    items: Array.isArray(game.items) ? game.items : [],
    spells: Array.isArray(game.spells) ? game.spells : [],
    perks: game.perks || null,
    augments: Array.isArray(game.augments) ? game.augments : [],
    result: game.result,
    isSurrender: game.isSurrender === true,
    win: game.win === true,
    isCherrySubteam: game.isCherrySubteam === true,
    selfLp: game.selfLp || null,
  }
}

async function loadSelfRoomStats(api, mode) {
  const stats = await loadLocalStats(api, { mode, count: ROOM_STATS_COUNT })
  let recentGames = Array.isArray(stats.recentGames) ? stats.recentGames : []
  let recentGamesAll = Array.isArray(stats.recentGamesAll) ? stats.recentGamesAll : null
  if (!recentGamesAll) {
    if (mode === 'all') recentGamesAll = recentGames
    else if (typeof api.matchGames === 'function') {
      const doc = await loadGameList(api, { mode: 'all', count: ROOM_HISTORY_COUNT }).catch(() => null)
      recentGamesAll = ((doc && doc.games) || []).slice(0, ROOM_HISTORY_COUNT).map(compactFallbackGame)
    }
  }
  return {
    ...stats,
    recentGames: recentGames.slice(0, ROOM_HISTORY_COUNT),
    recentGamesAll: (recentGamesAll || recentGames).slice(0, ROOM_HISTORY_COUNT),
  }
}

async function loadOtherRoomStats(api, puuid, mode, refresh, viewerPuuid) {
  const stats = await loadPlayerStats(api, { puuid, mode, count: ROOM_STATS_COUNT, refresh: !!refresh })
  const recentGames = Array.isArray(stats.recentGames) ? stats.recentGames : []
  let recentGamesAll = Array.isArray(stats.recentGamesAll) ? stats.recentGamesAll : null
  if (!recentGamesAll) {
    if (mode === 'all') recentGamesAll = recentGames
    else if (typeof api.matchPlayerGames === 'function') {
      const doc = await loadPlayerGames(api, { puuid, mode: 'all', count: ROOM_HISTORY_COUNT, viewerPuuid: viewerPuuid || null }).catch(() => null)
      recentGamesAll = ((doc && doc.games) || []).slice(0, ROOM_HISTORY_COUNT).map(compactFallbackGame)
    }
  }
  return {
    ...stats,
    recentGames: recentGames.slice(0, ROOM_HISTORY_COUNT),
    recentGamesAll: (recentGamesAll || recentGames).slice(0, ROOM_HISTORY_COUNT),
  }
}

function splashCandidatesFor(championId, assets) {
  const n = Number(championId) || 0
  if (!n) return []
  const hit = assets && assets.champions && assets.champions[n]
  const list = []
  if (hit && hit.splash) list.push(String(hit.splash))
  if (hit && hit.alias) list.push(`lcu://lol-game-data/assets/ASSETS/Characters/${hit.alias}/Skins/Base/${hit.alias}LoadScreen.jpg`)
  list.push(championSplashUrl(n))
  return [...new Set(list.filter(Boolean))]
}

function shortQueueLabel(queueId) {
  const id = Number(queueId) || 0
  const map = {
    420: '单双', 440: '灵活', 430: '匹配', 480: '快速', 490: '快速', 400: '征召',
    4310: '经典', 450: '大乱斗', 2400: '海克斯', 1750: '斗魂', 1700: '斗魂',
    1090: '云顶', 1100: '云顶',
  }
  return map[id] || (id ? `队列${id}` : '对局')
}

function shortHistoryTime(creation) {
  const ts = Number(creation)
  if (!Number.isFinite(ts)) return ''
  const diff = Math.max(0, Date.now() - ts)
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`
  if (diff < day) return `${Math.floor(diff / hour)}小时前`
  if (diff < 3 * day) return `${Math.floor(diff / day)}天前`
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function kdaOf(summary) {
  if (!summary) return '—'
  const kda = Number(summary.kda)
  if (Number.isFinite(kda) && kda > 0) return kda.toFixed(2)
  const games = Number(summary.games) || 0
  if (!games) return '—'
  return (((Number(summary.kills) || 0) + (Number(summary.assists) || 0)) / Math.max(1, Number(summary.deaths) || 0)).toFixed(2)
}

function Avatar({ iconId, name, size = 34 }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [iconId])
  const url = profileIconUrl(iconId)
  if (!url || failed) {
    return (
      <span className="cl-avatar cl-avatar-fallback" style={{ width: size, height: size }} aria-hidden="true">
        {String(name || '?').slice(0, 1)}
      </span>
    )
  }
  return <img className="cl-avatar" style={{ width: size, height: size }} src={url} alt="" draggable={false} onError={() => setFailed(true)} />
}

function PositionGlyph({ role }) {
  const key = normalizeRoleKey(role) || 'top'
  return <span className={'cl-role-glyph is-' + key} aria-hidden="true">{ROLE_LABELS[key] ? ROLE_LABELS[key].slice(0, 1) : '·'}</span>
}

function splitDisplayName(full) {
  const text = String(full || '')
  const cut = text.lastIndexOf('#')
  if (cut > 0) return { base: text.slice(0, cut), tag: text.slice(cut + 1) }
  return { base: text, tag: '' }
}

function customModeLabel(gameMode) {
  const mode = String(gameMode || '').toUpperCase()
  if (mode === 'CLASSIC') return '召唤师峡谷'
  if (mode === 'ARAM' || mode === 'KIWI') return '极地大乱斗'
  if (mode === 'CHERRY') return '斗魂竞技场'
  if (mode === 'TFT') return '云顶之弈'
  if (mode === 'PRACTICETOOL') return '训练模式'
  return gameMode || ''
}

export function AutoPanel({ automation, onChange, compact = false }) {
  const auto = automation || {}
  const setField = (key, value) => { if (typeof onChange === 'function') onChange({ [key]: value }) }
  return (
    <section className={'cl-auto-panel' + (compact ? ' is-compact' : '')} aria-label="赛前自动化">
      <span className="cl-auto-title">赛前自动化</span>
      <div className="cl-auto-toggles">
        <label className={'cl-auto-toggle' + (auto.autoAccept ? ' is-on' : '')} title="匹配成功后自动接受对局（等待时间在设置里配置）">
          <input type="checkbox" checked={!!auto.autoAccept} onChange={(event) => setField('autoAccept', event.target.checked)} />
          <span className="cl-auto-dot" aria-hidden="true"><IconCheck size={10} /></span>
          <b>自动接受对局</b>
        </label>
        <label className={'cl-auto-toggle' + (auto.autoStartMatchmaking ? ' is-on' : '')} title="成为房主且队伍就绪后自动开始匹配（等待时间在设置里配置）">
          <input type="checkbox" checked={!!auto.autoStartMatchmaking} onChange={(event) => setField('autoStartMatchmaking', event.target.checked)} />
          <span className="cl-auto-dot" aria-hidden="true"><IconCheck size={10} /></span>
          <b>自动开始匹配</b>
        </label>
      </div>
    </section>
  )
}

function fmtMetric(value, digits = 2) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return n.toFixed(digits)
}

function LcuImg({ srcs, size = 14, className = '', title = '' }) {
  const list = (Array.isArray(srcs) ? srcs : [srcs]).filter(Boolean)
  const listKey = list.join('|')
  const [index, setIndex] = useState(0)
  useEffect(() => { setIndex(0) }, [listKey])
  if (!list.length || index >= list.length) {
    return <span className={'cl-mi-empty ' + className} style={{ width: size, height: size }} aria-hidden="true" />
  }
  return (
    <img
      className={'cl-mi ' + className}
      style={{ width: size, height: size }}
      src={list[index]}
      alt=""
      title={title || undefined}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((value) => value + 1)}
    />
  )
}

function formatMiniDamage(value) {
  const num = Math.max(0, Number(value) || 0)
  if (num >= 10000) return `${(num / 1000).toFixed(1)}k`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`
  return String(Math.round(num))
}

function MiniMatchCard({ game, assets, onOpen }) {
  const spells = Array.isArray(game.spells) ? game.spells.slice(0, 2) : []
  const items = Array.isArray(game.items) ? game.items : []
  const styles = game.perks && Array.isArray(game.perks.styles) ? game.perks.styles : []
  const primaryPerkId = styles[0] && Array.isArray(styles[0].selections) ? Number(styles[0].selections[0]) || 0 : 0
  const subStyleId = styles[1] ? Number(styles[1].style) || 0 : 0
  const isCherryLike = ['CHERRY', 'KIWI', 'KIWI_JADE'].includes(String(game.gameMode || '').toUpperCase())
  const augments = Array.isArray(game.augments) ? game.augments.slice(0, 2) : []
  const kills = Number(game.kills) || 0
  const deaths = Number(game.deaths) || 0
  const assists = Number(game.assists) || 0
  const kdaRaw = Number(game.kda)
  const kdaText = Number.isFinite(kdaRaw) && kdaRaw > 0
    ? kdaRaw.toFixed(2)
    : (((kills + assists) / Math.max(1, deaths)).toFixed(2))
  const kp = Math.round((Number(game.killParticipation) || 0) * 100)
  const damageShare = Math.round(Number(game.damageShare) || 0)
  const resultText = game.isSurrender ? '投降' : game.win ? '胜利' : '失败'
  const modeText = queueLabel(game.queueId) || game.gameMode || '对局'
  const itemSlots = Array.from({ length: 7 }, (_, i) => items[i] || 0)
  return (
    <button
      type="button"
      className={'cl-mc ' + (game.win ? 'is-win' : 'is-loss')}
      data-game-id={game.gameId}
      onClick={(event) => { event.stopPropagation(); if (typeof onOpen === 'function') onOpen(game) }}
      title={`${resultText} · ${modeText} · 点击查看这场对局的战绩详情`}
    >
      <span className="cl-mc-top">
        <span className="cl-mc-champ">
          <img
            src={championIconUrl(game.championId) || undefined}
            alt=""
            draggable={false}
            loading="lazy"
            onError={(event) => { event.currentTarget.style.visibility = 'hidden' }}
          />
        </span>
        <span className="cl-mc-icons">
          <span className="cl-mc-icon-col">
            {spells.map((id, i) => (
              <LcuImg key={`spell-${i}`} srcs={assets && assets.spells && assets.spells[id] ? assets.spells[id].icon : ''} size={13} />
            ))}
            {!spells.length ? <span className="cl-mi-empty" style={{ width: 13, height: 13 }} aria-hidden="true" /> : null}
          </span>
          <span className="cl-mc-icon-col">
            {isCherryLike
              ? augments.map((id, i) => (
                  <LcuImg key={`aug-${i}`} srcs={assets && assets.augments && assets.augments[id] ? assets.augments[id].icon : ''} size={13} />
                ))
              : (
                <>
                  {primaryPerkId ? <LcuImg srcs={assets && assets.perks && assets.perks[primaryPerkId] ? assets.perks[primaryPerkId].icon : ''} size={13} /> : null}
                  {subStyleId ? <LcuImg srcs={assets && assets.perkStyles && assets.perkStyles[subStyleId] ? assets.perkStyles[subStyleId].icon : ''} size={13} /> : null}
                </>
              )}
          </span>
        </span>
        <span className="cl-mc-kda">
          <b><i>{kills}</i>/<em>{deaths}</em>/<i>{assists}</i></b>
          <em>{kdaText} ({kp}%)</em>
        </span>
        <span className="cl-mc-dmg">
          <b>{damageShare}%</b>
          <em>{formatMiniDamage(game.damageDealt)} 伤害</em>
        </span>
      </span>
      <span className="cl-mc-mid">
        <b className="cl-mc-res">{resultText}</b>
        <span className="cl-mc-items">
          {itemSlots.map((itemId, i) => (
            itemId
              ? <LcuImg key={`item-${i}`} srcs={itemIconUrls(itemId, assets && assets.items)} size={13} />
              : <span key={`item-empty-${i}`} className="cl-mi-empty" style={{ width: 13, height: 13 }} aria-hidden="true" />
          ))}
        </span>
      </span>
      <span className="cl-mc-info">
        <span>{modeText}</span>
        <em>·</em>
        <span>{formatGameClock(game.durationSec)}</span>
        <em>·</em>
        <span title={formatRelativeTime(game.creation)}>{shortHistoryTime(game.creation)}</span>
      </span>
    </button>
  )
}

function HeroCard({ member, index, stats, loading, displayName, showName, assets, isLeader, historyScope, modeLabel, onOpenSelf, onOpenGame }) {
  const roleKey = normalizeRoleKey(member.position)
  const data = stats && !stats.__failed ? stats : null
  const overview = data && data.overview ? data.overview : null
  const summary = data && data.summary ? data.summary : null
  const champions = data && Array.isArray(data.champions) ? data.champions : []
  const signatureId = champions.length ? Number(champions[0].championId) || 0 : 0
  const recentMode = data && Array.isArray(data.recentGames) ? data.recentGames : []
  const recentAll = data && Array.isArray(data.recentGamesAll) ? data.recentGamesAll : recentMode
  const recentGames = (historyScope === 'mode' ? recentMode : recentAll).slice(0, ROOM_HISTORY_COUNT)
  const lastGame = recentMode.length ? recentMode[0] : (recentAll.length ? recentAll[0] : null)
  const bgChampionId = Number(lastGame && lastGame.championId) || signatureId || 0
  const splashList = useMemo(() => splashCandidatesFor(bgChampionId, assets), [bgChampionId, assets])
  const [splashIndex, setSplashIndex] = useState(0)
  useEffect(() => { setSplashIndex(0) }, [bgChampionId])
  const splash = splashList[splashIndex] || ''
  const champName = (id) => {
    const n = Number(id) || 0
    if (!n) return ''
    const hit = assets && assets.champions && assets.champions[n]
    return (hit && hit.name) || `英雄 ${n}`
  }
  const wrNumRaw = overview ? Number(overview.winRate) : summary ? Number(summary.winRate) : NaN
  const wrNum = Number.isFinite(wrNumRaw) ? (wrNumRaw <= 1 ? wrNumRaw * 100 : wrNumRaw) : NaN
  const wr = Number.isFinite(wrNum) ? `${Math.round(wrNum)}%` : '—'
  const totalGames = overview ? Number(overview.games) || 0 : summary ? Number(summary.games) || 0 : 0
  const wins = overview ? Number(overview.wins) || 0 : summary ? Number(summary.wins) || 0 : 0
  const losses = overview ? Number(overview.losses) || 0 : summary ? Number(summary.losses) || 0 : 0
  const { base: nameBase, tag: nameTag } = splitDisplayName(showName ? displayName : '●●●●●●')
  return (
    <article
      className={'cl-hero-card' + (member.isSelf ? ' is-self' : '') + (member.ready === false ? ' is-unready' : '')}
      data-player-index={index}
      style={{ '--i': index }}
      tabIndex={0}
      onClick={() => { if (typeof onOpenSelf === 'function') onOpenSelf(member) }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (typeof onOpenSelf === 'function') onOpenSelf(member)
        }
      }}
      title="点击查看该玩家的详细战绩"
    >
      <div className="cl-hero-fallback" aria-hidden="true">
        <PositionGlyph role={roleKey} />
      </div>
      {splash ? (
        <img className="cl-hero-splash" src={splash} alt="" draggable={false} onError={() => setSplashIndex((value) => value + 1)} />
      ) : null}
      <div className="cl-hero-shade" aria-hidden="true" />
      <header className="cl-hero-head">
        <span className="cl-hero-ava">
          <Avatar iconId={member.iconId} name={showName ? displayName : '?'} size={42} />
        </span>
        <div className="cl-hero-id">
          <b title={showName ? displayName : '召唤师名已隐藏'}>{nameBase}{member.isSelf ? <em>你</em> : null}</b>
          <span>{nameTag ? `#${nameTag} · ` : ''}{member.level ? `Lv.${member.level}` : '等级未知'}</span>
        </div>
        <span className={'cl-hero-status' + (isLeader ? ' is-leader' : member.ready === false ? ' is-unready' : ' is-ready')}>
          {isLeader ? '房主' : member.ready === false ? '未准备' : '已准备'}
        </span>
      </header>
      <div className="cl-hero-meta">
        <span className="cl-hero-role">
          <PositionGlyph role={roleKey} />
          {ROLE_LABELS[roleKey] || '任意位置'}
        </span>
        {bgChampionId ? (
          <span className="cl-hero-bgchamp" title={lastGame ? '卡片背景来自该玩家上一把使用的英雄' : '暂无上一把记录，背景使用常用英雄'}>
            <em>{lastGame ? '上把' : '招牌'}</em>{champName(bgChampionId)}
          </span>
        ) : null}
      </div>
      <section className="cl-hero-overview" aria-label="当前模式近 1000 场总览">
        {loading ? (
          <div className="cl-hero-loading"><span className="spin" /> 正在分析近 1000 场…</div>
        ) : overview ? (
          <>
            <div className="cl-hero-ov-top">
              <div className="cl-hero-ov-win">
                <em>近 {totalGames} 场 · {modeLabel}</em>
                <b className={Number.isFinite(wrNum) && wrNum >= 50 ? 'is-win' : 'is-loss'}>{wr}</b>
              </div>
              <div className="cl-hero-ov-rec">
                <span>胜 <b>{wins}</b></span>
                <span>负 <b>{losses}</b></span>
              </div>
            </div>
            <div className="cl-hero-ov-grid">
              <div><em>Akari</em><b>{fmtMetric(overview.akariScore, 2)}</b></div>
              <div><em>KDA</em><b>{fmtMetric(overview.avgKda, 2)}</b></div>
              <div><em>参团</em><b>{pctText(overview.avgKp)}</b></div>
              <div><em>伤害</em><b>{pctText(overview.avgDamageShare)}</b></div>
            </div>
          </>
        ) : (
          <div className="cl-hero-loading">{member.puuid ? (stats && stats.__failed ? '暂无公开战绩' : '等待读取战绩…') : '等待玩家加入'}</div>
        )}
      </section>
      <section className="cl-hero-history" aria-label="最近战绩">
        <div className="cl-hero-history-head">
          <b>最近战绩</b>
          <span>{recentGames.length ? `${historyScope === 'mode' ? modeLabel : '全部模式'} ${recentGames.length} 场 · 可滚动` : ''}</span>
        </div>
        <div className="cl-hero-history-list" tabIndex={0}>
          {recentGames.map((game) => (
            <MiniMatchCard
              key={game.gameId}
              game={game}
              assets={assets}
              onOpen={(row) => { if (typeof onOpenGame === 'function') onOpenGame(member, row) }}
            />
          ))}
          {!recentGames.length && !loading ? <div className="cl-hero-history-empty">暂无历史战绩</div> : null}
        </div>
      </section>
    </article>
  )
}

export default function ClientLobby({
  api,
  visible,
  state,
  lobby,
  summoner,
  showName,
  assets,
  queues,
  groups,
  activeQueue,
  members,
  maxMembers,
  readyInfo,
  localMember,
  busy,
  onPickQueue,
  onLeave,
  onReady,
  onStart,
  friends,
  invited,
  onInvite,
  automation,
  onAutomationChange,
  loadCount,
  refreshNonce = 0,
  onOpenStats,
  onCreateCustom,
  onListCustomGames,
  onJoinCustom,
}) {
  const groupList = Array.isArray(groups) && groups.length ? groups : MODE_GROUPS
  const isCustomLobby = !!(lobby.exists && lobby.isCustom)
  const activeMode = useMemo(() => statsModeForQueue(activeQueue), [activeQueue && activeQueue.queueId, activeQueue && activeQueue.key])
  const modeLabel = STATS_MODE_LABELS[activeMode] || '全部模式'
  const [historyScope, setHistoryScope] = useState('all')
  const lastRefreshRef = useRef(refreshNonce)
  const fallbackCategory = activeQueue && activeQueue.category ? activeQueue.category : (isCustomLobby ? 'custom' : 'pvp')
  const [categoryKey, setCategoryKey] = useState(fallbackCategory)
  const [customPanel, setCustomPanel] = useState('create')
  const [customPreset, setCustomPreset] = useState(CUSTOM_PRESETS[0].key)
  const [customName, setCustomName] = useState('')
  const [customPassword, setCustomPassword] = useState('')
  const [joinPassword, setJoinPassword] = useState('')
  const [customGames, setCustomGames] = useState([])
  const [customLoaded, setCustomLoaded] = useState(false)
  const [customListBusy, setCustomListBusy] = useState(false)
  const [customError, setCustomError] = useState('')
  const [customBusy, setCustomBusy] = useState('')
  const [groupKey, setGroupKey] = useState(() => (activeQueue && activeQueue.group) || 'sr')
  const [openGroupKey, setOpenGroupKey] = useState(() => (activeQueue && activeQueue.group) || 'sr')
  const [drawerOpen, setDrawerOpen] = useState(() => !lobby.exists)
  const [friendQuery, setFriendQuery] = useState('')
  const [memberStats, setMemberStats] = useState({})
  const friendSearchRef = useRef(null)
  const prevLobbyExistsRef = useRef(!!lobby.exists)

  useEffect(() => {
    if (activeQueue && activeQueue.key) {
      if (activeQueue.category) setCategoryKey(activeQueue.category)
      if (activeQueue.group) {
        setGroupKey(activeQueue.group)
        setOpenGroupKey(activeQueue.group)
      }
    }
  }, [activeQueue && activeQueue.key])

  useEffect(() => {
    if (isCustomLobby) setCategoryKey('custom')
  }, [isCustomLobby])

  // 房间从无到有 / 从有到无时自动收起或展开模式抽屉
  useEffect(() => {
    const was = prevLobbyExistsRef.current
    const exists = !!lobby.exists
    prevLobbyExistsRef.current = exists
    if (was !== exists) setDrawerOpen(!exists)
  }, [lobby.exists])

  const activeCategory = QUEUE_CATEGORIES.find((c) => c.key === categoryKey) || QUEUE_CATEGORIES[0]
  const categoryGroups = useMemo(
    () => groupList.filter((g) => (g.category || 'pvp') === categoryKey && (Array.isArray(queues) ? queues : []).some((q) => (q.category || 'pvp') === categoryKey && q.group === g.key)),
    [groupList, queues, categoryKey]
  )
  const activeGroup = categoryGroups.find((g) => g.key === groupKey) || categoryGroups[0] || MODE_GROUPS[0]
  const groupQueues = useMemo(
    () => (Array.isArray(queues) ? queues : []).filter((q) => (q.category || 'pvp') === categoryKey && q.group === activeGroup.key),
    [queues, categoryKey, activeGroup.key]
  )
  const hasAvailableInGroup = groupQueues.some((q) => q.available !== false)

  useEffect(() => {
    if (drawerOpen && categoryGroups.length && !categoryGroups.some((g) => g.key === openGroupKey)) {
      setOpenGroupKey(categoryGroups[0].key)
    }
  }, [drawerOpen, categoryGroups, openGroupKey])

  const pickCategory = useCallback((key) => {
    setCategoryKey(key)
    setCustomError('')
    if (key === 'custom') return
    const nextGroups = groupList.filter((g) => (g.category || 'pvp') === key && (queues || []).some((q) => (q.category || 'pvp') === key && q.group === g.key))
    const firstWithQueue = nextGroups.find((g) => (queues || []).some((q) => (q.category || 'pvp') === key && q.group === g.key && q.available !== false))
    const target = firstWithQueue || nextGroups[0]
    if (target) {
      setGroupKey(target.key)
      setOpenGroupKey(target.key)
    }
  }, [groupList, queues])

  const toggleGroup = useCallback((g) => {
    if (!g) return
    setGroupKey(g.key)
    setOpenGroupKey((prev) => (prev === g.key ? '' : g.key))
  }, [])

  const handlePickQueue = useCallback((q) => {
    if (!q || q.available === false) return
    if (typeof onPickQueue === 'function') onPickQueue(q)
    setDrawerOpen(false)
  }, [onPickQueue])

  const loadCustomGames = useCallback(async () => {
    if (!onListCustomGames || customListBusy) return
    setCustomListBusy(true)
    setCustomError('')
    try {
      const res = await onListCustomGames()
      const list = res && (Array.isArray(res.customGames) ? res.customGames : (res.data && Array.isArray(res.data.customGames) ? res.data.customGames : null))
      if (list) setCustomGames(list)
      else if (res && res.ok === false) setCustomError(res.error || '读取自定义房间失败')
    } catch (err) {
      setCustomError((err && err.message) || '读取自定义房间失败')
    } finally {
      setCustomListBusy(false)
      setCustomLoaded(true)
    }
  }, [onListCustomGames, customListBusy])

  useEffect(() => {
    if (categoryKey === 'custom' && customPanel === 'join' && !customLoaded && !customListBusy) loadCustomGames()
  }, [categoryKey, customPanel, customLoaded, customListBusy, loadCustomGames])

  const submitCreateCustom = useCallback(async () => {
    if (!onCreateCustom || customBusy) return
    setCustomError('')
    const preset = CUSTOM_PRESETS.find((p) => p.key === customPreset) || CUSTOM_PRESETS[0]
    setCustomBusy('create')
    try {
      const res = await onCreateCustom({ preset: preset.key, name: customName.trim(), password: customPassword.trim() })
      if (res && res.ok === false) setCustomError(res.error || '创建自定义对局失败')
      else setDrawerOpen(false)
    } catch (err) {
      setCustomError((err && err.message) || '创建自定义对局失败')
    } finally {
      setCustomBusy('')
    }
  }, [onCreateCustom, customBusy, customPreset, customName, customPassword])

  const submitJoinCustom = useCallback(async (game) => {
    if (!onJoinCustom || customBusy || !game || game.full) return
    setCustomError('')
    setCustomBusy('join:' + game.partyId)
    try {
      const res = await onJoinCustom({ partyId: game.partyId, name: game.lobbyName, password: joinPassword, replace: !!lobby.exists })
      if (res && res.ok === false) setCustomError(res.error || '加入自定义对局失败')
      else setDrawerOpen(false)
    } catch (err) {
      setCustomError((err && err.message) || '加入自定义对局失败')
    } finally {
      setCustomBusy('')
    }
  }, [onJoinCustom, customBusy, joinPassword, lobby.exists])

  // 队伍成员：总览固定按当前模式最多 1000 场；历史列表按右上角切换（最近 50 场 / 当前模式 50 场）
  // 自己走本地归档（立即返回），队友走玩家公开战绩（支持 refresh 增量拉最新一页）；每局结束后由 refreshNonce 触发刷新
  const puuidKey = useMemo(() => (members || []).map((m) => m.puuid || '').join('|'), [members])
  useEffect(() => {
    if (!visible || !api || !lobby.exists) return undefined
    let alive = true
    const needsRefresh = refreshNonce !== lastRefreshRef.current
    lastRefreshRef.current = refreshNonce
    const viewerPuuid = (summoner && summoner.puuid) || null
    for (const member of members || []) {
      const puuid = member.puuid
      if (!puuid) continue
      const isSelf = !!member.isSelf || (!!viewerPuuid && puuid === viewerPuuid)
      const cacheKey = `${puuid}|${activeMode}`
      const cached = roomCardCache.get(cacheKey)
      if (cached) setMemberStats((prev) => (prev[puuid] === cached ? prev : { ...prev, [puuid]: cached }))
      if (cached && !needsRefresh) continue
      const canLocal = isSelf && typeof api.matchLocal === 'function'
      const canRemote = !isSelf && typeof api.matchPlayerStats === 'function'
      if (!canLocal && !canRemote) continue
      const task = canLocal
        ? loadSelfRoomStats(api, activeMode)
        : loadOtherRoomStats(api, puuid, activeMode, needsRefresh, viewerPuuid)
      Promise.resolve(task)
        .then((stats) => {
          if (!alive || !stats) return
          roomCardCache.set(cacheKey, stats)
          setMemberStats((prev) => ({ ...prev, [puuid]: stats }))
        })
        .catch(() => {
          if (!alive) return
          if (!roomCardCache.has(cacheKey)) {
            setMemberStats((prev) => (prev[puuid] ? prev : { ...prev, [puuid]: { __failed: true } }))
          }
        })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, lobby.exists, puuidKey, activeMode, refreshNonce])

  const filteredFriends = useMemo(() => {
    const q = friendQuery.trim().toLowerCase()
    const list = Array.isArray(friends) ? friends : []
    if (!q) return list
    return list.filter((f) => String(f.name || '').toLowerCase().includes(q))
  }, [friends, friendQuery])
  const onlineCount = (Array.isArray(friends) ? friends : []).filter((f) => f.online).length
  const focusFriends = useCallback(() => {
    const el = friendSearchRef.current
    if (el) {
      el.focus()
      try { el.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ }
    }
  }, [])

  const emptySlots = Math.max(0, maxMembers - members.length)
  const leaderMember = members.find((m) => m.isLeader) || null
  const openPlayerStats = useCallback((member, game) => {
    if (typeof onOpenStats !== 'function' || !member || !member.puuid) return
    const isSelf = !!member.isSelf || (!!summoner && summoner.puuid === member.puuid)
    onOpenStats({
      puuid: member.puuid,
      isSelf,
      gameName: member.gameName || '',
      tagLine: member.tagLine || '',
      profileIconId: Number(member.iconId) || 0,
      mode: historyScope === 'mode' ? activeMode : 'all',
      gameId: game ? game.gameId : null,
    })
  }, [onOpenStats, historyScope, activeMode, summoner])

  return (
    <section className="cl-page cl-lobby">
      <div className="cl-head cl-lobby-head">
        <div className="cl-lobby-title">
          <div className="cl-eyebrow"><em>01</em> {isCustomLobby ? '自定义对局' : `房间 · ${lobby.exists ? '等待队伍' : '选择模式'}`}</div>
          <h1>{isCustomLobby ? (lobby.lobbyName || '自定义对局') : (activeQueue ? activeQueue.name : (activeGroup ? activeGroup.name : '选择模式'))}</h1>
          <p>
            {isCustomLobby
              ? `自定义对局 · ${lobby.maxLobbySize || 10} 人房${lobby.gameMode ? ` · ${customModeLabel(lobby.gameMode)}` : ''}`
              : (activeQueue ? `${activeQueue.mode || (activeGroup && activeGroup.name) || ''}${activeQueue.estimate ? ` · 预计等待 ${activeQueue.estimate.replace(/^约\s*/, '')}` : ''}` : (activeGroup ? activeGroup.desc : ''))}
          </p>
        </div>
        <div className="cl-lobby-head-side">
          {lobby.exists ? (
            <div className="cl-history-scope" role="tablist" aria-label="历史战绩范围">
              <span className="cl-scope-label">历史战绩</span>
              <button
                type="button"
                role="tab"
                aria-selected={historyScope === 'all'}
                className={'cl-scope-btn' + (historyScope === 'all' ? ' is-active' : '')}
                onClick={() => setHistoryScope('all')}
              >最近 50 场</button>
              <button
                type="button"
                role="tab"
                aria-selected={historyScope === 'mode'}
                className={'cl-scope-btn' + (historyScope === 'mode' ? ' is-active' : '')}
                disabled={activeMode === 'all'}
                title={activeMode === 'all' ? '该模式没有独立的战绩归档，历史列表按全部模式展示' : `只看当前模式（${modeLabel}）最近的 50 场`}
                onClick={() => setHistoryScope('mode')}
              >当前模式 50 场</button>
            </div>
          ) : null}
          <AutoPanel automation={automation} onChange={onAutomationChange} />
          {summoner ? (
            <div className="cl-me-chip">
              <Avatar iconId={summoner.iconId} name={summoner.gameName} size={32} />
              <span>
                <b>{showName ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '●●●●●●'}</b>
                <em>{summoner.level ? `Lv.${summoner.level} · ` : ''}{lobby.exists ? `${members.length} / ${maxMembers} 人在房间` : '尚未创建房间'}</em>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className={'cl-lobby-body' + (drawerOpen ? ' is-drawer-open' : '')}>
        <div className="cl-drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
        <aside
          id="cl-mode-drawer"
          className={'cl-mode-drawer' + (drawerOpen ? ' is-open' : '')}
          aria-label="选择模式"
          aria-hidden={!drawerOpen}
        >
          <header className="cl-drawer-head">
            <div>
              <span className="cl-drawer-kicker">MODE SELECT</span>
              <b>选择模式</b>
              <em>与客户端一致的完整模式分类 · 点具体模式会在客户端创建或切换房间</em>
            </div>
            <button type="button" className="cl-drawer-close" onClick={() => setDrawerOpen(false)} aria-label="收起模式选择">
              <IconX size={15} />
            </button>
          </header>

          <div className="cl-category-tabs" role="tablist" aria-label="模式大类">
            {QUEUE_CATEGORIES.map((c) => (
              <button
                key={c.key}
                type="button"
                role="tab"
                aria-selected={categoryKey === c.key}
                className={'cl-category-tab' + (categoryKey === c.key ? ' is-active' : '')}
                onClick={() => pickCategory(c.key)}
              >
                <b>{c.name}</b>
                <em>{c.en}</em>
              </button>
            ))}
          </div>

          <div className="cl-drawer-scroll" key={categoryKey}>
            {categoryKey === 'custom' ? (
              <div className="cl-custom-panel">
                <div className="cl-custom-switch" role="tablist" aria-label="自定义对局操作">
                  <button type="button" role="tab" aria-selected={customPanel === 'create'} className={customPanel === 'create' ? 'is-active' : ''} onClick={() => { setCustomPanel('create'); setCustomError('') }}>创建自定义对局</button>
                  <button type="button" role="tab" aria-selected={customPanel === 'join'} className={customPanel === 'join' ? 'is-active' : ''} onClick={() => { setCustomPanel('join'); setCustomError('') }}>加入自定义对局</button>
                </div>
                {customError ? <div className="cl-custom-error" role="alert">{customError}</div> : null}
                {customPanel === 'create' ? (
                  <div className="cl-custom-form">
                    <label className="cl-custom-field">
                      <span>对局类型</span>
                      <select className="select cl-custom-select" value={customPreset} onChange={(event) => setCustomPreset(event.target.value)} aria-label="自定义对局类型">
                        {CUSTOM_PRESETS.map((preset) => <option key={preset.key} value={preset.key}>{preset.name}</option>)}
                      </select>
                    </label>
                    <label className="cl-custom-field">
                      <span>房间名称</span>
                      <input className="input" type="text" maxLength={40} value={customName} onChange={(event) => setCustomName(event.target.value)} placeholder={(CUSTOM_PRESETS.find((p) => p.key === customPreset) || CUSTOM_PRESETS[0]).name} aria-label="房间名称" />
                    </label>
                    <label className="cl-custom-field">
                      <span>房间密码（可选）</span>
                      <input className="input" type="text" maxLength={20} value={customPassword} onChange={(event) => setCustomPassword(event.target.value)} placeholder="留空表示不设密码" aria-label="房间密码" />
                    </label>
                    <p className="cl-custom-desc">{(CUSTOM_PRESETS.find((p) => p.key === customPreset) || CUSTOM_PRESETS[0]).desc} · 创建后会直接进入客户端房间，右侧好友列表可以拉人。</p>
                    <button type="button" className="cl-btn-start cl-custom-submit" disabled={!!busy || !!customBusy} onClick={submitCreateCustom}>
                      {customBusy === 'create' ? '正在创建…' : '创建自定义对局 →'}
                    </button>
                  </div>
                ) : (
                  <div className="cl-custom-form">
                    <div className="cl-custom-join-bar">
                      <label className="cl-custom-field">
                        <span>房间密码（有密码的房间填写）</span>
                        <input className="input" type="text" maxLength={20} value={joinPassword} onChange={(event) => setJoinPassword(event.target.value)} placeholder="没有密码留空" aria-label="要加入房间的密码" />
                      </label>
                      <button type="button" className="btn cl-custom-refresh" disabled={customListBusy} onClick={() => { setCustomLoaded(false); loadCustomGames() }}>{customListBusy ? '刷新中…' : '刷新列表'}</button>
                    </div>
                    <div className="cl-custom-list">
                      {customListBusy && !customGames.length ? <div className="cl-mode-empty">正在读取公开的自定义房间…</div> : null}
                      {!customListBusy && customLoaded && !customGames.length ? <div className="cl-mode-empty">暂时没有找到可加入的自定义房间，点击右上角刷新试试。</div> : null}
                      {customGames.map((game) => (
                        <div key={game.partyId} className={'cl-custom-row' + (game.full ? ' is-full' : '')}>
                          <div className="cl-custom-row-main">
                            <b title={game.lobbyName}>{game.hasPassword ? '🔒 ' : ''}{game.lobbyName}</b>
                            <span>{game.modeLabel}{game.ownerName ? ` · 房主 ${game.ownerName}` : ''}</span>
                          </div>
                          <em className="cl-custom-slot">{game.filled}/{game.max || '?'}</em>
                          <button
                            type="button"
                            className="cl-custom-join"
                            disabled={game.full || !!customBusy}
                            onClick={() => submitJoinCustom(game)}
                          >
                            {game.full ? '已满' : (customBusy === 'join:' + game.partyId ? '加入中…' : '加入')}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <p className="cl-drawer-cat-desc">{activeCategory.desc}</p>
                <div className="cl-mode-groups cl-accordion" role="tablist" aria-label="模式分组">
                  {categoryGroups.map((g) => {
                    const list = (Array.isArray(queues) ? queues : []).filter((q) => (q.category || 'pvp') === categoryKey && q.group === g.key)
                    const expanded = openGroupKey === g.key
                    const active = activeGroup && activeGroup.key === g.key
                    return (
                      <section key={g.key} className={'cl-acc' + (expanded ? ' is-open' : '') + (active ? ' is-active' : '')}>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={active}
                          aria-expanded={expanded}
                          className="cl-mode-group"
                          onClick={() => toggleGroup(g)}
                        >
                          <span className="cl-mode-glyph">{GROUP_GLYPHS[g.key] || GROUP_GLYPHS[categoryKey === 'ai' ? 'sr' : categoryKey] || GROUP_GLYPHS.sr}</span>
                          <span className="cl-acc-title">
                            <b>{g.name}</b>
                            <em>{g.badge}{g.badge && list.length ? ' · ' : ''}{list.length} 项</em>
                          </span>
                          <IconChevronDown size={15} className="cl-acc-chev" />
                        </button>
                        <div className="cl-acc-panel" aria-hidden={!expanded}>
                          <div className="cl-acc-inner">
                            <p className="cl-mode-desc">{g.desc}</p>
                            <div className="cl-mode-queues">
                              {list.map((q) => {
                                const qActive = lobby.exists && !isCustomLobby ? activeQueue && activeQueue.key === q.key : false
                                const unavailable = q.available === false
                                return (
                                  <button
                                    key={q.key}
                                    type="button"
                                    tabIndex={expanded ? 0 : -1}
                                    className={'cl-queue-row' + (qActive ? ' is-active' : '') + (unavailable ? ' is-unavailable' : '')}
                                    disabled={!!busy || unavailable}
                                    onClick={() => handlePickQueue(q)}
                                    title={unavailable ? '当前客户端暂未开放这个模式' : `选择 ${q.name}`}
                                  >
                                    <span className="cl-queue-row-main">
                                      <b>{q.name}</b>
                                      {qActive ? (
                                        <em className="cl-queue-row-current">当前{q.estimate ? ` · ${q.estimate}` : ''}</em>
                                      ) : (
                                        <em>{unavailable ? '暂未开放' : (q.estimate || (q.maxParty ? `1–${q.maxParty} 人` : ''))}</em>
                                      )}
                                    </span>
                                    <span className="cl-queue-row-sub">{unavailable ? '当前客户端暂未开放，无法选择' : q.detail}</span>
                                  </button>
                                )
                              })}
                              {!list.length ? <div className="cl-mode-empty">这个分组当前客户端没有可选模式</div> : null}
                              {list.length && !list.some((q) => q.available !== false) ? <div className="cl-mode-empty">当前客户端暂未开放这一组的模式</div> : null}
                            </div>
                          </div>
                        </div>
                      </section>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <footer className="cl-drawer-foot">
            当前模式：<b>{isCustomLobby ? (lobby.lobbyName || '自定义对局') : (activeQueue ? activeQueue.name : '未选择')}</b>
            <span>点击空白处或右上角收起</span>
          </footer>
        </aside>

        <main className="cl-lobby-center">
          {lobby.exists ? (
            <>
              <div className="cl-party-bar">
                <div className="cl-party-left">
                  <button
                    type="button"
                    className={'cl-mode-toggle' + (drawerOpen ? ' is-open' : '')}
                    onClick={() => setDrawerOpen((open) => !open)}
                    aria-expanded={drawerOpen}
                    aria-controls="cl-mode-drawer"
                  >
                    <IconList size={14} />
                    <span>模式</span>
                    <b>{isCustomLobby ? '自定义对局' : (activeQueue ? activeQueue.name : '选择模式')}</b>
                    <em>{drawerOpen ? '收起' : '切换'}</em>
                  </button>
                  <div className="cl-party-count">
                    <b>队伍阵列</b>
                    <span className="mono">{members.length} / {maxMembers}</span>
                    <em className={readyInfo.allReady ? 'is-ready' : ''}>{readyInfo.allReady ? '全员已准备' : `${readyInfo.ready} / ${readyInfo.total} 已准备`}</em>
                  </div>
                </div>
                <div className="cl-party-actions">
                  {!lobby.isLeader ? (
                    <button type="button" className="btn cl-btn-ready" disabled={!!busy} onClick={onReady}>
                      {localMember && localMember.ready !== false ? '取消准备' : '准备'}
                    </button>
                  ) : null}
                  {lobby.isLeader ? (
                    <button
                      type="button"
                      className="cl-btn-start cl-btn-start-compact"
                      disabled={!!busy || !lobby.canStartActivity}
                      title={!lobby.canStartActivity ? '还有队友没有准备好，暂时不能开始' : '开始匹配'}
                      onClick={onStart}
                    >
                      {busy === 'queue:start' ? '正在开始…' : (isCustomLobby ? '开始游戏 →' : '开始匹配 →')}
                    </button>
                  ) : (
                    <span className="cl-wait-leader">等待房主开始匹配</span>
                  )}
                  <button type="button" className="btn ghost" disabled={!!busy} onClick={onLeave}>离开房间</button>
                </div>
              </div>
              <div className="cl-hero-stage">
                <div className={'cl-hero-row' + (maxMembers > 5 ? ' is-multi' : '')} data-slots={maxMembers}>
                  {members.map((member, index) => {
                    const displayName = member.name || (member.isSelf && summoner ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '') || `玩家 ${index + 1}`
                    const puuid = member.puuid
                    const hasStats = !!(puuid && Object.prototype.hasOwnProperty.call(memberStats, puuid))
                    return (
                      <HeroCard
                        key={(member.puuid || member.summonerId || index) + ''}
                        member={member}
                        index={index}
                        stats={puuid ? memberStats[puuid] : null}
                        loading={!!puuid && !hasStats}
                        displayName={displayName}
                        showName={showName}
                        assets={assets}
                        isLeader={!!member.isLeader}
                        historyScope={historyScope}
                        modeLabel={modeLabel}
                        onOpenSelf={(target) => openPlayerStats(target, null)}
                        onOpenGame={(target, game) => openPlayerStats(target, game)}
                      />
                    )
                  })}
                  {Array.from({ length: Math.min(emptySlots, 10) }).map((_, i) => (
                    <button key={'empty-' + i} type="button" className="cl-hero-empty" onClick={focusFriends} title="在右侧好友列表里邀请">
                      <span className="cl-hero-empty-ico"><IconPlus size={19} /></span>
                      <b>邀请好友</b>
                      <em>空位 · {members.length + i + 1} / {maxMembers}</em>
                    </button>
                  ))}
                </div>
                <p className="cl-party-hint">
                  {lobby.isLeader
                    ? (isCustomLobby
                      ? '你是房主 · 右侧好友列表可以邀请队友，人齐后点「开始游戏」由客户端开始自定义对局'
                      : (lobby.canStartActivity ? '你是房主 · 队伍就绪后即可开始匹配；未满员时系统会自动补齐队友' : '等待队友准备完成；房主离开房间会解散队伍'))
                    : `等待房主${leaderMember && leaderMember.name ? ` ${showName ? leaderMember.name : ''}` : ''}开始游戏 · 你可以随时离开房间`}
                </p>
              </div>
            </>
          ) : (
            <div className="cl-no-lobby cl-no-lobby-big">
              <div className="cl-no-lobby-mark" aria-hidden="true"><IconPlus size={22} /></div>
              <b>还没有创建房间</b>
              <p>在左边的模式抽屉里选一个当前可用的模式，LeagueBuddy 会在客户端里直接创建房间；建好后这里会显示队伍卡片，右侧好友列表可以一键拉人。</p>
              {activeQueue && activeQueue.available === false ? <em>当前选中的模式客户端暂未开放，换一个显示为可用的模式试试。</em> : null}
              <button type="button" className="cl-btn-start cl-open-drawer-btn" onClick={() => setDrawerOpen(true)}>
                <IconGamepad size={15} /> 打开模式选择
              </button>
            </div>
          )}
        </main>

        <aside className="cl-lobby-right">
          <section className="cl-panel cl-friends-panel">
            <div className="cl-panel-title">
              <b>好友列表</b>
              <span><i className="cl-dot is-on" />{onlineCount} 在线 / {friends.length}</span>
            </div>
            <label className="cl-friend-search">
              <IconSearch size={12} />
              <input
                ref={friendSearchRef}
                type="search"
                value={friendQuery}
                onChange={(event) => setFriendQuery(event.target.value)}
                placeholder="搜索好友"
                aria-label="搜索好友"
              />
            </label>
            <div className="cl-friends-scroll">
              {filteredFriends.length ? filteredFriends.map((friend) => {
                const canInvite = lobby.exists && friend.online && !friend.inLobby && friend.summonerId && !invited.includes(friend.summonerId) && friend.availability !== 'dnd' && friend.availability !== 'away' && members.length < maxMembers
                const label = friend.inLobby ? '已在房间' : invited.includes(friend.summonerId) ? '已邀请' : (!lobby.exists ? '未开房' : !friend.online ? '离线' : (friend.availability === 'dnd' || friend.availability === 'away') ? '对局中' : (members.length >= maxMembers ? '已满' : '邀请'))
                return (
                  <div key={(friend.puuid || friend.summonerId) + ''} className={'cl-friend-row' + (friend.online ? '' : ' is-offline') + (friend.inLobby ? ' is-in-lobby' : '')}>
                    <span className="cl-friend-ava">
                      <Avatar iconId={friend.iconId} name={friend.name} size={34} />
                      <i className={'cl-friend-online' + (friend.online ? (friend.inGame ? ' is-busy' : ' is-on') : '')} />
                    </span>
                    <span className="cl-friend-info">
                      <b>{showName ? friend.name : '●●●●●●'}</b>
                      <span>{friend.inLobby ? '已在当前房间' : friend.online ? (friend.inGame ? '对局中' : '在线') : '离线'}</span>
                    </span>
                    <button
                      type="button"
                      className={'cl-friend-invite' + (canInvite ? ' is-primary' : '')}
                      disabled={!canInvite || !!busy}
                      onClick={() => onInvite(friend)}
                      title={canInvite ? `邀请 ${friend.name}` : label}
                    >
                      {label}
                    </button>
                  </div>
                )
              }) : (
                <div className="cl-friends-empty">{friendQuery ? '没有匹配的好友' : '客户端还没有好友列表，或好友列表暂不可用'}</div>
              )}
            </div>
            <div className="cl-friends-foot">点空位卡片也能定位到这里的搜索框</div>
          </section>
        </aside>
      </div>
    </section>
  )
}
