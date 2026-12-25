import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadLiveGame, loadPlayerSummoners } from '../lib/matchStats.js'
import {
  CLIENT_DEFAULT_LOAD,
  CLIENT_LOAD_OPTIONS,
  CUSTOM_PRESETS,
  buildVirtualLobby,
  draftActionKey,
  needsModeSwitchConfirm,
  stageOf,
  currentQueue,
  setIconAssets,
  turnText,
} from '../lib/clientRoom.js'
import { useShowSummonerName } from '../lib/nameVisibility.js'
import { useClientLink } from '../lib/clientLink.js'
import { useAppSettings } from '../lib/settings.js'
import DraftScreen from '../client/draft/DraftScreen.jsx'
import ClientPicker from '../components/ClientPicker.jsx'
import IngameScreen from '../client/game/IngameScreen.jsx'
import ResultScreen from '../client/game/ResultScreen.jsx'
import ModeMenu from '../client/modes/ModeMenu.jsx'
import ModeSwitchConfirm from '../client/modes/ModeSwitchConfirm.jsx'
import RoomScreen from '../client/room/RoomScreen.jsx'

// 各阶段在顶栏上的会话状态；null 表示不需要显示
const SESSION_LABELS = {
  lobby: null,
  searching: ['匹配中', 'busy'],
  found: ['等待接受对局', 'danger'],
  bp: ['选人中', 'busy'],
  ingame: ['对局中', 'live'],
  result: ['对局已结束', 'done'],
}

