// 房间：顶栏（模式名 + 开始 / 准备 + 自动化开关）→ 角色卡一行（只放结论）→ 选中队员明细 + 好友列。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconBot, IconPlus, IconSliders, IconSwords, IconTarget } from '../../components/Icon.jsx'
import { STATS_MODE_LABELS, partyReadySummary, premadeBlockReason, premadeText, premadeSizesOf, statsModeForQueue } from '../../lib/clientRoom.js'
import { Backdrop, artChampionFor } from '../ui.jsx'
import ModeSelect from '../modes/ModeSelect.jsx'
import AutomationSwitches from './AutomationSwitches.jsx'
import FriendList from './FriendList.jsx'
import MemberDetail from './MemberDetail.jsx'
import SeatCard from './SeatCard.jsx'
import { useRoomStats } from './useRoomStats.js'
import { seatSummary } from './roomStats.js'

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

export default function RoomScreen({
  api, visible, lobby, summoner, showName, assets, members, maxMembers, activeQueue, localMember, busy,
  friends, invited, onInvite, automation, onAutomationChange, autoStartPause, refreshNonce, renderModeMenu, onLeave, onReady, onStart, onOpenStats,
}) {
  const readyInfo = partyReadySummary(lobby)
  const activeMode = useMemo(() => statsModeForQueue(activeQueue), [activeQueue && activeQueue.queueId, activeQueue && activeQueue.key])
  const modeLabel = STATS_MODE_LABELS[activeMode] || '全部模式'
  const memberStats = useRoomStats({ api, visible, lobbyExists: !!lobby.exists, members, activeMode, refreshNonce, summoner })
  const [scope, setScope] = useState('all')
  const [selectedKey, setSelectedKey] = useState(() => (localMember && (localMember.puuid || localMember.summonerId)) || '')
  const [focusNonce, setFocusNonce] = useState(0)
  const searchRef = useRef(null)

  // 选中的队员离开房间后回到自己
  const selected = members.find((m) => (m.puuid || m.summonerId || '') === selectedKey) || localMember || members[0] || null
  useEffect(() => {
    if (!selected) return
    const key = selected.puuid || selected.summonerId || ''
    if (key !== selectedKey) setSelectedKey(key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members])

  const memberName = useCallback((member, index) =>
    member.name || (member.isSelf && summoner ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '') || `玩家 ${index + 1}`,
  [summoner])

  const openPlayerStats = useCallback((member, game) => {
    if (typeof onOpenStats !== 'function' || !member || !member.puuid) return
    const isSelf = !!member.isSelf || (!!summoner && summoner.puuid === member.puuid)
    onOpenStats({
      puuid: member.puuid,
      isSelf,
      gameName: member.gameName || '',
      tagLine: member.tagLine || '',
      profileIconId: Number(member.iconId) || 0,
      mode: scope === 'mode' ? activeMode : 'all',
      gameId: game ? game.gameId : null,
    })
  }, [onOpenStats, scope, activeMode, summoner])

  const isCustom = !!lobby.isCustom
  const hasMode = !!activeQueue || isCustom
  const category = isCustom ? 'custom' : ((activeQueue && activeQueue.category) || 'pvp')
  const Glyph = CATEGORY_GLYPHS[category] || IconSwords
  const title = isCustom ? (lobby.lobbyName || '自定义对局') : ((activeQueue && activeQueue.name) || '选择模式')
  const sizes = activeQueue ? premadeSizesOf(activeQueue) : []
  const subtitleParts = [
    <b key="n">{members.length} / {maxMembers}</b>,
    '人在房间',
    isCustom ? `${maxMembers} 人房` : ((activeQueue && (activeQueue.mode || activeQueue.detail)) || '匹配'),
  ]
  if (!isCustom && sizes.length) subtitleParts.push(premadeText(sizes))
  const startWhy = startBlockReason({ lobby, activeQueue, members, readyInfo })
  const slots = Math.max(5, Math.min(maxMembers, 10))
  const emptyCount = Math.max(0, slots - members.length)
  const canInvite = hasMode && (!isCustom || members.length < maxMembers)
  const selfStats = localMember && localMember.puuid ? memberStats[localMember.puuid] : null
  const selfSummary = seatSummary(selfStats)
  const groupKey = (activeQueue && activeQueue.group) || 'sr'
  // 底图取自己上一把用的英雄，没有记录时用当前玩法的代表英雄
  const artChampion = (selfSummary && selfSummary.lastChampionId) || artChampionFor(groupKey, assets)

  return (
    <section className="cl-page lb-screen lb-room">
      <Backdrop championId={artChampion} assets={assets} dim />
      <header className="lb-room-head">
        <div className="lb-room-title">
          {hasMode ? <span className="lb-room-glyph" aria-hidden="true"><Glyph size={28} /></span> : null}
          <div>
            <ModeSelect title={title} hasMode={hasMode} busy={busy} renderModeMenu={renderModeMenu} triggerTitle="切换模式" />
            {hasMode ? <p>{subtitleParts.reduce((acc, part, i) => (i === 0 ? [part] : [...acc, ' · ', part]), [])}</p> : null}
          </div>
        </div>
        <div className="lb-room-head-right">
          {!isCustom ? <AutomationSwitches automation={automation} onChange={onAutomationChange} autoStartPause={autoStartPause} /> : null}
          {lobby.isLeader ? (
            <button
              type="button"
              className="lb-btn lb-btn-gold start"
              disabled={!hasMode || !!busy || !!startWhy}
              title={!hasMode ? '请先选择模式' : (startWhy || '开始匹配')}
              onClick={onStart}
            >
              {busy === 'queue:start' ? '正在开始…' : isCustom ? '开始游戏' : '开始匹配'}
            </button>
          ) : (
            <button type="button" className="lb-btn lb-btn-gold start" disabled={!hasMode || !!busy} title={!hasMode ? '请先选择模式' : undefined} onClick={onReady}>
              {busy === 'lobby:ready' ? '正在提交…' : localMember && localMember.ready !== false ? '取消准备' : '准备'}
            </button>
          )}
          {hasMode && lobby.isLeader && startWhy ? <span className="lb-start-why" role="status">{startWhy}</span> : null}
          <button type="button" className="lb-btn lb-btn-text" disabled={!hasMode || !!busy} onClick={onLeave}>离开房间</button>
        </div>
      </header>

      <div className="lb-room-body">
        <div className="lb-room-left">
          <div className={'lb-seats' + (slots > 5 ? ' many' : '')} style={{ '--slots': slots }}>
            {members.map((member, index) => {
              const puuid = member.puuid
              const key = member.puuid || member.summonerId || String(index)
              return (
                <SeatCard
                  key={key}
                  member={member}
                  index={index}
                  stats={puuid ? memberStats[puuid] : null}
                  loading={!!puuid && !Object.prototype.hasOwnProperty.call(memberStats, puuid)}
                  displayName={memberName(member, index)}
                  showName={showName}
                  assets={assets}
                  selected={!!selected && key === (selected.puuid || selected.summonerId)}
                  onSelect={() => setSelectedKey(key)}
                />
              )
            })}
            {Array.from({ length: emptyCount }).map((_, i) => hasMode ? (
              <button
                key={'empty-' + i}
                type="button"
                className="lb-seat lb-seat-empty"
                style={{ '--i': members.length + i }}
                disabled={!canInvite}
                onClick={() => { setFocusNonce((n) => n + 1) }}
                title={canInvite ? '在右侧好友列表里邀请' : '空位会由系统匹配补齐'}
              >
                <IconPlus size={28} />
                <b>{canInvite ? '邀请好友' : '等待匹配补齐'}</b>
                <span>{canInvite ? `空位 ${members.length + i + 1} / ${maxMembers}` : '开始匹配后自动组队'}</span>
              </button>
            ) : <div key={'empty-' + i} className="lb-seat lb-seat-empty is-idle" style={{ '--i': members.length + i }} />)}
          </div>
          {selected ? (
            <MemberDetail
              member={selected}
              stats={selected.puuid ? memberStats[selected.puuid] : null}
              loading={!!selected.puuid && !Object.prototype.hasOwnProperty.call(memberStats, selected.puuid)}
              displayName={memberName(selected, members.indexOf(selected))}
              showName={showName}
              assets={assets}
              modeLabel={modeLabel}
              scope={scope}
              modeDisabled={activeMode === 'all'}
              showModeScope={hasMode}
              onScope={setScope}
              onOpenStats={openPlayerStats}
              onOpenGame={openPlayerStats}
            />
          ) : null}
        </div>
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
          inviteEnabled={hasMode}
        />
      </div>
    </section>
  )
}
