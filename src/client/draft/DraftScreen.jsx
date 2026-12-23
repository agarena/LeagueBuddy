// 选人（BP）：禁用位 + 倒计时 → 完整顺序条 → 我方队员卡与队伍聊天 | 原画舞台 + 英雄池 / 战绩查询 / OP.GG | 敌方队员卡与速览。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconArrowLeft } from '../../components/Icon.jsx'
import { ROLE_LABELS, aramBenchView, benchAvailability, buildChampionPool, buildOpggRoleMap, draftActionKey, filterChampions, normalizeRoleKey, turnText } from '../../lib/clientRoom.js'
import { Backdrop, ChampIcon, artChampionFor, championNameOf } from '../ui.jsx'
import { ChampionPool, OpggMini, PlayerCard, TeamChat } from './DraftParts.jsx'
import OpggTab from './OpggTab.jsx'
import ChampionBench from './ChampionBench.jsx'
import StatsTab from './StatsTab.jsx'
import { buildRatingLines } from '../../lib/ratingPreset.js'
import { opggPositionOf, pctTextOf, tierNumOf, useDraftPlayers, useOpgg } from './useDraftData.js'

const TIER_LABEL = { 1: 'T1', 2: 'T2', 3: 'T3', 4: 'T4' }
const pos = (list) => (Array.isArray(list) ? list : []).filter((id) => Number(id) > 0).map(Number)

// 大乱斗英雄池：系统发牌（点一个直接锁定）+ 备选席混合池（点一个直接换）
function AramPool({ view, champSelect, assets, busy, currentId, onPick }) {
  const ids = Array.isArray(view.ids) ? view.ids : []
  return (
    <div className="lb-pool-wrap">
      <div className="lb-pool-bar">
        <span className="lb-pool-hint">{view.hint}</span>
      </div>
      <div className="lb-pool" role="listbox" aria-label="大乱斗备选池">
        {ids.map((championId) => {
          const avail = view.mode === 'pick' ? 'available' : benchAvailability(champSelect, championId)
          const name = championNameOf(assets, championId) || `英雄 ${championId}`
          const label = avail === 'available' ? name : `${name}（${avail === 'locked' ? '不可换' : '等待可换人'}）`
          const isCurrent = Number(championId) === Number(currentId)
          return (
            <button
              key={championId}
              type="button"
              role="option"
              aria-selected={isCurrent}
              className={'lb-champ' + (isCurrent ? ' sel' : '') + (avail !== 'available' ? ' used' : '')}
              disabled={avail !== 'available' || !!busy}
              title={label}
              onClick={() => onPick(championId)}
            >
              <ChampIcon id={championId} size={null} className="pool" />
              <span>{name}</span>
            </button>
          )
        })}
        {!ids.length ? <div className="lb-pool-empty">{view.hint}</div> : null}
      </div>
    </div>
  )
}

