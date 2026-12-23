// 大乱斗 / 海克斯大乱斗备选席换英雄（机制对齐 LeagueAkari ChampionBenchPanel，MIT）。
import { useMemo, useState } from 'react'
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
            onClick={() => choose(championId, true)}
            onContextMenu={(event) => {
              event.preventDefault()
              if (!disabled) choose(championId, false)
            }}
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
  const benchEnabled = !!(champSelect && champSelect.benchEnabled)
  const timerPhase = (champSelect && champSelect.timer && champSelect.timer.phase) || ''
  const actions = Array.isArray(champSelect && champSelect.actions) ? champSelect.actions : []
  const allowSubset = !!(champSelect && champSelect.allowSubsetChampionPicks)
  const pendingCardPick = allowSubset && timerPhase === 'BAN_PICK'
    ? actions.find((action) => action && action.isLocal && action.type === 'pick' && !action.completed) || null
    : null
  const canUseBench = timerPhase === 'FINALIZATION' || (allowSubset && timerPhase === 'BAN_PICK')
  const pickable = useMemo(
    () => new Set((Array.isArray(champSelect && champSelect.pickableChampionIds) ? champSelect.pickableChampionIds : []).map((id) => Number(id) || 0).filter(Boolean)),
    [champSelect]
  )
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

  if (!benchEnabled) return null

  const availability = (championId) => {
    const id = Number(championId) || 0
    if (!pickable.has(id)) return 'locked'
    if (!canUseBench || (timerPhase === 'BAN_PICK' && !subset.includes(id))) return 'waiting'
    return 'available'
  }

  const choose = async (championId, complete) => {
    const avail = availability(championId)
    if (avail !== 'available' || busy || selectingId) return
    const id = Number(championId) || 0
    const name = championNameOf(assets, id) || `英雄 ${id}`
    setSelectingId(id)
    try {
      if (pendingCardPick) {
        await act(
          { type: 'champSelect:benchPick', actionId: pendingCardPick.id, championId: id, complete, actionType: 'pick' },
          complete ? `已锁定 ${name}` : `已预选 ${name}`
        )
      } else {
        await act({ type: 'champSelect:benchSwap', championId: id }, `已切换为 ${name}`)
      }
    } finally {
      setSelectingId(0)
    }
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
      {incoming || hold ? (
        <div className="lb-bench-side">
          {incoming ? (
            <div className="lb-bench-swap">
              <span>队友想用 {swapName} 换你的英雄</span>
              <button type="button" className="lb-btn" disabled={!!busy} onClick={() => act({ type: 'champSelect:swapAccept', swapId: swap.id }, '已接受换英雄')}>接受</button>
              <button type="button" className="lb-btn" disabled={!!busy} onClick={() => act({ type: 'champSelect:swapDecline', swapId: swap.id }, '已拒绝换英雄')}>拒绝</button>
            </div>
          ) : null}
          {hold ? (
            <div className={'lb-bench-hold' + (hold.locked ? ' locked' : '')} role="status" aria-label="自动卡英雄">
              <i className="lamp" aria-hidden="true" />
              <span>自动卡英雄 <b>{holdDenyName}</b></span>
              <span className="sep">·</span>
              <span>{hold.locked ? '已锁定' : '最终锁定'} <b>{holdFinalName}</b></span>
              <button
                type="button"
                className="lb-btn"
                disabled={!!busy || !holdNextFinal}
                title={`把最终锁定切换为 ${holdNextName}`}
                onClick={() => act({ type: 'champSelect:benchHoldFinal', championId: holdNextFinal }, `最终锁定已切换为 ${holdNextName}`)}
              >切换锁定</button>
              <button
                type="button"
                className="lb-btn"
                disabled={!!busy}
                onClick={() => act({ type: 'champSelect:benchHoldCancel' }, '已停止自动卡英雄')}
              >停止</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
