// 选模式（独占一屏）：左侧大类导航，右侧当前大类的玩法卡；大卡里直接列出可点的队列。
// 人数规则前置：当前队伍人数不能排的队列直接禁用并写明原因，不等到点了开始才报错。
import { useCallback, useEffect, useMemo, useState } from 'react'
import { IconArrowLeft, IconBot, IconInfo, IconLock, IconSliders, IconSwords, IconTarget } from '../../components/Icon.jsx'
import { CUSTOM_PRESETS, MODE_GROUPS, QUEUE_CATEGORIES, premadeBlockReason, premadeSizesOf, premadeText } from '../../lib/clientRoom.js'
import { Splash, artChampionFor } from '../ui.jsx'

const CATEGORY_ICONS = { pvp: IconSwords, ai: IconBot, training: IconTarget, custom: IconSliders }

// 模式目录的读取提示：读不到客户端列表时页面显示的是内置模式，必须明示，不能让人把它当成客户端的全部模式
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
    <div className={'lb-catalog-note ' + notice.tone} role="status">
      <IconInfo size={16} />
      <span>{notice.text}</span>
      {notice.tone !== 'loading' && typeof onRefresh === 'function' ? (
        <button type="button" className="lb-catalog-retry" onClick={onRefresh}>重新读取</button>
      ) : null}
    </div>
  )
}

function QueueRow({ queue, current, partySize, onPick }) {
  const unavailable = queue.available === false
  const sizeReason = unavailable ? '' : premadeBlockReason(queue, partySize)
  const reason = unavailable ? '当前客户端暂未开放这个模式' : sizeReason
  const sizes = premadeSizesOf(queue)
  return (
    <button
      type="button"
      className={'lb-queue' + (current ? ' cur' : '')}
      disabled={!!reason}
      title={reason || `${queue.name}${queue.detail ? ` · ${queue.detail}` : ''}`}
      onClick={() => onPick(queue)}
    >
      <span>
        <span className="nm">{queue.name}</span>
        {queue.detail ? <span className="ds">{queue.detail}</span> : null}
      </span>
      {queue.ranked ? <span className="lb-tag gold">排位</span> : null}
      {current ? <span className="lb-tag line">当前</span> : null}
      {reason
        ? <span className="lb-tag danger"><IconLock size={12} />{reason}</span>
        : <span className="est">{sizes.length ? <><small>支持</small>{premadeText(sizes)}</> : null}</span>}
    </button>
  )
}