export default function DraftScreen({
  api, visible, state, champSelect, lobby, queue, showName, assets, collection, busy, tickNow, loadCount, onLoadCount, namesHint, friendIndex,
  act,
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
  const roleMap = useMemo(() => buildOpggRoleMap(opgg.data), [opgg.data])
  const championPool = useMemo(() => buildChampionPool(collection, assets), [collection, assets])
  const aram = useMemo(() => (isAram ? aramBenchView(champSelect) : null), [isAram, champSelect])
  const partyPuuids = useMemo(() => new Set((Array.isArray(lobby.members) ? lobby.members : []).map((m) => m.puuid).filter(Boolean)), [lobby.members])

  const [tab, setTab] = useState('pool')
  const [poolQuery, setPoolQuery] = useState('')
  const [poolRole, setPoolRole] = useState('all')
  const [hoverId, setHoverId] = useState(0)
  const [selectedChampionId, setSelectedChampionId] = useState(0)
  const [statsFocus, setStatsFocus] = useState(null)
  const [confirmExit, setConfirmExit] = useState(false)
  const hoverRef = useRef({ key: '', at: 0 })
  const timerRef = useRef({ leftMs: 0, at: 0 })
  const ratingKeyRef = useRef('')
  const ratingStartedRef = useRef({ key: '', at: 0 })

  // 本地操作切换时重置已选英雄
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
      // 大乱斗发牌阶段：点一个英雄直接锁定（阿卡丽 complete-subset-pick，一次 PATCH completed=true）
      if (aram && aram.mode === 'pick' && !aram.ids.includes(id)) return
      if (!localAction || localAction.type !== 'pick' || localAction.completed) return
      const name = championNameOf(assets, id)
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
      act({ type: 'champSelect:benchPick', actionId: aram.actionId, championId: id, complete: true, actionType: 'pick' }, `已锁定 ${name}`)
      return
    }
    if (aram.mode !== 'swap') return
    if (benchAvailability(champSelect, id) !== 'available') return
    act({ type: 'champSelect:benchSwap', championId: id }, `已切换为 ${name}`)
  }, [aram, busy, assets, act, champSelect])

  const commitChampion = useCallback(() => {
    if (!localAction || !selectedChampionId) return
    const name = championNameOf(assets, selectedChampionId)
    act({ type: 'champSelect:commit', actionId: localAction.id, championId: selectedChampionId }, localAction.type === 'ban' ? `已禁用 ${name}` : `已锁定 ${name}`)
  }, [act, localAction, selectedChampionId, assets])

  const sendChat = useCallback((text) => {
    act({ type: 'chat:send', text })
  }, [act])

  /* ---------- 倒计时与顺序 ---------- */
  const timer = champSelect.timer || null
  const leftMs = timer ? Number(timer.leftMs) : 0
  if (timer && timerRef.current.leftMs !== leftMs) timerRef.current = { leftMs, at: tickNow }
  const remainMs = timer ? Math.max(0, timerRef.current.leftMs - (tickNow - timerRef.current.at)) : 0
  const secs = timer && !timer.isInfinite ? Math.ceil(remainMs / 1000) : 0
  const current = actions.find((a) => a.isInProgress) || null
  const mine = !!(current && current.isLocal)
  const allDone = actions.length > 0 && actions.every((a) => a.completed)
  const phase = timer && timer.phase === 'FINALIZATION' ? '最终确认阶段' : allDone ? '阵容已确定' : current ? (current.type === 'ban' ? '禁用阶段' : '选择阶段') : (isAram ? '随机分配' : '等待选人开始')
  const turnInfo = turnText(champSelect)
  const pickNo = (index) => actions.slice(0, index).filter((a) => a.type !== 'ban').length + 1

  /* ---------- 舞台 ---------- */
  const selfPicked = Number((localMember && (localMember.revealedChampionId || localMember.championId)) || (mine && current && current.championId)) || 0
  const stageChampion = (mine && selectedChampionId) || selfPicked || 0
  const myRole = normalizeRoleKey(localMember && (localMember.roleKey || localMember.assignedPosition))
  const stagePos = stageChampion ? opggPositionOf(opgg.data, stageChampion, myRole) : null
  const stageTier = stagePos ? tierNumOf(stagePos) : 0
  const stageEntry = stageChampion && assets && assets.champions ? assets.champions[stageChampion] : null
  const stageTitle = stageEntry && Array.isArray(stageEntry.roles) && stageEntry.roles.length
    ? stageEntry.roles.map((r) => ROLE_LABELS[normalizeRoleKey(r)] || r).filter(Boolean).join(' / ')
    : (myRole ? ROLE_LABELS[myRole] : '')
  const actType = localAction ? localAction.type : null

  return (
    <section className="cl-page lb-screen lb-bp">
      <Backdrop championId={stageChampion || artChampionFor((queue && queue.group) || 'sr', assets)} assets={assets} dim />
      <div className="lb-glass lb-draft">
        {!isAram ? (
          <div className="lb-bans ally">
            <span className="lbl">我方禁用</span>
            {Array.from({ length: 5 }).map((_, i) => (
              <span key={'mb-' + i} className={'lb-banslot' + (myBans[i] ? ' has' : '')} title={myBans[i] ? `我方禁用：${championNameOf(assets, myBans[i])}` : '我方禁用位'}>
                {myBans[i] ? <ChampIcon id={myBans[i]} size={null} /> : null}
              </span>
            ))}
          </div>
        ) : <span />}
        <div className={'lb-dclock' + (mine ? ' mine' : '')}>
          <span className="ph">{phase}{queue && queue.name ? ` · ${queue.name}` : ''}</span>
          {timer && timer.isInfinite ? <b>—</b> : <b className={secs <= 5 ? 'low' : ''}>{secs}</b>}
          <span className="tn">{turnInfo}</span>
        </div>
        {!isAram ? (
          <div className="lb-bans enemy">
            {Array.from({ length: 5 }).map((_, i) => (
              <span key={'eb-' + i} className={'lb-banslot' + (theirBans[i] ? ' has' : '')} title={theirBans[i] ? `敌方禁用：${championNameOf(assets, theirBans[i])}` : '敌方禁用位'}>
                {theirBans[i] ? <ChampIcon id={theirBans[i]} size={null} /> : null}
              </span>
            ))}
            <span className="lbl">敌方禁用</span>
          </div>
        ) : <span />}
      </div>

      <ChampionBench champSelect={champSelect} assets={assets} busy={busy} act={act} />

      {!isAram && actions.length ? (
        <div className="lb-order" aria-label="禁用与选人顺序">
          {actions.map((action, index) => {
            const cls = 'lb-o ' + (action.isAlly ? 'b' : 'r') + (action.isInProgress ? ' cur' : '') + (action.isLocal ? ' mine' : '')
            const title = `第 ${index + 1} 手 · ${action.isAlly ? '我方' : '敌方'}${action.type === 'ban' ? '禁用' : '选择'}${action.isLocal ? '（你）' : ''}`
            return (
              <span key={action.id || index} className={cls} title={title}>
                {action.completed && Number(action.championId) > 0
                  ? <ChampIcon id={action.championId} size={null} />
                  : action.type === 'ban' ? <span aria-hidden="true">×</span> : pickNo(index)}
              </span>
            )
          })}
        </div>
      ) : null}

      <div className="lb-bp-grid">
        <div className="lb-col ally">
          <div className="lb-col-head"><span>我方 · 蓝色方</span><span className="side">BLUE SIDE</span></div>
          <div className="lb-stack">
            {myTeam.map((member, index) => (
              <PlayerCard
                key={(member.cellId != null ? member.cellId : index) + ''}
                member={member}
                index={index}
                nameHint={players.nameOf(member, index)}
                showName={showName}
                summary={players.summaryOf(member)}
                loading={players.loading(member)}
                hoveredChampionId={selectedChampionId}
                actingType={current && current.type}
                inParty={!!member.puuid && partyPuuids.has(member.puuid) && !member.isSelf}
                onClick={() => { setStatsFocus(member); setTab('stats') }}
              />
            ))}
            {!myTeam.length ? <div className="lb-pool-empty">等待玩家加入</div> : null}
          </div>
          <TeamChat messages={Array.isArray(state.chat) ? state.chat : []} available={!!champSelect.chatRoom} sending={busy === 'chat:send'} error={''} onSend={sendChat} />
        </div>

        <div className="lb-mid">
          <div className="lb-stage">
            <ChampIcon id={stageChampion || artChampionFor((queue && queue.group) || 'sr', assets)} size={null} className="stage" />
            <div className="lb-stage-info">
              <div className="t">{stageChampion ? (stageTitle || '英雄') : (isAram ? '极地大乱斗' : (queue ? queue.name : '选人阶段'))}</div>
              <div className="n">{stageChampion ? championNameOf(assets, stageChampion) : (actType === 'ban' ? '选择要禁用的英雄' : actType === 'pick' ? '选择要使用的英雄' : '还没轮到你操作')}</div>
              <div className="m">
                {stagePos ? (
                  <>
                    <span className={'lb-tier t' + Math.min(stageTier || 4, 4)}>{TIER_LABEL[stageTier] || stagePos.tier || '—'}</span>
                    <span className="lb-tag line">OP.GG 胜率 {pctTextOf(stagePos.winRate)}</span>
                    <span className="lb-tag line">登场率 {pctTextOf(stagePos.pickRate)}</span>
                  </>
                ) : null}
              </div>
            </div>
            <div className="lb-stage-act">
              {isAram ? (
                <span className="hint">{aram ? aram.hint : '等待系统分配英雄…'}</span>
              ) : localAction ? (
                <>
                  <span className="hint">轮到你{actType === 'ban' ? '禁用' : '选择'} · 在下方英雄池点一个英雄</span>
                  <button type="button" className={'lb-btn lb-btn-gold' + (actType === 'ban' ? ' ban' : '')} disabled={!selectedChampionId || !!busy} onClick={commitChampion}>
                    {busy === 'champSelect:commit' ? '提交中…' : actType === 'ban' ? '禁用' : '锁定'}
                  </button>
                </>
              ) : (
                <span className="hint">{mine ? '正在为你选择…' : (timer && timer.phase === 'FINALIZATION' ? '阵容确认中…' : turnInfo)}</span>
              )}
            </div>
          </div>

          <div className="lb-glass lb-tabs" role="tablist" aria-label="选人页签">
            {[['pool', isAram ? '备选池' : '英雄池'], ['stats', '战绩查询'], ['opgg', 'OP.GG']].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={'tab' + (tab === key ? ' on' : '')} onClick={() => setTab(key)}>{label}</button>
            ))}
            {tab === 'opgg' ? <div className="tools"><span className="lb-opgg-note">韩服 · {mode === 'aram' ? '大乱斗' : '排位'} · 来源 OP.GG</span></div> : null}
          </div>

          <div className="lb-glass lb-panel">
            {tab === 'pool' ? (
              isAram && aram && aram.mode !== 'pick-any' ? (
                <AramPool
                  view={aram}
                  champSelect={champSelect}
                  assets={assets}
                  busy={busy}
                  currentId={aram.currentId}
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
                api={api}
                champSelect={champSelect}
                visible={visible && tab === 'stats'}
                assets={assets}
                loadCount={loadCount}
                onLoadCount={onLoadCount}
                friendIndex={friendIndex}
                players={players}
                focus={statsFocus}
                onClearFocus={() => setStatsFocus(null)}
              />
            ) : null}
            {tab === 'opgg' ? <OpggTab api={api} data={opgg.data} status={opgg.status} error={opgg.error} reload={opgg.reload} assets={assets} mode={mode} /> : null}
          </div>
        </div>

        <div className="lb-col enemy">
          <div className="lb-col-head"><span>敌方 · 红色方</span><span className="side">RED SIDE</span></div>
          <div className="lb-stack">
            {theirTeam.map((member, index) => (
              <PlayerCard
                key={(member.cellId != null ? member.cellId : index) + ''}
                member={member}
                index={index}
                enemy
                nameHint={players.nameOf(member, index)}
                showName={showName}
                summary={players.summaryOf(member)}
                loading={players.loading(member)}
                hoveredChampionId={0}
                actingType={current && current.type}
                unrevealedLabel={isAram ? '未公开' : ''}
                unrevealedTitle={isAram ? '大乱斗选人阶段通常拿不到敌方英雄，能拿到时会直接显示' : ''}
                onClick={() => { setStatsFocus(member); setTab('stats') }}
              />
            ))}
            {!theirTeam.length ? <div className="lb-pool-empty">等待对手加入</div> : null}
          </div>
          <OpggMini championId={hoverId || selectedChampionId} role={myRole} data={opgg.data} status={opgg.status} error={opgg.error} assets={assets} mode={mode} />
          <div className="lb-exit">
            <button type="button" className="lb-btn-text" disabled={!!busy} onClick={() => setConfirmExit(true)}><IconArrowLeft size={14} />退出选人</button>
          </div>
        </div>
      </div>

      {confirmExit ? (
        <div className="lb-mask" role="dialog" aria-modal="true" aria-label="退出选人确认">
          <div className="lb-dialog">
            <b>退出当前选人？</b>
            <p>退出后客户端会离开这次选人（视同秒退）。LeagueBuddy 会用相同模式重新创建房间，方便你和队友重新开始。</p>
            <div className="acts">
              <button type="button" className="lb-btn" onClick={() => setConfirmExit(false)}>继续选人</button>
              <button
                type="button"
                className="lb-btn lb-btn-danger"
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
