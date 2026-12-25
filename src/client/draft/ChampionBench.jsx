// 大乱斗 / 海克斯大乱斗备选席换英雄（机制对齐 LeagueAkari ChampionBenchPanel，MIT）。
import { useEffect, useMemo, useState } from 'react'
import { benchAvailability } from '../../lib/clientRoom.js'
import { useAppSettings } from '../../lib/settings.js'
import { ChampIcon, championNameOf } from '../ui.jsx'

const AVAILABILITY_TEXT = { waiting: '等待可换人', locked: '不可换' }

function BenchPool({ ids, personal, availability, assets, choose, selectingId, busy, currentId }) {
  if (!ids.length) return null
  const columns = 10
  const emptySlots = personal ? Math.max(0, columns - ids.length) : 0
  return (
    <div className={'lb-bench-pool' + (personal ? ' personal' : '')}>
      {personal ? <span className="lb-bench-hand" title="三选一备选" aria-hidden="true">选</span> : null}
      {ids.map((championId) => {
        const avail = availability(championId)
        const name = championNameOf(assets, championId) || `英雄 ${championId}`
        const label = avail === 'available' ? name : `${name}（${AVAILABILITY_TEXT[avail] || '不可用'}）`
        const disabled = avail !== 'available' || busy || !!selectingId
        return (
          <button
            key={championId}
            type="button"
            className={'lb-bench-icon' + (avail !== 'available' ? ' is-' + avail : '') + (Number(championId) === Number(currentId) ? ' is-current' : '')}
            title={label}
            aria-label={label}
            disabled={disabled}
            onClick={() => choose(championId)}
          >
            <ChampIcon id={championId} size={null} />
            {avail === 'locked' ? <span className="lb-bench-lock" aria-hidden="true">锁</span> : null}
          </button>
        )
      })}
      {Array.from({ length: emptySlots }).map((_, index) => (
        <span key={'empty-' + index} className="lb-bench-slot" aria-hidden="true" />
      ))}
    </div>
  )
}