export default function ModePicker({
  assets, queues, groups, queueCatalog, activeQueue, lobby, members, maxMembers, busy, onPickQueue, onBack, onCreateCustom, onListCustomGames, onJoinCustom,
  onRefreshQueues, embedded = false,
}) {
  const list = Array.isArray(queues) ? queues : []
  const groupList = Array.isArray(groups) && groups.length ? groups : MODE_GROUPS
  const partySize = lobby.exists ? Math.max(1, members.length) : 1
  const initialCategory = activeQueue && activeQueue.category ? activeQueue.category : 'pvp'
  const [categoryKey, setCategoryKey] = useState(initialCategory)
  const categoryGroups = useMemo(
    () => groupList.filter((g) => (g.category || 'pvp') === categoryKey && list.some((q) => (q.category || 'pvp') === categoryKey && q.group === g.key)),
    [groupList, list, categoryKey]
  )
  const initialGroup = (activeQueue && activeQueue.group) || ''
  const [focusKey, setFocusKey] = useState(initialGroup)

  // 切换大类后把焦点放到第一个有可玩队列的玩法上
  useEffect(() => {
    if (categoryGroups.length && !categoryGroups.some((g) => g.key === focusKey)) {
      const first = categoryGroups.find((g) => list.some((q) => q.group === g.key && q.available !== false)) || categoryGroups[0]
      setFocusKey(first.key)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryKey, categoryGroups])

  const focus = categoryGroups.find((g) => g.key === focusKey) || categoryGroups[0] || null
  const focusQueues = useMemo(() => (focus ? list.filter((q) => (q.category || 'pvp') === categoryKey && q.group === focus.key) : []), [list, categoryKey, focus])
  const others = categoryGroups.filter((g) => g !== focus)
  const isCurrent = (q) => !!lobby.exists && !lobby.virtual && !lobby.isCustom && !!activeQueue && activeQueue.key === q.key
  const counts = useMemo(() => {
    const map = {}
    for (const c of QUEUE_CATEGORIES) map[c.key] = list.filter((q) => (q.category || 'pvp') === c.key && q.available !== false).length
    return map
  }, [list])

  const pickCategory = (key) => {
    setCategoryKey(key)
    setCustomError('')
    if (key === 'custom') return
    const next = groupList.filter((g) => (g.category || 'pvp') === key && list.some((q) => (q.category || 'pvp') === key && q.group === g.key))
    const target = next.find((g) => list.some((q) => (q.category || 'pvp') === key && q.group === g.key && q.available !== false)) || next[0]
    if (target) setFocusKey(target.key)
  }

  /* ---------- 自定义对局 ---------- */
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

  const submitCreate = async () => {
    if (typeof onCreateCustom !== 'function' || customBusy) return
    setCustomError('')
    const target = CUSTOM_PRESETS.find((p) => p.key === preset) || CUSTOM_PRESETS[0]
    setCustomBusy('create')
    try {
      const res = await onCreateCustom({ preset: target.key, name: roomName.trim(), password: password.trim() })
      if (res && res.ok === false) setCustomError(res.error || '创建自定义对局失败')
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
    } catch (err) {
      setCustomError((err && err.message) || '加入自定义对局失败')
    } finally {
      setCustomBusy('')
    }
  }

  const currentPreset = CUSTOM_PRESETS.find((p) => p.key === preset) || CUSTOM_PRESETS[0]
  const tilesClass = categoryGroups.length <= 1 ? ' single' : categoryGroups.length === 2 ? ' two' : ''
  const activeCategory = QUEUE_CATEGORIES.find((c) => c.key === categoryKey) || QUEUE_CATEGORIES[0]
  // 导航底部写明这份模式列表的来源：来自客户端，还是读不到客户端列表时的内置模式
  const playableTotal = list.filter((q) => q.available !== false).length
  const catalogSource = !queueCatalog || typeof queueCatalog !== 'object' || queueCatalog.source === 'client'
    ? `模式列表来自客户端 · ${playableTotal} 个可用模式`
    : queueCatalog.loading
      ? '正在读取客户端的模式列表…'
      : `内置常用模式 · ${playableTotal} 个可用（不是客户端的完整列表）`

  const tile = (group, big) => {
    const rows = list.filter((q) => (q.category || 'pvp') === categoryKey && q.group === group.key)
    const playable = rows.filter((q) => q.available !== false).length
    const art = artChampionFor(group.key)
    if (big) {
      return (
        <section key={group.key} className="lb-tile lb-tile-big" aria-label={group.name}>
          <Splash championId={art} assets={assets} />
          <div className="lb-tile-body">
            <div>
              <span className="lb-tile-en">{group.en}</span>
              <h2 className="lb-tile-name">{group.name}</h2>
              <div className="lb-tile-meta">
                {group.badge ? <span className="lb-tag line">{group.badge}</span> : null}
                <span>{group.desc}</span>
              </div>
            </div>
            <div className="lb-queue-list">
              {rows.map((q) => <QueueRow key={q.key} queue={q} current={isCurrent(q)} partySize={partySize} onPick={onPickQueue} />)}
              {!rows.length ? <div className="lb-games-empty">这个玩法当前客户端没有可选模式</div> : null}
              {rows.length && !playable ? <div className="lb-games-empty">当前客户端暂未开放这一组的模式</div> : null}
            </div>
          </div>
        </section>
      )
    }
    return (
      <button
        key={group.key}
        type="button"
        className="lb-tile"
        onClick={() => setFocusKey(group.key)}
        title={playable ? `查看「${group.name}」的模式` : '当前客户端暂未开放'}
      >
        <Splash championId={art} assets={assets} />
        <span className="lb-tile-body">
          <span className="lb-tile-en">{group.en}</span>
          <span className="lb-tile-name">{group.name}</span>
          <span className="lb-tile-meta">
            {group.badge ? <span className="lb-tag line">{group.badge}</span> : null}
            <span>{playable ? `${playable} 个模式` : '暂未开放'}</span>
            <IconArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} />
          </span>
        </span>
      </button>
    )
  }

  return (
    <section className={embedded ? 'lb-mode-picker' : 'cl-page lb-screen lb-modes'}>
      {!embedded ? (
        <header className="lb-modes-head">
          <div>
            <h1 className="lb-h1">选择模式</h1>
            {lobby.exists ? (
              <p className="lb-sub">当前房间：<b>{lobby.isCustom ? (lobby.lobbyName || '自定义对局') : ((activeQueue && activeQueue.name) || '未选择')}</b> · {members.length} / {maxMembers} 人。切换模式会离开当前房间并重新创建，队友可能需要重新邀请。</p>
            ) : (
              <p className="lb-sub">选一个模式，LeagueBuddy 会在客户端里直接创建房间；之后可以邀请好友、准备并开始匹配。</p>
            )}
          </div>
          {lobby.exists ? (
            <button type="button" className="lb-btn" disabled={!!busy} onClick={onBack}><IconArrowLeft size={14} />返回房间</button>
          ) : null}
        </header>
      ) : null}

      <QueueNotice catalog={queueCatalog} onRefresh={onRefreshQueues} />

      <div className="lb-modes-body">
        <nav className="lb-rail" aria-label="模式大类">
          {QUEUE_CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICONS[c.key] || IconSwords
            return (
              <button key={c.key} type="button" className={categoryKey === c.key ? 'on' : ''} aria-current={categoryKey === c.key ? 'page' : undefined} onClick={() => pickCategory(c.key)}>
                <Icon size={22} />
                {c.name}
                {c.key !== 'custom' ? <small>{counts[c.key] || 0}</small> : null}
              </button>
            )
          })}
          <p className="lb-rail-foot"><b>{activeCategory.name}</b><br />{activeCategory.desc}</p>
          {categoryKey !== 'custom' ? <p className={'lb-rail-src' + (queueCatalog && queueCatalog.source !== 'client' ? ' warn' : '')}>{catalogSource}</p> : null}
        </nav>

        {categoryKey === 'custom' ? (
          <div className="lb-custom">
            <section className="lb-glass lb-form" aria-label="自定义对局">
              <div className="lb-seg" role="tablist" aria-label="自定义对局操作">
                <button type="button" role="tab" aria-selected={panel === 'create'} className={panel === 'create' ? 'on' : ''} onClick={() => { setPanel('create'); setCustomError('') }}>创建自定义对局</button>
                <button type="button" role="tab" aria-selected={panel === 'join'} className={panel === 'join' ? 'on' : ''} onClick={() => { setPanel('join'); setCustomError('') }}>加入自定义对局</button>
              </div>
              {customError ? <div className="lb-form-error" role="alert">{customError}</div> : null}
              {panel === 'create' ? (
                <>
                  <label className="lb-field"><span>对局类型</span>
                    <select value={preset} onChange={(event) => setPreset(event.target.value)} aria-label="自定义对局类型">
                      {CUSTOM_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="lb-field"><span>房间名称</span>
                    <input type="text" maxLength={40} value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder={currentPreset.name} aria-label="房间名称" />
                  </label>
                  <label className="lb-field"><span>房间密码（可选）</span>
                    <input type="text" maxLength={20} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="留空表示不设密码" aria-label="房间密码" />
                  </label>
                  <p className="lb-field-desc">{currentPreset.desc} · 创建后直接进入客户端房间，可以在房间里邀请好友。</p>
                  <button type="button" className="lb-btn lb-btn-gold" disabled={!!busy || !!customBusy} onClick={submitCreate}>
                    {customBusy === 'create' ? '正在创建…' : '创建自定义对局'}
                  </button>
                </>
              ) : (
                <>
                  <label className="lb-field"><span>房间密码（有密码的房间填写）</span>
                    <input type="text" maxLength={20} value={joinPassword} onChange={(event) => setJoinPassword(event.target.value)} placeholder="没有密码留空" aria-label="要加入房间的密码" />
                  </label>
                  <button type="button" className="lb-btn" disabled={listBusy} onClick={() => { setLoaded(false); loadGames() }}>{listBusy ? '刷新中…' : '刷新列表'}</button>
                </>
              )}
            </section>
            <section className="lb-glass lb-form" aria-label="可加入的自定义房间">
              <h3>{panel === 'create' ? '怎么玩' : '公开的自定义房间'}</h3>
              {panel === 'create' ? (
                <ul className="lb-form-notes">
                  <li>自定义对局不进匹配，房主点「开始游戏」才开局。</li>
                  <li>创建后房间出现在客户端里，好友可以通过邀请或房间名加入。</li>
                  <li>带密码的房间只有知道密码的玩家能进。</li>
                </ul>
              ) : (
                <div className="lb-custom-list">
                  {listBusy && !games.length ? <div className="lb-games-empty">正在读取公开的自定义房间…</div> : null}
                  {!listBusy && loaded && !games.length ? <div className="lb-games-empty">暂时没有找到可加入的自定义房间，点「刷新列表」再试。</div> : null}
                  {games.map((game) => (
                    <div key={game.partyId} className="lb-cg">
                      <span>
                        <b>{game.hasPassword ? '🔒 ' : ''}{game.lobbyName}</b>
                        <span> {game.modeLabel}{game.ownerName ? ` · 房主 ${game.ownerName}` : ''}</span>
                      </span>
                      <em>{game.filled}/{game.max || '?'}</em>
                      <button type="button" className={'lb-btn' + (game.full ? ' ghost' : '')} disabled={game.full || !!customBusy} onClick={() => submitJoin(game)}>
                        {game.full ? '已满' : (customBusy === 'join:' + game.partyId ? '加入中…' : '加入')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className={'lb-tiles' + tilesClass}>
            {focus ? tile(focus, true) : <div className="lb-glass lb-games-empty">这个分类当前客户端没有可选模式</div>}
            {others.map((g) => tile(g, false))}
          </div>
        )}
      </div>
    </section>
  )
}
