// 房间角色卡：只放结论——身份、位置、准备状态、当前模式胜率与近 10 场走势；明细在下方单独看。
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { Avatar, PositionIcon, Splash, splitDisplayName } from '../ui.jsx'
import { seatSummary } from './roomStats.js'

export default function SeatCard({ member, index, stats, loading, displayName, showName, assets, selected, onSelect }) {
  const roleKey = normalizeRoleKey(member.position)
  const summary = seatSummary(stats)
  const { base, tag } = splitDisplayName(showName ? displayName : '●●●●●●')
  const status = member.isLeader ? ['gold', '房主'] : member.ready === false ? ['danger', '未准备'] : ['line', '已准备']
  const record = loading ? '读取中…' : summary ? (
    <>
      {summary.games} 场<br />
      <b>{summary.wins}</b> 胜 <i>{summary.losses}</i> 负
    </>
  ) : (member.puuid ? '暂无战绩' : '等待玩家加入')
  return (
    <button
      type="button"
      className={'lb-seat' + (member.isSelf ? ' lb-seat-self' : '') + (selected ? ' sel' : '')}
      style={{ '--i': index }}
      aria-pressed={selected}
      title="查看该玩家的详细战绩"
      onClick={onSelect}
    >
      <Splash championId={summary ? summary.lastChampionId : 0} assets={assets} className="art" />
      <div className="lb-seat-top">
        <Avatar iconId={member.iconId} name={showName ? displayName : '?'} size={40} />
        <span className="nm">
          <b>{base}{member.isSelf ? <em>你</em> : null}</b>
          <span>{tag ? `#${tag} · ` : ''}{member.level ? `Lv.${member.level}` : '等级未知'}</span>
        </span>
      </div>
      <span className="lb-seat-status"><span className={'lb-tag ' + status[0]}>{status[1]}</span></span>
      <div className="lb-seat-info">
        <div className="lb-seat-role"><PositionIcon role={roleKey} />{ROLE_LABELS[roleKey] || '任意位置'}</div>
        <div className="lb-seat-wr">
          <b>{summary && summary.winRate != null ? `${Math.round(summary.winRate)}%` : '—'}</b>
          <span>{record}</span>
        </div>
        <div className="lb-seat-form" aria-label="最近 10 场胜负">
          {summary ? summary.form.map((win, i) => <i key={i} className={win ? 'w' : 'l'} />) : null}
          {summary && summary.kda != null ? <b>KDA {summary.kda.toFixed(2)}</b> : null}
        </div>
      </div>
    </button>
  )
}
