import { useMemo, useState } from 'react'
import { pct, compareShort } from '../data.js'
import Panel from './Panel.jsx'

function ChampionAvatar({ champ }) {
  const [broken, setBroken] = useState(false)
  if (!champ.icon || broken) {
    return (
      <span className="rd-champ-avatar is-fallback" aria-hidden="true">
        {String(champ.name || '?').slice(0, 1)}
      </span>
    )
  }
  return (
    <img
      className="rd-champ-avatar"
      src={champ.icon}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setBroken(true)}
    />
  )
}

export default function ChampionPanel({ dash }) {
  const { champions, total, baseline } = dash
  const [sortBy, setSortBy] = useState('games')

  const top = useMemo(() => {
    const rows = champions.qualified.slice()
    if (sortBy === 'winrate') rows.sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.championId - b.championId)
    else rows.sort((a, b) => b.games - a.games || b.winRate - a.winRate || a.championId - b.championId)
    return rows.slice(0, 6)
  }, [champions.qualified, sortBy])

  const maxShare = Math.max(0.0001, ...top.map((row) => row.share))
  const sparse = champions.qualified.length <= 2

  return (
    <Panel
      code="M4"
      title="英雄池"
      en="CHAMPION POOL"
      className={'rd-panel-champions' + (sparse ? ' is-sparse' : '')}
      delay={300}
      meta={
        <>
          <div className="rd-toggle" role="group" aria-label="英雄排序">
            <button type="button" className={sortBy === 'games' ? 'is-active' : ''} aria-pressed={sortBy === 'games'} onClick={() => setSortBy('games')}>
              场次
            </button>
            <button
              type="button"
              className={sortBy === 'winrate' ? 'is-active' : ''}
              aria-pressed={sortBy === 'winrate'}
              onClick={() => setSortBy('winrate')}
              title="仅对出场 ≥5 场的英雄按胜率排序"
            >
              胜率
            </button>
          </div>
        </>
      }
    >
      <div className="rd-champ-summary">
        <p>
          <b>{champions.totalChampions}</b> 个英雄 <i aria-hidden="true" /> 前 5 占 <em>{pct(champions.top5Share)}</em> 场次
        </p>
        <div className="rd-concentration" title={`前 5 英雄出场占比 ${pct(champions.top5Share)}`}>
          <i style={{ width: `${Math.min(100, champions.top5Share * 100)}%` }} />
        </div>
      </div>

      <div className="rd-champ-list" key={sortBy}>
        {top.map((champ, index) => {
          const tone = champ.delta > 1 ? 'up' : champ.delta < -1 ? 'down' : 'flat'
          return (
            <div className="rd-champ-row" key={champ.championId} style={{ '--rd-i': index }}>
              <span className="rd-champ-rank">{String(index + 1).padStart(2, '0')}</span>
              <div className="rd-champ-id">
                <ChampionAvatar champ={champ} />
                <div>
                  <b title={champ.name}>{champ.name}</b>
                  <small title={`出场 ${champ.games} 场，占当前模式 ${pct(champ.share)}`}>
                    {champ.games} 场 · {pct(champ.share)}
                  </small>
                </div>
              </div>
              <div className="rd-champ-share" aria-hidden="true">
                <div className="rd-champ-share-track">
                  <i style={{ width: `${(champ.share / maxShare) * 100}%` }} />
                </div>
                <small>出场占比</small>
              </div>
              <div className="rd-champ-wr">
                <b className={`is-${tone}`}>{pct(champ.winRate)}</b>
                <span className={`rd-champ-delta is-${tone}`}>
                  {compareShort(champ.delta, 1)}
                  {champ.sampleLevel === 'limited' ? <i title="样本 5–19 场，仅作参考">*</i> : null}
                </span>
              </div>
              <div className="rd-champ-kda">
                <b>{Number(champ.kda || 0).toFixed(1)}</b>
                <small>KDA</small>
              </div>
            </div>
          )
        })}
        {!top.length ? <div className="rd-empty-line">当前模式没有出场 ≥5 场的英雄。</div> : null}
      </div>

      {sparse ? (
        <div className="rd-champ-gate">
          <div className="rd-side-title">
            <span>样本门槛</span>
            <small>MIN 5 GAMES</small>
          </div>
          <div className="rd-champ-gate-main">
            <b>{champions.qualified.length}</b>
            <span>/ {champions.totalChampions} 名英雄达到 5 场门槛</span>
          </div>
          <div className="rd-champ-gate-bar" aria-hidden="true">
            <i style={{ width: `${(champions.qualified.length / Math.max(1, champions.totalChampions)) * 100}%` }} />
          </div>
          <p>当前模式只有 {total} 场，未达门槛的英雄合并展示，不参与胜率比较；增加对局后会自动展开更多英雄行。</p>
        </div>
      ) : null}

      <div className="rd-champ-fold">
        {champions.unqualifiedCount > 0 ? (
          <>
            <span>
              其余 {champions.unqualifiedCount} 名英雄 · 共 {champions.unqualifiedGames} 场
            </span>
            <small>出场 &lt;5 场，不参与胜率对比</small>
          </>
        ) : (
          <span>全部英雄均已达到 5 场样本门槛</span>
        )}
        <span className="rd-champ-total">{total} 场样本</span>
      </div>
    </Panel>
  )
}
