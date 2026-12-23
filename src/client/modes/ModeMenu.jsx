import { useCallback, useEffect, useMemo, useState } from 'react'
import { IconInfo, IconLock, IconSearch } from '../../components/Icon.jsx'
import { CUSTOM_PRESETS, MODE_GROUPS, QUEUE_CATEGORIES, premadeBlockReason, premadeSizesOf, premadeText } from '../../lib/clientRoom.js'

export function catalogNoticeOf(catalog) {
  if (!catalog || typeof catalog !== 'object') return null
  if (catalog.loading && catalog.source !== 'client') return { tone: 'loading', text: '正在读取客户端的模式列表…' }
  if (!catalog.error) return null
  if (catalog.source === 'client') {
    const at = Number(catalog.at) > 0 ? new Date(Number(catalog.at)) : null
    const when = at && !Number.isNaN(at.getTime())
      ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
      : '之前'
    return { tone: 'warn', text: `更新模式列表失败：${catalog.error}。当前显示的是 ${when} 读取的列表，可能与客户端现在开放的模式不一致。` }
  }
  return {
    tone: 'warn',
    text: `没能读到客户端的模式列表：${catalog.error}。下面是内置的常用模式，客户端实际开放的模式可能比这里多。`,
  }
}

function QueueNotice({ catalog, onRefresh }) {
  const notice = catalogNoticeOf(catalog)
  if (!notice) return null
  return (
    <div className={'lb-mode-catalog ' + notice.tone} role="status">
      <IconInfo size={14} />
      <span>{notice.text}</span>
      {notice.tone !== 'loading' && typeof onRefresh === 'function' ? (
        <button type="button" className="lb-mode-catalog-retry" onClick={onRefresh}>重新读取</button>
      ) : null}
    </div>
  )
}

function QueueRow({ queue, current, partySize, groupName, busy, onPick }) {
  const unavailable = queue.available === false
  const unsupported = !unavailable && queue.buildable === false
  const sizeReason = unavailable || unsupported ? '' : premadeBlockReason(queue, partySize)
  const reason = unavailable ? '当前客户端暂未开放这个模式' : unsupported ? '暂未支持：这个模式暂不提供建房' : sizeReason
  const sizes = premadeSizesOf(queue)
  return (
    <button
      type="button"
      className={'lb-mode-queue' + (current ? ' cur' : '')}
      disabled={!!reason || !!busy}
      title={reason || `${queue.name}${queue.detail ? ` · ${queue.detail}` : ''}`}
      onClick={() => onPick(queue)}
    >
      <span className="lb-mode-queue-main">
        <span className="lb-mode-queue-title">
          <b>{queue.name}</b>
          {queue.ranked ? <span className="lb-tag gold">排位</span> : null}
          {unsupported ? <span className="lb-tag line">暂未支持</span> : null}
          {current ? <span className="lb-tag line">当前</span> : null}
        </span>
        {groupName ? <span className="lb-mode-queue-group">{groupName}</span> : null}
        {queue.detail ? <span className="lb-mode-queue-detail">{queue.detail}</span> : null}
        {reason ? <span className="lb-mode-queue-reason"><IconLock size={11} />{reason}</span> : null}
      </span>
      {!reason && sizes.length ? <span className="lb-mode-queue-size">{premadeText(sizes)}</span> : null}
    </button>
  )
}

