// 匹配中：大号计时 + 队友 + 取消。只显示真实已等待时间，不给没有数据支撑的预计等待。
import { IconX } from '../../components/Icon.jsx'
import { ROLE_LABELS, formatClock, normalizeRoleKey } from '../../lib/clientRoom.js'
import { Avatar, Backdrop, artChampionFor } from '../ui.jsx'

export default function SearchScreen({ queue, members, showName, summoner, assets, busy, elapsedSec, onCancel }) {
  const groupKey = (queue && queue.group) || 'sr'
  const nameOf = (member, index) => member.name || (member.isSelf && summoner ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ''}` : '') || `玩家 ${index + 1}`
  return (
    <section className="cl-page lb-screen lb-center-screen lb-searching">
      <Backdrop championId={artChampionFor(groupKey, assets)} assets={assets} />
      <div className="lb-found" style={{ flexDirection: 'column' }}>
        <span className="lb-pill"><i />正在匹配</span>
        <h2 className="lb-h2">{(queue && queue.name) || '正在寻找对手'}</h2>
        <div className="lb-clock" role="timer" aria-label="已等待时间">{formatClock(elapsedSec)}</div>
        <div className="lb-wait-line" aria-hidden="true" />
        <p className="lb-found-sub">已等待 · 找到对局后这里会自动切到接受界面</p>
        {members.length ? (
          <div className="lb-party" aria-label="一起排队的队友">
            {members.map((member, index) => (
              <span key={(member.puuid || member.summonerId || index) + ''} className="lb-pchip">
                <Avatar iconId={member.iconId} name={nameOf(member, index)} size={34} />
                <span>
                  <b>{showName ? nameOf(member, index) : '●●●●●●'}</b>
                  <span>{ROLE_LABELS[normalizeRoleKey(member.position)] || (member.ready !== false ? '已准备' : '未准备')}</span>
                </span>
              </span>
            ))}
          </div>
        ) : null}
        <button type="button" className="lb-btn" style={{ marginTop: 26 }} disabled={!!busy} onClick={onCancel}>
          <IconX size={14} />{busy === 'queue:cancel' ? '正在取消…' : '取消匹配'}
        </button>
      </div>
    </section>
  )
}
