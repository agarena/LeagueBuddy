// 阿卡丽风格玩家卡：选人「战绩查询」与进入游戏「历史」页签共用同一张卡。
// 固定尺寸（260×440），内容区依次是身份与段位 / 近期胜率与 KDA / 标签 / 常用英雄 / 近期战绩（内部滚动）。
import { fmtGameTime, pctText, wrClass } from '../lib/playerCardStats.js'
import { queueLabel } from '../lib/matchStats.js'
import { ROLE_LABELS } from '../lib/clientRoom.js'
import { hiddenNameCode } from '../lib/nameVisibility.js'
import { Avatar, ChampIcon, PositionIcon, championNameOf, splitDisplayName } from './ui.jsx'

const mask = (showName, text, seed = '') => (showName ? text : hiddenNameCode(seed || text))

const QUEUE_SHORT = {
  420: '单双排位',
  440: '灵活组排',
  450: '极地大乱斗',
  2400: '海克斯大乱斗',
  2410: '海克斯大乱斗',
  2450: '海克斯大乱斗',
  430: '普通匹配',
  480: '快速匹配',
  900: '无限火力',
  1700: '斗魂竞技场',
  830: '人机',
  840: '人机',
  850: '人机',
}

export function shortQueueName(queueId) {
  const id = Number(queueId) || 0
  return QUEUE_SHORT[id] || queueLabel(id) || '对局'
}

export function historyFromCard(card) {
  if (!card || !card.hasData) return null
  const total = card.total || {}
  const recent = Array.isArray(card.recentGames) ? card.recentGames : []
  const champs = Array.isArray(card.champs) ? card.champs : []
  const lanes = Array.isArray(card.lanes) ? card.lanes : []
  const winRate = total.winRate != null && Number.isFinite(Number(total.winRate)) ? Number(total.winRate) / 100 : null
  return {
    count: Number(total.games) || 0,
    wins: Number(total.wins) || 0,
    winRate,
    avgKda: Number(card.kda) > 0 ? Number(card.kda) : null,
    recent,
    champions: champs.map((row) => ({
      championId: row.championId,
      games: row.games,
      wins: row.wins,
      winRate: Number.isFinite(Number(row.winRate)) ? Number(row.winRate) / 100 : 0,
    })),
    positions: lanes.map((lane) => ({ position: String(lane.key || '').toUpperCase(), games: lane.games })),
    mainPosition: lanes[0] ? String(lanes[0].key || '').toUpperCase() : '',
  }
}

// 选人阶段用玩家公开战绩统计（summary / overview / recentGames / champions / lanes）拼出同一份历史结构
export function historyFromStats(stats) {
  if (!stats || typeof stats !== 'object') return null
  const summary = stats.summary && typeof stats.summary === 'object' ? stats.summary : {}
  const overview = stats.overview && typeof stats.overview === 'object' ? stats.overview : {}
  const count = Number(summary.games) || 0
  const wins = Number(summary.wins) || 0
  const rawRate = Number(summary.winRate)
  const winRate = count ? wins / count : (Number.isFinite(rawRate) ? (rawRate > 0 && rawRate <= 1 ? rawRate : rawRate / 100) : null)
  const avgKda = Number(overview.avgKda) > 0 ? Number(overview.avgKda) : (Number(summary.kda) > 0 ? Number(summary.kda) : null)
  const recent = Array.isArray(stats.recentGames) ? stats.recentGames : []
  const champions = (Array.isArray(stats.champions) ? stats.champions : [])
    .map((row) => ({
      championId: Number(row.championId) || 0,
      games: Number(row.games) || 0,
      wins: Number(row.wins) || 0,
      winRate: Number.isFinite(Number(row.winRate)) ? Number(row.winRate) : 0,
    }))
    .filter((row) => row.championId > 0 && row.games > 0)
  const positions = (Array.isArray(stats.lanes) ? stats.lanes : [])
    .map((lane) => ({ position: String(lane.position || '').toUpperCase(), games: Number(lane.games) || 0 }))
    .filter((lane) => lane.games > 0)
  const mainPosition = String(overview.mainPosition || (positions[0] && positions[0].position) || '').toUpperCase()
  return { count, wins, winRate, avgKda, recent, champions, positions, mainPosition }
}

export function historyOfRow(row) {
  if (!row || row.isBot) return null
  const hist = row.history
  if (hist && (Number(hist.count) > 0 || (Array.isArray(hist.recent) && hist.recent.length))) return hist
  const fallback = historyFromCard(row.card)
  if (fallback) return fallback
  return hist || null
}

