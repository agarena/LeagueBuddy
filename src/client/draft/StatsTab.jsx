// 选人页签「战绩查询」：我方 5 张真实战绩卡 + 敌方 5 个「未公开」占位。
// 点卡片走 App 的 openStats 进已有战绩详情页；卡片组件与进入游戏「历史」页签共用。
import { cardFromStats, pctText, teamSummaryOf, wrClass } from '../../lib/playerCardStats.js'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { splitDisplayName, championNameOf } from '../ui.jsx'
import PlayerStatsCard, { HiddenPlayerCard } from '../PlayerStatsCard.jsx'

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

export default function StatsTab({ api = null, count = 50, champSelect, assets, players, showName, squads = {}, onOpenStats, now = Date.now(), selectedChampionId = 0 }) {
  const myTeam = champSelect && Array.isArray(champSelect.myTeam) ? champSelect.myTeam : []
  const theirTeam = champSelect && Array.isArray(champSelect.theirTeam) ? champSelect.theirTeam : []
  const localMember = (champSelect && champSelect.localMember) || myTeam.find((m) => m && m.isSelf) || null
  const selfPuuid = (localMember && localMember.puuid) || ''

  const rows = myTeam.map((member, index) => {
    const puuid = member && member.puuid
    const entry = puuid && players && players.summaries ? players.summaries[puuid] : null
    const stats = entry && entry.stats ? entry.stats : null
    const card = stats ? cardFromStats(stats, { mode: 'all', scope: 'all', now }) : null
    const isSelf = !!(member && (member.isSelf || (puuid && puuid === selfPuuid)))
    const roleKey = normalizeRoleKey(member && (member.roleKey || member.assignedPosition))
    const picked = Number(member && (member.revealedChampionId || member.championId || member.pickIntentId)) || 0
    const championId = picked || (isSelf ? Number(selectedChampionId) || 0 : 0)
    return {
      member,
      index,
      card,
      loading: !!(players && players.loading && players.loading(member)),
      name: players && players.nameOf ? players.nameOf(member, index) : '',
      iconId: players && players.iconOf ? players.iconOf(member) : 0,
      roleLabel: ROLE_LABELS[roleKey] || (member && member.assignedPositionLabel) || '分路未知',
      championName: championId ? championNameOf(assets, championId) : '',
      isSelf,
      squad: puuid ? squads[puuid] || null : null,
    }
  })

  const team = teamSummaryOf(rows.map((row) => row.card).filter(Boolean))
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
        <span className="d-bar-title">双方战绩</span>
        <span className="d-bar-chip">我方 {myTeam.length} 人</span>
        <span className="d-bar-chip dim">敌方 {theirTeam.length || 5} 人未公开</span>
        <span className="d-bar-hint">选人阶段只看我方 · 点卡片查看战绩详情</span>
      </div>
      <div className="d-board">
        <div className="d-trow blue">
          <div className="d-trow-head">
            <span className="dot" />
            <b>蓝队</b>
            <span className={'wr ' + wrClass(team.winRate)}>{pctText(team.winRate)}</span>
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
              <PlayerStatsCard
                key={(row.member && row.member.cellId != null ? row.member.cellId : row.index) + ''}
                card={row.card}
                loading={row.loading}
                name={row.name}
                iconId={row.iconId}
                roleLabel={row.roleLabel}
                championName={row.championName}
                isSelf={row.isSelf}
                squad={row.squad}
                showName={showName}
                modeLabel="全部模式"
                assets={assets}
                api={api}
                count={count}
                puuid={(row.member && row.member.puuid) || ''}
                selfPuuid={selfPuuid}
                onClick={row.member && row.member.puuid ? () => open(row.member, row.index) : null}
              />
            ))}
            {!rows.length ? <div className="d-tc-empty">等待玩家加入</div> : null}
          </div>
        </div>
        <div className="d-trow red">
          <div className="d-trow-head">
            <span className="dot" />
            <b>红队</b>
            <span className="party">选人阶段不可见</span>
          </div>
          <div className="d-trow-cards">
            {Array.from({ length: 5 }).map((_, index) => <HiddenPlayerCard key={index} index={index} />)}
          </div>
        </div>
        <div className="d-board-note">选人阶段只能看到我方 5 人；正式进入游戏、知道对面是谁之后，会显示双方 10 人的完整战绩。</div>
      </div>
    </>
  )
}
