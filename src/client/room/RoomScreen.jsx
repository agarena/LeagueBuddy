// 房间（含匹配）：顶栏（模式 + 开始 / 取消匹配 + 自动化开关 + 离开）→ 英雄卡墙 + 好友列 → 队伍合体战绩。
// 匹配不再单独做页面：匹配中时「开始匹配」变成计时按钮，找到对局时在房间上方弹接受提醒。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconBot, IconPlus, IconSliders, IconSwords, IconTarget } from '../../components/Icon.jsx'
import { STATS_MODE_LABELS, formatClock, partyReadySummary, premadeBlockReason, premadeText, premadeSizesOf, roomMemberDisplayName, statsModeForQueue } from '../../lib/clientRoom.js'
import { loadPlayerSummoners } from '../../lib/matchStats.js'
import { cardFromStats, currentTimeSlot, winRateOf } from '../../lib/playerCardStats.js'
import ModeSelect from '../modes/ModeSelect.jsx'
import AutomationSwitches from './AutomationSwitches.jsx'
import FriendList from './FriendList.jsx'
import PlayerCard from './PlayerCard.jsx'
import ReadyCheckDialog from './ReadyCheckDialog.jsx'
import TeamBar from './TeamBar.jsx'
import { useRoomStats } from './useRoomStats.js'
import { useTeamSynergy } from './useTeamSynergy.js'

const CATEGORY_GLYPHS = { pvp: IconSwords, ai: IconBot, training: IconTarget, custom: IconSliders }

// 开始按钮不能点时给出具体原因；可以开始时返回空串
export function startBlockReason({ lobby, activeQueue, members, readyInfo }) {
  if (!lobby || !lobby.exists) return ''
  if (lobby.isCustom) return lobby.canStartActivity === false ? '客户端暂不允许开始，请稍候' : ''
  const sizeReason = premadeBlockReason(activeQueue, members.length)
  if (sizeReason) return sizeReason
  if (!readyInfo.allReady) {
    const waiting = members.filter((m) => m.ready === false)
    return waiting.length ? `等待 ${waiting.map((m) => m.name || '队友').join('、')} 准备` : '等待队友准备'
  }
  if (lobby.canStartActivity === false) return '客户端暂不允许开始，请稍候'
  return ''
}

// 当前模式没有记录时，卡片上要写明全部模式的场次：从统计结果自带的各模式汇总里加总
export function allModeSummary(stats) {
  const modes = stats && stats.modeOverview ? Object.values(stats.modeOverview).filter((item) => item && typeof item === 'object') : []
  if (!modes.length) return null
  const games = modes.reduce((sum, item) => sum + (Number(item.games) || 0), 0)
  const wins = modes.reduce((sum, item) => sum + (Number(item.wins) || 0), 0)
  return { games, wins, winRate: winRateOf(games, wins) }
}

