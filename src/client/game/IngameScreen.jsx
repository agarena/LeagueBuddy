// 进入游戏：顶栏（对局状态 / 计时 / 经济估值差 / 历史·对局页签）+ 阿卡丽风格十人卡片墙 + 实时阵容 / 经济 / 事件 / 投降记录。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatGameClock, loadLiveGame, loadLocalStats, loadPlayerStats, queueLabel } from '../../lib/matchStats.js'
import { ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { computeSurrenderMarks, surrenderRateFromStats } from '../../lib/surrenderVotes.js'
import { cardFromLiveHistory, cardFromStats, fmtGameTime, pctText, teamSummaryOf, wrClass } from '../../lib/playerCardStats.js'
import { squadChipsOf, squadOf } from '../../lib/squad.js'
import { Avatar, ChampIcon, PositionIcon, championNameOf, splitDisplayName } from '../ui.jsx'
import { useIngameParty } from '../draft/useDraftData.js'
import { roomCardCache } from '../room/roomStats.js'
import { hiddenNameCode } from '../../lib/nameVisibility.js'

const mask = (showName, text, seed = '') => (showName ? text : hiddenNameCode(seed || text))

function formatGold(value) {
  const n = Number(value) || 0
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n))
}

function playerEconomyValue(economy) {
  return Number(economy && economy.totalValue) || 0
}

function clockText(sec) {
  const text = formatGameClock(sec)
  const [m, s] = text.split(':')
  return `${String(m || '0').padStart(2, '0')}:${s || '00'}`
}

function percentText(rate) {
  if (rate == null || !Number.isFinite(Number(rate))) return '暂无历史'
  return `${Math.round(Number(rate) * 100)}%`
}

function normalizeLivePlayer(player, index) {
  const p = player && typeof player === 'object' ? player : {}
  const teamKey = String(p.teamKey || '')
  const econ = p.economy && typeof p.economy === 'object' ? p.economy : null
  const isBot = !!p.isBot
  const kills = Number(p.kills)
  const deaths = Number(p.deaths)
  const assists = Number(p.assists)
  const hasKda = p.kills != null && p.deaths != null && p.assists != null && [kills, deaths, assists].every(Number.isFinite)
  const rawLiveKda = p.liveKda && typeof p.liveKda === 'object' ? p.liveKda : null
  const liveKda = rawLiveKda
    ? { kills: Number(rawLiveKda.kills) || 0, deaths: Number(rawLiveKda.deaths) || 0, assists: Number(rawLiveKda.assists) || 0 }
    : (hasKda ? { kills, deaths, assists } : null)
  const economy = econ
    ? {
        level: Number(econ.level) || 0,
        itemGold: Number(econ.itemGold) || 0,
        levelGold: Number(econ.levelGold) || 0,
        totalValue: playerEconomyValue(econ),
        dead: !!econ.dead,
        respawnTimer: Math.max(0, Number(econ.respawnTimer) || 0),
      }
    : null
  return {
    puuid: String(p.puuid || ''),
    botKey: String(p.botKey || ''),
    isBot,
    side: teamKey.includes('200') ? 'red' : 'blue',
    name: isBot ? '电脑' : (p.displayName || p.name || `玩家 ${index + 1}`),
    gameName: p.gameName || '',
    tagLine: p.tagLine || '',
    level: Number(p.level) || 0,
    profileIconId: Number(p.profileIconId) || 0,
    championId: Number(p.championId) || 0,
    role: normalizeRoleKey(p.position),
    isSelf: !!p.isSelf,
    ranked: p.ranked && typeof p.ranked === 'object' ? p.ranked : null,
    history: p.history && typeof p.history === 'object' ? p.history : null,
    liveKda,
    live: {
      kills: hasKda ? kills : null,
      deaths: hasKda ? deaths : null,
      assists: hasKda ? assists : null,
      economy,
      alive: economy ? !economy.dead : null,
      respawnTimer: economy ? economy.respawnTimer : 0,
      valueTitle: economy
        ? `装备价值 ${economy.itemGold} + 等级 ${economy.level} 级折算 ${economy.levelGold} = 综合 ${economy.totalValue} 金币`
        : '',
    },
  }
}

