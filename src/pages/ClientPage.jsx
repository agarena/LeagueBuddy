import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconCheck, IconInfo, IconPlus, IconSearch, IconX } from '../components/Icon.jsx'
import ClientStatsTab from '../components/client/ClientStatsTab.jsx'
import ClientOpggTab from '../components/client/ClientOpggTab.jsx'
import { useShowSummonerName } from '../lib/nameVisibility.js'
import { useClientLink } from '../lib/clientLink.js'
import { useAppSettings } from '../lib/settings.js'
import { loadPlayerSummoners } from '../lib/matchStats.js'
import {
  CLIENT_LOAD_OPTIONS,
  CLIENT_DEFAULT_LOAD,
  ROLE_LABELS,
  ROLE_KEYS,
  formatClock,
  remainingSeconds,
  stageOf,
  currentQueue,
  partyReadySummary,
  turnText,
  timerRatio,
  friendRows,
  filterChampions,
  buildChampionPool,
  buildOpggRoleMap,
  profileIconUrl,
  championIconUrl,
  setIconAssets,
  normalizeRoleKey,
  draftActionKey,
} from '../lib/clientRoom.js'

const POSITION_PATHS = {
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

const POSITION_KEY = { top: 'TOP', jungle: 'JUNGLE', mid: 'MIDDLE', bottom: 'BOTTOM', utility: 'UTILITY' }

function PositionIcon({ role }) {
  const paths = POSITION_PATHS[POSITION_KEY[normalizeRoleKey(role)] || 'TOP']
  return (
    <svg className="cl-role-svg" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" fillRule="evenodd">
        <g fill="currentColor" fillRule="nonzero">
          {paths.map((p, index) => <path key={index} d={p.d} opacity={p.opacity} transform={p.transform} fill="currentColor" />)}
        </g>
      </g>
    </svg>
  )
}

function ChampIcon({ id, size = 36, className = '' }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [id])
  const n = Number(id) || 0
  const url = championIconUrl(n)
  if (!n || !url || failed) {
    return <span className={'cl-champ-fallback ' + className} style={{ width: size, height: size }} aria-hidden="true" />
  }
  return (
    <img
      className={'cl-champ-img ' + className}
      style={{ width: size, height: size }}
      src={url}
      alt=""
      draggable={false}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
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

function banishIcon(list) {
  return (Array.isArray(list) ? list : []).filter((id) => Number(id) > 0)
}

export default function ClientPage({ api, visible = true, connected = false, status = null, collection = null, notify, onOpenStats }) {
  const showName = useShowSummonerName()
  const { settings } = useAppSettings()
  const { gameInfo, gameBusy, onLaunchWeGame, onChooseWeGamePath } = useClientLink()
  const [state, setState] = useState(null)
  const [elevateBusy, setElevateBusy] = useState(false)
  const [busy, setBusy] = useState('')
  const [tickNow, setTickNow] = useState(() => Date.now())
  const [queueKey, setQueueKey] = useState('flex')
  const [invited, setInvited] = useState([])
  const [draftTab, setDraftTab] = useState('pick')
  const [selectedChampionId, setSelectedChampionId] = useState(0)
  const [poolQuery, setPoolQuery] = useState('')
  const [poolRole, setPoolRole] = useState('all')
  const [assets, setAssets] = useState(null)
  const [friendIndex, setFriendIndex] = useState(null)
  const [names, setNames] = useState({})
  const [confirmExit, setConfirmExit] = useState(false)
  const [loadCount, setLoadCount] = useState(() => {
    const n = Number(settings.defaultLoadCount)
    return CLIENT_LOAD_OPTIONS.includes(n) ? n : CLIENT_DEFAULT_LOAD
  })
  const hoverRef = useRef({ key: '', at: 0 })
  const timerRef = useRef({ leftMs: 0, at: 0 })

  const notifySafe = useCallback((text) => { if (text && typeof notify === 'function') notify(text) }, [notify])

  const handleElevate = useCallback(async () => {
    if (!api || typeof api.relaunchElevated !== 'function' || elevateBusy) return
    setElevateBusy(true)
    try {
      const res = await api.relaunchElevated()
      if (res && res.ok === false) {
        notifySafe(res.error || '提权重启失败')
        return
      }
      const result = res && res.data !== undefined ? res.data : res
      if (result && result.ok === false) notifySafe(result.error || '提权重启失败')
    } catch (error) {
      notifySafe((error && error.message) || '提权重启失败')
    } finally {
      setElevateBusy(false)
    }
  }, [api, elevateBusy, notifySafe])

  // 订阅主进程推送的客户端状态
  useEffect(() => {
    if (!api || typeof api.clientGetState !== 'function') return undefined
    let alive = true
    const apply = (res) => {
      if (!alive || !res) return
      const data = res && res.data ? res.data : res
      if (data && typeof data === 'object') setState(data)
    }
    Promise.resolve(api.clientGetState()).then(apply).catch(() => {})
    const off = typeof api.onClientState === 'function' ? api.onClientState((next) => { if (alive && next) setState(next) }) : null
    return () => { alive = false; if (typeof off === 'function') off() }
  }, [api])

  useEffect(() => {
    if (!visible) return undefined
    const id = setInterval(() => setTickNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [visible])

  useEffect(() => {
    if (!visible) return
    setLoadCount((prev) => {
      const n = Number(settings.defaultLoadCount)
      if (CLIENT_LOAD_OPTIONS.includes(n)) return n
      return prev || CLIENT_DEFAULT_LOAD
    })
  }, [visible, settings.defaultLoadCount])

  // 英雄素材 / 好友索引（BP 英雄池与战绩名单用）
  useEffect(() => {
    if (!visible || !api) return undefined
    let alive = true
    if (typeof api.matchAssets === 'function') {
      Promise.resolve(api.matchAssets()).then((res) => {
        if (!alive) return
        const data = res && res.ok ? res.data : null
        if (data) setAssets(data)
      }).catch(() => {})
    }
    if (typeof api.matchFriends === 'function') {
      Promise.resolve(api.matchFriends()).then((res) => {
        if (!alive) return
        const data = res && res.ok ? res.data : null
        const list = data && Array.isArray(data.friends) ? data.friends : []
        const index = {}
        for (const friend of list) {
          if (friend && friend.puuid) index[friend.puuid] = friend
        }
        setFriendIndex(index)
      }).catch(() => {})
    }
    return () => { alive = false }
  }, [visible, api])

  if (assets) setIconAssets(assets)

  const stage = stageOf(state)
  const champSelect = state && state.champSelect ? state.champSelect : null
  const lobby = state && state.lobby ? state.lobby : { exists: false }
  const summoner = state && state.summoner ? state.summoner : null

  // 选人阶段批量读取召唤师名字与头像
  const champPuuids = useMemo(() => {
    if (!champSelect) return ''
    const ids = [...(champSelect.myTeam || []), ...(champSelect.theirTeam || [])].map((m) => m && m.puuid).filter(Boolean)
    return [...new Set(ids)].join(',')
  }, [champSelect])

  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerSummoners !== 'function' || !champPuuids) return undefined
    if (champSelect && champSelect.localMember && champSelect.localMember.puuid && summoner) {
      setNames((prev) => (prev[summoner.puuid] ? prev : { ...prev, [summoner.puuid]: { puuid: summoner.puuid, gameName: summoner.gameName, tagLine: summoner.tagLine, displayName: summoner.gameName ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '', profileIconId: summoner.iconId } }))
    }
    let alive = true
    loadPlayerSummoners(api, { puuids: champPuuids.split(',') })
      .then((data) => { if (alive && data && data.players) setNames((prev) => ({ ...prev, ...data.players })) })
      .catch(() => {})
    return () => { alive = false }
  }, [visible, api, champPuuids, summoner, champSelect])

  // 房间成员的名字 / 头像也加入名字表（选人阶段与战绩卡片兜底用）
  const lobbyMemberKey = useMemo(() => {
    const list = Array.isArray(lobby.members) ? lobby.members : []
    return list.map((m) => `${m.puuid || ''}:${m.name || ''}:${m.iconId || 0}`).join('|')
  }, [lobby.members])
  useEffect(() => {
    const list = Array.isArray(lobby.members) ? lobby.members : []
    if (!list.length) return
    setNames((prev) => {
      let changed = false
      const next = { ...prev }
      for (const member of list) {
        if (!member.puuid || !member.name) continue
        const cur = next[member.puuid]
        if (cur && cur.displayName) continue
        next[member.puuid] = {
          puuid: member.puuid,
          gameName: member.gameName || member.name,
          tagLine: member.tagLine || '',
          displayName: member.name,
          profileIconId: member.iconId || (cur && cur.profileIconId) || 0,
        }
        changed = true
      }
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobbyMemberKey])

  const act = useCallback(async (payload, okText) => {
    if (!api || typeof api.clientAction !== 'function') return null
    if (busy) return null
    setBusy(payload.type)
    try {
      const res = await api.clientAction(payload)
      if (res && res.ok === false) {
        notifySafe(res.error || '操作失败')
        return null
      }
      const result = res && res.data ? res.data : res
      if (result && result.ok === false) {
        notifySafe(result.error || '操作失败')
        return null
      }
      if (okText) notifySafe(okText)
      return result || { ok: true }
    } catch (error) {
      notifySafe((error && error.message) || '操作失败')
      return null
    } finally {
      setBusy('')
    }
  }, [api, busy, notifySafe])

  // 房间编号变化时清空已邀请记录
  useEffect(() => { setInvited([]) }, [lobby.lobbyId, lobby.partyId])

  // 选人本地操作切换时重置选择的英雄
  const localAction = champSelect ? champSelect.localAction : null
  const localKey = draftActionKey(localAction)
  useEffect(() => {
    setSelectedChampionId(localAction && localAction.championId ? Number(localAction.championId) : 0)
    hoverRef.current = { key: '', at: 0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localKey])

  // 退出选人确认弹窗：Esc 关闭
  useEffect(() => {
    if (!confirmExit) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setConfirmExit(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmExit])

  const opggRoleKey = champSelect ? (champSelect.isAram ? 'aram' : 'ranked') : ''
  const opggRoleRef = useRef({ key: '', map: null })
  const [opggRoles, setOpggRoles] = useState(null)

  // BP 英雄池的分路筛选：用 OP.GG 韩服每个英雄的常用分路（同 OP.GG 页数据，读取后缓存）
  useEffect(() => {
    if (!visible || stage !== 'bp' || !opggRoleKey || !api || typeof api.clientOpgg !== 'function') return undefined
    if (opggRoleRef.current.key === opggRoleKey) {
      setOpggRoles(opggRoleRef.current.map)
      return undefined
    }
    let alive = true
    Promise.resolve(api.clientOpgg({ mode: opggRoleKey })).then((res) => {
      if (!alive || !res) return
      const data = res.ok === false ? null : (res.data || res)
      const map = buildOpggRoleMap(data)
      opggRoleRef.current = { key: opggRoleKey, map }
      setOpggRoles(map)
    }).catch(() => {})
    return () => { alive = false }
  }, [visible, stage, opggRoleKey, api])

  const championPool = useMemo(() => buildChampionPool(collection, assets), [collection, assets])
  const championName = useCallback((id) => {
    const n = Number(id) || 0
    if (!n) return ''
    if (assets && assets.champions && assets.champions[n] && assets.champions[n].name) return assets.champions[n].name
    const hit = championPool.find((c) => c.id === n)
    return hit ? hit.name : `英雄 ${n}`
  }, [assets, championPool])

  const filteredPool = useMemo(
    () => filterChampions(championPool, { query: poolQuery, role: poolRole, roleMap: opggRoles }),
    [championPool, poolQuery, poolRole, opggRoles]
  )

  const usedChampions = useMemo(() => {
    const used = new Set()
    if (!champSelect) return used
    banishIcon(champSelect.bans && champSelect.bans.myTeam).forEach((id) => used.add(id))
    banishIcon(champSelect.bans && champSelect.bans.theirTeam).forEach((id) => used.add(id))
    for (const member of [...(champSelect.myTeam || []), ...(champSelect.theirTeam || [])]) {
      if (member.championId) used.add(Number(member.championId))
    }
    for (const action of champSelect.actions || []) {
      if (action.completed && action.championId) used.add(Number(action.championId))
    }
    return used
  }, [champSelect])

  const chooseChampion = useCallback((champId) => {
    if (!champSelect || usedChampions.has(Number(champId))) return
    setSelectedChampionId(Number(champId))
    const action = localAction
    if (!action || !api || typeof api.clientAction !== 'function') return
    const key = `${action.id}:${champId}`
    const now = Date.now()
    if (hoverRef.current.key === key && now - hoverRef.current.at < 250) return
    hoverRef.current = { key, at: now }
    api.clientAction({ type: 'champSelect:hover', actionId: action.id, championId: Number(champId) }).catch(() => {})
  }, [api, champSelect, localAction, usedChampions])

  const commitChampion = useCallback(() => {
    if (!localAction || !selectedChampionId) return
    act({ type: 'champSelect:commit', actionId: localAction.id, championId: selectedChampionId }, localAction.type === 'ban' ? `已禁用 ${championName(selectedChampionId)}` : `已锁定 ${championName(selectedChampionId)}`)
  }, [act, localAction, selectedChampionId, championName])

  if (!state) {
    return (
      <section className="cl-page cl-loading" aria-busy="true">
        <span className="spin" /> 正在读取客户端状态…
      </section>
    )
  }

  /* ---------------- 未连接（管理员权限 / 启动客户端 / 自动检测都收在这一张卡片里） ---------------- */
  if (stage === 'disconnected') {
    const needsElevation = !!(status && status.needsElevation)
    const elevated = status && typeof status.elevated === 'boolean' ? status.elevated : true
    const clientRunning = !!(status && status.clientRunning)
    const checking = !status || status.state === 'connecting'
    const noAdmin = needsElevation || (!!status && !elevated && !status.connected)
    const noClient = !!status && !clientRunning && !status.connected && !needsElevation
    const missingGame = !!(gameInfo && gameInfo.ok === false)
    const known = status && status.known
    const title = checking
      ? '正在自动检测客户端…'
      : noAdmin && noClient
        ? '还差两步，完成后自动进入房间'
        : noAdmin
          ? '需要管理员权限才能读取客户端凭据'
          : noClient
            ? '连接英雄联盟客户端后开始'
            : '已检测到客户端，正在等待连接'
    const desc = checking
      ? '正在后台自动检测英雄联盟客户端与登录状态。检测完成后这里会自动进入房间，不需要任何手动操作。'
      : noAdmin && noClient
        ? '请按下面两步操作：先以管理员权限重启 LeagueBuddy，再启动英雄联盟客户端。完成后这边会自动连接并进入房间。'
        : noAdmin
          ? '客户端正在运行，但读取连接凭据需要管理员权限。按下面步骤以管理员权限重启后会继续自动连接。'
          : noClient
            ? '在 LeagueBuddy 里可以直接创建房间、邀请好友、准备、开始匹配、接受对局，并完成完整的 BP 选人禁用流程。启动并登录客户端后这里会自动就绪。'
            : (known && known.reason) || (status && status.reason) || '正在自动检测英雄联盟客户端与登录状态，连接完成后会自动读取页面数据。'
    let stepNo = 0
    const nextStep = () => String((stepNo += 1)).padStart(2, '0')
    return (
      <section className="cl-page cl-offline">
        <div className="cl-offline-card">
          <div className="cl-eyebrow"><em>01</em> 客户端 · {checking ? '检测中' : '未连接'}</div>
          <h1>{title}</h1>
          <p>{desc}</p>
          {!checking && (noAdmin || noClient) ? (
            <ol className="cl-steps">
              {noAdmin ? (
                <li>
                  <span className="cl-step-no mono">{nextStep()}</span>
                  <div className="cl-step-body">
                    <b>以管理员权限重启</b>
                    <span>重启后 LeagueBuddy 才有权限读取客户端连接信息，重启会自动完成。</span>
                    <button type="button" className="btn primary" disabled={elevateBusy} onClick={handleElevate}>
                      {elevateBusy ? '正在重启…' : '以管理员权限重启'}
                    </button>
                  </div>
                </li>
              ) : null}
              {noClient ? (
                <li>
                  <span className="cl-step-no mono">{nextStep()}</span>
                  <div className="cl-step-body">
                    <b>启动客户端</b>
                    <span>{missingGame ? '还没有找到 WeGame，请先选择 WeGame 的位置，再通过它启动英雄联盟。' : '通过 WeGame 启动英雄联盟并登录到大厅，连上后这里会自动进入房间。'}</span>
                    <div className="cl-step-actions">
                      {missingGame ? (
                        <button type="button" className="btn primary" disabled={gameBusy} onClick={onChooseWeGamePath}>{gameBusy ? '正在处理…' : '选择 WeGame 位置'}</button>
                      ) : (
                        <>
                          <button type="button" className="btn primary" disabled={gameBusy} onClick={onLaunchWeGame}>{gameBusy ? '正在启动…' : '启动客户端'}</button>
                          <button type="button" className="btn ghost" disabled={gameBusy} onClick={onChooseWeGamePath}>选择 WeGame 位置</button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              ) : null}
            </ol>
          ) : null}
          {!checking && !noAdmin && !noClient && known && Array.isArray(known.solutions) && known.solutions.length ? (
            <ul className="cl-offline-solutions">{known.solutions.map((item, index) => <li key={index}>{item}</li>)}</ul>
          ) : null}
          {checking ? <p className="cl-offline-hint">程序会在后台自动检测客户端，启动并登录完成后这里会自动就绪，不需要任何手动操作。</p> : null}
        </div>
      </section>
    )
  }

  /* ---------------- 房间 ---------------- */
  if (stage === 'lobby') {
    const queues = Array.isArray(state.queues) && state.queues.length ? state.queues : []
    const activeKey = lobby.exists ? (lobby.queueKey || queueKey) : queueKey
    const activeQueue = queues.find((q) => q.key === activeKey) || queues[0] || { key: 'flex', name: '灵活组排', mode: '', detail: '', estimate: '' }
    const members = Array.isArray(lobby.members) ? lobby.members : []
    const maxMembers = lobby.exists ? Math.max(1, Number(lobby.maxLobbySize) || 5) : Number(activeQueue.maxParty) || 5
    const localMember = members.find((m) => m.isSelf) || null
    const readyInfo = partyReadySummary(lobby)
    const friends = friendRows(state.friends, lobby)
    const emptySlots = Math.max(0, maxMembers - members.length)

    const onPickQueue = (q) => {
      if (busy) return
      if (lobby.exists && lobby.queueKey === q.key) return
      setQueueKey(q.key)
      if (!lobby.exists) { act({ type: 'lobby:create', queueKey: q.key }, `已在客户端创建${q.name}房间`); return }
      act({ type: 'lobby:create', queueKey: q.key }, `已切换为${q.name}`)
    }
    const onInvite = (friend) => {
      if (busy || !friend || !friend.summonerId) return
      act({ type: 'lobby:invite', summonerId: friend.summonerId }, `已邀请 ${friend.name}`)
        .then((res) => { if (res && res.ok !== false) setInvited((prev) => (prev.includes(friend.summonerId) ? prev : [...prev, friend.summonerId])) })
    }

    return (
      <section className="cl-page cl-lobby">
        <div className="cl-lobby-main">
          <div className="cl-head">
            <div className="cl-eyebrow"><em>01</em> 房间 · {lobby.exists ? '等待队伍' : '选择模式'}</div>
            <h1>{activeQueue.name}</h1>
            <p>{activeQueue.mode}{activeQueue.estimate ? ` · 预计 ${activeQueue.estimate}` : ''}</p>
          </div>

          <div className="cl-queue-cards" role="tablist" aria-label="选择排队模式">
            {queues.map((q, index) => (
              <button
                key={q.key}
                type="button"
                role="tab"
                aria-selected={activeKey === q.key}
                className={'cl-queue-card' + (activeKey === q.key ? ' is-active' : '')}
                disabled={!!busy}
                onClick={() => onPickQueue(q)}
              >
                <span className="cl-queue-index mono">{String(index + 1).padStart(2, '0')}</span>
                <b>{q.name}</b>
                <span>{q.detail}</span>
                <em>{(() => {
                  const list = String(q.detail || '').match(/\d+–\d+|\d+ 人|最多 \d+ 人/)
                  return q.maxParty ? `1–${q.maxParty} 人${q.estimate ? ` · 预计 ${q.estimate}` : ''}` : (list ? list[0] : '')
                })()}</em>
              </button>
            ))}
          </div>
          <p className="cl-queue-note">{activeQueue.detail}{lobby.exists ? (members.length < maxMembers ? ' · 未满员时，匹配开始后会由系统补齐队友' : ' · 队伍已满员') : ' · 选择模式即可在客户端创建房间'}</p>

          {lobby.exists ? (
            <>
              <div className="cl-party-head">
                <b>队伍阵列 <span className="mono">{members.length} / {maxMembers}</span></b>
                <span className="cl-party-ready">{readyInfo.allReady ? '全员已准备' : `${readyInfo.ready} / ${readyInfo.total} 已准备`}</span>
              </div>
              <div className="cl-party-list">
                {members.map((member, index) => {
                  const sm = member.puuid && names[member.puuid] ? names[member.puuid] : null
                  const displayName = member.name || (sm ? `${sm.gameName || ''}${sm.tagLine ? `#${sm.tagLine}` : ''}` : '') || (member.puuid && summoner && member.puuid === summoner.puuid ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : `玩家 ${index + 1}`)
                  return (
                    <div key={(member.puuid || member.summonerId || index) + ''} className={'cl-party-row' + (member.isSelf ? ' is-self' : '')}>
                      <span className="cl-party-idx mono">{String(index + 1).padStart(2, '0')}</span>
                      <Avatar iconId={member.iconId} name={displayName} size={34} />
                      <span className="cl-party-info">
                        <b>{showName ? displayName : '●●●●●●'}{member.isLeader ? <em className="cl-chip is-gold">房主</em> : null}{member.isSelf ? <em className="cl-chip">你</em> : null}</b>
                        <span>{ROLE_LABELS[normalizeRoleKey(member.position)] || '可玩任意位置'}{member.level ? ` · Lv.${member.level}` : ''}</span>
                      </span>
                      <span className={'cl-party-state' + (member.ready !== false ? ' is-ready' : '')}>
                        {member.ready !== false ? <><IconCheck size={11} />已准备</> : '未准备'}
                      </span>
                    </div>
                  )
                })}
                {Array.from({ length: Math.min(emptySlots, 5) }).map((_, i) => (
                  <button key={'slot-' + i} type="button" className="cl-party-row cl-party-empty" onClick={() => { if (!busy) document.getElementById('cl-friends-head')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }} title="在下方好友列表里邀请">
                    <span className="cl-party-idx mono">{String(members.length + i + 1).padStart(2, '0')}</span>
                    <span className="cl-party-invite-ico"><IconPlus size={13} /></span>
                    <span className="cl-party-info">
                      <b>邀请好友加入</b>
                      <span>空位 · 可从下方好友列表邀请在线好友</span>
                    </span>
                    <span className="cl-party-state">邀请</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="cl-no-lobby">
              <IconInfo size={14} />
              <span>当前客户端不在房间里。点上方任意模式即可创建对应房间；创建后可以在下方邀请好友。</span>
            </div>
          )}

          <div className="cl-friends-block">
            <div className="cl-party-head" id="cl-friends-head">
              <b>好友列表 <span className="mono">{friends.filter((f) => f.online).length} 在线 / {friends.length}</span></b>
              <span className="cl-party-ready">在线好友可以直接拉进房间</span>
            </div>
            <div className="cl-friends-list">
              {friends.length ? friends.map((friend) => {
                const canInvite = lobby.exists && friend.online && !friend.inLobby && friend.summonerId && !invited.includes(friend.summonerId) && friend.availability !== 'dnd' && friend.availability !== 'away'
                const label = friend.inLobby ? '已在房间' : invited.includes(friend.summonerId) ? '已邀请' : (!lobby.exists ? '先创建房间' : !friend.online ? '离线' : (friend.availability === 'dnd' || friend.availability === 'away') ? '对局中' : (members.length >= maxMembers ? '房间已满' : '邀请'))
                return (
                  <div key={(friend.puuid || friend.summonerId) + ''} className={'cl-friend-row' + (friend.online ? '' : ' is-offline')}>
                    <Avatar iconId={friend.iconId} name={friend.name} size={30} />
                    <span className="cl-friend-info">
                      <b>{showName ? friend.name : '●●●●●●'}</b>
                      <span>{friend.inLobby ? '已在当前房间' : friend.online ? (friend.inGame ? '对局中' : '在线') : '离线'}</span>
                    </span>
                    <span className={'cl-friend-dot' + (friend.online ? (friend.inGame ? ' is-busy' : ' is-on') : '')} />
                    <button
                      type="button"
                      className="btn ghost cl-friend-invite"
                      disabled={!canInvite || !!busy}
                      onClick={() => onInvite(friend)}
                      title={canInvite ? `邀请 ${friend.name}` : label}
                    >
                      {label}
                    </button>
                  </div>
                )
              }) : <div className="cl-friends-empty">客户端还没有好友列表，或好友列表暂不可用</div>}
            </div>
          </div>
        </div>

        <aside className="cl-lobby-side" aria-label="房间操作">
          <div className="cl-side-art">
            <div className="cl-side-art-glow" aria-hidden="true" />
            <span className="cl-side-art-tag">ROOM · {activeQueue.name}</span>
            <b className="cl-side-art-title">{activeQueue.name}</b>
            <span className="cl-side-art-mode">{activeQueue.mode}</span>
            {summoner ? (
              <div className="cl-side-account">
                <Avatar iconId={summoner.iconId} name={summoner.gameName} size={36} />
                <span>
                  <b>{showName ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '●●●●●●'}</b>
                  <em>{summoner.level ? `Lv.${summoner.level} · ` : ''}{lobby.exists ? `${members.length} / ${maxMembers} 人` : '尚未创建房间'}</em>
                </span>
              </div>
            ) : null}
          </div>
          <div className="cl-side-actions">
            {lobby.exists ? (
              <>
                {!lobby.isLeader ? (
                  <button type="button" className="btn cl-btn-ready" disabled={!!busy} onClick={() => act({ type: 'lobby:ready', ready: !(localMember && localMember.ready !== false) }, localMember && localMember.ready !== false ? '已取消准备' : '已准备')}>
                    {(localMember && localMember.ready !== false) ? '取消准备' : '准备'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="cl-btn-start"
                  disabled={!!busy || !lobby.isLeader || !lobby.canStartActivity}
                  title={!lobby.isLeader ? '只有房主可以开始匹配' : (!lobby.canStartActivity ? '还有队友没有准备好，暂时不能开始' : '开始匹配')}
                  onClick={() => act({ type: 'queue:start' }, `已开始匹配 · ${activeQueue.name}`)}
                >
                  {busy === 'queue:start' ? '正在开始…' : '开始匹配 →'}
                </button>
                {!lobby.isLeader ? (
                  <button type="button" className="btn ghost" disabled={!!busy} onClick={() => act({ type: 'lobby:leave' }, '已离开房间')}>离开房间</button>
                ) : null}
                <p className="cl-side-hint">
                  {lobby.isLeader
                    ? (lobby.canStartActivity ? '你是房主 · 队伍就绪后由你开始匹配' : '等待队伍准备完成（房主离开房间会解散队伍）')
                    : '等待房主开始匹配 · 你可以随时离开房间'}
                </p>
              </>
            ) : (
              <p className="cl-side-hint">选择模式创建房间后，可以邀请好友一起排队。</p>
            )}
          </div>
        </aside>
      </section>
    )
  }

  /* ---------------- 匹配中 ---------------- */
  if (stage === 'searching') {
    const queue = currentQueue(state) || {}
    const members = Array.isArray(lobby.members) ? lobby.members : []
    const startedAt = Number(state.search && state.search.startedAt) || 0
    const elapsed = startedAt ? Math.max(0, (tickNow - startedAt) / 1000) : 0
    return (
      <section className="cl-page cl-search">
        <div className="cl-search-main">
          <div className="cl-head">
            <div className="cl-eyebrow"><em>02</em> 匹配 · 队列中</div>
            <h1>{queue.name || '匹配中'}</h1>
            <p>{queue.mode}{queue.estimate ? ` · 预计 ${queue.estimate}` : ''}</p>
          </div>
          <span className="cl-wait-label">已等待</span>
          <div className="cl-big-clock mono" aria-label="已等待时间">{formatClock(elapsed)}</div>
          {members.length ? (
            <div className="cl-search-party">
              {members.map((member, index) => (
                <span key={(member.puuid || member.summonerId || index) + ''} className="cl-search-member">
                  <Avatar iconId={member.iconId} name={member.name} size={30} />
                  <span>
                    <b>{showName ? (member.name || (member.isSelf && summoner ? summoner.gameName : `玩家 ${index + 1}`)) : '●●●●●●'}</b>
                    <em>{ROLE_LABELS[normalizeRoleKey(member.position)] || (member.ready !== false ? '已准备' : '未准备')}</em>
                  </span>
                </span>
              ))}
            </div>
          ) : null}
          <div className="cl-search-actions">
            <button type="button" className="btn danger cl-cancel-btn" disabled={!!busy} onClick={() => act({ type: 'queue:cancel' }, '已取消匹配')}>
              <IconX size={12} />{busy === 'queue:cancel' ? '正在取消…' : '取消匹配'}
            </button>
            <span className="cl-search-tip"><i className="cl-dot is-teal" />客户端监听正常 · 找到对局后会自动切换到接受界面</span>
          </div>
        </div>
        <div className="cl-search-deco" aria-hidden="true">
          <div className="cl-search-ring">
            <span />
            <b className="mono">{String(Math.floor(elapsed % 60)).padStart(2, '0')}</b>
            <em>秒</em>
          </div>
        </div>
      </section>
    )
  }

  /* ---------------- 找到对局（准备确认） ---------------- */
  if (stage === 'found') {
    const readyCheck = state.readyCheck || {}
    const remain = remainingSeconds(readyCheck.deadlineAt, tickNow)
    const accepted = !!readyCheck.accepted
    const declined = !!readyCheck.declined
    const everyone = readyCheck.state === 'EveryoneReady'
    return (
      <section className="cl-page cl-found">
        <div className="cl-found-main">
          <div className="cl-head">
            <div className="cl-eyebrow"><em>02</em> 匹配 · 对局已找到</div>
            <h1>准备进入 BP</h1>
            <p>请在倒计时结束前接受对局，未接受会退出本次队列。</p>
          </div>
          <div className={'cl-found-panel' + (accepted ? ' is-accepted' : '') + (declined ? ' is-declined' : '')}>
            <div className="cl-ring" style={{ '--p': Math.max(0, Math.min(1, remain / 10)) }}>
              <b className="mono">{remain}</b>
              <span>秒</span>
            </div>
            <div className="cl-found-info">
              <b className="cl-found-title">
                {declined ? '已拒绝本局' : accepted ? (everyone ? '所有人已接受，即将进入 BP' : '已接受 · 等待其他玩家') : '对局已找到！'}
              </b>
              <div className="cl-found-pips" aria-hidden="true">
                {Array.from({ length: 10 }).map((_, index) => {
                  const filled = accepted ? (everyone ? 10 : Math.min(10, 1 + index * 0 + 1)) : 0
                  return <i key={index} className={index < filled ? 'is-on' : ''} />
                })}
              </div>
              <div className="cl-found-actions">
                <button type="button" className="cl-btn-accept" disabled={!!busy || accepted || declined} onClick={() => act({ type: 'ready:accept' }, '已接受对局')}>
                  <IconCheck size={15} />{accepted ? '已接受' : (busy === 'ready:accept' ? '正在接受…' : '接受对局')}
                </button>
                <button type="button" className="btn ghost" disabled={!!busy || declined} onClick={() => act({ type: 'ready:decline' }, '已拒绝对局')}>拒绝</button>
              </div>
              <p className="cl-found-note">{accepted ? '接受成功，客户端会自动进入 BP 选人。' : '倒计时结束后将视为未接受。'}</p>
            </div>
          </div>
        </div>
      </section>
    )
  }

  /* ---------------- 对局中 ---------------- */
  if (stage === 'ingame') {
    const queue = currentQueue(state) || {}
    return (
      <section className="cl-page cl-ingame">
        <div className="cl-offline-card">
          <div className="cl-eyebrow"><em>03</em> 对局 · 进行中</div>
          <h1>对局进行中</h1>
          <p>{queue.name ? `当前对局：${queue.name} · ` : ''}对局结束后会自动进入结算画面；结算后可以回到房间再来一局，或直接查看详细战绩。</p>
          <div className="cl-offline-actions">
            {onOpenStats ? <button type="button" className="btn" onClick={onOpenStats}>查看详细战绩</button> : null}
          </div>
        </div>
      </section>
    )
  }

  /* ---------------- 结算 ---------------- */
  if (stage === 'result') {
    const phase = String(state.phase || '')
    return (
      <section className="cl-page cl-result">
        <div className="cl-offline-card">
          <div className="cl-eyebrow"><em>04</em> 结算 · {phase === 'EndOfGame' ? '对局已结束' : '正在结算'}</div>
          <h1>{phase === 'WaitingForStats' ? '正在读取本局结算数据…' : (phase === 'PreEndOfGame' ? '本局即将结束' : '本局已结束')}</h1>
          <p>可以回到房间再来一局，或者到「战绩」页查看这局的详细战绩。</p>
          <div className="cl-offline-actions">
            <button type="button" className="btn primary" disabled={!!busy} onClick={() => act({ type: 'playAgain' }, '已返回房间')}>{busy === 'playAgain' ? '正在返回…' : '返回房间 / 再来一局'}</button>
            {onOpenStats ? <button type="button" className="btn" onClick={onOpenStats}>查看详细战绩</button> : null}
          </div>
        </div>
      </section>
    )
  }

  /* ---------------- BP 选人 ---------------- */
  if (stage === 'bp') {
    if (!champSelect) {
      return <section className="cl-page cl-loading"><span className="spin" /> 正在进入 BP 选人…</section>
    }
    const myTeam = champSelect.myTeam || []
    const theirTeam = champSelect.theirTeam || []
    const myBans = banishIcon(champSelect.bans && champSelect.bans.myTeam)
    const theirBans = banishIcon(champSelect.bans && champSelect.bans.theirTeam)

    const leftMs = champSelect.timer ? Number(champSelect.timer.leftMs) : 0
    if (champSelect.timer && timerRef.current.leftMs !== leftMs) {
      timerRef.current = { leftMs, at: Date.now() }
    }
    const remainMs = champSelect.timer ? Math.max(0, timerRef.current.leftMs - (tickNow - timerRef.current.at)) : 0
    const secs = champSelect.timer && !champSelect.timer.isInfinite ? Math.ceil(remainMs / 1000) : 0
    const ratio = timerRatio(champSelect.timer)
    const isMyTurn = !!(champSelect.turn && champSelect.turn.isLocal)

    const resolveName = (member, index, enemy) => {
      if (member.puuid) {
        if (summoner && member.puuid === summoner.puuid) return `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}`
        const nm = names[member.puuid]
        if (nm) return nm.displayName || `${nm.gameName || ''}${nm.tagLine ? `#${nm.tagLine}` : ''}` || '玩家'
        const lobbyHit = (lobby.members || []).find((m) => m.puuid === member.puuid)
        if (lobbyHit && lobbyHit.name) return lobbyHit.name
      }
      if (member.puuid) return member.isSelf ? '我' : `玩家 ${index + 1}`
      return enemy ? `敌方 ${index + 1}` : `队友 ${index + 1}`
    }
    const resolveIcon = (member) => {
      if (member.puuid && summoner && member.puuid === summoner.puuid) return summoner.iconId
      if (member.puuid && names[member.puuid] && names[member.puuid].profileIconId) return names[member.puuid].profileIconId
      const lobbyHit = (lobby.members || []).find((m) => m.puuid && m.puuid === member.puuid)
      return lobbyHit ? lobbyHit.iconId : 0
    }
    const memberChampion = (member) => Number(member.revealedChampionId || member.championId || member.pickActionChampionId || member.pickIntentId) || 0
    const memberStatus = (member) => {
      if (member.isLocked) return { key: 'locked', label: '已锁定' }
      if (member.isActing) {
        const type = champSelect.turn && champSelect.turn.type === 'ban' ? '禁用中' : '选择中'
        return { key: 'acting', label: member.isOwn ? type : type }
      }
      if (member.pickIntentId) return { key: 'intent', label: '预选' }
      if (member.pickActionChampionId) return { key: 'hover', label: '预选' }
      return { key: 'waiting', label: '等待' }
    }
    const renderTeamCard = (member, index, enemy) => {
      const name = resolveName(member, index, enemy)
      const cid = memberChampion(member)
      const status = memberStatus({ ...member, isActing: !!member.isActing, isOwn: member.isActing && champSelect.turn && champSelect.turn.type === 'ban' && !member.isSelf })
      const isSelf = !!member.isSelf
      const roleKey = normalizeRoleKey(member.roleKey || member.assignedPosition)
      const acting = !!member.isActing
      return (
        <div key={(member.cellId != null ? member.cellId : index) + ''} className={'cl-team-card' + (isSelf ? ' is-self' : '') + (acting ? ' is-acting' : '') + (enemy ? ' is-enemy' : '')}>
          <span className="cl-team-idx mono">{String(index + 1).padStart(2, '0')}</span>
          {enemy && !member.puuid ? (
            <span className="cl-team-ghost" aria-hidden="true"><PositionIcon role={roleKey} /></span>
          ) : (
            <Avatar iconId={resolveIcon(member)} name={showName ? name : '?'} size={34} />
          )}
          <span className="cl-team-main">
            <b>{enemy && !member.puuid ? `敌方 ${index + 1}` : (showName ? name : '●●●●●●')}{isSelf ? <em className="cl-chip">你</em> : null}</b>
            <span className="cl-team-role"><PositionIcon role={roleKey} />{ROLE_LABELS[roleKey] || member.assignedPositionLabel || '分路未知'}</span>
          </span>
          <span className="cl-team-champ">
            {cid ? <ChampIcon id={cid} size={34} /> : <span className="cl-team-champ-empty"><span className="cl-team-role"><PositionIcon role={roleKey} /></span></span>}
          </span>
          <span className={'cl-team-state is-' + (member.isLocked ? 'locked' : status.key) + (acting ? ' is-acting' : '')}>{status.label}</span>
        </div>
      )
    }

    return (
      <section className="cl-page cl-bp">
        <aside className="cl-bp-col cl-bp-left" aria-label="我方阵容">
          <div className="cl-side-head">
            <b>我方 · 蓝色方</b>
            <span className="cl-side-tag">{champSelect.isAram ? '极地大乱斗' : 'BP 进行中'}</span>
          </div>
          <div className="cl-team-list">{myTeam.map((m, i) => renderTeamCard(m, i, false))}</div>
          <div className="cl-chat">
            <div className="cl-chat-head"><i className="cl-dot is-teal" />队伍聊天<span>即将接入</span></div>
            <div className="cl-chat-body">
              <p>聊天频道将在后续版本接入客户端：届时可以在这里直接接收和发送队伍消息。</p>
            </div>
          </div>
        </aside>

        <div className="cl-bp-center">
          <div className="cl-bp-top">
            <div className="cl-bans" aria-label="我方禁用">
              {Array.from({ length: 5 }).map((_, i) => (
                <span key={'mb-' + i} className={'cl-ban-slot' + (myBans[i] ? ' is-filled' : '')} title={myBans[i] ? `我方禁用：${championName(myBans[i])}` : '我方禁用位'}>
                  {myBans[i] ? <ChampIcon id={myBans[i]} size={26} /> : null}
                </span>
              ))}
              <em>我方禁用</em>
            </div>
            <div className={'cl-bp-clock' + (isMyTurn ? ' is-mine' : '')}>
              <span className="cl-bp-turn">{turnText(champSelect)}</span>
              <b className="mono">{secs}<i>秒</i></b>
              <span className="cl-clock-bar" aria-hidden="true"><i style={{ width: `${Math.round(ratio * 100)}%` }} /></span>
              {champSelect.timer && champSelect.timer.phase === 'FINALIZATION' ? <span className="cl-bp-phase">最终确认阶段</span> : null}
            </div>
            <div className="cl-bans is-enemy" aria-label="敌方禁用">
              <em>敌方禁用</em>
              {Array.from({ length: 5 }).map((_, i) => (
                <span key={'eb-' + i} className={'cl-ban-slot' + (theirBans[i] ? ' is-filled' : '')} title={theirBans[i] ? `敌方禁用：${championName(theirBans[i])}` : '敌方禁用位'}>
                  {theirBans[i] ? <ChampIcon id={theirBans[i]} size={26} /> : null}
                </span>
              ))}
            </div>
          </div>

          <div className="cl-tabs" role="tablist" aria-label="BP 视图">
            <button type="button" role="tab" id="clTabPick" aria-selected={draftTab === 'pick'} className={'cl-tab' + (draftTab === 'pick' ? ' is-active' : '')} onClick={() => setDraftTab('pick')}>英雄选择</button>
            <button type="button" role="tab" id="clTabStats" aria-selected={draftTab === 'stats'} className={'cl-tab' + (draftTab === 'stats' ? ' is-active' : '')} onClick={() => setDraftTab('stats')}>战绩查询</button>
            <button type="button" role="tab" id="clTabOpgg" aria-selected={draftTab === 'opgg'} className={'cl-tab' + (draftTab === 'opgg' ? ' is-active' : '')} onClick={() => setDraftTab('opgg')}>OP.GG</button>
          </div>

          <div className="cl-tab-panel">
            {draftTab === 'pick' ? (
              <div className="cl-pick">
                <div className="cl-pick-top">
                  <div className="cl-pick-selected">
                    {selectedChampionId ? <ChampIcon id={selectedChampionId} size={46} /> : <span className="cl-pick-empty-ico"><IconInfo size={16} /></span>}
                    <span>
                      <b>{selectedChampionId ? championName(selectedChampionId) : (localAction ? (localAction.type === 'ban' ? '选择要禁用的英雄' : '选择要使用的英雄') : '还没轮到你操作')}</b>
                      <em>{localAction ? (localAction.type === 'ban' ? `禁用阶段 · ${turnText(champSelect)}` : `选择阶段 · ${turnText(champSelect)}`) : '可以先看看英雄池；轮到你时这里会出现「禁用 / 锁定」按钮'}</em>
                    </span>
                  </div>
                  <button type="button" className={'cl-commit-btn' + (localAction ? (localAction.type === 'ban' ? ' is-ban' : ' is-pick') : '')} disabled={!localAction || !selectedChampionId || !!busy} onClick={commitChampion}>
                    {localAction ? (localAction.type === 'ban' ? '禁用' : '锁定') : '等待回合'}
                  </button>
                </div>
                <div className="cl-pool-bar">
                  <div className="cl-role-tabs" role="tablist" aria-label="按分路筛选英雄">
                    <button type="button" role="tab" aria-selected={poolRole === 'all'} className={'cl-role-tab' + (poolRole === 'all' ? ' is-active' : '')} onClick={() => setPoolRole('all')}>全部</button>
                    {ROLE_KEYS.map((key) => (
                      <button key={key} type="button" role="tab" aria-selected={poolRole === key} className={'cl-role-tab' + (poolRole === key ? ' is-active' : '')} onClick={() => setPoolRole(key)}>
                        <PositionIcon role={key} />{ROLE_LABELS[key]}
                      </button>
                    ))}
                  </div>
                  <label className="cl-pool-search">
                    <IconSearch size={12} />
                    <input type="search" value={poolQuery} onChange={(event) => setPoolQuery(event.target.value)} placeholder="搜索英雄" aria-label="搜索英雄" />
                  </label>
                </div>
                <div className="cl-pool-grid" role="listbox" aria-label="英雄池">
                  {filteredPool.map((champ) => {
                    const used = usedChampions.has(champ.id)
                    const active = Number(selectedChampionId) === champ.id
                    return (
                      <button
                        key={champ.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={'cl-champ' + (active ? ' is-selected' : '') + (used ? ' is-used' : '')}
                        disabled={used}
                        title={used ? `${champ.name}（已被禁用或选用）` : champ.name}
                        onClick={() => chooseChampion(champ.id)}
                      >
                        <ChampIcon id={champ.id} size={40} />
                        <span>{champ.name}</span>
                      </button>
                    )
                  })}
                  {!filteredPool.length ? <div className="cl-pool-empty">没有找到符合条件的英雄{collection ? '' : '（英雄列表还未读取完成）'}</div> : null}
                </div>
              </div>
            ) : null}
            {draftTab === 'stats' ? (
              <ClientStatsTab
                api={api}
                champSelect={champSelect}
                visible={visible && draftTab === 'stats'}
                assets={assets}
                loadCount={loadCount}
                onLoadCount={setLoadCount}
                friendIndex={friendIndex}
                namesHint={names}
              />
            ) : null}
            {draftTab === 'opgg' ? (
              <ClientOpggTab api={api} assets={assets} champSelect={champSelect} visible={visible && draftTab === 'opgg'} />
            ) : null}
          </div>
        </div>

        <aside className="cl-bp-col cl-bp-right" aria-label="敌方阵容">
          <div className="cl-side-head is-enemy">
            <span className="cl-side-tag">RED SIDE</span>
            <b>敌方 · 红色方</b>
          </div>
          <div className="cl-team-list">{theirTeam.map((m, i) => renderTeamCard(m, i, true))}</div>
          <div className="cl-bp-side-bottom">
            <button type="button" className="btn cl-exit-btn" disabled={!!busy} onClick={() => setConfirmExit(true)}>← 退出选人</button>
            <div className="cl-placeholder-row" aria-label="占位功能">
              {['任务', '对话', '私聊', '语音'].map((label) => (
                <button key={label} type="button" className="cl-placeholder-btn" title={`${label}（占位）`} onClick={() => notifySafe(`占位：正式版接入「${label}」`)}>{label}</button>
              ))}
            </div>
          </div>
        </aside>

        {confirmExit ? (
          <div className="cl-confirm-mask" role="dialog" aria-modal="true" aria-label="退出选人确认">
            <div className="cl-confirm">
              <b>退出当前 BP？</b>
              <p>退出后客户端会离开这次选人（视同秒退），LeagueBuddy 会自动用相同模式重新创建房间，方便你和队友重新开始。</p>
              <div className="cl-confirm-actions">
                <button type="button" className="btn ghost" onClick={() => setConfirmExit(false)}>继续选人</button>
                <button
                  type="button"
                  className="btn danger"
                  disabled={!!busy}
                  onClick={() => { setConfirmExit(false); act({ type: 'champSelect:exit', returnToRoom: true }, '已退出选人，正在回到房间') }}
                >
                  {busy === 'champSelect:exit' ? '正在退出…' : '退出并回房间'}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    )
  }

  return <section className="cl-page cl-loading"><span className="spin" /> 正在同步客户端状态…</section>
}