export default function ModeMenu({
  queues, groups, queueCatalog, activeQueue, lobby, members, maxMembers, busy,
  onPickQueue, onCreateCustom, onListCustomGames, onJoinCustom, onRefreshQueues, onClose,
}) {
  const list = Array.isArray(queues) ? queues : []
  const groupList = Array.isArray(groups) && groups.length ? groups : MODE_GROUPS
  const partySize = lobby.exists ? Math.max(1, members.length) : 1
  const [categoryKey, setCategoryKey] = useState(activeQueue && activeQueue.category ? activeQueue.category : 'pvp')
  const [focusKey, setFocusKey] = useState((activeQueue && activeQueue.group) || '')
  const [query, setQuery] = useState('')
  const [panel, setPanel] = useState('create')
  const [preset, setPreset] = useState(CUSTOM_PRESETS[0].key)
  const [roomName, setRoomName] = useState('')
  const [password, setPassword] = useState('')
  const [joinPassword, setJoinPassword] = useState('')
  const [games, setGames] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [listBusy, setListBusy] = useState(false)
  const [customBusy, setCustomBusy] = useState('')
  const [customError, setCustomError] = useState('')

  const categoryGroups = useMemo(
    () => groupList.filter((g) => (g.category || 'pvp') === categoryKey && list.some((q) => (q.category || 'pvp') === categoryKey && q.group === g.key)),
    [groupList, list, categoryKey]
  )
  const focus = categoryGroups.find((g) => g.key === focusKey) || categoryGroups[0] || null
  const counts = useMemo(() => {
    const map = {}
    for (const c of QUEUE_CATEGORIES) map[c.key] = list.filter((q) => (q.category || 'pvp') === c.key && q.available !== false).length
    return map
  }, [list])
  const groupNameOf = useCallback((key) => {
    const group = groupList.find((g) => g.key === key)
    return group ? group.name : ''
  }, [groupList])
  const visibleQueues = useMemo(() => {
    const q = query.trim().toLowerCase()
    const source = list.filter((item) => (item.category || 'pvp') === categoryKey)
    if (!q) return focus ? source.filter((item) => item.group === focus.key) : source
    return source.filter((item) => `${item.name || ''} ${item.detail || ''} ${groupNameOf(item.group)}`.toLowerCase().includes(q))
  }, [list, categoryKey, focus, query, groupNameOf])
  const isCurrent = (q) => !!lobby.exists && !lobby.virtual && !lobby.isCustom && !!activeQueue && activeQueue.key === q.key

  const pickCategory = (key) => {
    setCategoryKey(key)
    setQuery('')
    setCustomError('')
    const next = groupList.filter((g) => (g.category || 'pvp') === key && list.some((q) => (q.category || 'pvp') === key && q.group === g.key))
    const target = next.find((g) => list.some((q) => q.group === g.key && q.available !== false)) || next[0]
    if (target) setFocusKey(target.key)
  }

  const loadGames = useCallback(async () => {
    if (typeof onListCustomGames !== 'function' || listBusy) return
    setListBusy(true)
    setCustomError('')
    try {
      const res = await onListCustomGames()
      const rows = res && (Array.isArray(res.customGames) ? res.customGames : (res.data && Array.isArray(res.data.customGames) ? res.data.customGames : null))
      if (rows) setGames(rows)
      else if (res && res.ok === false) setCustomError(res.error || '读取自定义房间失败')
    } catch (err) {
      setCustomError((err && err.message) || '读取自定义房间失败')
    } finally {
      setListBusy(false)
      setLoaded(true)
    }
  }, [onListCustomGames, listBusy])

  useEffect(() => {
    if (categoryKey === 'custom' && panel === 'join' && !loaded && !listBusy) loadGames()
  }, [categoryKey, panel, loaded, listBusy, loadGames])

  const pickQueue = async (queue) => {
    const res = await onPickQueue(queue)
    if (res && res.ok !== false && typeof onClose === 'function') onClose()
  }

  const submitCreate = async () => {
    if (typeof onCreateCustom !== 'function' || customBusy) return
    setCustomError('')
    const target = CUSTOM_PRESETS.find((p) => p.key === preset) || CUSTOM_PRESETS[0]
    setCustomBusy('create')
    try {
      const res = await onCreateCustom({ preset: target.key, name: roomName.trim(), password: password.trim() })
      if (res && res.ok === false) setCustomError(res.error || '创建自定义对局失败')
      else if (typeof onClose === 'function') onClose()
    } catch (err) {
      setCustomError((err && err.message) || '创建自定义对局失败')
    } finally {
      setCustomBusy('')
    }
  }

  const submitJoin = async (game) => {
    if (typeof onJoinCustom !== 'function' || customBusy || !game || game.full) return
    setCustomError('')
    setCustomBusy('join:' + game.partyId)
    try {
      const res = await onJoinCustom({ partyId: game.partyId, name: game.lobbyName, password: joinPassword, replace: !!lobby.exists })
      if (res && res.ok === false) setCustomError(res.error || '加入自定义对局失败')
      else if (typeof onClose === 'function') onClose()
    } catch (err) {
      setCustomError((err && err.message) || '加入自定义对局失败')
    } finally {
      setCustomBusy('')
    }
  }

  const currentPreset = CUSTOM_PRESETS.find((p) => p.key === preset) || CUSTOM_PRESETS[0]

  return (
    <section className="lb-mode-compact" aria-label="选择模式">
      {categoryKey !== 'custom' ? (
        <label className="lb-mode-search">
          <IconSearch size={14} />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索模式" aria-label="搜索模式" />
        </label>
      ) : null}

      <nav className="lb-mode-cats" aria-label="模式分类">
        {QUEUE_CATEGORIES.map((category) => (
          <button
            key={category.key}
            type="button"
            className={categoryKey === category.key ? 'on' : ''}
            aria-current={categoryKey === category.key ? 'page' : undefined}
            onClick={() => pickCategory(category.key)}
          >
            {category.name}
            {category.key !== 'custom' ? <small>{counts[category.key] || 0}</small> : null}
          </button>
        ))}
      </nav>

      <QueueNotice catalog={queueCatalog} onRefresh={onRefreshQueues} />

      {categoryKey === 'custom' ? (
        <div className="lb-mode-custom">
          <div className="lb-mode-custom-tabs" role="tablist" aria-label="自定义对局操作">
            <button type="button" role="tab" aria-selected={panel === 'create'} className={panel === 'create' ? 'on' : ''} onClick={() => { setPanel('create'); setCustomError('') }}>创建自定义对局</button>
            <button type="button" role="tab" aria-selected={panel === 'join'} className={panel === 'join' ? 'on' : ''} onClick={() => { setPanel('join'); setCustomError('') }}>加入自定义对局</button>
          </div>
          {customError ? <div className="lb-mode-error" role="alert">{customError}</div> : null}
          {panel === 'create' ? (
            <div className="lb-mode-form">
              <label className="lb-mode-field"><span>对局类型</span>
                <select value={preset} onChange={(event) => setPreset(event.target.value)} aria-label="自定义对局类型">
                  {CUSTOM_PRESETS.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
                </select>
              </label>
              <label className="lb-mode-field"><span>房间名称</span>
                <input type="text" maxLength={40} value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder={currentPreset.name} aria-label="房间名称" />
              </label>
              <label className="lb-mode-field"><span>房间密码（可选）</span>
                <input type="text" maxLength={20} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="留空表示不设密码" aria-label="房间密码" />
              </label>
              <button type="button" className="lb-btn lb-btn-gold" disabled={!!busy || !!customBusy} onClick={submitCreate}>
                {customBusy === 'create' ? '正在创建…' : '创建自定义对局'}
              </button>
            </div>
          ) : (
            <div className="lb-mode-form">
              <label className="lb-mode-field"><span>房间密码（有密码的房间填写）</span>
                <input type="text" maxLength={20} value={joinPassword} onChange={(event) => setJoinPassword(event.target.value)} placeholder="没有密码留空" aria-label="要加入房间的密码" />
              </label>
              <button type="button" className="lb-btn" disabled={listBusy} onClick={() => { setLoaded(false); loadGames() }}>{listBusy ? '刷新中…' : '刷新列表'}</button>
              <div className="lb-mode-custom-list">
                {listBusy && !games.length ? <div className="lb-mode-empty">正在读取公开的自定义房间…</div> : null}
                {!listBusy && loaded && !games.length ? <div className="lb-mode-empty">暂时没有找到可加入的自定义房间</div> : null}
                {games.map((game) => (
                  <div key={game.partyId} className="lb-mode-custom-row">
                    <span><b>{game.hasPassword ? '🔒 ' : ''}{game.lobbyName}</b><small>{game.modeLabel}{game.ownerName ? ` · ${game.ownerName}` : ''}</small></span>
                    <em>{game.filled}/{game.max || '?'}</em>
                    <button type="button" className="lb-btn" disabled={game.full || !!customBusy} onClick={() => submitJoin(game)}>
                      {game.full ? '已满' : (customBusy === 'join:' + game.partyId ? '加入中…' : '加入')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="lb-mode-body">
          <nav className="lb-mode-groups" aria-label="模式分组">
            {categoryGroups.map((group) => {
              const count = list.filter((q) => (q.category || 'pvp') === categoryKey && q.group === group.key && q.available !== false).length
              return (
                <button key={group.key} type="button" className={focus && focus.key === group.key ? 'on' : ''} onClick={() => { setFocusKey(group.key); setQuery('') }}>
                  <span>{group.name}</span>
                  <small>{count}</small>
                </button>
              )
            })}
          </nav>
          <div className="lb-mode-queue-list">
            {visibleQueues.map((queue) => (
              <QueueRow
                key={queue.key}
                queue={queue}
                current={isCurrent(queue)}
                partySize={partySize}
                groupName={query ? groupNameOf(queue.group) : ''}
                busy={busy}
                onPick={pickQueue}
              />
            ))}
            {!visibleQueues.length ? <div className="lb-mode-empty">{query ? '没有匹配的模式' : '这个分组当前没有可选模式'}</div> : null}
          </div>
        </div>
      )}
    </section>
  )
}