export default function RoomScreen({
  api, visible, lobby, summoner, showName, assets, members, maxMembers, activeQueue, localMember, busy,
  friends, invited, onInvite, automation, onAutomationChange, autoStartPause, refreshNonce, renderModeMenu, onLeave, onReady, onStart, onFillBots, onOpenStats,
  search, readyCheck, tickNow, onCancelMatch, onAccept, onDecline, modeLocked = false,
}) {
  const autoCreateRoom = !!(automation && automation.autoCreateRoom)
  const readyInfo = partyReadySummary(lobby)
  const activeMode = useMemo(() => statsModeForQueue(activeQueue), [activeQueue && activeQueue.queueId, activeQueue && activeQueue.key])
  const modeKey = activeMode === 'all' ? 'all' : activeMode
  // 当前模式没有记录时可以切到全部模式看；换了模式就回到按当前模式
  const [scopeAll, setScopeAll] = useState(false)
  useEffect(() => { setScopeAll(false) }, [modeKey])
  const statsMode = activeMode === 'all' || scopeAll ? 'all' : activeMode
  const scopeLabel = STATS_MODE_LABELS[statsMode] || '全部模式'
  const memberStats = useRoomStats({ api, visible, lobbyExists: !!lobby.exists, members, activeMode: statsMode, refreshNonce, summoner })
  const puuids = useMemo(() => members.map((m) => m.puuid).filter(Boolean), [members])
  const synergy = useTeamSynergy({ api, visible, puuids, mode: statsMode, refreshNonce })
  const [focusNonce, setFocusNonce] = useState(0)
  const searchRef = useRef(null)
  const [memberNames, setMemberNames] = useState({})
  const memberPuuidKey = useMemo(() => members.map((m) => m && m.puuid).filter(Boolean).join(','), [members])

  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerSummoners !== 'function' || !memberPuuidKey) return undefined
    let alive = true
    loadPlayerSummoners(api, { puuids: memberPuuidKey.split(',') })
      .then((data) => { if (alive && data && data.players) setMemberNames((prev) => ({ ...prev, ...data.players })) })
      .catch(() => {})
    return () => { alive = false }
  }, [visible, api, memberPuuidKey])

  const memberName = useCallback((member, index) => roomMemberDisplayName(member, index, memberNames, summoner), [memberNames, summoner])

  const openPlayerStats = useCallback((member) => {
    if (typeof onOpenStats !== 'function' || !member || !member.puuid) return
    const isSelf = !!member.isSelf || (!!summoner && summoner.puuid === member.puuid)
    onOpenStats({
      puuid: member.puuid,
      isSelf,
      gameName: member.gameName || '',
      tagLine: member.tagLine || '',
      profileIconId: Number(member.iconId) || 0,
      mode: statsMode,
      gameId: null,
    })
  }, [onOpenStats, statsMode, summoner])

  const isCustom = !!lobby.isCustom
  const hasMode = !!activeQueue || isCustom
  const category = isCustom ? 'custom' : ((activeQueue && activeQueue.category) || 'pvp')
  const Glyph = CATEGORY_GLYPHS[category] || IconSwords
  const title = isCustom ? (lobby.lobbyName || '自定义对局') : ((activeQueue && activeQueue.name) || '选择模式')
  const sizes = activeQueue ? premadeSizesOf(activeQueue) : []
  const modeSub = isCustom
    ? `${maxMembers} 人房`
    : `${(activeQueue && (activeQueue.mode || activeQueue.detail)) || '匹配'}${sizes.length ? ` · ${premadeText(sizes)}` : ''}`
  const startWhy = startBlockReason({ lobby, activeQueue, members, readyInfo })
  const matching = !!(search && search.searching)
  // 常规模式固定按 5 人卡墙设计；自定义房按实际人数（最多 10 人）横向排列
  const wallSlots = isCustom ? Math.max(1, Math.min(maxMembers || 10, 10)) : 5
  const cols = 5
  const emptyCount = Math.max(0, wallSlots - members.length)
  const canInvite = hasMode && (!isCustom || members.length < maxMembers)
  const slot = currentTimeSlot(tickNow || Date.now())
  const now = tickNow || Date.now()

  return (
    <section className={'cl-page lb-screen lb-room' + (wallSlots > 5 ? ' has-many' : '')} aria-label="房间">
      <header className="lb-room-head">
        <div className="lb-room-mode">
          <ModeSelect
            title={(
              <>
                {hasMode ? <span className="glyph" aria-hidden="true"><Glyph size={18} /></span> : null}
                <b>{title}</b>
                {hasMode ? <small>{modeSub}</small> : null}
              </>
            )}
            hasMode={hasMode}
            busy={busy || modeLocked}
            renderModeMenu={renderModeMenu}
            triggerTitle="切换模式"
          />
          <button
            type="button"
            role="switch"
            aria-checked={autoCreateRoom}
            aria-label="自动建房"
            title="启动时根据上一局模式自动创建房间"
            className={'lb-switch lb-room-autocreate' + (autoCreateRoom ? ' on' : '')}
            onClick={() => { if (typeof onAutomationChange === 'function') onAutomationChange({ autoCreateRoom: !autoCreateRoom }) }}
          >
            <i aria-hidden="true" />自动建房
          </button>
        </div>
        <span className="lb-room-count"><b>{members.length} / {maxMembers}</b> 人在房间</span>
        <span className="spacer" />
        {!isCustom ? <AutomationSwitches automation={automation} onChange={onAutomationChange} autoStartPause={autoStartPause} /> : null}
        {hasMode && lobby.isLeader && startWhy && !matching ? <span className="lb-start-why" role="status">{startWhy}</span> : null}
        <div className="lb-room-actions">
          {isCustom && lobby.isLeader && !matching ? (
            <button
              type="button"
              className="lb-b2"
              disabled={!!busy || !!modeLocked}
              title="用中等难度人机补满房间空位"
              onClick={onFillBots}
            >
              {busy === 'lobby:fillBots' ? '正在加满…' : '一键加满'}
            </button>
          ) : null}
          {matching ? (
            <button
              type="button"
              className="lb-b2 lb-matching-btn"
              disabled={!!busy}
              title="点击取消匹配"
              aria-label={`正在匹配，已等待 ${formatClock(search.elapsedSec)}，点击取消匹配`}
              onClick={onCancelMatch}
            >
              <i className="dot" aria-hidden="true" />
              <span>{busy === 'queue:cancel' ? '正在取消…' : '匹配中'}</span>
              <b className="lb-fig">{formatClock(search.elapsedSec)}</b>
              <span className="lb-match-x" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="11" height="11"><path fill="currentColor" d="M18.3 5.7a1 1 0 0 0-1.4 0L12 10.6 7.1 5.7a1 1 0 0 0-1.4 1.4l4.9 4.9-4.9 4.9a1 1 0 1 0 1.4 1.4l4.9-4.9 4.9 4.9a1 1 0 0 0 1.4-1.4L13.4 12l4.9-4.9a1 1 0 0 0 0-1.4z" /></svg>
              </span>
            </button>
          ) : lobby.isLeader ? (
            <button
              type="button"
              className="lb-b2 lb-b2-gold start"
              disabled={!hasMode || !!busy || !!startWhy}
              title={!hasMode ? '请先选择模式' : (startWhy || (isCustom ? '开始游戏' : '开始匹配'))}
              onClick={onStart}
            >
              {busy === 'queue:start' ? '正在开始…' : isCustom ? '开始游戏' : '开始匹配'}
            </button>
          ) : (
            <button type="button" className="lb-b2 lb-b2-gold start" disabled={!hasMode || !!busy} title={!hasMode ? '请先选择模式' : undefined} onClick={onReady}>
              {busy === 'lobby:ready' ? '正在提交…' : localMember && localMember.ready !== false ? '取消准备' : '准备'}
            </button>
          )}
          <button type="button" className="lb-b2 lb-b2-ghost" disabled={!hasMode || !!busy || matching || modeLocked} onClick={onLeave}>离开房间</button>
        </div>
      </header>

      <div className="lb-room-body">
        <main className={'lb-wall' + (wallSlots > 5 ? ' many' : '')} style={{ '--cols': cols }} aria-label="房间成员">
          {members.map((member, index) => {
            const stats = member.puuid ? memberStats[member.puuid] : null
            return (
              <PlayerCard
                key={member.puuid || member.summonerId || index}
                member={member}
                index={index}
                card={member.puuid && stats && !stats.__failed ? cardFromStats(stats, { mode: activeMode, scope: statsMode === 'all' && activeMode !== 'all' ? 'all' : 'mode', now }) : null}
                loading={!!member.puuid && !stats}
                allSummary={stats && !stats.__failed ? allModeSummary(stats) : null}
                scopeLabel={scopeLabel}
                slotLabel={slot.label}
                displayName={memberName(member, index)}
                showName={showName}
                assets={assets}
                now={now}
                canViewAll={activeMode !== 'all'}
                onOpen={() => openPlayerStats(member)}
                onViewAll={() => setScopeAll(true)}
              />
            )
          })}
          {Array.from({ length: emptyCount }).map((_, i) => {
            const slotNo = members.length + i + 1
            const beyondParty = hasMode && !isCustom && slotNo > maxMembers
            if (beyondParty) {
              return (
                <div key={'empty-' + i} className="lb-seat-empty is-wait" style={{ '--i': members.length + i }} aria-label="等待匹配补齐">
                  <span className="plus" aria-hidden="true">+</span>
                  <b>等待匹配补齐</b>
                  <span>开始匹配后自动组队</span>
                </div>
              )
            }
            return hasMode ? (
              <button
                key={'empty-' + i}
                type="button"
                className="lb-seat-empty"
                style={{ '--i': members.length + i }}
                disabled={!canInvite}
                onClick={() => { setFocusNonce((n) => n + 1) }}
                title={canInvite ? '在右侧好友列表里邀请' : '空位会由系统匹配补齐'}
              >
                <span className="plus" aria-hidden="true">+</span>
                <b>{canInvite ? '邀请好友' : '等待匹配补齐'}</b>
                <span>{canInvite ? `空位 ${slotNo} / ${maxMembers} · 点击去好友列表邀请` : '开始匹配后自动组队'}</span>
              </button>
            ) : (
              <button
                key={'empty-' + i}
                type="button"
                className="lb-seat-empty"
                style={{ '--i': members.length + i }}
                onClick={() => { setFocusNonce((n) => n + 1) }}
                title="先选一个模式，再邀请好友"
              >
                <span className="plus" aria-hidden="true"><IconPlus size={28} /></span>
                <b>空位</b>
                <span>选好模式后可以邀请好友</span>
              </button>
            )
          })}
        </main>
        <FriendList
          friends={friends}
          lobby={lobby}
          maxMembers={maxMembers}
          invited={invited}
          busy={busy}
          showName={showName}
          onInvite={onInvite}
          inputRef={searchRef}
          focusNonce={focusNonce}
          inviteEnabled={hasMode && !modeLocked}
        />
      </div>

      <TeamBar
        synergy={synergy.data}
        loading={synergy.loading}
        error={synergy.error}
        scopeLabel={scopeLabel}
        memberCount={members.length}
        assets={assets}
        now={now}
      />

      {readyCheck && readyCheck.active ? (
        <ReadyCheckDialog
          readyCheck={readyCheck}
          queue={activeQueue}
          automation={automation}
          busy={busy}
          tickNow={tickNow || Date.now()}
          onAccept={onAccept}
          onDecline={onDecline}
        />
      ) : null}
    </section>
  )
}