export function teamSummaryOfRows(rows) {
  let games = 0
  let wins = 0
  let kdaWeighted = 0
  let kdaWeight = 0
  for (const row of rows) {
    const hist = historyOfRow(row)
    if (!hist || !Number(hist.count)) continue
    const count = Number(hist.count) || 0
    games += count
    wins += Number(hist.wins) || 0
    const kda = Number(hist.avgKda)
    if (Number.isFinite(kda) && kda > 0) {
      kdaWeighted += kda * count
      kdaWeight += count
    }
  }
  return { winRate: games ? wins / games : null, kda: kdaWeight ? kdaWeighted / kdaWeight : null }
}

function streakOfRecent(recent) {
  const list = (Array.isArray(recent) ? recent : []).filter((game) => game && !game.remake && !game.abort)
  if (!list.length) return null
  const first = list[0].win === true
  let n = 0
  for (const game of list) {
    if ((game.win === true) === first) n += 1
    else break
  }
  return n >= 2 ? { win: first, n } : null
}

function rankText(entry) {
  if (!entry || !entry.label) return '未定级'
  return entry.lp != null ? `${entry.label} ${entry.lp}` : entry.label
}

function MatchRow({ game, assets }) {
  const win = game && game.win === true
  const result = game && game.remake ? '重开' : (game && game.abort ? '终止' : (win ? '胜' : '负'))
  const mode = shortQueueName(game && game.queueId)
  const time = fmtGameTime(game && game.creation)
  const title = `${championNameOf(assets, game && game.championId) || '英雄'} · ${mode} · ${time} · ${result}`
  return (
    <div className={'igc-match ' + (win ? 'w' : 'l')} role="listitem" title={title}>
      <ChampIcon id={game && game.championId} size={null} className="igc-mchamp" />
      <span className="igc-mmeta">
        <b className="igc-mmode">{mode}</b>
        <span className="igc-mtime">{time} <em>{result}</em></span>
      </span>
      <span className="igc-mkda">{Number(game && game.kills) || 0}<i>/</i>{Number(game && game.deaths) || 0}<i>/</i>{Number(game && game.assists) || 0}</span>
    </div>
  )
}

export function SkeletonCard() {
  return (
    <div className="igc-card is-skel" aria-hidden="true">
      <div className="igc-head">
        <span className="igc-skel igc-skel-avatar" />
        <span className="igc-skel-lines"><i /><i /></span>
      </div>
      <span className="igc-skel igc-skel-bar" />
      <span className="igc-skel igc-skel-bar short" />
      <span className="igc-skel igc-skel-block" />
    </div>
  )
}

