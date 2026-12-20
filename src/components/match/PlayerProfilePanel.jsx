import { useEffect, useId, useMemo, useState } from 'react'
import {
  championIconUrl,
  formatGameClock,
  formatRelativeTime,
  getChampionName,
  loadPlayerSummoners,
  queueLabel,
} from '../../lib/matchStats.js'
import { summonerNameText, useShowSummonerName } from '../../lib/nameVisibility.js'
import { MatchIcon } from '../MatchGameDetail.jsx'
import ProfileAvatar from './ProfileAvatar.jsx'

export function buildRecentPeers(games = [], selfPuuid = null) {
  if (!selfPuuid) return { mates: [], foes: [] }
  const mates = new Map()
  const foes = new Map()
  for (const game of games || []) {
    const players = game.players || []
    const self = players.find((p) => p && (p.puuid === selfPuuid || p.isSelf))
    if (!self) continue
    const teamOf = (player) => (game.isCherrySubteam ? Number(player.playerSubteamId) || 0 : Number(player.teamId))
    const selfTeam = teamOf(self)
    for (const player of players) {
      if (!player || !player.puuid || player.puuid === selfPuuid) continue
      const same = teamOf(player) === selfTeam
      const map = same ? mates : foes
      const entry = map.get(player.puuid) || {
        puuid: player.puuid,
        gameName: player.gameName || '',
        tagLine: player.tagLine || '',
        profileIconId: Number(player.profileIconId) || 0,
        games: 0,
        wins: 0,
        championId: player.championId,
        kills: Number(player.kills) || 0,
        deaths: Number(player.deaths) || 0,
        assists: Number(player.assists) || 0,
        creation: Number(game.creation) || 0,
        win: game.win === true,
      }
      entry.games += 1
      if (game.win === true) entry.wins += 1
      if (Number(game.creation) >= entry.creation) {
        entry.championId = player.championId
        entry.kills = Number(player.kills) || 0
        entry.deaths = Number(player.deaths) || 0
        entry.assists = Number(player.assists) || 0
        entry.creation = Number(game.creation) || 0
        entry.win = game.win === true
        entry.profileIconId = Number(player.profileIconId) || entry.profileIconId || 0
        if (player.gameName) entry.gameName = player.gameName
        if (player.tagLine) entry.tagLine = player.tagLine
      }
      map.set(player.puuid, entry)
    }
  }
  const pick = (map) => [...map.values()]
    .filter((row) => row.games >= 2)
    .sort((a, b) => b.games - a.games || b.creation - a.creation || String(a.gameName).localeCompare(String(b.gameName)))
    .slice(0, 4)
  return { mates: pick(mates), foes: pick(foes) }
}

function RankCrest({ tone = 'teal' }) {
  const rawId = useId()
  const uid = 'rk' + rawId.replace(/[^a-zA-Z0-9_-]/g, '')
  const colors = tone === 'violet' ? ['#a997ff', '#6c5dd3'] : tone === 'gray' ? ['#5c6c7a', '#37434e'] : ['#4fe3c1', '#1f8f86']
  return (
    <svg viewBox="0 0 40 44" aria-hidden="true">
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={colors[0]} />
          <stop offset="1" stopColor={colors[1]} />
        </linearGradient>
      </defs>
      <path d="M20 2 36 8v14c0 9-6.4 16.2-16 19.5C10.4 38.2 4 31 4 22V8L20 2Z" fill="rgba(8,16,24,.9)" stroke={`url(#${uid})`} strokeWidth="1.6" />
      <path d="M20 8.5 30 13v9.4c0 6-3.7 10.8-10 13.4-6.3-2.6-10-7.4-10-13.4V13L20 8.5Z" fill={`url(#${uid})`} opacity=".32" />
      <path d="M20 12.5 26 16v6c0 4-2.4 7-6 8.8-3.6-1.8-6-4.8-6-8.8v-6l6-3.5Z" fill={`url(#${uid})`} opacity=".8" />
    </svg>
  )
}

