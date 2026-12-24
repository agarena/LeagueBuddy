// 选人（BP）：顶栏禁用位与倒计时 → 真实顺序条 → 我方队员卡与页签面板（英雄池 / 战绩查询 / OP.GG）→ 敌方队员卡、速览与退出选人。
// 大乱斗沿用同一套框架：禁用区与顺序条换成说明，备选池页签换公共备选池大卡。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconArrowLeft } from '../../components/Icon.jsx'
import { ROLE_LABELS, aramBenchView, benchAvailability, buildChampionPool, buildOpggRoleMap, draftActionKey, filterChampions, normalizeRoleKey, turnText } from '../../lib/clientRoom.js'
import { ChampIcon, Splash, artChampionFor, championNameOf, splitDisplayName } from '../ui.jsx'
import { ChampionPool, OpggMini, PlayerCard, TeamChat } from './DraftParts.jsx'
import OpggTab from './OpggTab.jsx'
import ChampionBench from './ChampionBench.jsx'
import StatsTab from './StatsTab.jsx'
import { buildRatingLines } from '../../lib/ratingPreset.js'
import { opggPositionOf, pctTextOf, tierNumOf, useDraftPlayers, useIngameParty, useOpgg } from './useDraftData.js'
import { squadOf } from '../../lib/squad.js'

const TIER_LABEL = { 1: 'T1', 2: 'T2', 3: 'T3', 4: 'T4' }
const pos = (list) => (Array.isArray(list) ? list : []).filter((id) => Number(id) > 0).map(Number)
const tierClass = (num) => 't' + Math.max(1, Math.min(Number(num) || 4, 4))

// 大乱斗「备选池」页签：公共备选池，大图标大卡片；点一个直接锁定 / 换上，原英雄回池
function AramPool({ view, assets, opggData, busy, currentId, selectedId, availability, onPick }) {
  const ids = Array.isArray(view.ids) ? view.ids : []
  return (
    <>
      <div className="d-bar">
        <span className="d-bar-title">公共备选池</span>
        <span className="d-bar-chip">{ids.length} 个英雄</span>
        <span className="d-bar-chip dim">所有人通用</span>
        <span className="d-bar-hint">{view.mode === 'pick' ? '系统发牌：点一个直接锁定' : '选定一个英雄后，其余英雄都会进入这里 · 点一个直接换上'}</span>
      </div>
      <div className="d-aram-panel">
        <div className="d-bgrid aram">
          {ids.map((championId) => {
            const avail = view.mode === 'pick' ? 'available' : availability(championId)
            const name = championNameOf(assets, championId) || `英雄 ${championId}`
            const entry = assets && assets.champions ? assets.champions[championId] : null
            const rolePos = opggData ? opggPositionOf(opggData, championId, 'all') : null
            const tier = rolePos ? tierNumOf(rolePos) : 0
            const title = avail === 'available' ? `点击${view.mode === 'pick' ? '锁定' : '换上'} ${name}` : `${name}（${avail === 'locked' ? '不可换' : '等待可换人'}）`
            const active = Number(championId) === Number(selectedId) || Number(championId) === Number(currentId)
            return (
              <button
                key={championId}
                type="button"
                className={'d-bslot' + (active ? ' sel' : '')}
                title={title}
                disabled={avail !== 'available' || !!busy}
                onClick={() => onPick(championId)}
              >
                {rolePos && tier ? <span className={'d-tier ' + tierClass(tier) + ' bslot-tier'}>{rolePos.tier || TIER_LABEL[tier] || '—'}</span> : null}
                <ChampIcon id={championId} size={null} />
                <b>{name}</b>
                <span className="tt">{entry && entry.title && entry.title !== name ? entry.title : (rolePos ? ROLE_LABELS[normalizeRoleKey(rolePos.role)] || '' : '')}</span>
              </button>
            )
          })}
          {!ids.length ? <div className="d-pool-empty">{view.hint || '暂无备选英雄'}</div> : null}
        </div>
      </div>
    </>
  )
}