export default function PlayerOngoingCard({ row, showName, assets, loading, onOpen, index }) {
  const hist = historyOfRow(row)
  const recent = Array.isArray(hist && hist.recent) ? hist.recent.slice(0, 10) : []
  const champs = Array.isArray(hist && hist.champions) ? hist.champions.slice(0, 6) : []
  const count = hist ? Number(hist.count) || 0 : 0
  const winRate = hist && hist.winRate != null && Number.isFinite(Number(hist.winRate)) ? Number(hist.winRate) : null
  const avgKda = hist && Number(hist.avgKda) > 0 ? Number(hist.avgKda) : null
  const streak = streakOfRecent(recent)
  const liveInfo = row.live
  const econ = liveInfo && liveInfo.economy ? liveInfo.economy : null
  const liveKda = row.liveKda
  const ranked = row.ranked && typeof row.ranked === 'object' ? row.ranked : null
  const solo = ranked ? ranked.solo || null : null
  const flex = ranked ? ranked.flex || null : null
  const showRanks = !!(solo || flex)
  const { base, tag } = splitDisplayName(row.isBot ? '电脑' : (row.name || '玩家'))
  const shownBase = row.isBot ? '电脑' : mask(showName, base || row.name || '玩家', row.puuid || row.name || index)
  const shownTag = row.isBot ? '' : (showName ? (row.tagLine || tag) : '')
  const fullName = shownBase + (shownTag ? `#${shownTag}` : '')
  const clickable = !row.isBot && !!row.puuid && typeof onOpen === 'function'
  const levelBadge = row.level > 0 ? row.level : (econ && econ.level ? econ.level : 0)
  const member = row.member && typeof row.member === 'object' ? row.member : {}
  const cardChampionId = Number(row.championId || member.revealedChampionId || member.championId || member.pickIntentId) || 0
  const roleKey = row.role
  const wrPct = winRate != null ? winRate * 100 : null

  const tags = []
  if (row.isSelf) tags.push(<em key="self" className="self">自己</em>)
  if (row.isBot) tags.push(<em key="bot" className="bot">电脑</em>)
  if (liveKda) tags.push(<em key="kda" className="kda">{econ && econ.level ? `Lv.${econ.level} ` : ''}{liveKda.kills}/{liveKda.deaths}/{liveKda.assists}</em>)
  if (liveInfo && liveInfo.alive === false) tags.push(<em key="dead" className="dead">阵亡{econ && econ.respawnTimer ? ` ${econ.respawnTimer}s` : ''}</em>)
  else if (liveInfo && liveInfo.alive === true) tags.push(<em key="alive" className="alive">存活</em>)
  if (streak) tags.push(<em key="streak" className={streak.win ? 'streak-w' : 'streak-l'}>{streak.n}{streak.win ? '连胜' : '连败'}</em>)
  else if (winRate != null && winRate >= 0.55) tags.push(<em key="hot" className="hot">高胜率</em>)

  return (
    <article className={'igc-card' + (row.isSelf ? ' is-self' : '') + (row.isBot ? ' is-bot' : '')} aria-label={`${fullName} 战绩卡`}>
      <header className="igc-head">
        <span className="igc-avatar">
          {cardChampionId > 0
            ? <ChampIcon id={cardChampionId} size={null} className="igc-avatar-img" />
            : row.isBot
              ? <span className="igc-avatar-bot" aria-hidden="true">电脑</span>
              : <Avatar iconId={row.profileIconId} name={row.name} size={null} className="igc-avatar-img" />}
          {levelBadge > 0 ? <em className="igc-lv" title={row.level > 0 ? `召唤师等级 ${row.level}` : `局内等级 ${levelBadge}`}>{levelBadge}</em> : null}
        </span>
        <span className="igc-id">
          <span className="igc-name-line">
            {clickable ? (
              <button type="button" className="igc-name" title={`查看 ${fullName} 的战绩详情`} onClick={onOpen}>
                {shownBase}{shownTag ? <i>#{shownTag}</i> : null}
              </button>
            ) : (
              <span className="igc-name">{shownBase}{shownTag ? <i>#{shownTag}</i> : null}</span>
            )}
          </span>
          {showRanks ? (
            <span className="igc-ranks">
              <span className={'igc-rank rank-' + String((solo && solo.tier) || 'none').toLowerCase()} title={solo ? `单双排位 ${solo.text || solo.label}` : '单双排位未定级'}>单双 {rankText(solo)}</span>
              <span className={'igc-rank rank-' + String((flex && flex.tier) || 'none').toLowerCase()} title={flex ? `灵活组排 ${flex.text || flex.label}` : '灵活组排未定级'}>灵活 {rankText(flex)}</span>
            </span>
          ) : null}
        </span>
      </header>

      <div className={'igc-stats' + (roleKey ? '' : ' is-two')}>
        <span className="igc-stat">
          <b className={wrClass(wrPct)}>{pctText(winRate)}</b>
          <i>{count ? `${count} 场` : '近期胜率'}</i>
        </span>
        <span className="igc-stat">
          <b>{avgKda != null ? avgKda.toFixed(2) : '—'}</b>
          <i>KDA</i>
        </span>
        {roleKey ? (
          <span className="igc-stat igc-role">
            <PositionIcon role={roleKey} className="igc-role-icon" />
            <i>{ROLE_LABELS[roleKey] || '分路'}</i>
          </span>
        ) : null}
      </div>

      <div className="igc-tags">{tags}</div>

      <div className="igc-champs">
        {champs.length ? champs.map((champ) => {
          const wr = Number(champ.winRate)
          const good = Number.isFinite(wr) && wr >= 0.5
          return (
            <ChampIcon
              key={champ.championId}
              id={champ.championId}
              size={null}
              className={'igc-champ ' + (good ? 'w' : 'l')}
              title={`${championNameOf(assets, champ.championId)} · ${champ.games} 场 · 胜率 ${pctText(champ.winRate)}`}
            />
          )
        }) : <span className="igc-champs-empty">{row.isBot ? '电脑玩家' : '暂无常用英雄'}</span>}
      </div>

      <div className="igc-history" role="list" aria-label="近期战绩">
        {loading ? (
          <div className="igc-empty">读取中…</div>
        ) : recent.length ? (
          recent.map((game, gameIndex) => <MatchRow key={game.gameId || gameIndex} game={game} assets={assets} />)
        ) : (
          <div className="igc-empty">{row.isBot ? '电脑玩家暂无战绩' : (hist && hist.error ? '近期战绩读取失败' : '暂无近期战绩')}</div>
        )}
      </div>
    </article>
  )
}