function RankCard({ label, entry, showPeak = false }) {
  const tier = entry && entry.tier ? String(entry.tier).toUpperCase() : ''
  const tone = !entry ? 'gray' : (tier === 'CHALLENGER' || tier === 'GRANDMASTER') ? 'violet' : 'teal'
  const sub = entry
    ? (showPeak
      ? `历史最高 ${entry.peakLabel || entry.label}`
      : `${entry.wins || 0} 胜 ${entry.lp ?? 0} LP`)
    : (showPeak ? '最高 未定级' : '暂无段位数据')
  const title = entry ? `${entry.label} · ${entry.wins || 0} 胜 ${entry.losses || 0} 负 · ${entry.lp ?? 0} LP${entry.peakLabel ? ` · 历史最高 ${entry.peakLabel}` : ''}` : '暂无段位数据'
  return (
    <div className={'rd-rank-card' + (entry ? '' : ' is-ungraded')} title={title}>
      <RankCrest tone={tone} />
      <div className="rk-body">
        <div className="rk-t">{label}</div>
        <div className="rk-n">{entry ? entry.label : '未定级'}</div>
        <div className="rk-p" title={title}>{sub}</div>
      </div>
    </div>
  )
}

function money(value) {
  return value == null || !Number.isFinite(Number(value)) ? '—' : Math.round(Number(value)).toLocaleString('en-US')
}

function formatCount(value) {
  return value == null || !Number.isFinite(Number(value)) ? '—' : Math.round(Number(value)).toLocaleString('en-US')
}

function championSrcs(assets, championId) {
  return assets ? [assets.champions?.[championId]?.icon, championIconUrl(championId)] : []
}

function SectionTitle({ children, small = '' }) {
  return (
    <div className="rd-side-title">
      {children}
      {small ? <small>{small}</small> : null}
    </div>
  )
}

function OverviewSection({ overview, modeLabel = '' }) {
  const data = overview || {}
  const games = Number(data.games) || 0
  const limit = Math.max(1, Number(data.limit) || games || 20)
  const scopeSuffix = `近 ${limit} 场${modeLabel ? ` · ${modeLabel}` : ''}`
  if (!games) {
    return (
      <section className="rd-side-sec">
        <SectionTitle small={`OVERVIEW · ${scopeSuffix}`}>总览</SectionTitle>
        <div className="rd-side-empty">当前模式暂无有效对局。</div>
      </section>
    )
  }
  const wins = Number(data.wins) || 0
  const losses = Number(data.losses) || 0
  const winRate = Number(data.winRate) || 0
  const percent = (value) => (Number.isFinite(Number(value)) ? `${(Number(value) * 100).toFixed(0)}%` : '—')
  const items = [
    ['Akari Score', Number.isFinite(Number(data.akariScore)) ? Number(data.akariScore).toFixed(2) : '—'],
    ['平均 KDA', Number.isFinite(Number(data.avgKda)) ? Number(data.avgKda).toFixed(2) : '—'],
    ['参团率', percent(data.avgKp)],
    ['伤害占比', percent(data.avgDamageShare)],
    ['承伤占比', percent(data.avgTakenShare)],
    ['经济占比', percent(data.avgGoldShare)],
    ['补刀 / 分', Number.isFinite(Number(data.avgCsPerMin)) ? Number(data.avgCsPerMin).toFixed(1) : '—'],
    ['常用位置', data.mainPositionLabel || '—'],
  ]
  return (
    <section className="rd-side-sec">
      <SectionTitle small={`OVERVIEW · ${scopeSuffix}`}>总览</SectionTitle>
      <div className="rd-winbar">
        <div className="rd-winbar-top">
          <span className="w">胜 <b>{wins}</b></span>
          <b>{(winRate * 100).toFixed(1)}%</b>
          <span className="l">负 <b>{losses}</b></span>
        </div>
        <div className="rd-winbar-track">
          <span className="w" style={{ width: `${Math.round(winRate * 100)}%` }} />
          <span className="l" style={{ width: `${Math.round((1 - winRate) * 100)}%` }} />
        </div>
      </div>
      <div className="rd-ov-grid">
        {items.map(([label, value]) => (
          <div className="rd-kv" key={label}><span>{label}</span><b>{value}</b></div>
        ))}
      </div>
    </section>
  )
}

