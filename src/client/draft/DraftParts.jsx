// 选人屏幕的部件：队员卡 / 队伍聊天 / OP.GG 速览 / 英雄池。
import { useEffect, useRef, useState } from 'react'
import { IconSearch, IconSend } from '../../components/Icon.jsx'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { ChampIcon, PositionIcon, championNameOf } from '../ui.jsx'
import { hiddenNameCode } from '../../lib/nameVisibility.js'
import { opggPositionOf, pctTextOf, tierNumOf } from './useDraftData.js'

const ROLE_TABS = [
  ['all', '全部'],
  ['top', '上单'],
  ['jungle', '打野'],
  ['mid', '中单'],
  ['bottom', '下路'],
  ['utility', '辅助'],
]

const ROLE_CHAR = { top: '上', jungle: '野', mid: '中', bottom: '下', utility: '辅' }

function tierClass(tier) {
  const num = Math.min(Number(tier) || 4, 4)
  return 't' + Math.max(1, num)
}

// 队员卡：头像位放英雄或分路，下面是名字、分路与英雄、近期胜率与 KDA
export function PlayerCard({
  member, index, enemy, isAram, nameHint, showName, summary, loading, hoveredChampionId, actingType, inParty, assets, unrevealedLabel, unrevealedTitle, onClick, onOpenOpgg,
}) {
  const roleKey = normalizeRoleKey(member.roleKey || member.assignedPosition)
  // 只有客户端确认的 championId 才算已锁定；悬停/预选阶段的动作英雄不能标成已锁定
  const picked = Number(member.championId) || 0
  const acting = !!member.isActing
  const isSelf = !!member.isSelf
  const hover = !enemy && isSelf && acting ? Number(hoveredChampionId) || 0 : 0
  const intent = !picked ? Number(member.pickIntentId) || 0 : 0
  const shown = picked || hover || intent

  let tag
  if (isAram) {
    tag = enemy ? (picked ? ['locked', '已锁定'] : ['hidden', '未公开']) : (isSelf ? ['selecting', '选择中'] : ['locked', '随机分配'])
  } else if (enemy) {
    tag = picked ? ['locked', '已锁定'] : ['hidden', unrevealedLabel || '未公开']
  } else if (picked) {
    tag = ['locked', '已锁定']
  } else if (acting) {
    tag = ['selecting', '选择中']
  } else if (intent) {
    tag = ['ally', '预选']
  } else {
    tag = ['waiting', '等待']
  }

  const full = nameHint || ''
  const displayName = showName ? (full || `${enemy ? '敌方' : '玩家'} ${index + 1}`) : hiddenNameCode(member.puuid || full || index)
  const champName = shown ? championNameOf(assets, shown) : ''
  const statusText = picked ? '' : (acting ? '选择中' : (isAram ? '随机分配中' : '等待选择'))
  const rowText = [ROLE_LABELS[roleKey] || member.assignedPositionLabel || '分路未知', champName || statusText].filter(Boolean).join(' · ')
  const statText = summary
    ? `${summary.winRate == null ? '—' : summary.winRate}%`
    : '—'
  const statSub = summary
    ? `近 ${summary.games} 场 · KDA ${summary.kda || '—'}`
    : (loading ? '读取战绩中…' : (member.puuid ? '暂无战绩' : '选人阶段暂不可查'))
  const cls = ['d-pc', picked || hover ? 'locked' : '', acting ? 'acting' : '', isSelf ? 'self' : ''].filter(Boolean).join(' ')

  return (
    <div
      role="button"
      tabIndex={0}
      className={cls}
      title={unrevealedTitle || (member.puuid ? `查看 ${displayName} 的战绩详情` : '选人阶段暂时拿不到这名玩家的资料')}
      onClick={onClick}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (onClick) onClick() } }}
    >
      {shown && typeof onOpenOpgg === 'function' ? (
        <button
          type="button"
          className="port port-btn"
          title={`查看 ${champName || championNameOf(assets, shown)} 的 OP.GG 详情`}
          aria-label={`查看 ${champName || championNameOf(assets, shown)} 的 OP.GG 详情`}
          onClick={(event) => { event.stopPropagation(); onOpenOpgg(shown) }}
        >
          <ChampIcon id={shown} size={null} />
        </button>
      ) : (
        <span className="port">
          {shown
            ? <ChampIcon id={shown} size={null} />
            : <span className="role-ico" aria-hidden="true">{ROLE_CHAR[roleKey] || '?'}</span>}
        </span>
      )}
      <span className="main">
        <b>
          {displayName}
          {isSelf ? <em>你</em> : null}
          {inParty ? <em className="party">组队</em> : null}
        </b>
        <span className="row">
          <PositionIcon role={roleKey} className="d-role-ico" />
          {rowText}
        </span>
        <span className="stat">
          {statText}
          <span>{statSub}</span>
        </span>
      </span>
      <span className={'tag ' + tag[0]}>{tag[1]}</span>
    </div>
  )
}

