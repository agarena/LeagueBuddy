// 阿卡丽原版风格玩家卡（React + 纯 CSS 实现）：选人「战绩查询」与对局「历史」页签共用。
// 数据全部来自当前队列 queueId 对应的战绩（useOngoingCards -> matches:ongoing-cards -> SGP tag=q_${queueId}）。
import {
  PREMADE_COLORS,
  RANKED_MEDALS,
  buildCardTags,
  championUsageOf,
  matchRowView,
} from '../lib/akariPlayerCard.js'
import { hiddenNameCode } from '../lib/nameVisibility.js'
import { normalizeRoleKey } from '../lib/clientRoom.js'
import { Avatar, ChampIcon, PositionIcon, championNameOf, splitDisplayName } from './ui.jsx'
import '../styles/deck/akari-player-card.css'

const mask = (showName, text, seed = '') => (showName ? text : hiddenNameCode(seed || text))

function winRateClass(winRate) {
  const wr = Number(winRate)
  if (!Number.isFinite(wr)) return ''
  if (wr >= 0.53) return 'wr-high'
  if (wr <= 0.47) return 'wr-low'
  return ''
}

function rankCell(entry) {
  if (!entry) return { isEmpty: true, medal: '', text: '' }
  const tier = String(entry.tier || '').toUpperCase()
  const lp = Number(entry.lp != null ? entry.lp : 0)
  const label = entry.text || (entry.label ? `${entry.label} ${lp}` : '')
  return { isEmpty: false, medal: RANKED_MEDALS[tier] || '', text: label }
}

export function SkeletonCard() {
  return (
    <div className="akpc-card akpc-skel" aria-hidden="true">
      <div style={{ display: 'flex', gap: 12 }}>
        <span className="akpc-avatar" style={{ background: 'rgba(255,255,255,0.08)' }} />
        <div className="akpc-id">
          <div className="akpc-skel-line" />
          <div className="akpc-skel-line short" />
        </div>
      </div>
      <div className="akpc-skel-line" />
      <div className="akpc-skel-line short" />
      <div className="akpc-skel-line" />
      <div className="akpc-skel-line" />
    </div>
  )
}