function MasterySection({ profile, assets }) {
  const mastery = profile && profile.mastery
  const entries = (mastery && mastery.entries) || []
  const total = mastery && Number.isFinite(Number(mastery.totalPoints)) ? Number(mastery.totalPoints).toLocaleString('en-US') : ''
  return (
    <section className="rd-side-sec">
      <SectionTitle small={total ? `MASTERY · 总分 ${total}` : 'MASTERY'}>英雄点数</SectionTitle>
      {entries.length ? (
        <div className="rd-mastery-list">
          {entries.slice(0, 5).map((row) => {
            const name = getChampionName(assets, row.championId) || `英雄 ${row.championId}`
            return (
              <div className="rd-mastery-row" key={row.championId}>
                <MatchIcon
                  srcs={championSrcs(assets, row.championId)}
                  size={30}
                  radius={4}
                  title={name}
                />
                <div className="m-info">
                  <div className="m-name">{name} <span>{row.championId}</span></div>
                  <div className="m-sub">{row.level} 级</div>
                </div>
                <span className="m-pts">{formatCount(row.points)}</span>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rd-side-empty">英雄点数暂不可用（需同区客户端接口）。</div>
      )}
    </section>
  )
}

function AssetsSection({ isSelf, collection, connected }) {
  if (!isSelf) {
    return (
      <section className="rd-side-sec">
        <SectionTitle small="ASSETS">资产</SectionTitle>
        <div className="rd-asset-grid">
          {['点券', '蓝色精粹', '橙色精粹', '神话精粹'].map((label) => (
            <div className="rd-asset-cell" key={label}><span>{label}</span><b className="masked">— —</b></div>
          ))}
        </div>
        <div className="rd-asset-foot"><span>客户端只提供本人资产数据，他人页显示为不可见</span></div>
      </section>
    )
  }
  const wallet = collection && collection.summoner ? collection.summoner : null
  const stats = collection && collection.stats ? collection.stats : null
  const ready = !!wallet
  const note = ready
    ? ''
    : connected ? '正在读取藏品与资产数据…' : '连接客户端后显示本人资产'
  return (
    <section className="rd-side-sec">
      <SectionTitle small="ASSETS · 仅本人">资产</SectionTitle>
      <div className="rd-asset-grid">
        <div className="rd-asset-cell"><span>点券</span><b className="gold">{ready ? money(wallet.rp) : '—'}</b></div>
        <div className="rd-asset-cell"><span>蓝色精粹</span><b>{ready ? money(wallet.ip) : '—'}</b></div>
        <div className="rd-asset-cell"><span>橙色精粹</span><b className="amber">{ready ? money(wallet.orange) : '—'}</b></div>
        <div className="rd-asset-cell"><span>神话精粹</span><b className="violet">{ready ? money(wallet.mythic) : '—'}</b></div>
      </div>
      <div className="rd-asset-foot">
        <span>英雄 <b>{stats ? formatCount(stats.championOwned) : '—'}</b> / {stats ? formatCount(stats.championTotal) : '—'}</span>
        <span>皮肤 <b>{stats ? formatCount(stats.skinOwned) : '—'}</b> / {stats ? formatCount(stats.skinTotal) : '—'}</span>
      </div>
      {note ? <div className="rd-side-empty">{note}</div> : null}
    </section>
  )
}

function RecentsSection({ client, games, selfPuuid, assets, onOpenPlayer }) {
  const showName = useShowSummonerName()
  const recents = useMemo(() => buildRecentPeers(games, selfPuuid), [games, selfPuuid])
  const [summoners, setSummoners] = useState({})
  const missingKey = [...recents.mates, ...recents.foes]
    .filter((row) => !row.profileIconId)
    .map((row) => row.puuid)
    .join(',')
  useEffect(() => {
    if (!client || typeof client.matchPlayerSummoners !== 'function' || !missingKey) return undefined
    let cancelled = false
    loadPlayerSummoners(client, { puuids: missingKey.split(',') })
      .then((data) => {
        if (!cancelled && data && data.players) setSummoners((prev) => ({ ...prev, ...data.players }))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [client, missingKey])

  const rowHtml = (peer) => {
    const info = { ...peer, ...(summoners[peer.puuid] || {}) }
    const rawName = info.gameName ? `${info.gameName}${info.tagLine ? `#${info.tagLine}` : ''}` : '未知玩家'
    const display = summonerNameText(showName, rawName, '未知玩家')
    return (
      <button
        type="button"
        className="rd-rec-row"
        key={peer.puuid}
        onClick={() => onOpenPlayer && onOpenPlayer({
          puuid: peer.puuid,
          gameName: info.gameName || '',
          tagLine: info.tagLine || '',
          profileIconId: info.profileIconId || 0,
        })}
        title={showName ? `查看 ${rawName} 的资料页` : '查看该玩家的资料页'}
      >
        <ProfileAvatar profileIconId={info.profileIconId} assets={assets} size={24} rounded={4} className="rec-av" />
        <span className="rec-name">{display}</span>
        <MatchIcon
          srcs={championSrcs(assets, peer.championId)}
          size={18}
          radius={3}
          className="rec-champ"
        />
        <span className="rec-kda">{peer.kills}/{peer.deaths}/{peer.assists}</span>
        <span className={'rec-res ' + (peer.win ? 'w' : 'l')}>{peer.win ? '胜' : '负'}</span>
      </button>
    )
  }

  return (
    <section className="rd-side-sec">
      <SectionTitle small="队友 / 对手 · 同场 ≥ 2 场">最近同场</SectionTitle>
      <div className="rd-side-subhead"><span>队友 · {recents.mates.length} 位</span><span>点名单切换</span></div>
      {recents.mates.length ? recents.mates.map(rowHtml) : <div className="rd-side-empty">当前模式还没有同场 ≥ 2 场的队友。</div>}
      <div className="rd-side-subhead"><span>对手 · {recents.foes.length} 位</span><span>来自本地对局库</span></div>
      {recents.foes.length ? recents.foes.map(rowHtml) : <div className="rd-side-empty">当前模式还没有同场 ≥ 2 场的对手。</div>}
    </section>
  )
}

function HistorySection({ history, assets, loading }) {
  return (
    <section className="rd-side-sec">
      <SectionTitle small={history ? `本地库 · ${history.count} 场` : '本地对局库'}>他和我的历史对局</SectionTitle>
      {!history && loading ? <div className="rd-side-empty">正在读取本地历史对局…</div> : null}
      {history ? (
        <>
          <div className="rd-hist-sum">
            <span className="rd-pf-chip teal">同队 {history.sameTeam.games} 场 · {history.sameTeam.wins} 胜 {history.sameTeam.losses} 负</span>
            <span className="rd-pf-chip">对手 {history.versus.games} 场 · 我 {history.versus.wins} 胜 {history.versus.losses} 负</span>
          </div>
          {history.games && history.games.length ? history.games.map((row) => {
            const championName = getChampionName(assets, row.hisChampionId) || `英雄 ${row.hisChampionId}`
            return (
              <div className="rd-hist-row" key={row.gameId}>
                <span className={'h-res ' + (row.myWin ? 'w' : 'l')}>{row.myWin ? '我胜' : '我负'}</span>
                <MatchIcon
                  srcs={championSrcs(assets, row.hisChampionId)}
                  size={22}
                  radius={4}
                />
                <div className="h-main">
                  <div className="h-title">{championName} <span>· {row.sameTeam ? '与我同队' : '与我对手'}</span></div>
                  <div className="h-sub">
                    {formatRelativeTime(row.creation)} · {queueLabel(row.queueId) || row.gameMode || '对局'} · {formatGameClock(row.durationSec)}
                  </div>
                </div>
                <span className="h-kda">{row.hisKills}/{row.hisDeaths}/{row.hisAssists}</span>
              </div>
            )
          }) : <div className="rd-side-empty">本地对局库里还没有和他同场过。</div>}
        </>
      ) : (!loading ? <div className="rd-side-empty">本地对局库里还没有和他同场过。</div> : null)}
    </section>
  )
}

export default function PlayerProfilePanel({
  client,
  isSelf = true,
  profile = null,
  profileLoading = false,
  stats = null,
  overview = null,
  modeLabel = '',
  collection = null,
  assets = null,
  games = [],
  history = null,
  historyLoading = false,
  viewerPuuid = null,
  subjectPuuid = null,
  connected = false,
  onOpenPlayer,
  onBackToSelf,
}) {
  const showName = useShowSummonerName()
  const collectionSummoner = isSelf && collection && collection.summoner ? collection.summoner : null
  const summoner = (profile && profile.summoner) || collectionSummoner || null
  const gameName = summoner ? summoner.gameName || '' : ''
  const tagLine = summoner ? summoner.tagLine || '' : ''
  const profileIconId = summoner ? summoner.profileIconId : 0
  const level = summoner ? summoner.level : null
  const nameText = showName
    ? (gameName || (isSelf ? '我的战绩' : '未知玩家'))
    : '●●●●●●'
  const ranked = (profile && profile.ranked) || { solo: null, flex: null }
  const overviewData = overview || (stats && stats.overview) || null
  const peerPuuid = isSelf ? viewerPuuid : subjectPuuid

  return (
    <aside className="rd-side" aria-label={isSelf ? '我的资料' : '玩家资料'}>
      <section className="rd-side-sec">
        <div className="rd-pf-head">
          <div className="rd-pf-avatar">
            <ProfileAvatar
              profileIconId={profileIconId}
              assets={assets}
              size={56}
              title={nameText}
            />
            {level ? <span className="rd-pf-lv">Lv.{level}</span> : null}
          </div>
          <div className="rd-pf-id">
            <div className="rd-pf-name">
              <b title={showName ? `${gameName}${tagLine ? `#${tagLine}` : ''}` : '召唤师名已隐藏'}>{nameText}</b>
              {showName && tagLine ? <span>#{tagLine}</span> : null}
            </div>
            <div className="rd-pf-sub">
              {isSelf ? (
                <>
                  <span className="rd-pf-chip teal">当前玩家</span>
                  <span>状态：{connected ? '在线' : '离线缓存'}</span>
                </>
              ) : (
                <>
                  <span className="rd-pf-chip amber">他人资料页</span>
                  <span>{profile && profile.available ? '资料：同区客户端接口' : profileLoading ? '资料读取中…' : '资料接口暂不可用'}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className={'rd-rank-row' + (isSelf ? '' : ' is-single')}>
          {isSelf ? (
            <>
              <RankCard label="单排/双排" entry={ranked.solo} />
              <RankCard label="灵活排位" entry={ranked.flex} />
            </>
          ) : (
            <RankCard label="单排/双排 · 当前段位" entry={ranked.solo} showPeak />
          )}
        </div>
      </section>

      <OverviewSection overview={overviewData} modeLabel={modeLabel} />

      <MasterySection profile={profile} assets={assets} />

      <AssetsSection isSelf={isSelf} collection={collection} connected={connected} />

      {isSelf ? (
        <RecentsSection
          client={client}
          games={games}
          selfPuuid={peerPuuid}
          assets={assets}
          onOpenPlayer={onOpenPlayer}
        />
      ) : (
        <HistorySection history={history} assets={assets} loading={historyLoading} />
      )}
    </aside>
  )
}