// 队伍聊天：读客户端选人房间里的消息，回车发送（经客户端发到队伍频道）
export function TeamChat({ messages, available, sending, error, onSend }) {
  const [text, setText] = useState('')
  const listRef = useRef(null)
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])
  const submit = () => {
    const value = text.trim()
    if (!value || sending) return
    onSend(value)
    setText('')
  }
  return (
    <div className="d-chat" aria-label="队伍聊天">
      <div className="d-chat-head">队伍聊天<span>{available ? '仅队伍内可见' : '当前阶段没有聊天房间'}</span></div>
      <div className="d-chat-list" ref={listRef} aria-live="polite">
        {messages.map((msg) => {
          const type = String(msg.type || (msg.isSystem ? 'system' : 'chat')).toLowerCase()
          const cls = ['msg', msg.isSystem ? 'sys' : 'player', msg.isSelf ? 'me' : '', `type-${type}`].filter(Boolean).join(' ')
          return (
            <p key={msg.id} className={cls} data-type={type}>
              {msg.isSystem ? msg.body : <><b>{msg.fromName}</b><span className="body">{msg.body}</span></>}
            </p>
          )
        })}
        {!messages.length ? <p className="sys type-system">{available ? '还没有人发言' : '进入选人后这里会显示队伍聊天'}</p> : null}
        {error ? <p className="sys type-error err">{error}</p> : null}
      </div>
      <div className="d-chat-input">
        <input
          value={text}
          maxLength={120}
          disabled={!available}
          placeholder={available ? 'Enter 发送' : '暂不可用'}
          aria-label="队伍聊天输入"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submit() } }}
        />
        <button type="button" disabled={!available || sending || !text.trim()} onClick={submit} aria-label="发送"><IconSend size={14} /></button>
      </div>
    </div>
  )
}

// OP.GG 速览：鼠标停在哪个英雄，就显示它的梯队、胜率、登场率与劣势对位
export function OpggMini({ championId, role, data, status, error, assets, mode }) {
  const name = championNameOf(assets, championId)
  const pos = championId ? opggPositionOf(data, championId, role) : null
  const tier = pos ? tierNumOf(pos) : 0
  const roleLabel = pos ? (ROLE_LABELS[normalizeRoleKey(pos.role)] || '') : ''
  const counters = pos && Array.isArray(pos.counters) ? pos.counters.slice(0, 4) : []
  return (
    <div className="d-mini" aria-label="OP.GG 速览">
      <div className="d-mini-head">OP.GG 速览<span>韩服 · {mode === 'aram' ? '大乱斗' : mode === 'aram_mayhem' ? '海克斯大乱斗' : '排位'}</span></div>
      {!championId ? (
        <p className="hint">鼠标停在英雄池的任意英雄上，这里会显示它的梯队、胜率和劣势对位。</p>
      ) : status === 'error' && !data ? (
        <p className="hint">OP.GG 数据读取失败：{error}</p>
      ) : !pos ? (
        <>
          <div className="d-mini-ch">
            <ChampIcon id={championId} size={30} />
            <div className="nm"><b>{name}</b><span>{status === 'loading' ? '读取中…' : 'OP.GG 暂无这个英雄的数据'}</span></div>
          </div>
        </>
      ) : (
        <>
          <div className="d-mini-ch">
            <ChampIcon id={championId} size={30} />
            <div className="nm">
              <b>{name}</b>
              <span>{roleLabel}{pos.play ? ` · ${Number(pos.play).toLocaleString('zh-CN')} 场` : ''}</span>
            </div>
            <span className={'d-tier ' + tierClass(tier)}>{tier ? `T${tier}` : (pos.tier || '—')}</span>
          </div>
          <div className="d-mini-m">
            <div><b className={pos.winRate != null && Number(pos.winRate) >= 50 ? 'wr-pos' : ''}>{pctTextOf(pos.winRate)}</b><span>胜率</span></div>
            <div><b>{pctTextOf(pos.pickRate)}</b><span>登场率</span></div>
          </div>
          <div className="d-mini-c">
            {mode !== 'ranked' ? (
              <>排名<span className="d-mini-rank">{pos.rank ? `#${pos.rank}` : '—'}</span></>
            ) : (
              <>
                劣势对位
                {counters.map((counter) => (
                  <ChampIcon
                    key={counter.championId}
                    id={counter.championId}
                    size={20}
                    title={`${championNameOf(assets, counter.championId)} · 对位胜 ${counter.win || 0}/${counter.play || 0}`}
                  />
                ))}
                {!counters.length ? <span>—</span> : null}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

// 英雄池：按分路筛选 + 搜索；已被禁用或选走的英雄置灰不可点
export function ChampionPool({ pool, used, selectedId, role, onRole, query, onQuery, onHover, onPick, hint }) {
  const countText = `${pool.length} 个英雄${used && used.size ? ' · 已禁用/选用置灰' : ''}`
  return (
    <div className="d-pool-wrap">
      <div className="d-bar">
        <div className="d-roletabs" role="tablist" aria-label="按分路筛选英雄">
          {ROLE_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={role === key}
              className={'d-roletab' + (role === key ? ' on' : '')}
              onClick={() => onRole(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="d-search">
          <IconSearch size={13} />
          <input type="search" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="搜索英雄" aria-label="搜索英雄" />
        </label>
        <span className="d-bar-hint" title={hint || undefined}>{hint || countText}</span>
      </div>
      <div className="d-pool" role="listbox" aria-label="英雄池" onMouseLeave={() => onHover && onHover(0)}>
        {pool.map((champ) => {
          const isUsed = used && used.has(champ.id)
          const active = Number(selectedId) === champ.id
          return (
            <button
              key={champ.id}
              type="button"
              role="option"
              aria-selected={active}
              className={'d-champ' + (active ? ' sel' : '') + (isUsed ? ' used' : '')}
              disabled={isUsed}
              title={isUsed ? `${champ.name}（已被禁用或选用）` : champ.name}
              onMouseEnter={() => onHover && onHover(champ.id)}
              onFocus={() => onHover && onHover(champ.id)}
              onClick={() => onPick(champ.id)}
            >
              <span className="ic"><ChampIcon id={champ.id} size={null} /></span>
              <span className="nm">{champ.name}</span>
            </button>
          )
        })}
        {!pool.length ? <div className="d-pool-empty">没有找到符合条件的英雄{hint ? '' : '（英雄列表还未读取完成）'}</div> : null}
      </div>
    </div>
  )
}