export default function ClientPage({ api, refreshToken = 0, visible = true, connected = false, status = null, collection = null, notify, onOpenStats, onSession, onAutoSwitch }) {
  const showName = useShowSummonerName()
  const { settings, updateSettings } = useAppSettings()
  const { gameInfo, gameBusy, onLaunchWeGame, onChooseWeGamePath } = useClientLink()
  const [state, setState] = useState(null)
  const [elevateBusy, setElevateBusy] = useState(false)
  const [copiedError, setCopiedError] = useState(false)
  const [busy, setBusy] = useState('')
  const [tickNow, setTickNow] = useState(() => Date.now())
  const [pendingModeAction, setPendingModeAction] = useState(null)
  const [invited, setInvited] = useState([])
  const [assets, setAssets] = useState(null)
  const [friendIndex, setFriendIndex] = useState(null)
  const assetsAtRef = useRef(0)
  const friendsAtRef = useRef(0)
  const assetsBusyRef = useRef(false)
  const friendsBusyRef = useRef(false)
  const refreshTokenRef = useRef(refreshToken)
  const [names, setNames] = useState({})
  const [roomRefreshNonce, setRoomRefreshNonce] = useState(0)
  const [loadCount, setLoadCount] = useState(() => {
    const n = Number(settings.defaultLoadCount)
    return CLIENT_LOAD_OPTIONS.includes(n) ? n : CLIENT_DEFAULT_LOAD
  })
  const gameRef = useRef({ snapshot: null, startedAt: 0, queueId: 0, stage: '', notifiedTurn: '', notifiedFound: false })

  const notifySafe = useCallback((text) => { if (text && typeof notify === 'function') notify(text) }, [notify])

  const automation = (settings && settings.automation) || {}
  const onAutomationChange = useCallback((patch) => {
    if (typeof updateSettings !== 'function' || !patch) return
    const current = (settings && settings.automation) || {}
    updateSettings({ automation: { ...current, ...patch } })
  }, [updateSettings, settings])

  const copyStatus = useCallback(async () => {
    const s = status || {}
    const clients = Array.isArray(s.clients) ? s.clients : []
    const text = JSON.stringify({
      time: new Date().toISOString(),
      code: s.code,
      reason: s.reason,
      error: s.error,
      state: s.state,
      clientRunning: s.clientRunning,
      needsElevation: s.needsElevation,
      elevated: s.elevated,
      clients: clients.map((item) => ({
        pid: item.pid,
        port: item.port,
        source: item.source,
        region: item.region,
        account: item.summoner ? `${item.summoner.gameName || ''}#${item.summoner.tagLine || ''}` : '',
      })),
    }, null, 2)
    try {
      if (window.lol && typeof window.lol.copyText === 'function') await window.lol.copyText(text)
      else if (navigator.clipboard) await navigator.clipboard.writeText(text)
      setCopiedError(true)
      setTimeout(() => setCopiedError(false), 1800)
    } catch {
      /* ignore */
    }
  }, [status])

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

  // 每局结束自动同步完成后通知房间角色卡刷新（自己本地立即更新，队友增量拉最新一页）
  useEffect(() => {
    if (!api || typeof api.onMatchAuto !== 'function') return undefined
    const off = api.onMatchAuto((payload) => {
      if (payload && payload.stage === 'auto-sync-done') setRoomRefreshNonce((value) => value + 1)
    })
    return typeof off === 'function' ? off : undefined
  }, [api])

  useEffect(() => {
    if (!visible) return
    setLoadCount((prev) => {
      const n = Number(settings.defaultLoadCount)
      if (CLIENT_LOAD_OPTIONS.includes(n)) return n
      return prev || CLIENT_DEFAULT_LOAD
    })
  }, [visible, settings.defaultLoadCount])

  // 英雄素材 / 好友索引（选人英雄池与战绩名单用）：切回客户端页时 5 分钟内复用已读数据；
  // 顶栏手动刷新时强制重读，请求进行中不重复发
  useEffect(() => {
    if (!visible || !api) return
    const now = Date.now()
    const force = refreshToken !== refreshTokenRef.current
    refreshTokenRef.current = refreshToken
    if (typeof api.matchAssets === 'function' && !assetsBusyRef.current && (force || !assets || now - assetsAtRef.current > 300000)) {
      assetsBusyRef.current = true
      Promise.resolve(api.matchAssets()).then((res) => {
        const data = res && res.ok ? res.data : null
        if (data) {
          assetsAtRef.current = Date.now()
          setAssets(data)
        }
      }).catch(() => {}).finally(() => { assetsBusyRef.current = false })
    }
    if (typeof api.matchFriends === 'function' && !friendsBusyRef.current && (force || !friendIndex || now - friendsAtRef.current > 300000)) {
      friendsBusyRef.current = true
      Promise.resolve(api.matchFriends()).then((res) => {
        const data = res && res.ok ? res.data : null
        const list = data && Array.isArray(data.friends) ? data.friends : []
        const index = {}
        for (const friend of list) {
          if (friend && friend.puuid) index[friend.puuid] = friend
        }
        friendsAtRef.current = Date.now()
        setFriendIndex(index)
      }).catch(() => {}).finally(() => { friendsBusyRef.current = false })
    }
  }, [visible, api, assets, friendIndex, refreshToken])

  if (assets) setIconAssets(assets)

  const stage = stageOf(state)
  const champSelect = state && state.champSelect ? state.champSelect : null
  const lobby = state && state.lobby ? state.lobby : { exists: false }
  const summoner = state && state.summoner ? state.summoner : null
  const queue = currentQueue(state)
  // 对局中 / 结算阶段房间与选人数据已经清空：用阶段切换时记下的队列编号回查这一局的模式
  const lastQueue = (!queue && gameRef.current.queueId)
    ? ((Array.isArray(state && state.queues) ? state.queues : []).find((q) => Number(q.queueId) === Number(gameRef.current.queueId)) || { key: String(gameRef.current.queueId), queueId: gameRef.current.queueId, name: `队列 ${gameRef.current.queueId}` })
    : null
  const sessionQueue = queue || lastQueue
  const localAction = champSelect ? champSelect.localAction : null
  const localKey = draftActionKey(localAction)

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
        const message = res.error || '操作失败'
        notifySafe(message)
        return { ok: false, error: message }
      }
      const result = res && res.data ? res.data : res
      if (result && result.ok === false) {
        const message = result.error || '操作失败'
        notifySafe(message)
        return { ok: false, error: message }
      }
      if (okText && !(result && (result.pending || result.cancelled))) notifySafe(okText)
      return result || { ok: true }
    } catch (error) {
      const message = (error && error.message) || '操作失败'
      notifySafe(message)
      return { ok: false, error: message }
    } finally {
      setBusy('')
    }
  }, [api, busy, notifySafe])

  // 房间编号变化时清空已邀请记录
  useEffect(() => { setInvited([]) }, [lobby.lobbyId, lobby.partyId])

  const queueName = queue ? queue.name : ''
  const queueId = queue ? queue.queueId : 0

  // 阶段变化：记录对局开始时间与阵容快照、更新顶栏会话状态、在需要时提醒并切回客户端页
  useEffect(() => {
    const ref = gameRef.current
    if (stage !== ref.stage) {
      if (stage === 'ingame') {
        // 对局开始时间：先用局内已进行时长倒推，拿不到就按现在算（结算时靠它在归档里找到这一局）
        ref.startedAt = Date.now()
        if (api && typeof api.matchLive === 'function') {
          loadLiveGame(api).then((data) => {
            const t = Number(data && data.game && data.game.time)
            if (Number.isFinite(t) && t > 0) ref.startedAt = Date.now() - t * 1000
          }).catch(() => {})
        }
      }
      if (stage === 'bp' && champSelect) ref.snapshot = { myTeam: champSelect.myTeam || [], theirTeam: champSelect.theirTeam || [] }
      if ((stage === 'bp' && champSelect && champSelect.queueId) || (stage === 'searching' && queueId)) ref.queueId = Number(champSelect && champSelect.queueId) || queueId
      if (stage !== 'found') ref.notifiedFound = false
      if (stage === 'lobby' && !lobby.exists) ref.queueId = 0
      ref.stage = stage
      const session = SESSION_LABELS[stage]
      if (typeof onSession === 'function') onSession(session ? { label: session[0], tone: session[1], stage } : null)
    }
    if (champSelect) ref.snapshot = { myTeam: champSelect.myTeam || [], theirTeam: champSelect.theirTeam || [] }
    if (stage === 'found' && !ref.notifiedFound) {
      ref.notifiedFound = true
      if (api && typeof api.clientNotify === 'function') api.clientNotify({ title: '已找到对局', body: queueName ? `${queueName} · 回到 LeagueBuddy 接受对局` : '回到 LeagueBuddy 接受对局' }).catch(() => {})
      if (typeof onAutoSwitch === 'function') onAutoSwitch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, queueName])

  // 轮到自己禁用 / 选择时提醒一次
  useEffect(() => {
    if (stage !== 'bp' || !localKey) return
    if (gameRef.current.notifiedTurn === localKey) return
    gameRef.current.notifiedTurn = localKey
    const text = turnText(champSelect)
    if (api && typeof api.clientNotify === 'function') api.clientNotify({ title: text, body: queueName || '回到 LeagueBuddy 完成选人' }).catch(() => {})
    if (typeof onAutoSwitch === 'function') onAutoSwitch()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, localKey])

  if (!state) {
    return (
      <section className="cl-page lb-screen lb-center-screen" aria-busy="true">
        <span className="spin" /> 正在读取客户端状态…
      </section>
    )
  }

  /* ---------------- 未连接（管理员权限 / 启动客户端 / 自动检测都收在这一屏） ---------------- */
  if (stage === 'disconnected') {
    const needsElevation = !!(status && status.needsElevation)
    const elevated = status && typeof status.elevated === 'boolean' ? status.elevated : true
    const clientRunning = !!(status && status.clientRunning)
    const checking = !status || status.state === 'connecting'
    const probeFailed = !!(status && status.code === 'PROCESS_PROBE_FAILED')
    const showError = !!(status && (probeFailed || status.error))
    const noAdmin = needsElevation || (!showError && !!status && !elevated && !status.connected)
    const noClient = !!status && !clientRunning && !status.connected && !needsElevation && !showError
    const missingGame = !!(gameInfo && gameInfo.ok === false)
    const known = status && status.known
    const clients = Array.isArray(status && status.clients) ? status.clients : []
    const multipleClients = !checking && clients.length > 1
    const title = checking
      ? '正在自动检测客户端…'
      : noAdmin && noClient
        ? '还差两步，完成后自动进入房间'
        : multipleClients
          ? '检测到多个英雄联盟客户端'
          : showError
            ? (known && known.title) || '连接客户端失败'
            : noAdmin
              ? '需要管理员权限才能读取客户端凭据'
              : noClient
                ? '连接英雄联盟客户端后开始'
                : '已检测到客户端，正在等待连接'
    const desc = checking
      ? '正在后台自动检测英雄联盟客户端与登录状态。检测完成后这里会自动进入房间，不需要任何手动操作。'
      : noAdmin && noClient
        ? '请按下面两步操作：先以管理员权限重启 LeagueBuddy，再启动英雄联盟客户端。完成后这边会自动连接并进入房间。'
        : multipleClients
          ? '同时有多个客户端在运行，点击下方列表里要连接的一个即可。'
          : showError
            ? (status && status.reason) || (known && known.reason) || '连接客户端失败，请稍后重试或复制错误信息发给开发者。'
            : noAdmin
              ? '客户端正在运行，但读取连接凭据需要管理员权限。按下面步骤以管理员权限重启后会继续自动连接。'
              : noClient
                ? '在 LeagueBuddy 里可以直接创建房间、邀请好友、准备、开始匹配、接受对局，并完成完整的选人禁用流程。启动并登录客户端后这里会自动就绪。'
                : (known && known.reason) || (status && status.reason) || '正在自动检测英雄联盟客户端与登录状态，连接完成后会自动读取页面数据。'
    let stepNo = 0
    const nextStep = () => String((stepNo += 1)).padStart(2, '0')
    const steps = [
      noAdmin ? (
        <li key="admin" className="is-admin lb-step">
          <em>STEP {nextStep()}</em>
          <b>以管理员权限重启</b>
          <p>重启后 LeagueBuddy 才有权限读取客户端连接信息，重启会自动完成。</p>
          <button type="button" className="lb-btn lb-btn-gold" disabled={elevateBusy} onClick={handleElevate}>
            {elevateBusy ? '正在重启…' : '以管理员权限重启'}
          </button>
        </li>
      ) : null,
      noClient ? (
        <li key="launch" className="is-launch lb-step">
          <em>STEP {nextStep()}</em>
          <b>启动客户端</b>
          <p>{missingGame ? '还没有找到 WeGame，请先选择 WeGame 的位置，再通过它启动英雄联盟。' : '通过 WeGame 启动英雄联盟并登录到大厅，连上后这里会自动进入房间。'}</p>
          {missingGame ? (
            <button type="button" className="lb-btn lb-btn-gold" disabled={gameBusy} onClick={onChooseWeGamePath}>{gameBusy ? '正在处理…' : '选择 WeGame 位置'}</button>
          ) : (
            <button type="button" className="lb-btn lb-btn-gold" disabled={gameBusy} onClick={onLaunchWeGame}>{gameBusy ? '正在启动…' : '启动客户端'}</button>
          )}
        </li>
      ) : null,
    ]
    return (
      <section className="cl-page lb-screen">
        <div className="lb-off">
          <div className="lb-off-col">
            <span className="lb-pill"><i />客户端 · {checking ? '检测中' : '未连接'}</span>
            <h1>{title}</h1>
            <p>{desc}</p>
            {!checking && showError ? (
              <div className="lb-off-error">
                {status.error ? <pre>{status.error}</pre> : null}
                <div className="lb-off-error-actions">
                  <button type="button" className="lb-btn" onClick={copyStatus}>{copiedError ? '已复制错误信息' : '复制错误信息'}</button>
                </div>
              </div>
            ) : null}
            {multipleClients ? <ClientPicker clients={clients} api={api} /> : null}
            {!checking && (noAdmin || noClient) ? (
              <ol className={'lb-off-steps' + ((noAdmin ? 1 : 0) + (noClient ? 1 : 0) === 1 ? ' single' : '')}>{steps}</ol>
            ) : null}
            {!checking && !noAdmin && !noClient && known && Array.isArray(known.solutions) && known.solutions.length ? (
              <ul className="lb-off-solutions">{known.solutions.map((item, index) => <li key={index}>{item}</li>)}</ul>
            ) : null}
            {checking ? <p className="lb-off-hint">程序会在后台自动检测客户端，启动并登录完成后这里会自动就绪，不需要任何手动操作。</p> : null}
          </div>
        </div>
      </section>
    )
  }

  /* ---------------- 房间：始终显示房间；没有真实房间时使用自己的虚拟座位。
     匹配中与找到对局也在房间里完成：按钮变成计时 / 取消，找到对局时弹接受提醒 ---------------- */
  if (stage === 'lobby' || stage === 'searching' || stage === 'found') {
    const flowLocked = stage !== 'lobby'
    const queues = Array.isArray(state.queues) && state.queues.length ? state.queues : []
    const groups = Array.isArray(state.queueGroups) && state.queueGroups.length ? state.queueGroups : []
    // 模式目录的来源与读取结果：读不到客户端列表时选模式页要明示当前显示的是内置模式
    const queueCatalog = state.queueCatalog && typeof state.queueCatalog === 'object' ? state.queueCatalog : null
    const actualLobby = lobby.exists ? lobby : null
    const roomLobby = actualLobby || buildVirtualLobby(summoner)
    const members = Array.isArray(roomLobby.members) ? roomLobby.members : []
    const localMember = members.find((m) => m.isSelf) || null
    const friends = Array.isArray(state.friends) ? state.friends : []
    const findQueue = (predicate) => queues.find(predicate) || null
    const activeQueue = actualLobby
      ? (queue || findQueue((q) => q.key === roomLobby.queueKey) || null)
      : null
    const maxMembers = actualLobby
      ? Math.max(1, Number(roomLobby.maxLobbySize) || (activeQueue ? Number(activeQueue.maxParty) || 5 : 5))
      : 5
    const runModeAction = async (payload, okText) => {
      const res = await act(payload, okText)
      return res
    }
    const requestModeAction = (payload, okText, label) => {
      if (needsModeSwitchConfirm({ lobby: roomLobby, members })) {
        setPendingModeAction({ payload, okText, label })
        return { ok: true, pending: true }
      }
      return runModeAction(payload, okText)
    }
    const onPickQueue = (q) => {
      if (busy || !q || q.available === false) return
      if (q.buildable === false) return { ok: false, error: '这个模式暂未支持建房，后续测试通过后会开放' }
      if (q.action === 'custom') {
        const preset = q.preset || 'practice'
        return requestModeAction({ type: 'lobby:createCustom', preset, name: q.name || '训练模式', replace: !!actualLobby }, `已在客户端创建「${q.name || '训练模式'}」`, q.name || '训练模式')
      }
      if (actualLobby && !actualLobby.isCustom && Number(actualLobby.queueId) === Number(q.queueId)) return { ok: true }
      return requestModeAction({ type: 'lobby:create', queueKey: q.key, queueId: q.queueId, replace: !!actualLobby }, actualLobby ? `已切换为「${q.name}」` : `已在客户端创建「${q.name}」房间`, q.name)
    }
    const onCreateCustom = (payload) => {
      const p = payload || {}
      const preset = CUSTOM_PRESETS.find((item) => item.key === p.preset) || CUSTOM_PRESETS[0]
      return requestModeAction(
        { type: 'lobby:createCustom', preset: preset.key, name: p.name || preset.name, password: p.password || '', replace: !!actualLobby },
        `已创建自定义对局「${p.name || preset.name}」`,
        p.name || preset.name
      )
    }
    const onFillBots = async () => {
      const res = await act({ type: 'lobby:fillBots' }, '')
      if (res && res.ok !== false && res.message) notifySafe(res.message)
      return res
    }
    const onListCustomGames = () => act({ type: 'customGames:list' })
    const onJoinCustom = (payload) => {
      const p = payload || {}
      return requestModeAction(
        { type: 'customGames:join', partyId: p.partyId, password: p.password || '', replace: !!actualLobby },
        `正在加入「${p.name || '自定义对局'}」`,
        p.name || '自定义对局'
      )
    }
    const onInvite = (friend) => {
      if (busy || flowLocked || !actualLobby || (!activeQueue && !actualLobby.isCustom) || !friend || !friend.summonerId) return
      act({ type: 'lobby:invite', summonerId: friend.summonerId }, `已邀请 ${friend.name}`)
        .then((res) => { if (res && res.ok !== false) setInvited((prev) => (prev.includes(friend.summonerId) ? prev : [...prev, friend.summonerId])) })
    }
    const renderModeMenu = (close) => (
      <ModeMenu
        queues={queues}
        groups={groups}
        queueCatalog={queueCatalog}
        activeQueue={activeQueue}
        lobby={roomLobby}
        members={members}
        maxMembers={maxMembers}
        busy={busy}
        onPickQueue={onPickQueue}
        onRefreshQueues={() => act({ type: 'queues:refresh' }) }
        onCreateCustom={onCreateCustom}
        onListCustomGames={onListCustomGames}
        onJoinCustom={onJoinCustom}
        onClose={close}
      />
    )
    return (
      <>
        <RoomScreen
          api={api}
          visible={visible}
          lobby={roomLobby}
          summoner={summoner}
          showName={showName}
          assets={assets}
          members={members}
          maxMembers={maxMembers}
          activeQueue={activeQueue}
          localMember={localMember}
          busy={busy}
          friends={friends}
          invited={invited}
          onInvite={onInvite}
          automation={automation}
          onAutomationChange={onAutomationChange}
          autoStartPause={state.autoStartPause || null}
          refreshNonce={roomRefreshNonce}
          renderModeMenu={renderModeMenu}
          onFillBots={onFillBots}
          onLeave={() => act({ type: 'lobby:leave' }, '已离开房间')}
          onReady={() => act({ type: 'lobby:ready', ready: !(localMember && localMember.ready !== false) }, localMember && localMember.ready !== false ? '已取消准备' : '已准备')}
          onStart={() => act({ type: 'queue:start' }, actualLobby && actualLobby.isCustom ? '已开始自定义对局，正在进入选人' : `已开始匹配 · ${activeQueue ? activeQueue.name : ''}`)}
          onOpenStats={onOpenStats}
          modeLocked={flowLocked}
          search={stage === 'searching' ? { searching: true, elapsedSec: Math.max(0, (tickNow - (Number(state.search && state.search.startedAt) || 0)) / 1000) } : null}
          readyCheck={stage === 'found' ? (state.readyCheck || {}) : null}
          tickNow={tickNow}
          onCancelMatch={() => act({ type: 'queue:cancel' }, '已取消匹配')}
          onAccept={() => act({ type: 'ready:accept' }, '已接受对局')}
          onDecline={() => act({ type: 'ready:decline' }, state.readyCheck && state.readyCheck.accepted ? '已取消接受并拒绝对局' : '已拒绝对局')}
        />
        {pendingModeAction ? (
          <ModeSwitchConfirm
            label={pendingModeAction.label}
            busy={busy}
            onCancel={() => setPendingModeAction(null)}
            onConfirm={async () => {
              const pending = pendingModeAction
              setPendingModeAction(null)
              await runModeAction(pending.payload, pending.okText)
            }}
          />
        ) : null}
      </>
    )
  }

  /* ---------------- 对局中 ---------------- */
  if (stage === 'ingame') {
    return (
      <IngameScreen
        api={api}
        visible={visible}
        queue={sessionQueue}
        snapshot={gameRef.current.snapshot}
        startedAt={gameRef.current.startedAt}
        showName={showName}
        assets={assets}
        onOpenStats={onOpenStats}
      />
    )
  }

  /* ---------------- 结算 ---------------- */
  if (stage === 'result') {
    return (
      <ResultScreen
        api={api}
        visible={visible}
        phase={String(state.phase || '')}
        startedAt={gameRef.current.startedAt}
        queueId={gameRef.current.queueId || 0}
        summoner={summoner}
        showName={showName}
        assets={assets}
        queue={queue}
        busy={busy}
        onPlayAgain={() => act({ type: 'playAgain' }, '已返回房间')}
        onOpenStats={onOpenStats ? () => onOpenStats() : null}
      />
    )
  }

  /* ---------------- 选人 ---------------- */
  if (stage === 'bp') {
    if (!champSelect) {
      return <section className="cl-page lb-screen lb-center-screen"><span className="spin" /> 正在进入选人…</section>
    }
    return (
      <DraftScreen
        api={api}
        visible={visible}
        state={state}
        champSelect={champSelect}
        lobby={lobby}
        queue={queue}
        showName={showName}
        assets={assets}
        collection={collection}
        busy={busy}
        tickNow={tickNow}
        loadCount={loadCount}
        onLoadCount={setLoadCount}
        namesHint={names}
        friendIndex={friendIndex}
        act={act}
        onOpenStats={onOpenStats}
      />
    )
  }

  return <section className="cl-page lb-screen lb-center-screen"><span className="spin" /> 正在同步客户端状态…</section>
}