export default function PlayerOngoingCard({
  row = {},
  showName = true,
  assets,
  loading = false,
  onOpen,
  index = 0,
  ongoing = null,
  queueInfo = {},
  queueId = 0,
  gameMode = '',
  kdaOutlier = null,
  selfPuuid = '',
  onRetry = null,
}) {
  const isBot = !!row.isBot
  const puuid = String(row.puuid || '')
  const member = row.member && typeof row.member === 'object' ? row.member : {}
  const cardChampionId = Number(row.championId || member.revealedChampionId || member.championId || member.pickIntentId) || 0

  const analysis = (ongoing && ongoing.analysis) || null
  const games = ongoing && Array.isArray(ongoing.games) ? ongoing.games : []
  const summoner = (ongoing && ongoing.summoner) || {}

  const rawName = isBot ? '电脑' : (row.name || summoner.gameName || '玩家')
  const { base, tag } = splitDisplayName(rawName)
  const fullBase = isBot ? '电脑' : (base || '玩家')
  const shownBase = isBot ? '电脑' : mask(showName, fullBase, puuid || fullBase)
  const shownTag = showName ? String((row.tagLine || tag || summoner.tagLine) || '—') : ''
  const fullName = shownBase + (shownTag ? `#${shownTag}` : '')

  const clickable = !isBot && !!puuid && typeof onOpen === 'function'
  const level = Number(summoner.level || row.level) || 0
  const squadLetter = (row.squad && row.squad.letter && PREMADE_COLORS[row.squad.letter]) ? row.squad.letter : ''
  const premadeColor = squadLetter ? PREMADE_COLORS[squadLetter] : null

  const ranked = (ongoing && ongoing.ranked) || row.ranked || {}
  const soloCell = rankCell(ranked.solo || null)
  const flexCell = rankCell(ranked.flex || null)
  const rankTitle = [
    `单双：${soloCell.isEmpty ? '未定级' : soloCell.text}`,
    `灵活：${flexCell.isEmpty ? '未定级' : flexCell.text}`,
  ].join('\n')

  const resolvedMode = gameMode || (queueInfo && queueInfo[queueId] && queueInfo[queueId].gameMode) || ''
  const isCherry = resolvedMode === 'CHERRY'
  const laneRoleKey = normalizeRoleKey(row.role || row.roleKey || member.assignedPosition)
  const showPosition = !isCherry && !!laneRoleKey && !['ARAM', 'KIWI', 'KIWI_JADE'].includes(resolvedMode)
  const recentPositions = analysis && analysis.positions
    ? Object.entries(analysis.positions)
      .filter(([p, count]) => p !== 'NONE' && Number(count) > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
    : []

  const tags = buildCardTags({
    analysis,
    isSelf: !!row.isSelf || (!!selfPuuid && puuid === selfPuuid),
    squadLetter,
    privacy: summoner.privacy || '',
  })
  const champs = championUsageOf(analysis, 9)

  const cardStyle = premadeColor ? { borderColor: premadeColor.border } : undefined

  return (
    <article className="akpc-card" style={cardStyle} aria-label={`${fullName} 战绩卡`}>
      {premadeColor ? <div className="akpc-deco" style={{ backgroundColor: premadeColor.fg }} /> : null}

      <header className="akpc-head">
        <button
          type="button"
          className="akpc-avatar-btn"
          disabled={!clickable}
          title={clickable ? `查看 ${fullName} 的战绩详情` : undefined}
          onClick={clickable ? onOpen : undefined}
        >
          <span className="akpc-avatar">
            {cardChampionId > 0 ? (
              <ChampIcon id={cardChampionId} size={null} className="akpc-avatar-img" />
            ) : isBot ? (
              <span className="akpc-avatar-bot" aria-hidden="true">电脑</span>
            ) : (
              <Avatar iconId={row.profileIconId} name={rawName} size={null} className="akpc-avatar-img" />
            )}
            {level > 0 ? <em className="akpc-level" title={`召唤师等级 ${level}`}>{level}</em> : null}
          </span>
        </button>

        <div className="akpc-id">
          <div className="akpc-name-line">
            <button
              type="button"
              className="akpc-name-btn"
              style={premadeColor ? { color: premadeColor.fg } : undefined}
              disabled={!clickable}
              title={clickable ? `查看 ${fullName} 的战绩详情${premadeColor ? `（小队 ${squadLetter}）` : ''}` : undefined}
              onClick={clickable ? onOpen : undefined}
            >
              <span className="akpc-name-text" style={premadeColor ? { color: premadeColor.fg } : undefined}>{shownBase}</span>
              {shownTag ? <span className="akpc-tagline">#{shownTag}</span> : null}
            </button>
          </div>

          <div className="akpc-ranks" title={rankTitle}>
            <div className={'akpc-rank-cell' + (soloCell.isEmpty ? ' is-empty' : '')}>
              {soloCell.isEmpty
                ? <span className="akpc-rank-unranked">未定级</span>
                : <>{soloCell.medal ? <img className="akpc-medal" src={soloCell.medal} alt="" /> : null}<span className="akpc-rank-text">{soloCell.text}</span></>}
            </div>
            <div className={'akpc-rank-cell' + (flexCell.isEmpty ? ' is-empty' : '')}>
              {flexCell.isEmpty
                ? <span className="akpc-rank-unranked">未定级</span>
                : <>{flexCell.medal ? <img className="akpc-medal" src={flexCell.medal} alt="" /> : null}<span className="akpc-rank-text">{flexCell.text}</span></>}
            </div>
          </div>
        </div>
      </header>

      <div className="akpc-stats">
        {isCherry ? (
          analysis && analysis.winLoss && analysis.winLoss.cherry ? (
            <div className={'akpc-stat-main ' + winRateClass(analysis.winLoss.cherry.winRate)} title={`该玩家斗魂竞技场 ${analysis.winLoss.cherry.count} 场，首位率 ${(Number(analysis.winLoss.cherry.top1Rate) * 100).toFixed(1)}%`}>
              {Math.round(Number(analysis.winLoss.cherry.winRate) * 100)}%
              <span className="akpc-wr-rate-sub"> / </span>
              {Math.round(Number(analysis.winLoss.cherry.top1Rate) * 100)}%
              <span className="akpc-wr-count">({analysis.winLoss.cherry.count})</span>
            </div>
          ) : (
            <div className="akpc-stat-main"><span className="akpc-stat-na">- %</span></div>
          )
        ) : analysis && analysis.winLoss && analysis.winLoss.all ? (
          <div
            className={'akpc-stat-main ' + winRateClass(analysis.winLoss.all.winRate)}
            title={`在近期 ${analysis.count} 场对局中，该玩家的胜率为 ${Math.round(Number(analysis.winLoss.all.winRate) * 100)}%，${analysis.winLoss.all.wins || 0} 胜 ${analysis.winLoss.all.losses || 0} 负`}
          >
            {Math.round(Number(analysis.winLoss.all.winRate) * 100)}%
            <span className="akpc-wr-count">({analysis.count})</span>
          </div>
        ) : (
          <div className="akpc-stat-main"><span className="akpc-stat-na">- %</span></div>
        )}

        {analysis && analysis.summary && Number.isFinite(Number(analysis.summary.avgKda)) ? (
          <div
            className={'akpc-stat-main' + (kdaOutlier === 'over' ? ' kda-over' : (kdaOutlier === 'below' ? ' kda-below' : ''))}
            title={`在近期 ${analysis.count} 场对局中，该玩家的平均 KDA 是 ${Number(analysis.summary.avgKda).toFixed(2)} (${(Number(analysis.summary.kills) / (analysis.count || 1)).toFixed(2)} / ${(Number(analysis.summary.deaths) / (analysis.count || 1)).toFixed(2)} / ${(Number(analysis.summary.assists) / (analysis.count || 1)).toFixed(2)})`}
          >
            {Number(analysis.summary.avgKda).toFixed(2)}
          </div>
        ) : (
          <div className="akpc-stat-main"><span className="akpc-stat-na">N/A</span></div>
        )}

        {showPosition ? (
          <div className="akpc-pos" title={`当前分路：${laneRoleKey}${recentPositions.length ? '，近期偏好：' + recentPositions.map(([p]) => p).join(' / ') : ''}`}>
            <PositionIcon role={laneRoleKey} className="akpc-pos-icon" />
            {recentPositions.length ? <span className="akpc-pos-sep" /> : null}
            {recentPositions.map(([pos]) => (
              <PositionIcon key={pos} role={normalizeRoleKey(pos)} className="akpc-pos-icon" />
            ))}
          </div>
        ) : null}
      </div>

      <div className="akpc-tags">
        {tags.map((tag) => (
          <span key={tag.id} className="akpc-tag" style={{ backgroundColor: tag.bg, color: tag.color }} title={tag.title || undefined}>
            {tag.text}
          </span>
        ))}
      </div>

      {champs.length ? (
        <div className="akpc-champs">
          {champs.map((c) => (
            <span
              key={c.id}
              className="akpc-champ"
              style={{ boxShadow: `0 0 0 1px ${c.winRate >= 0.5 ? '#2368ca' : '#c94f4f'}` }}
              title={`${championNameOf(assets, c.id)} · ${c.games} 场 · 胜率 ${Math.round(c.winRate * 100)}%`}
            >
              <ChampIcon id={c.id} size={null} className="akpc-champ-img" />
            </span>
          ))}
        </div>
      ) : null}

      <div className="akpc-history" role="list" aria-label="近期战绩">
        {games.map((game, gameIndex) => {
          const view = matchRowView(game, queueInfo)
          return (
            <div key={game.gameId || gameIndex} className={'akpc-match ' + view.theme} role="listitem" title={view.title}>
              <ChampIcon id={game.championId} size={null} className="akpc-mchamp" />
              <span className="akpc-mmeta">
                <b className="akpc-mmode">{view.modeName}</b>
                <span className="akpc-mtime">{view.timeText}<span className="akpc-mres">{view.resultText}</span></span>
              </span>
              <span className="akpc-mkda">{Number(game.kills) || 0} / {Number(game.deaths) || 0} / {Number(game.assists) || 0}</span>
              <span className="akpc-midx">#{gameIndex + 1}</span>
            </div>
          )
        })}
      </div>

      {loading && !games.length && !isBot ? (
        <div className="akpc-overlay"><span>加载中...</span></div>
      ) : ongoing && ongoing.error && !games.length && !isBot ? (
        <div className="akpc-overlay is-error">
          <span>无法加载</span>
          {typeof onRetry === 'function' ? <button type="button" className="akpc-retry" onClick={onRetry}>重新加载</button> : null}
        </div>
      ) : !games.length ? (
        <div className="akpc-overlay"><span>无此队列对局记录</span></div>
      ) : null}
    </article>
  )
}