function snapshotRow(member, index, side, fallback) {
  const m = member && typeof member === 'object' ? member : {}
  const rawName = m.name || `${fallback} ${index + 1}`
  return {
    puuid: String(m.puuid || ''),
    botKey: '',
    isBot: !!m.isBot,
    side,
    name: rawName,
    gameName: '',
    tagLine: '',
    level: 0,
    profileIconId: Number(m.profileIconId) || 0,
    championId: Number(m.championId || m.revealedChampionId || m.pickIntentId) || 0,
    role: normalizeRoleKey(m.roleKey || m.assignedPosition),
    isSelf: !!m.isSelf,
    ranked: null,
    history: null,
    liveKda: null,
    live: null,
  }
}

function squadChipsOfRows(rows) {
  const list = []
  for (const row of Array.isArray(rows) ? rows : []) if (row && row.squad) list.push(row.squad)
  return squadChipsOf(list)
}

// ---------- 阿卡丽风格对局中卡片墙 ----------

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

function shortQueueName(queueId) {
  const id = Number(queueId) || 0
  return QUEUE_SHORT[id] || queueLabel(id) || '对局'
}

function historyFromCard(card) {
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

function historyOfRow(row) {
  if (!row || row.isBot) return null
  const hist = row.history
  if (hist && (Number(hist.count) > 0 || (Array.isArray(hist.recent) && hist.recent.length))) return hist
  const fallback = historyFromCard(row.card)
  if (fallback) return fallback
  return hist || null
}

function teamSummaryOfRows(rows) {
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

function SkeletonCard() {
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

function PlayerOngoingCard({ row, showName, assets, loading, onOpen, index }) {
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
  const ranked = row.ranked || {}
  const solo = ranked.solo || null
  const flex = ranked.flex || null
  const { base, tag } = splitDisplayName(row.isBot ? '电脑' : (row.name || '玩家'))
  const shownBase = row.isBot ? '电脑' : mask(showName, base || row.name || '玩家', row.puuid || row.name || index)
  const shownTag = row.isBot ? '' : (showName ? (row.tagLine || tag) : '')
  const fullName = shownBase + (shownTag ? `#${shownTag}` : '')
  const clickable = !row.isBot && !!row.puuid && typeof onOpen === 'function'
  const levelBadge = row.level > 0 ? row.level : (econ && econ.level ? econ.level : 0)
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
          {row.isBot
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
          <span className="igc-ranks">
            <span className={'igc-rank rank-' + String((solo && solo.tier) || 'none').toLowerCase()} title={solo ? `单双排位 ${solo.text || solo.label}` : '单双排位未定级'}>单双 {rankText(solo)}</span>
            <span className={'igc-rank rank-' + String((flex && flex.tier) || 'none').toLowerCase()} title={flex ? `灵活组排 ${flex.text || flex.label}` : '灵活组排未定级'}>灵活 {rankText(flex)}</span>
          </span>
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

function OngoingTeamBlock({ side, label, list, showName, assets, onOpen, loadingOf }) {
  const summary = teamSummaryOfRows(list)
  const chips = squadChipsOfRows(list)
  const placeholders = Math.max(0, 5 - list.length)
  const wrPct = summary.winRate != null ? summary.winRate * 100 : null
  return (
    <section className={'ig-team-block ' + side} aria-label={`${label}五人战绩`}>
      <header className="ig-team-head">
        <span className="ig-team-dot" />
        <b className="ig-team-name">{label}</b>
        <span className={'ig-team-wr ' + wrClass(wrPct)}>{summary.winRate != null ? pctText(summary.winRate) : '—'}</span>
        <span className="ig-team-kda">{summary.kda != null ? summary.kda.toFixed(2) : '—'}</span>
        <span className="ig-team-label">近期胜率 / 平均 KDA</span>
        <span className="ig-team-spacer" />
        {chips.length ? (
          <span className="party-list ig-team-chips">
            {chips.map((squad) => (
              <span key={squad.letter} className={'party ' + squad.cls}>
                <i />小队 {squad.letter}{squad.inferred ? ' · 疑似' : ''} {squad.count} 人
              </span>
            ))}
          </span>
        ) : null}
      </header>
      <div className="ig-team-cards">
        {list.map((row, index) => (
          <PlayerOngoingCard
            key={(row.botKey || row.puuid || side + index) + ''}
            row={row}
            showName={showName}
            assets={assets}
            loading={loadingOf(row)}
            onOpen={row.puuid && !row.isBot ? () => onOpen(row) : null}
            index={index}
          />
        ))}
        {Array.from({ length: placeholders }).map((_, index) => <SkeletonCard key={'skel-' + side + index} />)}
      </div>
    </section>
  )
}

function eventRowsOf(rulesState) {
  const watched = Array.isArray(rulesState && rulesState.watched) ? rulesState.watched : []
  const recent = Array.isArray(rulesState && rulesState.recent) ? rulesState.recent : []
  const hitOf = (row) => recent.find((hit) => {
    const player = hit && hit.player
    if (!player || !row) return false
    if (row.puuid && player.puuid && String(player.puuid) === String(row.puuid)) return true
    const pn = player.displayName || player.name || ''
    return !!pn && !!row.name && String(pn) === String(row.name)
  })
  const rows = watched.map((row) => {
    const hit = hitOf(row)
    return {
      key: row.puuid || row.name || Math.random().toString(36),
      puuid: row.puuid || '',
      name: row.name || '玩家',
      championId: Number(row.championId) || 0,
      alive: row.alive === true ? true : (row.alive === false ? false : null),
      respawnTimer: Number(row.respawnTimer) || 0,
      text: (hit && hit.text) || '',
    }
  })
  for (const hit of recent) {
    const player = hit && hit.player
    const puuid = player && player.puuid ? String(player.puuid) : ''
    const name = (player && (player.displayName || player.name)) || (hit && hit.ruleName) || '局内事件'
    if (rows.some((row) => (puuid && row.puuid === puuid) || row.name === name)) continue
    rows.push({
      key: (hit && (hit.key || hit.at)) || name,
      puuid,
      name,
      championId: Number(player && player.championId) || 0,
      alive: null,
      respawnTimer: 0,
      text: (hit && hit.text) || '',
    })
  }
  return rows
}

function EconPanel({ economy, blueValue, redValue, allyIsBlue }) {
  const has = !!(economy && economy.available)
  const diff = blueValue - redValue
  const max = Math.max(blueValue, redValue, 1)
  const leadText = diff > 0 ? `蓝方领先约 ${formatGold(Math.abs(diff))} 金币` : (diff < 0 ? `红方领先约 ${formatGold(Math.abs(diff))} 金币` : '双方经济估值持平')
  return (
    <section className="ig-panel lb-econ-summary" aria-label="经济估值差">
      <div className="ig-panel-head"><b>经济估值差</b><span>装备价值 + 等级折算</span></div>
      {has ? (
        <div className="ig-econ-bars">
          <div className="ig-ebar blue">
            <span className="lbl">蓝方</span>
            <span className="track"><i style={{ width: `${Math.round((blueValue / max) * 100)}%` }} /></span>
            <span className="val">{formatGold(blueValue)}</span>
          </div>
          <div className="ig-ebar red">
            <span className="lbl">红方</span>
            <span className="track"><i style={{ width: `${Math.round((redValue / max) * 100)}%` }} /></span>
            <span className="val">{formatGold(redValue)}</span>
          </div>
          <div className="ig-econ-note">{leadText}{allyIsBlue ? '' : '（按蓝 / 红方展示）'}</div>
        </div>
      ) : (
        <div className="ig-empty">当前对局暂时拿不到经济数据{economy && economy.note ? `：${economy.note}` : ''}</div>
      )}
    </section>
  )
}

function EventsPanel({ rulesState, showName, assets }) {
  const rows = eventRowsOf(rulesState)
  const headNote = rulesState
    ? (rulesState.enabled ? '按规则自动触发' : '规则总开关已在设置中关闭')
    : '等待局内规则状态'
  return (
    <section className="ig-panel" aria-label="局内事件提醒">
      <div className="ig-panel-head"><b>局内事件提醒</b><span>{headNote}</span></div>
      {rows.length ? (
        <div className="ig-events-list">
          {rows.slice(0, 4).map((row, index) => (
            <div key={(row.key || index) + ':' + index} className="ig-ev" title={row.text || undefined}>
              {row.championId ? <ChampIcon id={row.championId} size={null} /> : <span className="lb-champ-fallback ig-ev-empty" aria-hidden="true" />}
              <b>{mask(showName, row.name, row.puuid || row.name)}</b>
              {row.alive === true ? <span className="tag alive">存活</span> : null}
              {row.alive === false ? <span className="tag dead">阵亡{row.respawnTimer ? ` ${row.respawnTimer}s` : ''}</span> : null}
              <span className="txt">{row.text || (row.alive === true ? '存活' : (row.alive === false ? '阵亡' : ''))}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="ig-empty">暂无局内事件提醒{assets ? '' : ''}</div>
      )}
    </section>
  )
}

function SurrenderPanel({
  players, agreedCount, onAgreedChange, onSave, voteSavedAt, voteNote,
}) {
  const n = agreedCount === '' ? null : Number(agreedCount)
  const valid = n != null && Number.isInteger(n) && n >= 0 && n <= 5
  const ctrlNote = agreedCount === ''
    ? '自动票型拿不到，需要手动输入'
    : (valid ? `同意 ${n} 人，标记 ${Math.max(0, players.length - n)} 人未投降` : '请输入 0 到 5 的整数')
  const savedTime = voteSavedAt ? new Date(voteSavedAt).toLocaleTimeString('zh-CN', { hour12: false }) : ''
  const noteText = voteNote
    ? `${voteNote}${savedTime ? ` · 已保存于 ${savedTime}` : ''}`
    : (savedTime ? `已保存于 ${savedTime}` : ctrlNote)
  return (
    <section className="ig-panel" aria-label="谁没投降">
      <div className="ig-panel-head"><b>谁没投降</b><span>输入同意人数，按历史投降率从低到高标记未投降</span></div>
      <div className="ig-sur-ctrl">
        <label htmlFor="lb-surrender-count">同意投降人数（0-5）</label>
        <input
          id="lb-surrender-count"
          type="number"
          min="0"
          max="5"
          inputMode="numeric"
          value={agreedCount}
          placeholder="0-5"
          onChange={(event) => onAgreedChange(String(event.target.value).replace(/[^\d]/g, '').slice(0, 1))}
        />
        <button type="button" className="btn" disabled={agreedCount === ''} onClick={onSave}>保存本局</button>
        <span className="note" title={noteText}>{noteText}</span>
      </div>
      <div className="ig-sur-list">
        {players.map((player) => (
          <div
            key={player.key || player.puuid}
            className={'ig-sur' + (player.marked === 'agree' ? ' is-agree' : '') + (player.marked === 'not_surrender' ? ' is-no' : '')}
            title={player.rate != null ? `投降率 ${percentText(player.rate)}（${player.surrenders}/${player.games} 场）` : '暂无历史数据'}
          >
            <Avatar iconId={player.iconId} name={player.name} size={null} className="ig-sur-avatar" />
            <b>{player.name}</b>
            <span>{player.loading ? '统计中…' : (player.rate == null ? '暂无历史' : `投降率 ${percentText(player.rate)}`)}</span>
            <em className={player.marked ? '' : 'idle'}>
              {player.marked === 'agree' ? '同意' : player.marked === 'not_surrender' ? '未投降' : '待输入'}
            </em>
          </div>
        ))}
        {!players.length ? <div className="ig-empty">等待我方阵容数据</div> : null}
      </div>
    </section>
  )
}

export default function IngameScreen({ api, visible, queue, snapshot, startedAt, showName, assets, onOpenStats }) {
  const [live, setLive] = useState(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [rulesState, setRulesState] = useState(null)
  const [tab, setTab] = useState('history')
  const [statsByPuuid, setStatsByPuuid] = useState({})

  const [agreedCount, setAgreedCount] = useState('')
  const [voteSavedAt, setVoteSavedAt] = useState(0)
  const [voteNote, setVoteNote] = useState('')
  const savedVoteKeyRef = useRef('')

  const partyState = useIngameParty({ api, visible })

  useEffect(() => {
    if (!visible || !api) return undefined
    let alive = true
    const apply = (res) => {
      if (!alive) return
      const data = res && res.data !== undefined ? res.data : res
      if (data && typeof data === 'object') setRulesState(data)
    }
    if (typeof api.ingameRulesState === 'function') {
      api.ingameRulesState().then(apply).catch(() => {})
    }
    const off = typeof api.onIngameRulesState === 'function' ? api.onIngameRulesState(apply) : null
    return () => {
      alive = false
      if (typeof off === 'function') off()
    }
  }, [visible, api])

  useEffect(() => {
    if (!visible || !api || typeof api.matchLive !== 'function') return undefined
    let alive = true
    const pull = () => {
      loadLiveGame(api)
        .then((data) => { if (alive) { setLive({ data, at: Date.now() }); setError('') } })
        .catch((err) => { if (alive) setError((err && err.message) || '当前对局读取失败') })
    }
    pull()
    const lowSpec = typeof document !== 'undefined' && document.documentElement.classList.contains('low-spec')
    const id = lowSpec ? null : setInterval(pull, 5000)
    return () => { alive = false; if (id) clearInterval(id) }
  }, [visible, api])

  useEffect(() => {
    if (!visible) return undefined
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [visible])

  const liveRows = useMemo(() => {
    const blue = []
    const red = []
    const players = Array.isArray(live && live.data && live.data.players) ? live.data.players : []
    players.forEach((player, index) => {
      const row = normalizeLivePlayer(player, index)
      ;(row.side === 'red' ? red : blue).push(row)
    })
    return { blue, red }
  }, [live])

  const snapshotRows = useMemo(() => ({
    blue: (Array.isArray(snapshot && snapshot.myTeam) ? snapshot.myTeam : []).map((m, i) => snapshotRow(m, i, 'blue', '玩家')),
    red: (Array.isArray(snapshot && snapshot.theirTeam) ? snapshot.theirTeam : []).map((m, i) => snapshotRow(m, i, 'red', '敌方')),
  }), [snapshot])

  const useLive = liveRows.blue.length + liveRows.red.length > 0
  const rows = useLive ? liveRows : snapshotRows
  const mySide = rows.blue.some((row) => row.isSelf) ? 'blue' : (rows.red.some((row) => row.isSelf) ? 'red' : 'blue')
  const allyIsBlue = mySide === 'blue'
  const myTeamRows = useLive ? (mySide === 'blue' ? rows.blue : rows.red) : rows.blue
  const myTeamPuuids = myTeamRows.map((row) => row.puuid || '').join('|')

  const beginAt = Number(snapshot && snapshot.startedAt) || Number(startedAt) || 0
  const voteKey = String(startedAt || (snapshot && snapshot.startedAt) || 0)

  // 我方战绩：优先复用房间缓存；没有缓存时自己读本机归档、队友读公开战绩
  useEffect(() => {
    if (!visible || !api || !myTeamPuuids) return undefined
    let alive = true
    for (const row of myTeamRows) {
      const puuid = row && row.puuid
      if (!puuid) continue
      const cacheKey = `${puuid}|all`
      const cached = roomCardCache.get(cacheKey)
      if (cached) {
        setStatsByPuuid((prev) => (prev[puuid] === cached ? prev : { ...prev, [puuid]: cached }))
        continue
      }
      setStatsByPuuid((prev) => (prev[puuid] && prev[puuid].__loading ? prev : { ...prev, [puuid]: { __loading: true } }))
      const canLocal = row.isSelf && typeof api.matchLocal === 'function'
      const canRemote = typeof api.matchPlayerStats === 'function'
      if (!canLocal && !canRemote) {
        setStatsByPuuid((prev) => ({ ...prev, [puuid]: { __failed: true } }))
        continue
      }
      const task = canLocal
        ? loadLocalStats(api, { mode: 'all', count: 1000 })
        : loadPlayerStats(api, { puuid, mode: 'all', count: 1000 })
      Promise.resolve(task)
        .then((stats) => {
          if (!alive || !stats) return
          roomCardCache.set(cacheKey, stats)
          setStatsByPuuid((prev) => ({ ...prev, [puuid]: stats }))
        })
        .catch(() => {
          if (!alive) return
          setStatsByPuuid((prev) => ({ ...prev, [puuid]: { __failed: true } }))
        })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, myTeamPuuids, voteKey])

  const squads = useMemo(() => {
    const out = {}
    const ally = partyState && partyState.ally && typeof partyState.ally === 'object' ? partyState.ally : null
    const enemy = partyState && partyState.enemy && typeof partyState.enemy === 'object' ? partyState.enemy : null
    if (ally) {
      for (const [puuid, group] of Object.entries(ally)) {
        const squad = squadOf(group)
        if (squad) out[puuid] = squad
      }
    }
    if (enemy) {
      for (const [puuid, group] of Object.entries(enemy)) {
        const squad = squadOf(group)
        if (squad && !out[puuid]) out[puuid] = squad
      }
    }
    return out
  }, [partyState])

  const isMyTeam = (row) => (useLive ? row.side === mySide : row.side === 'blue')

  const loadingOf = (row) => {
    if (!isMyTeam(row) || !row.puuid || !api) return false
    const entry = statsByPuuid[row.puuid]
    return !entry || !!entry.__loading
  }

  const cardOf = (row) => {
    if (!row) return null
    if (isMyTeam(row) && row.puuid) {
      const entry = statsByPuuid[row.puuid]
      if (entry && !entry.__loading && !entry.__failed) {
        const card = cardFromStats(entry, { mode: 'all', scope: 'all', now })
        if (card && card.hasData) return card
        if (row.history) return cardFromLiveHistory(row.history, { mode: 'all', now })
        return card
      }
      if (entry && entry.__loading) return null
    }
    if (row.history) return cardFromLiveHistory(row.history, { mode: 'all', now })
    return null
  }

  const decorate = (row) => {
    const roleKey = row.role
    const card = cardOf(row)
    return {
      ...row,
      card,
      loading: loadingOf(row),
      displayName: row.name,
      iconId: row.profileIconId,
      roleLabel: ROLE_LABELS[roleKey] || '分路未知',
      championName: row.championId ? championNameOf(assets, row.championId) : '',
      squad: row.puuid ? squads[row.puuid] || null : null,
    }
  }

  const board = useMemo(() => ({
    blue: rows.blue.map(decorate),
    red: rows.red.map(decorate),
  }), [rows, statsByPuuid, assets, now, squads]) // eslint-disable-line react-hooks/exhaustive-deps

  const openStatsFor = useCallback((row) => {
    if (typeof onOpenStats !== 'function' || !row || !row.puuid) return
    const { base, tag } = splitDisplayName(row.name || '')
    onOpenStats({
      puuid: row.puuid,
      isSelf: !!row.isSelf,
      gameName: row.gameName || base,
      tagLine: row.tagLine || tag,
      profileIconId: row.profileIconId || 0,
      mode: 'all',
      gameId: null,
    })
  }, [onOpenStats])

  // 计时：优先用局内实时时长；拿不到时用进入「对局中」时记下的开始时间（页面会写明这是估算）
  const baseTime = live && live.data && live.data.game && Number.isFinite(Number(live.data.game.time)) ? Number(live.data.game.time) : null
  const liveAt = live ? live.at : 0
  let clock = null
  let clockNote = ''
  if (baseTime != null) clock = clockText(baseTime + Math.max(0, Math.floor((now - liveAt) / 1000)))
  else if (beginAt > 0 && now >= beginAt) {
    clock = clockText((now - beginAt) / 1000)
    clockNote = ' · 计时从检测到对局开始算起'
  }

  const economy = live && live.data && live.data.economy && live.data.economy.available ? live.data.economy : null
  const allyValue = economy ? Number(economy.allyValue) || 0 : 0
  const enemyValue = economy ? Number(economy.enemyValue) || 0 : 0
  const blueValue = allyIsBlue ? allyValue : enemyValue
  const redValue = allyIsBlue ? enemyValue : allyValue
  const diff = blueValue - redValue
  const queueName = (queue && queue.name) || ''

  // 投降记录：输入同意人数 → 按历史投降率从低到高标记未投降
  const surrenderBase = useMemo(() => myTeamRows.map((row, index) => {
    const puuid = row && row.puuid ? row.puuid : ''
    const entry = puuid ? statsByPuuid[puuid] : null
    const stats = entry && !entry.__loading && !entry.__failed ? entry : null
    let summary = stats ? surrenderRateFromStats(stats) : null
    if ((!summary || !summary.games) && row.history && Array.isArray(row.history.recent)) {
      const fallback = surrenderRateFromStats({ recentGames: row.history.recent })
      if (fallback.games) summary = fallback
    }
    const loading = isMyTeam(row) && !!puuid && (!entry || !!entry.__loading)
    return {
      key: puuid || `row-${index}`,
      puuid,
      name: mask(showName, row.name || `玩家 ${index + 1}`, row.puuid || row.name || index),
      championId: row.championId,
      iconId: row.profileIconId,
      rate: summary ? summary.rate : null,
      games: summary ? summary.games : 0,
      surrenders: summary ? summary.surrenders : 0,
      loading,
    }
  }), [myTeamRows, statsByPuuid, showName]) // eslint-disable-line react-hooks/exhaustive-deps

  const markedPlayers = useMemo(
    () => computeSurrenderMarks(surrenderBase, agreedCount === '' ? null : agreedCount),
    [surrenderBase, agreedCount]
  )
  const surrenderPlayers = useMemo(() => {
    const map = new Map(markedPlayers.map((player) => [player.key, player]))
    return surrenderBase.map((player) => map.get(player.key) || player)
  }, [markedPlayers, surrenderBase])

  useEffect(() => {
    if (!visible || !voteKey || savedVoteKeyRef.current === voteKey) return undefined
    savedVoteKeyRef.current = voteKey
    setAgreedCount('')
    setVoteSavedAt(0)
    setVoteNote('')
    if (!api || typeof api.surrenderVotesLoad !== 'function') return undefined
    let alive = true
    api.surrenderVotesLoad({ key: voteKey })
      .then((res) => {
        if (!alive) return
        const data = res && res.data !== undefined ? res.data : res
        if (!data || typeof data !== 'object') return
        if (data.agreedCount != null) setAgreedCount(String(data.agreedCount))
        if (Number(data.savedAt)) setVoteSavedAt(Number(data.savedAt))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [visible, voteKey, api])

  const saveVote = useCallback(async () => {
    if (agreedCount === '') {
      setVoteNote('请输入本局同意投降的人数（0-5）')
      return
    }
    const n = Number(agreedCount)
    if (!Number.isInteger(n) || n < 0 || n > 5) {
      setVoteNote('请输入 0 到 5 的整数')
      return
    }
    if (!api || typeof api.surrenderVotesSave !== 'function') {
      setVoteNote('本局记录接口不可用')
      return
    }
    try {
      const savedAt = Date.now()
      const record = {
        agreedCount: n,
        source: 'manual',
        savedAt,
        players: surrenderPlayers.map((player) => ({
          puuid: player.puuid,
          name: player.name,
          championId: player.championId,
          rate: player.rate,
          games: player.games,
          surrenders: player.surrenders,
          marked: player.marked,
        })),
      }
      await api.surrenderVotesSave({ key: voteKey, record })
      setVoteSavedAt(savedAt)
      setVoteNote('已保存本局结果')
    } catch (err) {
      setVoteNote((err && err.message) || '保存失败')
    }
  }, [agreedCount, surrenderPlayers, api, voteKey])

  const historyBoard = (
    <div className="ig-ongoing" aria-label="双方十人战绩">
      <OngoingTeamBlock
        side="blue"
        label="蓝队"
        list={board.blue}
        showName={showName}
        assets={assets}
        onOpen={openStatsFor}
        loadingOf={loadingOf}
      />
      <OngoingTeamBlock
        side="red"
        label="红队"
        list={board.red}
        showName={showName}
        assets={assets}
        onOpen={openStatsFor}
        loadingOf={loadingOf}
      />
    </div>
  )

  const lineupPanel = (side, list) => {
    const team = teamSummaryOf(list.map((row) => row.card))
    const ally = side === mySide
    const title = ally ? `我方 · ${side === 'blue' ? '蓝色方' : '红色方'}` : `敌方 · ${side === 'blue' ? '蓝色方' : '红色方'}`
    const sideEn = side === 'blue' ? 'BLUE SIDE' : 'RED SIDE'
    return (
      <section className={'ig-lineup ' + side} aria-label={title}>
        <div className="ig-panel-head">
          <b className={side}>{title}</b>
          <span>{sideEn} · 胜率 {pctText(team.winRate)} · 平均 KDA {team.kda != null && Number.isFinite(Number(team.kda)) ? Number(team.kda).toFixed(2) : '—'}</span>
        </div>
        <div className="ig-lrows">
          {list.map((row, index) => {
            const liveInfo = row.live
            const econ = liveInfo && liveInfo.economy ? liveInfo.economy : null
            const kda = row.liveKda
              ? `${row.liveKda.kills}/${row.liveKda.deaths}/${row.liveKda.assists}`
              : (liveInfo && liveInfo.kills != null ? `${liveInfo.kills}/${liveInfo.deaths}/${liveInfo.assists}` : '—')
            const winRate = row.card && row.card.total ? pctText(row.card.total.winRate) : '—'
            const champs = row.card && Array.isArray(row.card.champs) ? row.card.champs.slice(0, 3) : []
            const clickable = typeof onOpenStats === 'function' && !!row.puuid
            return (
              <button
                key={(row.puuid || side + index) + ''}
                type="button"
                className="ig-lrow"
                disabled={!clickable}
                title={clickable ? `查看 ${mask(showName, row.name, row.puuid || row.name)} 的战绩详情` : undefined}
                onClick={clickable ? () => openStatsFor(row) : undefined}
              >
                {row.championId
                  ? <ChampIcon id={row.championId} size={null} className="champ" />
                  : <span className="lb-champ-fallback champ" aria-hidden="true" />}
                <span className="who">
                  <b>{mask(showName, row.name, row.puuid || row.name)}{row.isSelf ? <em>你</em> : null}</b>
                  <span>{[row.championName || '英雄未知', row.roleLabel, `历史胜率 ${winRate}`].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="ig-lchamps">
                  {champs.map((champ) => (
                    <ChampIcon
                      key={champ.championId}
                      id={champ.championId}
                      size={null}
                      title={`${championNameOf(assets, champ.championId)} · ${champ.games} 场 · 胜率 ${pctText(champ.winRate)}`}
                    />
                  ))}
                </span>
                <span className="kda"><b>{kda}</b><span>本局 KDA</span></span>
                <span className="meta" title={liveInfo && liveInfo.valueTitle ? liveInfo.valueTitle : undefined}>
                  <b>{econ && econ.level ? `Lv.${econ.level}` : 'Lv.—'}</b>
                  <span>{econ ? `${formatGold(econ.totalValue)} 经济` : '— 经济'}</span>
                </span>
                {liveInfo && liveInfo.alive === true ? <span className="tag alive">存活</span> : null}
                {liveInfo && liveInfo.alive === false ? <span className="tag dead">阵亡{econ && econ.respawnTimer ? ` ${econ.respawnTimer}s` : ''}</span> : null}
              </button>
            )
          })}
          {!list.length ? <div className="ig-empty">等待对局数据</div> : null}
        </div>
      </section>
    )
  }

  return (
    <section className="cl-page lb-screen lb-ingame">
      <div className="ig-app">
        <header className="ig-head">
          <div className="ig-mode">
            <b>{queueName || '对局进行中'}</b>
            <span>5v5</span>
          </div>
          <span className="ig-pill"><i />对局进行中</span>
          <div className="ig-clock lb-clock" role="timer" aria-label="对局已进行时间" title={`局内计时${clockNote}`}>
            <b>{clock || '--:--'}</b>
            <span>局内计时</span>
          </div>
          <div className="seg ig-tabs" role="tablist" aria-label="对局页签">
            <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} data-tab="history" onClick={() => setTab('history')}>历史</button>
            <button type="button" role="tab" aria-selected={tab === 'live'} className={tab === 'live' ? 'on' : ''} data-tab="live" onClick={() => setTab('live')}>对局</button>
          </div>
          <span className="spacer" />
          {economy ? (
            <div className="ig-diff" title={`我方估值 ${formatGold(allyValue)} · 敌方估值 ${formatGold(enemyValue)}`}>
              经济估值差
              <b className={diff >= 0 ? 'blue' : 'red'}>{diff >= 0 ? '+' : '-'}{formatGold(Math.abs(diff))}</b>
              <span>{diff >= 0 ? '蓝方领先' : '红方领先'}</span>
            </div>
          ) : null}
        </header>

        <div className="ig-body">
          {error ? <p className="ig-error">局内实时数据暂时读取失败：{error}</p> : null}
          <div className="ig-view" hidden={tab !== 'history'}>
            {historyBoard}
          </div>
          <div className="ig-view" hidden={tab !== 'live'}>
            <div className="ig-live-grid lb-lineups">
              {lineupPanel('blue', board.blue)}
              {lineupPanel('red', board.red)}
              <div className="ig-live-bottom">
                <EconPanel economy={economy} blueValue={blueValue} redValue={redValue} allyIsBlue={allyIsBlue} />
                <EventsPanel rulesState={rulesState} showName={showName} assets={assets} />
                <SurrenderPanel
                  players={surrenderPlayers}
                  agreedCount={agreedCount}
                  onAgreedChange={setAgreedCount}
                  onSave={saveVote}
                  voteSavedAt={voteSavedAt}
                  voteNote={voteNote}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
