import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconCheck, IconPlus, IconSearch } from '../Icon.jsx'
import { loadPlayerGames, loadPlayerStats } from '../../lib/matchStats.js'
import {
  MODE_GROUPS,
  ROLE_LABELS,
  championIconUrl,
  championSplashUrl,
  normalizeRoleKey,
  pctText,
  profileIconUrl,
} from '../../lib/clientRoom.js'

const GROUP_GLYPHS = {
  sr: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 5 41 15v18L24 43 7 33V15L24 5z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M24 15 32 20v9l-8 5-8-5v-9l8-5z" fill="currentColor" opacity=".55" />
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

export function AutoPanel({ automation, onChange, compact = false }) {
  const auto = automation || {}
  const setField = (key, value) => { if (typeof onChange === 'function') onChange({ [key]: value }) }
  const clampNum = (raw, max) => {
    const n = Math.round(Number(raw))
    if (!Number.isFinite(n)) return 0
    return Math.max(0, Math.min(max, n))
  }
  return (
    <section className={'cl-panel cl-auto-panel' + (compact ? ' is-compact' : '')}>
      {!compact ? (
        <div className="cl-panel-title">
          <b>赛前自动化</b>
          <span>勾选后按延迟自动执行 · 0 秒为立即</span>
        </div>
      ) : null}
      <label className={'cl-auto-row' + (auto.autoAccept ? ' is-on' : '')}>
        <input type="checkbox" checked={!!auto.autoAccept} onChange={(event) => setField('autoAccept', event.target.checked)} />
        <span className="cl-check" aria-hidden="true"><IconCheck size={11} /></span>
        <span className="cl-auto-label">
          <b>自动接受对局</b>
          <em>匹配成功后等待延迟再接受</em>
        </span>
        <span className="cl-auto-delay" onClick={(event) => event.preventDefault()}>
          延迟
          <input
            type="number"
            min="0"
            max="30"
            step="1"
            value={Number(auto.autoAcceptDelaySec) || 0}
            onChange={(event) => setField('autoAcceptDelaySec', clampNum(event.target.value, 30))}
            aria-label="自动接受延迟秒数"
          />
          秒
        </span>
      </label>
      <label className={'cl-auto-row' + (auto.autoStartMatchmaking ? ' is-on' : '')}>
        <input type="checkbox" checked={!!auto.autoStartMatchmaking} onChange={(event) => setField('autoStartMatchmaking', event.target.checked)} />
        <span className="cl-check" aria-hidden="true"><IconCheck size={11} /></span>
        <span className="cl-auto-label">
          <b>自动开始匹配</b>
          <em>成为房主且队伍就绪后自动开始</em>
        </span>
        <span className="cl-auto-delay" onClick={(event) => event.preventDefault()}>
          延迟
          <input
            type="number"
            min="0"
            max="60"
            step="1"
            value={Number(auto.autoStartDelaySec) || 0}
            onChange={(event) => setField('autoStartDelaySec', clampNum(event.target.value, 60))}
            aria-label="自动开始延迟秒数"
          />
          秒
        </span>
      </label>
    </section>
  )
}

function HeroCard({ member, index, stats, gamesDoc, displayName, showName, assets, isLeader }) {
  const [splashFailed, setSplashFailed] = useState(false)
  const roleKey = normalizeRoleKey(member.position)
  const summary = stats && stats.stats ? stats.stats.summary : null
  const champions = stats && stats.stats && Array.isArray(stats.stats.champions) ? stats.stats.champions : []
  const signature = champions.length ? champions[0] : null
  const signatureId = signature ? Number(signature.championId) || 0 : 0
  const lastGame = gamesDoc && Array.isArray(gamesDoc.games) && gamesDoc.games.length ? gamesDoc.games[0] : null
  const splash = signatureId ? championSplashUrl(signatureId) : ''
  const fallbackIcon = signatureId && splashFailed ? championIconUrl(signatureId) : ''
  const champName = (id) => {
    const n = Number(id) || 0
    if (!n) return ''
    const hit = assets && assets.champions && assets.champions[n]
    return (hit && hit.name) || `英雄 ${n}`
  }
  useEffect(() => { setSplashFailed(false) }, [splash])
  const wr = summary ? pctText(summary.winRate) : '—'
  const wrNum = summary ? (Number(summary.winRate) <= 1 ? Number(summary.winRate) * 100 : Number(summary.winRate)) : NaN
  const loading = !!member.puuid && !stats
  const { base: nameBase, tag: nameTag } = splitDisplayName(showName ? displayName : '●●●●●●')
  return (
    <article className={'cl-hero-card' + (member.isSelf ? ' is-self' : '') + (member.ready === false ? ' is-unready' : '')} data-player-index={index}>
      <div className="cl-hero-fallback" aria-hidden="true">
        <PositionGlyph role={roleKey} />
      </div>
      {fallbackIcon ? <img className="cl-hero-fallback-img" src={fallbackIcon} alt="" draggable={false} onError={(event) => { event.currentTarget.style.display = 'none' }} /> : null}
      {splash && !splashFailed ? (
        <img className="cl-hero-splash" src={splash} alt="" draggable={false} onError={() => setSplashFailed(true)} />
      ) : null}
      <div className="cl-hero-shade" aria-hidden="true" />
      <header className="cl-hero-top">
        <span className="cl-hero-role">
          <PositionGlyph role={roleKey} />
          {ROLE_LABELS[roleKey] || '任意位置'}
        </span>
        <span className={'cl-hero-badge' + (isLeader ? ' is-leader' : member.ready === false ? ' is-unready' : ' is-ready')}>
          {isLeader ? '房主' : member.ready === false ? '未准备' : '已准备'}
        </span>
      </header>
      <footer className="cl-hero-foot">
        <div className="cl-hero-who">
          <Avatar iconId={member.iconId} name={showName ? displayName : '?'} size={34} />
          <div>
            <b>{nameBase}{member.isSelf ? <em>你</em> : null}</b>
            <span>{nameTag ? `#${nameTag} · ` : ''}{member.level ? `Lv.${member.level}` : '等级未知'}</span>
          </div>
        </div>
        {signatureId ? <span className="cl-hero-sig">招牌 · {champName(signatureId)}</span> : null}
        <div className="cl-hero-stats">
          {loading ? (
            <span className="cl-hero-loading">正在读取战绩…</span>
          ) : summary ? (
            <>
              <div>
                <em>近 {Number(summary.games) || 0} 场胜率</em>
                <b className={Number.isFinite(wrNum) && wrNum >= 50 ? 'is-win' : 'is-loss'}>{wr}</b>
              </div>
              <div>
                <em>KDA</em>
                <b>{kdaOf(summary)}</b>
              </div>
              {lastGame ? (
                <div className="is-last">
                  <em>上把 · {champName(lastGame.championId)}</em>
                  <b className={lastGame.win ? 'is-win' : 'is-loss'}>
                    {lastGame.win ? '胜' : '负'} {lastGame.kills}/{lastGame.deaths}/{lastGame.assists}
                  </b>
                </div>
              ) : null}
            </>
          ) : (
            <span className="cl-hero-loading">{member.puuid ? '暂无公开战绩' : '等待玩家加入'}</span>
          )}
        </div>
      </footer>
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
}) {
  const groupList = Array.isArray(groups) && groups.length ? groups : MODE_GROUPS
  const [groupKey, setGroupKey] = useState(() => (activeQueue && activeQueue.group) || 'sr')
  const [friendQuery, setFriendQuery] = useState('')
  const [memberStats, setMemberStats] = useState({})
  const [memberGames, setMemberGames] = useState({})
  const statsLoadedRef = useRef(new Map())
  const friendSearchRef = useRef(null)

  useEffect(() => {
    if (activeQueue && activeQueue.group) setGroupKey(activeQueue.group)
  }, [activeQueue && activeQueue.key, activeQueue && activeQueue.group])

  const activeGroup = groupList.find((g) => g.key === groupKey) || groupList[0]
  const groupQueues = useMemo(
    () => (Array.isArray(queues) ? queues : []).filter((q) => (q.group || 'sr') === groupKey),
    [queues, groupKey]
  )
  const hasAvailableInGroup = groupQueues.some((q) => q.available !== false)

  // 队伍成员：近 N 场胜率 / KDA / 招牌英雄 / 上把战绩
  const puuidKey = useMemo(() => (members || []).map((m) => m.puuid || '').join('|'), [members])
  useEffect(() => {
    if (!visible || !api || !lobby.exists) return undefined
    let alive = true
    const claimed = []
    for (const member of members || []) {
      const puuid = member.puuid
      if (!puuid || typeof api.matchPlayerStats !== 'function') continue
      const cacheKey = `${puuid}|${loadCount}`
      if (statsLoadedRef.current.get(puuid) === cacheKey) continue
      statsLoadedRef.current.set(puuid, cacheKey)
      claimed.push([puuid, cacheKey])
      Promise.all([
        loadPlayerStats(api, { puuid, mode: 'all', count: loadCount }).catch(() => null),
        typeof api.matchPlayerGames === 'function'
          ? loadPlayerGames(api, { puuid, mode: 'all', count: 1, viewerPuuid: (summoner && summoner.puuid) || null }).catch(() => null)
          : Promise.resolve(null),
      ]).then(([stats, games]) => {
        if (!alive) return
        if (statsLoadedRef.current.get(puuid) !== cacheKey) return
        if (stats) setMemberStats((prev) => ({ ...prev, [puuid]: { stats } }))
        if (games) setMemberGames((prev) => ({ ...prev, [puuid]: games }))
      })
    }
    return () => {
      alive = false
      for (const [puuid, key] of claimed) {
        if (statsLoadedRef.current.get(puuid) === key) statsLoadedRef.current.delete(puuid)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, lobby.exists, puuidKey, loadCount])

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

  const activeKey = lobby.exists ? (activeQueue && activeQueue.key) : (activeQueue && activeQueue.key)
  const emptySlots = Math.max(0, maxMembers - members.length)
  const leaderMember = members.find((m) => m.isLeader) || null

  return (
    <section className="cl-page cl-lobby">
      <div className="cl-head cl-lobby-head">
        <div>
          <div className="cl-eyebrow"><em>01</em> 房间 · {lobby.exists ? '等待队伍' : '选择模式'}</div>
          <h1>{activeQueue ? activeQueue.name : (activeGroup ? activeGroup.name : '选择模式')}</h1>
          <p>{activeQueue ? `${activeQueue.mode || (activeGroup && activeGroup.name) || ''}${activeQueue.estimate ? ` · 预计等待 ${activeQueue.estimate.replace(/^约\s*/, '')}` : ''}` : (activeGroup ? activeGroup.desc : '')}</p>
        </div>
        <div className="cl-lobby-head-side">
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

      <div className="cl-lobby-grid">
        <aside className="cl-lobby-left">
          <section className="cl-panel cl-modes-panel">
            <div className="cl-panel-title">
              <b>选择模式</b>
              <span>以客户端当前实际开放为准</span>
            </div>
            <div className="cl-mode-groups" role="tablist" aria-label="模式大类">
              {groupList.map((g) => {
                const count = (Array.isArray(queues) ? queues : []).filter((q) => (q.group || 'sr') === g.key).length
                const active = groupKey === g.key
                return (
                  <button
                    key={g.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={'cl-mode-group' + (active ? ' is-active' : '')}
                    onClick={() => setGroupKey(g.key)}
                  >
                    <span className="cl-mode-glyph">{GROUP_GLYPHS[g.key] || GROUP_GLYPHS.sr}</span>
                    <b>{g.name}</b>
                    <em>{g.badge}{count ? ` · ${count} 项` : ''}</em>
                  </button>
                )
              })}
            </div>
            <p className="cl-mode-desc">{activeGroup ? activeGroup.desc : ''}</p>
            <div className="cl-mode-queues">
              {groupQueues.map((q) => {
                const active = lobby.exists ? activeKey === q.key : false
                const unavailable = q.available === false
                return (
                  <button
                    key={q.key}
                    type="button"
                    className={'cl-queue-row' + (active ? ' is-active' : '') + (unavailable ? ' is-unavailable' : '')}
                    disabled={!!busy || unavailable}
                    onClick={() => onPickQueue(q)}
                    title={unavailable ? '当前客户端暂未开放这个模式' : `选择 ${q.name}`}
                  >
                    <span className="cl-queue-row-main">
                      <b>{q.name}</b>
                      {active ? (
                        <em className="cl-queue-row-current">当前{q.estimate ? ` · ${q.estimate}` : ''}</em>
                      ) : (
                        <em>{unavailable ? '暂未开放' : (q.estimate || (q.maxParty ? `1–${q.maxParty} 人` : ''))}</em>
                      )}
                    </span>
                    <span className="cl-queue-row-sub">{unavailable ? '当前客户端暂未开放，无法选择' : q.detail}</span>
                  </button>
                )
              })}
              {!groupQueues.length ? <div className="cl-mode-empty">这个大类暂时没有可选模式</div> : null}
              {groupQueues.length && !hasAvailableInGroup ? <div className="cl-mode-empty">当前客户端暂未开放这一类的模式</div> : null}
            </div>
          </section>

          <AutoPanel automation={automation} onChange={onAutomationChange} />
        </aside>

        <main className="cl-lobby-center">
          {lobby.exists ? (
            <>
              <div className="cl-party-bar">
                <div className="cl-party-count">
                  <b>队伍阵列</b>
                  <span className="mono">{members.length} / {maxMembers}</span>
                  <em className={readyInfo.allReady ? 'is-ready' : ''}>{readyInfo.allReady ? '全员已准备' : `${readyInfo.ready} / ${readyInfo.total} 已准备`}</em>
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
                      {busy === 'queue:start' ? '正在开始…' : '开始匹配 →'}
                    </button>
                  ) : (
                    <span className="cl-wait-leader">等待房主开始匹配</span>
                  )}
                  <button type="button" className="btn ghost" disabled={!!busy} onClick={onLeave}>离开房间</button>
                </div>
              </div>
              <div className="cl-hero-row" data-slots={maxMembers}>
                {members.map((member, index) => {
                  const displayName = member.name || (member.isSelf && summoner ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '') || `玩家 ${index + 1}`
                  return (
                    <HeroCard
                      key={(member.puuid || member.summonerId || index) + ''}
                      member={member}
                      index={index}
                      stats={member.puuid ? memberStats[member.puuid] : null}
                      gamesDoc={member.puuid ? memberGames[member.puuid] : null}
                      displayName={displayName}
                      showName={showName}
                      assets={assets}
                      isLeader={!!member.isLeader}
                    />
                  )
                })}
                {Array.from({ length: Math.min(emptySlots, 5) }).map((_, i) => (
                  <button key={'empty-' + i} type="button" className="cl-hero-empty" onClick={focusFriends} title="在右侧好友列表里邀请">
                    <span className="cl-hero-empty-ico"><IconPlus size={19} /></span>
                    <b>邀请好友</b>
                    <em>空位 · {members.length + i + 1} / {maxMembers}</em>
                  </button>
                ))}
              </div>
              <p className="cl-party-hint">
                {lobby.isLeader
                  ? (lobby.canStartActivity ? '你是房主 · 队伍就绪后即可开始匹配；未满员时系统会自动补齐队友' : '等待队友准备完成；房主离开房间会解散队伍')
                  : `等待房主${leaderMember && leaderMember.name ? ` ${showName ? leaderMember.name : ''}` : ''}开始匹配 · 你可以随时离开房间`}
              </p>
            </>
          ) : (
            <div className="cl-no-lobby cl-no-lobby-big">
              <div className="cl-no-lobby-mark" aria-hidden="true"><IconPlus size={22} /></div>
              <b>还没有创建房间</b>
              <p>在左边选一个当前可用的模式，LeagueBuddy 会在客户端里直接创建房间；建好后这里会显示队伍的竖版角色卡，右侧好友列表可以一键拉人。</p>
              {activeQueue && activeQueue.available === false ? <em>当前选中的模式客户端暂未开放，换一个显示为可用的模式试试。</em> : null}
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
