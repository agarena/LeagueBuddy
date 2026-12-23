// 房间右侧好友列：搜索、在线状态、一键邀请（能否邀请沿用客户端的限制：离线 / 对局中 / 已在房间 / 已邀请 / 房间已满）。
import { useEffect, useMemo, useState } from 'react'
import { IconPlus, IconSearch } from '../../components/Icon.jsx'
import { friendRows } from '../../lib/clientRoom.js'
import { Avatar } from '../ui.jsx'

export default function FriendList({ friends, lobby, maxMembers = 10, invited, busy, showName, onInvite, inputRef, focusNonce, inviteEnabled = true }) {
  const [query, setQuery] = useState('')
  const rows = useMemo(() => friendRows(friends, lobby), [friends, lobby])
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
    <section className="lb-glass lb-friends" aria-label="好友列表">
      <div className="lb-friends-head">
        <h3>好友</h3>
        <span><b>{onlineCount}</b> 在线 / {rows.length}</span>
      </div>
      <label className="lb-search">
        <IconSearch size={14} />
        <input ref={inputRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索好友" aria-label="搜索好友" />
      </label>
      <div className="lb-friends-list">
        {filtered.map((friend) => {
          const invitedBefore = invited.includes(friend.summonerId)
          const busyAway = friend.availability === 'dnd' || friend.availability === 'away'
          const canInvite = inviteEnabled && !!lobby.exists && !!friend.online && !friend.inLobby && !!friend.summonerId && !invitedBefore && !busyAway && !full
          const label = friend.inLobby ? '已在房间' : invitedBefore ? '已邀请' : !friend.online ? '离线' : busyAway ? '对局中' : full ? '已满' : '邀请'
          return (
            <div key={(friend.puuid || friend.summonerId) + ''} className={'lb-friend' + (friend.online ? '' : ' off')}>
              <span className="ava">
                <Avatar iconId={friend.iconId} name={friend.name} size={36} />
                <i className={friend.online ? (friend.inGame || busyAway ? 'busy' : 'on') : ''} aria-hidden="true" />
              </span>
              <span className="info">
                <b>{showName ? friend.name : '●●●●●●'}</b>
                <span>{friend.inLobby ? '已在当前房间' : friend.online ? (friend.inGame || busyAway ? '对局中' : '在线') : '离线'}</span>
              </span>
              {inviteEnabled ? (
                <button type="button" className={'lb-btn' + (canInvite ? '' : ' ghost')} disabled={!canInvite || !!busy} onClick={() => onInvite(friend)} title={canInvite ? `邀请 ${friend.name}` : label}>
                  {label}
                </button>
              ) : null}
            </div>
          )
        })}
        {!filtered.length ? <div className="lb-games-empty">{query ? '没有匹配的好友' : '客户端还没有好友列表，或好友列表暂不可用'}</div> : null}
      </div>
      {inviteEnabled ? <div className="lb-friends-foot"><IconPlus size={12} /> 点空位卡片可邀请好友</div> : null}
    </section>
  )
}
