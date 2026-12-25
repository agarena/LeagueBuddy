// 房间玩家卡：卡背是最近使用英雄的最新皮肤原画，上面是身份、近期胜率、时段与总胜率、常用英雄与分路、最近 4 场。
// 数字全部来自真实统计；没有记录时显示「暂无记录」，不拿别的模式冒充。
import { Avatar, ChampIcon, Splash, championNameOf, latestSkinOf } from '../ui.jsx'
import { kdaText, pctText, positionLabel, relativeTime, wrClass } from '../../lib/playerCardStats.js'
import { formatGameClock, queueLabel } from '../../lib/matchStats.js'
import { hiddenNameCode } from '../../lib/nameVisibility.js'

function skinLabel(skinName, championName) {
  const skin = String(skinName || '').trim()
  const champ = String(championName || '').trim()
  if (!skin || !champ) return skin
  const pattern = champ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[·\s]+/g, '[\\s·]*')
  return skin.replace(new RegExp(pattern, 'i'), '').replace(/^[\s·\-]+|[\s·\-]+$/g, '') || skin
}

const LANE_ARROW = (
  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
    <path d="M2 10 10 2M10 2H5M10 2v5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
  </svg>
)

export default function PlayerCard({ member, index, card, loading, allSummary, scopeLabel, slotLabel, displayName, showName, assets, now, canViewAll, onOpen, onViewAll }) {
  const isSelf = !!member.isSelf
  const hasData = !!(card && card.hasData)
  const all = allSummary && Number(allSummary.games) > 0 ? allSummary : null
  const badge = member.isLeader
    ? <span className="lb-badge lb-badge-gold">房主</span>
    : member.ready === false
      ? <span className="lb-badge lb-badge-red">未准备</span>
      : <span className="lb-badge lb-badge-teal">已准备</span>
  const sub = hasData
    ? `${isSelf ? '你 · ' : ''}${scopeLabel} ${card.total.games} 场`
    : (all ? `${isSelf ? '你 · ' : ''}全部模式 ${all.games} 场` : (isSelf ? '你' : ''))
  const recentWinRate = card ? (card.recent.games ? card.recent.winRate : card.total.winRate) : null
  const wrSub = card && card.recent.games ? `最近 ${card.recent.games} 场 · ${card.recent.wins} 胜` : ''
  const lastChampionId = card ? card.lastChampionId : 0
  const lastName = lastChampionId ? championNameOf(assets, lastChampionId) : ''
  const latestSkin = lastChampionId ? latestSkinOf(assets, lastChampionId) : null
  const skinTag = latestSkin ? (skinLabel(latestSkin.name, lastName) || '最新皮肤') : ''
  const recent = card ? card.recentGames.slice(0, 4) : []

  const open = () => { if (typeof onOpen === 'function') onOpen() }
  const name = showName ? displayName : hiddenNameCode(member.puuid || displayName || index)

  let body = null
  if (!hasData) {
    body = (
      <div className="lb-pcard-nodata">
        <b>{scopeLabel === '全部模式' ? '暂无对局记录' : `${scopeLabel}暂无记录`}</b>
        {scopeLabel === '全部模式'
          ? '还没有可统计的对局。打完一局后会自动同步到这里。'
          : `这名玩家在${scopeLabel}下还没有可统计的对局。${all ? `全部模式共 ${all.games} 场，胜率 ${pctText(all.winRate)}。` : ''}`}
        {canViewAll ? (
          <button
            type="button"
            className="lb-b2 lb-b2-sm"
            onClick={(event) => { event.stopPropagation(); onViewAll() }}
          >
            查看全部模式
          </button>
        ) : null}
      </div>
    )
  } else {
    body = (
      <>
        <div className="lb-pcard-hero">最近使用 · {lastName || '暂无记录'} {skinTag ? <i>{skinTag}</i> : null}</div>
        <div className="lb-pcard-wr">
          <span className={'lb-fig wr ' + wrClass(recentWinRate)}>{pctText(recentWinRate)}</span>
          <div className="wr-side">
            <div className="lb-k">近期胜率</div>
            <div className="n">{wrSub}</div>
          </div>
        </div>
        <div className="lb-pcard-metrics">
          <div className="lb-pcard-metric">
            <span className="lb-k">当前时段 {slotLabel}</span>
            <div className="v"><b className={wrClass(card.timeSlot.winRate)}>{pctText(card.timeSlot.winRate)}</b><i>{card.timeSlot.games ? `${card.timeSlot.games} 场` : '—'}</i></div>
          </div>
          <div className="lb-pcard-metric">
            <span className="lb-k">{scopeLabel}总胜率</span>
            <div className="v"><b className={wrClass(card.total.winRate)}>{pctText(card.total.winRate)}</b><i>{card.total.games} 场</i></div>
          </div>
        </div>
        <div className="lb-pcard-sec">
          <span className="lb-k">常用英雄</span>
          <div className="lb-pcard-champs">
            {card.champs.slice(0, 3).map((champ) => {
              const champName = championNameOf(assets, champ.championId)
              return (
                <div key={champ.championId} className="ch" title={`${champName} · ${champ.games} 场 · 胜率 ${pctText(champ.winRate)}`}>
                  <ChampIcon id={champ.championId} size={null} />
                  <div className="ch-txt">
                    <b>{champName}</b>
                    <span>{champ.games} 场 <em className={wrClass(champ.winRate)} style={{ fontStyle: 'normal' }}>{pctText(champ.winRate)}</em></span>
                  </div>
                </div>
              )
            })}
            {!card.champs.length ? <span className="lb-k">暂无记录</span> : null}
          </div>
        </div>
        <div className="lb-pcard-sec">
          <span className="lb-k">常用分路</span>
          <div className="lb-pcard-lanes">
            {card.lanes.slice(0, 2).map((lane) => (
              <span key={lane.key} className="lb-badge" title={`${lane.label} · ${lane.games} 场 · 胜率 ${pctText(lane.winRate)}`}>
                {LANE_ARROW}{lane.label} <b className="lb-fig" style={{ fontSize: 12 }}>{pctText(lane.winRate)}</b> <i style={{ fontStyle: 'normal', color: 'var(--lb-dim)' }}>{lane.games} 场</i>
              </span>
            ))}
            {!card.lanes.length ? <span className="lb-k">暂无记录</span> : null}
          </div>
        </div>
      </>
    )
  }

  return (
    <article
      className={'lb-pcard' + (isSelf ? ' is-self' : '') + (loading ? ' is-loading' : '')}
      style={{ '--i': index }}
      tabIndex={0}
      role="button"
      aria-label={`查看 ${name} 的战绩详情`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        open()
      }}
    >
      {lastChampionId ? <Splash championId={lastChampionId} assets={assets} className="lb-pcard-art" /> : null}
      <div className="lb-pcard-scrim" aria-hidden="true" />
      <div className="lb-pcard-top">
        <Avatar iconId={member.iconId} name={name} size={44} className="gold" />
        <div className="lb-pcard-id">
          <b>{name}</b>
          <span>{member.level ? `Lv.${member.level}` : (loading ? '正在读取战绩…' : sub)}</span>
        </div>
        {badge}
      </div>
      <div className="lb-pcard-main">
        {hasData ? body : (loading ? <div className="lb-pcard-loading">正在读取战绩…</div> : body)}
      </div>
      <div className="lb-pcard-recent">
        <div className="lb-pcard-recent-head"><span className="lb-k">近期战绩</span><span className="go">查看详情 →</span></div>
        {recent.map((game) => {
          const championName = championNameOf(assets, game.championId)
          const lane = positionLabel(game.position)
          const title = `${championName} · ${lane || queueLabel(game.queueId)} · ${game.win ? '胜利' : '失败'} · ${formatGameClock(game.durationSec)}`
          return (
            <div key={game.gameId} className={'lb-rg-row ' + (game.win ? 'is-win' : 'is-loss')} title={title}>
              <ChampIcon id={game.championId} size={null} />
              <span className="lb-rg-mid">
                <span className="lb-rg-kda">{kdaText(game)}</span>
                <span className="lb-rg-meta">{lane || championName}</span>
              </span>
              <span className={'lb-rg-res ' + (game.win ? 'is-win' : 'is-loss')}>
                {game.win ? '胜' : '负'}
                <span className="lb-rg-meta">{relativeTime(game.creation, now)}</span>
              </span>
            </div>
          )
        })}
        {!recent.length ? <div className="lb-k" style={{ padding: '6px 2px' }}>{loading ? ' ' : '暂无对局可展示'}</div> : null}
      </div>
    </article>
  )
}