export default function DraftScreen({
  api, visible, state, champSelect, lobby, queue, showName, assets, collection, busy, tickNow, loadCount, onLoadCount, namesHint, friendIndex, act, onOpenStats,
}) {
  const myTeam = champSelect.myTeam || []
  const theirTeam = champSelect.theirTeam || []
  const myBans = pos(champSelect.bans && champSelect.bans.myTeam)
  const theirBans = pos(champSelect.bans && champSelect.bans.theirTeam)
  const actions = Array.isArray(champSelect.actions) ? champSelect.actions : []
  const isAram = !!champSelect.isAram
  const localAction = champSelect.localAction || null
  const localMember = champSelect.localMember || myTeam.find((m) => m.isSelf) || null
  const mode = isAram ? 'aram' : 'ranked'

  const players = useDraftPlayers({ api, visible, champSelect, namesHint, count: loadCount })
  const opgg = useOpgg({ api, visible, active: true, mode })
  const partyState = useIngameParty({ api, visible })
  const roleMap = useMemo(() => buildOpggRoleMap(opgg.data), [opgg.data])
  const championPool = useMemo(() => buildChampionPool(collection, assets), [collection, assets])
  const aram = useMemo(() => (isAram ? aramBenchView(champSelect) : null), [isAram, champSelect])
  const partyPuuids = useMemo(() => new Set((Array.isArray(lobby.members) ? lobby.members : []).map((m) => m.puuid).filter(Boolean)), [lobby.members])
  const squads = useMemo(() => {
    const out = {}
    const ally = partyState && partyState.ally && typeof partyState.ally === 'object' ? partyState.ally : null
    if (ally) {
      for (const [puuid, group] of Object.entries(ally)) {
        const squad = squadOf(group)
        if (squad) out[puuid] = squad
      }
    }
    if (!Object.keys(out).length) {
      const roomTeam = myTeam.map((m) => m && m.puuid).filter((puuid) => puuid && partyPuuids.has(puuid))
      if (roomTeam.length >= 2) {
        const squad = squadOf({ id: 1, kind: 'party', size: roomTeam.length })
        for (const puuid of roomTeam) out[puuid] = squad
      }
    }
    return out
  }, [partyState, partyPuuids, myTeam])

  const [tab, setTab] = useState('pool')
  const [poolQuery, setPoolQuery] = useState('')
  const [poolRole, setPoolRole] = useState('all')
  const [hoverId, setHoverId] = useState(0)
  const [selectedChampionId, setSelectedChampionId] = useState(0)
  const [confirmExit, setConfirmExit] = useState(false)
  const hoverRef = useRef({ key: '', at: 0 })
  const timerRef = useRef({ leftMs: 0, at: 0 })
  const ratingKeyRef = useRef('')
  const ratingStartedRef = useRef({ key: '', at: 0 })

  const localKey = draftActionKey(localAction)
  useEffect(() => {
    setSelectedChampionId(localAction && localAction.championId ? Number(localAction.championId) : 0)
    hoverRef.current = { key: '', at: 0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localKey])

  useEffect(() => {
    if (!confirmExit) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setConfirmExit(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmExit])

  const usedChampions = useMemo(() => {
    const used = new Set([...myBans, ...theirBans])
    for (const member of [...myTeam, ...theirTeam]) if (Number(member.championId) > 0) used.add(Number(member.championId))
    for (const action of actions) if (action.completed && Number(action.championId) > 0) used.add(Number(action.championId))
    return used
  }, [myBans, theirBans, myTeam, theirTeam, actions])

  const filteredPool = useMemo(
    () => filterChampions(championPool, { query: poolQuery, role: poolRole, roleMap }),
    [championPool, poolQuery, poolRole, roleMap]
  )

  // 上等马：选人阶段队友战绩加载完成后自动发一次到队伍聊天（阿卡丽 rating 预设，默认开启）
  useEffect(() => {
    if (!visible || !champSelect || !champSelect.active) return
    const room = String(champSelect.chatRoom || '')
    if (!room) return
    const key = `${room}|${Number(champSelect.queueId) || 0}`
    if (ratingKeyRef.current === key) return
    const teammates = (Array.isArray(champSelect.myTeam) ? champSelect.myTeam : []).filter((m) => m && !m.isSelf && m.puuid)
    if (!teammates.length) return
    if (!ratingStartedRef.current || ratingStartedRef.current.key !== key) {
      ratingStartedRef.current = { key, at: Date.now() }
    }
    const allSettled = teammates.every((m) => Object.prototype.hasOwnProperty.call(players.summaries, m.puuid))
    if (!allSettled && Date.now() - ratingStartedRef.current.at < 8000) return
    ratingKeyRef.current = key
    const lines = buildRatingLines({
      players: teammates.map((member, index) => {
        const info = players.names && players.names[member.puuid] ? players.names[member.puuid] : null
        const display = players.nameOf(member, index)
        const tagMatch = display.match(/#([^#]+)$/)
        return {
          puuid: member.puuid,
          gameName: (info && info.gameName) || display.replace(/#[^#]*$/, ''),
          tagLine: (info && info.tagLine) || (tagMatch ? tagMatch[1] : ''),
          championId: Number(member.revealedChampionId || member.championId || member.pickIntentId || 0) || 0,
          stats: players.summaries[member.puuid] ? players.summaries[member.puuid].stats : null,
        }
      }),
      assets,
    })
    if (!lines.length) return
    const text = lines.join('\n')
    if (api && typeof api.clientAction === 'function') {
      api.clientAction({ type: 'chat:send', text }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, champSelect, players, assets, api, tickNow])

  const chooseChampion = useCallback((champId) => {
    const id = Number(champId) || 0
    if (!id) return
    if (isAram) {
      if (aram && aram.mode === 'pick' && !aram.ids.includes(id)) return
      if (!localAction || localAction.type !== 'pick' || localAction.completed) return
      const name = championNameOf(assets, id)
      setSelectedChampionId(id)
      setHoverId(id)
      act({ type: 'champSelect:benchPick', actionId: localAction.id, championId: id, complete: true, actionType: 'pick' }, `已锁定 ${name}`)
      return
    }
    if (usedChampions.has(id)) return
    setSelectedChampionId(id)
    setHoverId(id)
    if (!localAction || !api || typeof api.clientAction !== 'function') return
    const key = `${localAction.id}:${id}`
    const now = Date.now()
    if (hoverRef.current.key === key && now - hoverRef.current.at < 250) return
    hoverRef.current = { key, at: now }
    api.clientAction({ type: 'champSelect:hover', actionId: localAction.id, championId: id }).catch(() => {})
  }, [api, localAction, usedChampions, isAram, aram, act, assets])

  const chooseAramBench = useCallback((champId) => {
    const id = Number(champId) || 0
    if (!id || !aram || busy) return
    const name = championNameOf(assets, id) || `英雄 ${id}`
    if (aram.mode === 'pick' || aram.mode === 'pick-any') {
      if (aram.actionId === null || aram.actionId === undefined) return
      setSelectedChampionId(id)
      setHoverId(id)
      act({ type: 'champSelect:benchPick', actionId: aram.actionId, championId: id, complete: true, actionType: 'pick' }, `已锁定 ${name}`)
      return
    }
    if (aram.mode !== 'swap') return
    if (benchAvailability(champSelect, id) !== 'available') return
    setSelectedChampionId(id)
    setHoverId(id)
    act({ type: 'champSelect:benchSwap', championId: id }, `已切换为 ${name}`)
  }, [aram, busy, assets, act, champSelect])

  const commitChampion = useCallback(() => {
    if (!localAction || !selectedChampionId) return
    const name = championNameOf(assets, selectedChampionId)
    act(
      { type: 'champSelect:commit', actionId: localAction.id, championId: selectedChampionId, actionType: localAction.type },
      localAction.type === 'ban' ? `已禁用 ${name}` : `已锁定 ${name}`
    )
  }, [act, localAction, selectedChampionId, assets])

  const sendChat = useCallback((text) => {
    act({ type: 'chat:send', text })
  }, [act])

  const openPlayerStats = useCallback((member, index) => {
    if (typeof onOpenStats !== 'function' || !member || !member.puuid) return
    const info = players.names && players.names[member.puuid] ? players.names[member.puuid] : null
    const full = players.nameOf(member, index)
    const { base, tag } = splitDisplayName(full)
    onOpenStats({
      puuid: member.puuid,
      isSelf: !!(member.isSelf || (localMember && member.puuid === localMember.puuid)),
      gameName: (info && info.gameName) || base,
      tagLine: (info && info.tagLine) || tag,
      profileIconId: players.iconOf(member),
      mode: 'all',
      gameId: null,
    })
  }, [onOpenStats, players, localMember])

  /* ---------- 倒计时与顺序 ---------- */
  const timer = champSelect.timer || null
  const leftMs = timer ? Number(timer.leftMs) : 0
  if (timer && timerRef.current.leftMs !== leftMs) timerRef.current = { leftMs, at: tickNow }
  const remainMs = timer ? Math.max(0, timerRef.current.leftMs - (tickNow - timerRef.current.at)) : 0
  const secs = timer && !timer.isInfinite ? Math.ceil(remainMs / 1000) : 0
  const current = actions.find((a) => a.isInProgress) || null
  const mine = !!(current && current.isLocal)
  const allDone = actions.length > 0 && actions.every((a) => a.completed)
  const phaseLabel = timer && timer.phase === 'FINALIZATION' ? '最终确认阶段' : allDone ? '阵容已确定' : isAram ? '随机分配' : current ? (current.type === 'ban' ? '禁用阶段' : '选择阶段') : '等待选人开始'
  const turnInfo = turnText(champSelect)
  const roundText = isAram && !(champSelect.turn && champSelect.turn.active) ? '等待系统分配英雄…' : (allDone ? '已锁定，等待其他玩家' : turnInfo)
  const pickNo = (index) => actions.slice(0, index).filter((a) => a.type !== 'ban').length + 1

  /* ---------- 舞台 ---------- */
  const selfPicked = Number((localMember && (localMember.revealedChampionId || localMember.championId)) || (mine && current && current.championId)) || 0
  const aramCurrent = isAram ? Number(champSelect.currentChampion || (localMember && localMember.championId) || 0) : 0
  const stageChampion = ((mine && selectedChampionId) || selfPicked || aramCurrent || 0) || 0
  const myRole = normalizeRoleKey(localMember && (localMember.roleKey || localMember.assignedPosition))
  const roleLabel = ROLE_LABELS[myRole] || ''
  const stagePos = stageChampion ? opggPositionOf(opgg.data, stageChampion, myRole || 'all') : null
  const stageTier = stagePos ? tierNumOf(stagePos) : 0
  const stageEntry = stageChampion && assets && assets.champions ? assets.champions[stageChampion] : null
  const stageName = stageChampion ? championNameOf(assets, stageChampion) : ''
  const stageTitle = stageEntry && stageEntry.title
    ? String(stageEntry.title)
    : (stageEntry && Array.isArray(stageEntry.roles) && stageEntry.roles.length
      ? stageEntry.roles.map((r) => ROLE_LABELS[normalizeRoleKey(r)] || r).filter(Boolean).join(' / ')
      : '')
  const actType = localAction ? localAction.type : null
  const activeAction = localAction && !localAction.completed ? localAction : null
  const fallbackArt = artChampionFor((queue && queue.group) || 'sr', assets)
  const queueName = (queue && queue.name) || ''
  const tabNote = tab === 'opgg'
    ? (isAram ? '大乱斗暂无独立数据 · 沿用韩服排位梯队' : `韩服 · ${queueName || '排位'} · 来源 OP.GG`)
    : tab === 'stats'
      ? '战绩来源：本机归档 + OP.GG'
      : (isAram ? '大乱斗 · 随机分配' : '点英雄看原画与 OP.GG 数据')

  const stageHint = isAram
    ? (aram && aram.mode === 'swap' ? '点下方公共备选池里的英雄直接换上' : (aram && aram.hint ? aram.hint : '等待系统分配英雄…'))
    : activeAction
      ? `轮到你${actType === 'ban' ? '禁用' : '选择'} · 点下方英雄再${actType === 'ban' ? '禁用' : '锁定'}`
      : (mine ? '正在为你选择…' : (timer && timer.phase === 'FINALIZATION' ? '阵容确认中…' : roundText))

  const stageButton = !isAram && activeAction ? (
    <button
      type="button"
      className={'lb-b2 lb-b2-gold' + (actType === 'ban' ? ' ban' : '')}
      disabled={!selectedChampionId || !!busy}
      onClick={commitChampion}
    >
      {busy === 'champSelect:commit' ? '提交中…' : selectedChampionId
        ? `${actType === 'ban' ? '禁用' : '锁定'} ${championNameOf(assets, selectedChampionId) || ''}`
        : (actType === 'ban' ? '禁用' : '锁定')}
    </button>
  ) : null

  const renderBanSlots = (list) => (
    <div className="d-banslots">
      {Array.from({ length: 5 }).map((_, i) => (
        <span
          key={'ban-' + i}
          className={'d-banslot' + (list[i] ? ' has' : '') + (list[i] ? '' : ' empty')}
          title={list[i] ? `${list[i]} ${championNameOf(assets, list[i])}` : '禁用位'}
        >
          {list[i] ? <ChampIcon id={list[i]} size={null} /> : null}
        </span>
      ))}
    </div>
  )

  return (
    <section className="cl-page lb-screen lb-bp d-app">
      <div className="d-bg" aria-hidden="true">
        <Splash championId={stageChampion || fallbackArt} assets={assets} />
      </div>

      <header className="d-head">
        <div className="d-mode">
          <b>{isAram ? (queueName || '极地大乱斗') : (queueName || phaseLabel)}</b>
          <span>{isAram ? '5v5 · 随机英雄' : '5v5'}</span>
        </div>
        <span className="spacer" />
        <div className="d-bans ally" aria-label="我方禁用">
          <span className="lbl">{isAram ? '大乱斗 · 无禁用' : '我方禁用'}</span>
          {renderBanSlots(isAram ? [] : myBans)}
        </div>
        <div className={'d-clock' + (mine && !allDone ? ' mine' : '')} aria-label="选人倒计时">
          <span className="ph">{phaseLabel}{queueName ? ` · ${queueName}` : ''}</span>
          {allDone || isAram ? <b>—</b> : timer && timer.isInfinite ? <b>—</b> : <b className={secs <= 5 ? 'low' : ''}>{secs}</b>}
          <span className="tn">{roundText}</span>
        </div>
        <div className="d-bans enemy" aria-label="敌方禁用">
          {renderBanSlots(isAram ? [] : theirBans)}
          <span className="lbl">{isAram ? '无禁用' : '敌方禁用'}</span>
        </div>
        <span className="spacer" />
      </header>

      {isAram ? (
        <div className="d-order" aria-label="禁用与选人顺序">
          <span className="d-order-note">极地大乱斗 · 系统随机分配英雄 · 选定一个后其余进入公共备选池，可随时换英雄</span>
        </div>
      ) : actions.length ? (
        <div className="d-order" aria-label="禁用与选人顺序">
          {actions.map((action, index) => {
            const cls = 'd-o ' + (action.isAlly ? 'b' : 'r') + (action.isInProgress ? ' cur' : '') + (action.isLocal ? ' mine' : '')
            const title = `第 ${index + 1} 手 · ${action.isAlly ? '我方' : '敌方'}${action.type === 'ban' ? '禁用' : '选择'}${action.isLocal ? '（你）' : ''}${action.championId && action.completed ? ` · ${championNameOf(assets, action.championId)}` : ''}`
            return (
              <span key={action.id || index} className="d-o-item">
                {index > 0 && actions[index - 1].type === 'ban' && action.type !== 'ban' ? <span className="d-o-sep" aria-hidden="true" /> : null}
                <span className={cls} title={title}>
                  {action.completed && Number(action.championId) > 0
                    ? <ChampIcon id={action.championId} size={null} />
                    : action.type === 'ban' ? <span aria-hidden="true">×</span> : pickNo(index)}
                </span>
              </span>
            )
          })}
        </div>
      ) : (
        <div className="d-order" aria-hidden="true" />
      )}

      <div className="d-body">
        <div className="d-col ally">
          <div className="d-col-head"><span>我方 · 蓝色方</span><span className="side">BLUE SIDE</span></div>
          <div className="d-stack">
            {myTeam.map((member, index) => (
              <PlayerCard
                key={(member.cellId != null ? member.cellId : index) + ''}
                member={member}
                index={index}
                isAram={isAram}
                nameHint={players.nameOf(member, index)}
                showName={showName}
                summary={players.summaryOf(member)}
                loading={players.loading(member)}
                hoveredChampionId={selectedChampionId}
                actingType={current && current.type}
                inParty={!!member.puuid && partyPuuids.has(member.puuid) && (!member.isSelf)}
                assets={assets}
                onClick={() => openPlayerStats(member, index)}
              />
            ))}
            {!myTeam.length ? <div className="d-pool-empty">等待玩家加入</div> : null}
          </div>
          <TeamChat messages={Array.isArray(state.chat) ? state.chat : []} available={!!champSelect.chatRoom} sending={busy === 'chat:send'} error={''} onSend={sendChat} />
        </div>

        <div className="d-mid">
          <div className="d-stage">
            <Splash championId={stageChampion || fallbackArt} assets={assets} className="d-stage-art" />
            <div className="d-stage-scrim" />
            <div className="d-stage-info">
              <div className="t">{isAram ? '极地大乱斗 · 随机分配' : (roleLabel ? `${roleLabel} · ${queueName || phaseLabel}` : (queueName || phaseLabel))}</div>
              <div className="n">
                {stageChampion ? stageName : (isAram ? '随机分配中' : (actType === 'ban' ? '选择要禁用的英雄' : actType === 'pick' ? '选择要使用的英雄' : '等待选择英雄'))}
                {stageChampion && stageTitle && stageTitle !== stageName ? <small>{stageTitle}</small> : null}
              </div>
              <div className="m">
                {stagePos ? (
                  <>
                    <span className={'d-tier ' + tierClass(stageTier)}>{stagePos.tier || TIER_LABEL[stageTier] || '—'}</span>
                    <span className="d-tagline">OP.GG 胜率 {pctTextOf(stagePos.winRate)}</span>
                    <span className="d-tagline">登场率 {pctTextOf(stagePos.pickRate)}</span>
                    <span className="d-tagline">{ROLE_LABELS[normalizeRoleKey(stagePos.role)] || roleLabel || '分路'} · {Number(stagePos.play || 0).toLocaleString('zh-CN')} 场</span>
                  </>
                ) : null}
              </div>
            </div>
            <div className="d-stage-act">
              <span className="hint">{stageHint}</span>
              {stageButton}
            </div>
          </div>

          <ChampionBench champSelect={champSelect} assets={assets} busy={busy} act={act} />

          <div className="d-tabs" role="tablist" aria-label="选人页签">
            {[['pool', isAram ? '备选池' : '英雄池'], ['stats', '战绩查询'], ['opgg', 'OP.GG']].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'on' : ''} data-tab={key} onClick={() => setTab(key)}>{label}</button>
            ))}
            <span className="note">{tabNote}</span>
          </div>

          <div className="d-panel">
            <div className="d-panel-body">
              {tab === 'pool' ? (
                isAram && aram && aram.mode !== 'pick-any' ? (
                  <AramPool
                    view={aram}
                    assets={assets}
                    opggData={opgg.data}
                    busy={busy}
                    currentId={aram.currentId}
                    selectedId={selectedChampionId}
                    availability={(championId) => benchAvailability(champSelect, championId)}
                    onPick={chooseAramBench}
                  />
                ) : (
                  <ChampionPool
                    pool={filteredPool}
                    used={usedChampions}
                    selectedId={selectedChampionId}
                    role={poolRole}
                    onRole={setPoolRole}
                    query={poolQuery}
                    onQuery={setPoolQuery}
                    onHover={setHoverId}
                    onPick={chooseChampion}
                    hint={collection ? '' : '英雄列表还未读取完成'}
                  />
                )
              ) : null}
              {tab === 'stats' ? (
                <StatsTab
                  champSelect={champSelect}
                  assets={assets}
                  players={players}
                  showName={showName}
                  squads={squads}
                  onOpenStats={onOpenStats}
                  now={tickNow}
                  selectedChampionId={stageChampion}
                />
              ) : null}
              {tab === 'opgg' ? (
                <OpggTab
                  api={api}
                  data={opgg.data}
                  status={opgg.status}
                  error={opgg.error}
                  reload={opgg.reload}
                  assets={assets}
                  mode={mode}
                  selectedChampionId={stageChampion}
                />
              ) : null}
            </div>
          </div>
        </div>

        <div className="d-col enemy">
          <div className="d-col-head"><span>敌方 · 红色方</span><span className="side">RED SIDE</span></div>
          <div className="d-stack">
            {theirTeam.map((member, index) => (
              <PlayerCard
                key={(member.cellId != null ? member.cellId : index) + ''}
                member={member}
                index={index}
                enemy
                isAram={isAram}
                nameHint={players.nameOf(member, index)}
                showName={showName}
                summary={players.summaryOf(member)}
                loading={players.loading(member)}
                hoveredChampionId={0}
                actingType={current && current.type}
                assets={assets}
                unrevealedLabel={isAram ? '未公开' : ''}
                unrevealedTitle={isAram ? '大乱斗选人阶段通常拿不到敌方英雄，能拿到时会直接显示' : undefined}
                onClick={() => openPlayerStats(member, index)}
              />
            ))}
            {!theirTeam.length ? <div className="d-pool-empty">等待对手加入</div> : null}
          </div>
          <OpggMini championId={hoverId || stageChampion} role={myRole} data={opgg.data} status={opgg.status} error={opgg.error} assets={assets} mode={mode} />
          <div className="d-exit">
            <button type="button" className="d-exit-btn" disabled={!!busy} onClick={() => setConfirmExit(true)}>
              <IconArrowLeft size={14} />退出选人
            </button>
          </div>
        </div>
      </div>

      {confirmExit ? (
        <div className="d-mask open" role="dialog" aria-modal="true" aria-label="退出选人确认" onClick={(event) => { if (event.target === event.currentTarget) setConfirmExit(false) }}>
          <div className="d-dialog">
            <b>退出当前选人？</b>
            <p>退出后客户端会离开这次选人（视同秒退），不会自动回到当前房间；需要继续时请重新创建房间并重新开局。</p>
            <div className="acts">
              <button type="button" className="lb-b2" onClick={() => setConfirmExit(false)}>继续选人</button>
              <button
                type="button"
                className="lb-b2 lb-b2-danger"
                disabled={!!busy}
                onClick={() => { setConfirmExit(false); act({ type: 'champSelect:exit' }, '已退出选人') }}
              >
                {busy === 'champSelect:exit' ? '正在退出…' : '退出选人'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
