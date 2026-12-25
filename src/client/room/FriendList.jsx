// 房间右侧好友列：搜索、在线状态、邀请。能否邀请沿用客户端的限制：
// 离线 / 游戏中 / 离开 / 观战中 / 已在房间 / 已邀请 / 房间已满时不能邀请，并写明原因。列表不截断，全部列出可滚动。
import { useEffect, useMemo, useState } from 'react'
import { IconSearch } from '../../components/Icon.jsx'
import { friendRows } from '../../lib/clientRoom.js'
import { hiddenNameCode } from '../../lib/nameVisibility.js'
import { Avatar } from '../ui.jsx'

const PRESENCE_LABEL = {
  online: '在线',
  away: '离开',
  offline: '离线',
  game: '游戏中',
  spectate: '观战中',
}

function presenceOf(friend) {
  if (friend && friend.presence && PRESENCE_LABEL[friend.presence]) return friend.presence
  if (!friend || !friend.online) return 'offline'
  if (friend.inGame) return 'game'
  return 'online'
}

export default function FriendList({ friends, lobby, maxMembers = 10, invited, busy, showName, onInvite, inputRef, focusNonce, inviteEnabled = true }) {
  const [query, setQuery] = useState('')
  // 排序：在线的在前，其次已在房间的
  const rows = useMemo(() => friendRows(friends, lobby)
    .map((friend, index) => ({ friend, index }))
    .sort((a, b) => (Number(!!b.friend.online) - Number(!!a.friend.online)) || (Number(!!b.friend.inLobby) - Number(!!a.friend.inLobby)) || a.index - b.index)
    .map((item) => item.friend), [friends, lobby])
  const members = Array.isArray(lobby && lobby.members) ? lobby.members : []
  const full = members.length >= maxMembers
  const onlineCount = rows.filter((f) => f.online).length
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? rows.filter((f) => String(f.name || '').toLowerCase().includes(q)) : rows
  }, [rows, query])
  const focus = () => {
    const el = inputRef && inputRef.current
    if (el) el.focus()
  }
  // 点空位卡片后把焦点交给搜索框
  useEffect(() => {
    if (focusNonce) focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce])

  return (
    <section className="lb-friends" aria-label="好友列表">
      <div className="lb-fr-head">
        <span className="t">好友</span>
        <span className="n">{onlineCount} 在线 / {rows.length}</span>
      </div>
      <label className="lb-fr-search">
        <IconSearch size={14} />
        <input ref={inputRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索好友" aria-label="搜索好友" />
      </label>
      <div className="lb-fr-list">
        {filtered.map((friend) => {
          const invitedBefore = invited.includes(friend.summonerId)
          const presence = presenceOf(friend)
          const presenceLabel = PRESENCE_LABEL[presence] || '在线'
          const canInvite = inviteEnabled && !!lobby.exists && !!friend.online && presence === 'online' && !friend.inLobby && !!friend.summonerId && !invitedBefore && !full
          const label = friend.inLobby ? '已在房间' : invitedBefore ? '已邀请' : !friend.online ? '离线' : presence !== 'online' ? presenceLabel : full ? '房间已满' : '邀请'
          const statusText = friend.inLobby ? '在房间里' : presenceLabel
          return (
            <div key={(friend.puuid || friend.summonerId) + ''} className={'lb-fr-row presence-' + presence + (friend.online ? ' is-online' : '')}>
              <Avatar iconId={friend.iconId} name={friend.name} size={32} />
              <div className="info">
                <b>{showName ? friend.name : hiddenNameCode(friend.puuid || friend.summonerId || friend.name)}</b>
                <span className={'lb-fr-status tone-' + presence}><i aria-hidden="true" />{statusText}</span>
              </div>
              {friend.inLobby ? (
                <span className="lb-badge lb-badge-teal">房间中</span>
              ) : !friend.online ? (
                <span className="lb-badge lb-badge-dim">离线</span>
              ) : inviteEnabled ? (
                canInvite ? (
                  <button type="button" className="lb-b2 lb-b2-gold lb-b2-sm" disabled={!!busy} onClick={() => onInvite(friend)} title={`邀请 ${friend.name}`}>邀请</button>
                ) : (
                  <span className={'lb-badge' + (presence !== 'online' && !invitedBefore && !full ? ' lb-fr-tone-' + presence : ' lb-badge-dim')} title={`不能邀请：${label}`}>{label}</span>
                )
              ) : null}
            </div>
          )
        })}
        {!filtered.length ? <div className="lb-fr-empty">{rows.length ? '没有找到匹配的好友' : '客户端还没有好友列表，或好友列表暂不可用'}</div> : null}
      </div>
      {inviteEnabled ? <div className="lb-fr-foot">点空位卡片可邀请好友</div> : null}
    </section>
  )
}
