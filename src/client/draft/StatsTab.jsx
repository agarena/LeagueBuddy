// 选人页签「战绩查询」：只显示我方 5 张当前模式战绩卡（选人阶段看不到敌方，敌方整排隐藏，把高度让给我方卡片）。
// 卡片与进入游戏「历史」页签共用同一张阿卡丽风格玩家卡（PlayerOngoingCard）；点名字走 App 的 openStats 进战绩详情页。
import { pctText, wrClass } from '../../lib/playerCardStats.js'
import { normalizeRoleKey } from '../../lib/clientRoom.js'
import { teamSummaryFromEntries } from '../../lib/akariPlayerCard.js'
import { splitDisplayName, championNameOf } from '../ui.jsx'
import PlayerOngoingCard from '../PlayerOngoingCard.jsx'
import { useOngoingCards } from '../useOngoingCards.js'

function squadChipsOf(members, squads) {
  const map = new Map()
  for (const member of members) {
    const squad = member && member.puuid ? squads[member.puuid] : null
    if (!squad) continue
    const hit = map.get(squad.letter) || { letter: squad.letter, cls: squad.cls, count: 0, inferred: squad.inferred }
    hit.count += 1
    hit.inferred = hit.inferred || squad.inferred
    map.set(squad.letter, hit)
  }
  return [...map.values()].sort((a, b) => a.letter.localeCompare(b.letter))
}

export default function StatsTab({ api = null, count = 50, champSelect, queueId: queueIdProp = 0, assets, players, showName, squads = {}, onOpenStats, now = Date.now(), selectedChampionId = 0 }) {
  const myTeam = champSelect && Array.isArray(champSelect.myTeam) ? champSelect.myTeam : []
  const localMember = (champSelect && champSelect.localMember) || myTeam.find((m) => m && m.isSelf) || null
  const selfPuuid = (localMember && localMember.puuid) || ''
  const queueId = Number((champSelect && champSelect.queueId) || queueIdProp) || 0
  const gameMode = String((champSelect && champSelect.gameMode) || '')

  const myPuuids = myTeam.map((m) => (m && m.puuid) || '').filter(Boolean)
  const ongoingCards = useOngoingCards({
    api,
    puuids: myPuuids,
    queueId,
    enabled: queueId > 0,
    intervalMs: 30000,
  })

  const rows = myTeam.map((member, index) => {
    const puuid = member && member.puuid
    const isSelf = !!(member && (member.isSelf || (puuid && puuid === selfPuuid)))
    const roleKey = normalizeRoleKey(member && (member.roleKey || member.assignedPosition))
    const picked = Number(member && (member.revealedChampionId || member.championId || member.pickIntentId)) || 0
    const championId = picked || (isSelf ? Number(selectedChampionId) || 0 : 0)
    const info = puuid && players && players.names ? players.names[puuid] : null
    const entry = (puuid && ongoingCards.players[puuid]) || null
    const summoner = (entry && entry.summoner) || {}
    return {
      member,
      index,
      puuid: puuid || '',
      name: players && players.nameOf ? players.nameOf(member, index) : '',
      profileIconId: players && players.iconOf ? players.iconOf(member) : 0,
      level: Number(summoner.level || (info && info.level)) || 0,
      role: roleKey,
      championId,
      isSelf,
      isBot: false,
      squad: puuid ? squads[puuid] || null : null,
      __entry: entry,
    }
  })

  const team = teamSummaryFromEntries(rows.map((row) => row.__entry))
  const squadChips = squadChipsOf(myTeam, squads)

  const open = (member, index) => {
    if (typeof onOpenStats !== 'function' || !member || !member.puuid) return
    const info = players && players.names ? players.names[member.puuid] : null
    const full = players && players.nameOf ? players.nameOf(member, index) : ''
    const { base, tag } = splitDisplayName(full)
    onOpenStats({
      puuid: member.puuid,
      isSelf: !!(member.isSelf || (selfPuuid && member.puuid === selfPuuid)),
      gameName: (info && info.gameName) || base,
      tagLine: (info && info.tagLine) || tag,
      profileIconId: players && players.iconOf ? players.iconOf(member) : 0,
      mode: 'all',
      gameId: null,
    })
  }

  return (
    <>
      <div className="d-bar">
        <span className="d-bar-title">我方战绩</span>
        <span className="d-bar-chip">我方 {myTeam.length} 人</span>
        <span className="d-bar-hint">只看当前模式战绩 · 点名字查看战绩详情</span>
      </div>
      <div className="d-board">
        <div className="d-trow blue">
          <div className="d-trow-head">
            <span className="dot" />
            <b>蓝队</b>
            <span className={'wr ' + wrClass(team.winRate != null ? team.winRate * 100 : null)}>{team.winRate != null ? pctText(team.winRate) : '—'}</span>
            <span className="kda">{team.kda != null && Number.isFinite(Number(team.kda)) ? Number(team.kda).toFixed(2) : '—'}</span>
            {squadChips.length ? (
              <span className="party-list">
                {squadChips.map((squad) => (
                  <span key={squad.letter} className={'party ' + squad.cls}>
                    <i />小队 {squad.letter}{squad.inferred ? ' · 疑似' : ''} {squad.count} 人
                  </span>
                ))}
              </span>
            ) : null}
          </div>
          <div className="d-trow-cards">
            {rows.map((row) => (
              <PlayerOngoingCard
                key={(row.member && row.member.cellId != null ? row.member.cellId : row.index) + ''}
                row={row}
                showName={showName}
                assets={assets}
                loading={!row.__entry && ongoingCards.loading}
                onOpen={row.puuid ? () => open(row.member, row.index) : null}
                index={row.index}
                ongoing={row.__entry}
                queueInfo={ongoingCards.queueInfo}
                queueId={queueId}
                gameMode={gameMode}
                kdaOutlier={row.puuid ? ongoingCards.kdaOutliers[row.puuid] || null : null}
                selfPuuid={selfPuuid}
                onRetry={ongoingCards.refresh}
              />
            ))}
            {!rows.length ? <div className="d-tc-empty">等待玩家加入</div> : null}
          </div>
        </div>
      </div>
    </>
  )
}