export default function ChampionBench({ champSelect, assets, busy, act }) {
  const [selectingId, setSelectingId] = useState(0)
  const { settings, updateSettings } = useAppSettings()
  const benchEnabled = !!(champSelect && champSelect.benchEnabled)
  const timerPhase = (champSelect && champSelect.timer && champSelect.timer.phase) || ''
  const actions = Array.isArray(champSelect && champSelect.actions) ? champSelect.actions : []
  const allowSubset = !!(champSelect && champSelect.allowSubsetChampionPicks)
  const pendingCardPick = allowSubset && timerPhase === 'BAN_PICK'
    ? actions.find((action) => action && action.isLocal && action.type === 'pick' && !action.completed) || null
    : null
  const subset = useMemo(
    () => (Array.isArray(champSelect && champSelect.subsetChampionList) ? champSelect.subsetChampionList : []).map((id) => Number(id) || 0).filter(Boolean),
    [champSelect]
  )
  const currentId = Number(champSelect && (champSelect.currentChampion || (champSelect.localMember && champSelect.localMember.championId))) || 0
  const personalIds = pendingCardPick ? subset : []
  const benchIds = (Array.isArray(champSelect && champSelect.benchChampions) ? champSelect.benchChampions : [])
    .map((item) => Number(item && item.championId) || 0)
    .filter((id) => id > 0 && !personalIds.includes(id))
  const swap = champSelect && champSelect.ongoingChampionSwap ? champSelect.ongoingChampionSwap : null

  const csSettings = (settings && settings.champSelect) || {}
  const disguiseOn = csSettings.benchDisguise === true
  const holdOn = !disguiseOn && csSettings.benchHoldEnabled !== false
  const disguise = champSelect && champSelect.benchDisguise ? champSelect.benchDisguise : null
  const pending = disguise && disguise.pending ? disguise.pending : null
  const pendingKey = pending ? `${pending.championId}:${pending.deadline}` : ''
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!pendingKey) return undefined
    setNowMs(Date.now())
    const timer = setInterval(() => setNowMs(Date.now()), 100)
    return () => clearInterval(timer)
  }, [pendingKey])

  if (!benchEnabled) return null

  const availability = (championId) => benchAvailability(champSelect, championId)

  const choose = async (championId) => {
    const avail = availability(championId)
    if (avail !== 'available' || busy || selectingId) return
    const id = Number(championId) || 0
    const name = championNameOf(assets, id) || `英雄 ${id}`
    setSelectingId(id)
    try {
      if (pendingCardPick) {
        await act(
          { type: 'champSelect:benchPick', actionId: pendingCardPick.id, championId: id, complete: true, actionType: 'pick' },
          `已锁定 ${name}`
        )
      } else {
        await act({ type: 'champSelect:benchSwap', championId: id }, `已切换为 ${name}`)
      }
    } finally {
      setSelectingId(0)
    }
  }

  // 两个开关互斥：开伪装模式自动关卡英雄；开卡英雄（或关卡英雄）自动关伪装模式
  const toggleHold = () => {
    if (typeof updateSettings !== 'function') return
    if (holdOn) updateSettings({ champSelect: { benchHoldEnabled: false, benchDisguise: false } })
    else updateSettings({ champSelect: { benchHoldEnabled: true, benchDisguise: false } })
  }
  const toggleDisguise = () => {
    if (typeof updateSettings !== 'function') return
    if (disguiseOn) updateSettings({ champSelect: { benchDisguise: false } })
    else updateSettings({ champSelect: { benchDisguise: true, benchHoldEnabled: false } })
  }

  const swapName = swap
    ? (swap.requesterChampionName || championNameOf(assets, swap.requesterChampionId) || '对方')
    : ''
  const incoming = !!(swap && swap.state === 'RECEIVED' && !swap.initiatedByLocalPlayer)
  const hold = champSelect && champSelect.benchHold && champSelect.benchHold.active ? champSelect.benchHold : null
  const holdDenyName = hold ? (championNameOf(assets, hold.denyId) || `英雄 ${hold.denyId}`) : ''
  const holdFinalName = hold ? (championNameOf(assets, hold.finalId) || `英雄 ${hold.finalId}`) : ''
  const holdNextFinal = hold ? (Number(hold.finalId) === Number(hold.pair[0]) ? hold.pair[1] : hold.pair[0]) : 0
  const holdNextName = hold ? (championNameOf(assets, holdNextFinal) || `英雄 ${holdNextFinal}`) : ''
  const pendingName = pending ? (championNameOf(assets, pending.championId) || `英雄 ${pending.championId}`) : ''
  const remainSec = pending ? Math.max(0, (Number(pending.deadline) || 0) - nowMs) / 1000 : 0

  return (
    <div className="lb-bench" aria-label="备选席">
      <div className="lb-bench-current" title={currentId ? `当前英雄：${championNameOf(assets, currentId) || currentId}` : '当前英雄'}>
        {currentId ? <ChampIcon id={currentId} size={null} /> : <span aria-hidden="true">—</span>}
      </div>
      <span className="lb-bench-divider" aria-hidden="true" />
      <div className="lb-bench-pools">
        <BenchPool ids={personalIds} personal assets={assets} availability={availability} choose={choose} selectingId={selectingId} busy={busy} currentId={currentId} />
        <BenchPool ids={benchIds} assets={assets} availability={availability} choose={choose} selectingId={selectingId} busy={busy} currentId={currentId} />
        {!personalIds.length && !benchIds.length ? <span className="lb-bench-empty">{selectingId ? '切换中…' : '备选席暂无英雄'}</span> : null}
      </div>
      <div className="lb-bench-side">
        {incoming ? (
          <div className="lb-bench-swap">
            <span>队友想用 {swapName} 换你的英雄</span>
            <button type="button" className="lb-btn" disabled={!!busy} onClick={() => act({ type: 'champSelect:swapAccept', swapId: swap.id }, '已接受换英雄')}>接受</button>
            <button type="button" className="lb-btn" disabled={!!busy} onClick={() => act({ type: 'champSelect:swapDecline', swapId: swap.id }, '已拒绝换英雄')}>拒绝</button>
          </div>
        ) : null}
        <div className={'lb-bench-hold lb-bench-ctrl' + (holdOn ? ' on' : '')} aria-label="卡英雄">
          <button
            type="button"
            role="switch"
            aria-checked={holdOn}
            aria-label="卡英雄开关"
            title="开启后，在两个英雄之间快速来回切换 4 次自动进入卡英雄；开启伪装模式会自动关闭卡英雄"
            className={'lb-bench-toggle' + (holdOn ? ' on' : '')}
            onClick={toggleHold}
          ><i aria-hidden="true" /></button>
          <span className="lb-bench-label">卡英雄</span>
        </div>
        <div className={'lb-bench-disguise lb-bench-ctrl' + (disguiseOn ? ' on' : '')} aria-label="伪装模式">
          <button
            type="button"
            role="switch"
            aria-checked={disguiseOn}
            aria-label="伪装模式开关"
            title="开启后，点备选席英雄不会立刻换，而是等到 3 秒冷却结束前 0.2 秒再换（真实冷却已过则立刻换）；开启卡英雄会自动关闭伪装模式"
            className={'lb-bench-toggle' + (disguiseOn ? ' on' : '')}
            onClick={toggleDisguise}
          ><i aria-hidden="true" /></button>
          <span className="lb-bench-label">伪装模式</span>
        </div>
        <div
          className={'lb-bench-status' + (hold ? (hold.locked ? ' locked' : ' hold') : '') + (pending ? ' disguise' : '')}
          role="status"
          aria-label="备选席状态"
        >
          {hold ? (
            <>
              <i className="lamp" aria-hidden="true" />
              <span className="txt" title={`卡住 ${holdDenyName} · 最终锁定 ${holdFinalName}`}>{holdDenyName} → {holdFinalName}</span>
              <button
                type="button"
                className="lb-btn"
                disabled={!!busy || !holdNextFinal}
                title={`把最终锁定切换为 ${holdNextName}`}
                onClick={() => act({ type: 'champSelect:benchHoldFinal', championId: holdNextFinal }, `最终锁定已切换为 ${holdNextName}`)}
              >切换</button>
              <button
                type="button"
                className="lb-btn"
                disabled={!!busy}
                title="停止自动卡英雄"
                onClick={() => act({ type: 'champSelect:benchHoldCancel' }, '已停止自动卡英雄')}
              >停止</button>
            </>
          ) : pending ? (
            <>
              <b className="num">{remainSec.toFixed(1)}s</b>
              <span className="txt" title={`${remainSec.toFixed(1)} 秒后换 ${pendingName}`}>后换 <b>{pendingName}</b></span>
            </>
          ) : (
            <span className="txt muted">{holdOn ? '来回切换 4 次触发' : disguiseOn ? '点备选席延后 0.2 秒' : '已关闭'}</span>
          )}
        </div>
      </div>
    </div>
  )
}
