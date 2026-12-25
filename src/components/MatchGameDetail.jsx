import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Line } from 'react-chartjs-2'
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip
} from 'chart.js'
import { championIconUrl, itemIconUrls } from '../lib/matchStats.js'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip)

// 中性图标占位：几何纹样，不使用文字（避免"汉字头像"式占位）
export function IconTile({ size = 24, radius = 4 }) {
  return <span className="mg-icon-tile" style={{ width: size, height: size, borderRadius: radius }} aria-hidden="true" />
}

// 图标加载链：主地址失败自动切换备用地址，全部失败落到中性占位
export function MatchIcon({ srcs = [], size = 24, radius = 4, title = '', className = '' }) {
  const candidates = srcs.filter(Boolean)
  return <FallbackImg candidates={candidates} size={size} radius={radius} title={title} className={className} />
}

function FallbackImg({ candidates, size, radius, title, className }) {
  const [index, setIndex] = useState(0)
  const style = { width: size, height: size, borderRadius: radius }
  if (index >= candidates.length) return <IconTile size={size} radius={radius} />
  return (
    <img
      className={className}
      src={candidates[index]}
      alt=""
      title={title || undefined}
      style={style}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((v) => v + 1)}
    />
  )
}

const TABS = [
  ['summary', '总览'],
  ['details', '详尽表格'],
  ['runes', '符文'],
  ['events', '事件'],
  ['builds', '构建'],
  ['timeline', '时间线']
]

const EVENT_LABELS = {
  CHAMPION_KILL: '击杀',
  CHAMPION_SPECIAL_KILL: '特殊击杀',
  BUILDING_KILL: '摧毁建筑',
  WARD_PLACED: '放置守卫',
  WARD_KILL: '摧毁守卫',
  DRAGON_SOUL_GIVEN: '获得龙魂',
  TURRET_PLATE_DESTROYED: '防御塔镀层'
}

function fmtNum(value) {
  const num = Number(value) || 0
  if (num >= 10000) return `${(num / 1000).toFixed(1)}k`
  return num.toLocaleString('zh-CN')
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function championSrc(assets, id) {
  const entry = assets && assets.champions ? assets.champions[Number(id)] : null
  return (entry && entry.icon) || championIconUrl(id)
}

function itemSrcs(assets, id) {
  return itemIconUrls(id, assets && assets.items)
}

function perkIcon(assets, id) {
  const entry = assets && assets.perks ? assets.perks[Number(id)] : null
  return entry ? entry.icon : null
}

function styleIcon(assets, id) {
  const entry = assets && assets.perkStyles ? assets.perkStyles[Number(id)] : null
  return entry ? entry.icon : null
}

function spellIcon(assets, id) {
  const entry = assets && assets.spells ? assets.spells[Number(id)] : null
  return entry ? entry.icon : null
}

function augmentIcon(assets, id) {
  const entry = assets && assets.augments ? assets.augments[Number(id)] : null
  return entry ? entry.icon : null
}

const AUGMENT_RARITY = {
  kBronze: ['青铜阶', 'bronze'],
  kSilver: ['白银阶', 'silver'],
  kGold: ['黄金阶', 'gold'],
  kPrismatic: ['棱彩阶', 'prismatic'],
  kEventChoice: ['事件选择', 'silver']
}

// 海克斯强化图标：悬停显示名称、阶级与说明（对应阿卡丽 AugmentDisplay 的 NPopover）
function AugmentIcon({ assets, id, size = 20 }) {
  const [rect, setRect] = useState(null)
  if (!id) return <span className="mg2-augment is-empty" style={{ width: size, height: size }} aria-hidden="true" />
  const entry = assets?.augments ? assets.augments[Number(id)] : null
  const rarity = entry?.rarity || 'kSilver'
  const [rarityLabel, tone] = AUGMENT_RARITY[rarity] || [rarity, 'silver']
  const tip = entry?.tooltipHtml || ''
  let popover = null
  if (rect && typeof document !== 'undefined') {
    const width = 340
    let left = rect.right + 10
    if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - 10)
    const top = Math.max(8, Math.min(rect.top - 6, window.innerHeight - 240))
    popover = createPortal(
      <div className={`mg2-aug-pop is-${tone}`} style={{ left, top, width }} role="tooltip">
        <div className="mg2-aug-pop-head">
          <MatchIcon srcs={[augmentIcon(assets, id)]} size={30} radius={4} />
          <b>{entry?.name || `强化 ${id}`}</b>
        </div>
        <div className="mg2-aug-pop-rarity"><i className={tone} />{rarityLabel}</div>
        {tip ? (
          <>
            <div className="mg2-aug-pop-div" />
            {/<[a-z][\s\S]*>/i.test(tip)
              ? <div className="mg2-aug-pop-desc" dangerouslySetInnerHTML={{ __html: tip }} />
              : <div className="mg2-aug-pop-desc">{tip}</div>}
          </>
        ) : null}
      </div>,
      document.body
    )
  }
  return (
    <span
      className={`mg2-augment is-${tone}`}
      style={{ width: size, height: size }}
      onMouseEnter={(e) => setRect(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setRect(null)}
    >
      <MatchIcon srcs={[augmentIcon(assets, id)]} size={size} radius={3} />
      {popover}
    </span>
  )
}

function participantName(p) {
  if (!p) return '—'
  return p.gameName ? `${p.gameName}${p.tagLine ? `#${p.tagLine}` : ''}` : `玩家 ${p.participantId}`
}

function groupTeams(participants) {
  const map = new Map()
  for (const p of participants || []) {
    const key = p.teamIdentifier || `TEAM-${p.teamId}`
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(p)
  }
  return [...map.entries()].map(([key, list]) => ({ key, players: list, win: !!list[0]?.win }))
}

function TeamSummary({ team, teamStats, assets, onPlayerClick, selfPuuid, augmentSlots = 0, gameDuration = 0 }) {
  const players = team.players
  const maxDamage = Math.max(1, ...players.map((p) => Number(p.totalDamageDealtToChampions) || 0))
  const maxTaken = Math.max(1, ...players.map((p) => Number(p.totalDamageTaken) || 0))
  const objectives = teamStats?.teamInfo?.objectives || {}
  const durationMin = Math.max(1, (Number(gameDuration) || 0) / 60)
  return (
    <div className="mg2-team" data-result={team.win ? 'win' : 'loss'}>
      <div className="mg2-team-head">
        <b>{team.win ? '胜利' : '失败'}</b>
        <span>{team.key.startsWith('TEAM-100') ? '蓝队' : team.key.startsWith('TEAM-200') ? '红队' : team.key}</span>
        <span className="mg2-team-stat">{players.reduce((s, p) => s + (Number(p.kills) || 0), 0)}/{players.reduce((s, p) => s + (Number(p.deaths) || 0), 0)}/{players.reduce((s, p) => s + (Number(p.assists) || 0), 0)}</span>
        <span className="mg2-team-stat">{fmtNum(players.reduce((s, p) => s + (Number(p.goldEarned) || 0), 0))} 金</span>
        <span className="mg2-team-stat">塔 {objectives.tower?.kills ?? 0} · 龙 {objectives.dragon?.kills ?? 0} · 男爵 {objectives.baron?.kills ?? 0}</span>
      </div>
      <div className="mg2-rows">
        {players.map((p) => {
          const dmg = Number(p.totalDamageDealtToChampions) || 0
          const taken = Number(p.totalDamageTaken) || 0
          const cs = Number(p.cs) || 0
          const csMin = cs / durationMin
          const goldMin = (Number(p.goldEarned) || 0) / durationMin
          const isSelf = p.puuid === selfPuuid
          return (
            <div className={`mg2-row${isSelf ? ' is-self' : ''}`} key={p.puuid || p.participantId}>
              <button
                type="button"
                className="mg2-champ"
                title={participantName(p)}
                onClick={() => onPlayerClick && onPlayerClick(p)}
              >
                <MatchIcon srcs={[championSrc(assets, p.championId)]} size={34} radius={6} />
                <span className="mg2-name">
                  <b>{participantName(p)}</b>
                  <small>{p.position || `Lv.${p.level}`}</small>
                </span>
              </button>
              <div className="mg2-kda">
                <b>{p.kills}/{p.deaths}/{p.assists}</b>
                <small>{Number(p.kda || 0).toFixed(2)} KDA</small>
              </div>
              <div className="mg2-bars">
                <div className="mg2-bar" title={`对英雄伤害 ${fmtNum(dmg)}`}>
                  <span>伤害 {fmtNum(dmg)}</span>
                  <i style={{ width: `${Math.round((dmg / maxDamage) * 100)}%` }} />
                </div>
                <div className="mg2-bar is-taken" title={`承受伤害 ${fmtNum(taken)}`}>
                  <span>承伤 {fmtNum(taken)}</span>
                  <i style={{ width: `${Math.round((taken / maxTaken) * 100)}%` }} />
                </div>
              </div>
              {augmentSlots > 0 ? (
                <div className="mg2-augments" aria-label="海克斯强化">
                  {Array.from({ length: augmentSlots }).map((_, idx) => (
                    <AugmentIcon key={idx} assets={assets} id={(p.augments || [])[idx] || 0} size={19} />
                  ))}
                </div>
              ) : (
                <div className="mg2-cs">
                  <b>{cs} 补兵</b>
                  <small>{csMin.toFixed(1)} / 分钟</small>
                </div>
              )}
              <div className="mg2-gold">
                <b>{fmtNum(p.goldEarned)}</b>
                <small>{goldMin.toFixed(1)} / 分钟</small>
              </div>
              <div className="mg2-items">
                {(p.items || []).slice(0, 7).map((id, idx) => (
                  id ? <MatchIcon key={idx} srcs={itemSrcs(assets, id)} size={22} radius={4} /> : <IconTile key={idx} size={22} radius={4} />
                ))}
              </div>
              <div className="mg2-runes">
                {(p.spells || []).slice(0, 2).map((id, idx) => <MatchIcon key={`s${idx}`} srcs={[spellIcon(assets, id)]} size={20} radius={4} />)}
                {p.perks?.styles?.[0]?.style ? <MatchIcon srcs={[styleIcon(assets, p.perks.styles[0].style)]} size={20} radius={4} /> : null}
                {p.perks?.styles?.[0]?.selections?.[0]?.perk ? <MatchIcon srcs={[perkIcon(assets, p.perks.styles[0].selections[0].perk)]} size={20} radius={4} /> : null}
                {p.perks?.styles?.[1]?.style ? <MatchIcon srcs={[styleIcon(assets, p.perks.styles[1].style)]} size={20} radius={4} /> : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function DetailsTable({ participants, assets }) {
  const rows = participants || []
  return (
    <div className="mg2-table-wrap">
      <table className="mg2-table">
        <thead>
          <tr>
            <th>玩家</th><th>KDA</th><th>伤害</th><th>承伤</th><th>金币</th><th>补刀</th><th>视野</th><th>参团</th><th>单杀</th><th>治疗</th><th>推塔</th><th>控场</th><th>等级</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.puuid || p.participantId}>
              <td className="mg2-td-champ">
                <MatchIcon srcs={[championSrc(assets, p.championId)]} size={22} radius={4} />
                <span>{participantName(p)}</span>
              </td>
              <td>{p.kills}/{p.deaths}/{p.assists} <small>{Number(p.kda || 0).toFixed(2)}</small></td>
              <td>{fmtNum(p.totalDamageDealtToChampions)}</td>
              <td>{fmtNum(p.totalDamageTaken)}</td>
              <td>{fmtNum(p.goldEarned)}</td>
              <td>{p.cs ?? 0}</td>
              <td>{p.visionScore ?? 0}</td>
              <td>{Math.round((Number(p.killParticipation) || 0) * 100)}%</td>
              <td>{p.soloKills ?? '—'}</td>
              <td>{fmtNum(p.totalHeal)}</td>
              <td>{fmtNum(p.totalDamageToTowers)}</td>
              <td>{Number(p.timeCCingOthers || 0).toFixed(1)}s</td>
              <td>{p.level ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RunesTab({ participants, assets }) {
  return (
    <div className="mg2-runes-grid">
      {(participants || []).map((p) => (
        <div className="mg2-rune-card" key={p.puuid || p.participantId}>
          <div className="mg2-rune-head">
            <MatchIcon srcs={[championSrc(assets, p.championId)]} size={28} radius={5} />
            <b>{participantName(p)}</b>
          </div>
          {(p.perks?.styles || []).map((style, si) => (
            <div className="mg2-rune-line" key={si}>
              <MatchIcon srcs={[styleIcon(assets, style.style)]} size={22} radius={4} title={style.description || ''} />
              <div className="mg2-rune-icons">
                {(style.selections || []).map((sel, idx) => (
                  <MatchIcon key={idx} srcs={[perkIcon(assets, sel.perk)]} size={20} radius={4} title={assets?.perks?.[sel.perk]?.name || ''} />
                ))}
              </div>
            </div>
          ))}
          <div className="mg2-rune-line">
            {(p.spells || []).slice(0, 2).map((id, idx) => <MatchIcon key={idx} srcs={[spellIcon(assets, id)]} size={20} radius={4} />)}
            {(p.augments || []).filter(Boolean).map((id, idx) => <MatchIcon key={`a${idx}`} srcs={[augmentIcon(assets, id)]} size={20} radius={4} />)}
          </div>
        </div>
      ))}
    </div>
  )
}

function EventsTab({ frames, participants, assets }) {
  const byId = useMemo(() => {
    const map = {}
    for (const p of participants || []) map[p.participantId] = p
    return map
  }, [participants])
  const events = useMemo(() => {
    const out = []
    for (const frame of frames || []) {
      for (const ev of frame.events || []) {
        if (!ev || !ev.type) continue
        if (!EVENT_LABELS[ev.type] && ev.type !== 'CHAMPION_SPECIAL_KILL' && ev.type !== 'BUILDING_KILL') continue
        out.push({ ...ev, at: ev.timestamp ?? frame.timestamp ?? 0 })
      }
    }
    return out.slice(0, 300)
  }, [frames])
  if (!events.length) return <div className="mg2-empty">这一局暂时没有事件数据（需要客户端在线读取 SGP 详情）</div>
  return (
    <div className="mg2-events">
      {events.map((ev, idx) => {
        const killer = byId[ev.killerId]
        const victim = byId[ev.victimId]
        return (
          <div className="mg2-event" key={idx}>
            <span className="mg2-event-time">{fmtClock(ev.at / 1000)}</span>
            <span className="mg2-event-type">{EVENT_LABELS[ev.type] || ev.type}</span>
            {killer ? <MatchIcon srcs={[championSrc(assets, killer.championId)]} size={20} radius={4} /> : null}
            <span className="mg2-event-text">
              {ev.type === 'CHAMPION_KILL' && victim ? `${participantName(killer)} 击杀了 ${participantName(victim)}` : (ev.buildingType || ev.monsterType || ev.laneType || '')}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function BuildsTab({ participants, frames, assets }) {
  const purchases = useMemo(() => {
    const map = {}
    for (const frame of frames || []) {
      for (const ev of frame.events || []) {
        if (ev && ev.type === 'ITEM_PURCHASED' && ev.participantId && ev.itemId) {
          if (!map[ev.participantId]) map[ev.participantId] = []
          if (map[ev.participantId].length < 8) map[ev.participantId].push(ev.itemId)
        }
      }
    }
    return map
  }, [frames])
  return (
    <div className="mg2-builds">
      {(participants || []).map((p) => (
        <div className="mg2-build" key={p.puuid || p.participantId}>
          <div className="mg2-build-head">
            <MatchIcon srcs={[championSrc(assets, p.championId)]} size={26} radius={5} />
            <b>{participantName(p)}</b>
          </div>
          <div className="mg2-build-line">
            <span>最终装备</span>
            {(p.items || []).slice(0, 7).map((id, idx) => (id ? <MatchIcon key={idx} srcs={itemSrcs(assets, id)} size={24} radius={4} /> : <IconTile key={idx} size={24} radius={4} />))}
          </div>
          <div className="mg2-build-line">
            <span>出装顺序</span>
            {(purchases[p.participantId] || []).map((id, idx) => <MatchIcon key={idx} srcs={itemSrcs(assets, id)} size={20} radius={4} />)}
            {!(purchases[p.participantId] || []).length ? <small>暂无购买记录</small> : null}
          </div>
        </div>
      ))}
    </div>
  )
}

function TimelineTab({ frames, participants }) {
  const chart = useMemo(() => {
    const list = frames || []
    if (!list.length) return null
    const teamOf = {}
    for (const p of participants || []) teamOf[p.participantId] = p.teamId
    const labels = []
    const blue = []
    const red = []
    for (const frame of list) {
      const min = Math.round((frame.timestamp || 0) / 60000)
      let b = 0
      let r = 0
      const pf = frame.participantFrames || {}
      for (const key of Object.keys(pf)) {
        const pfData = pf[key]
        const gold = Number(pfData?.totalGold) || 0
        if (teamOf[key] === 100) b += gold
        else r += gold
      }
      labels.push(`${min}:00`)
      blue.push(b)
      red.push(r)
    }
    return {
      labels,
      datasets: [
        { label: '蓝方金币', data: blue, borderColor: '#56a0f6', backgroundColor: 'rgba(86,160,246,.15)', fill: true, tension: 0.25, pointRadius: 0 },
        { label: '红方金币', data: red, borderColor: '#ff6f6b', backgroundColor: 'rgba(255,111,107,.15)', fill: true, tension: 0.25, pointRadius: 0 }
      ]
    }
  }, [frames, participants])
  if (!chart) return <div className="mg2-empty">这一局暂时没有时间线帧数据（需要客户端在线读取 SGP 详情）</div>
  return (
    <div className="mg2-timeline">
      <Line data={chart} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#cbd5e1' } } }, scales: { x: { ticks: { color: '#8fa0b4' }, grid: { color: 'rgba(255,255,255,.06)' } }, y: { ticks: { color: '#8fa0b4' }, grid: { color: 'rgba(255,255,255,.06)' } } } }} />
    </div>
  )
}

// 展开后的对局详情：按阿卡丽 MatchCardDetails 的页签与信息结构，用本项目 React + Command Deck 风格重画。
export default function MatchGameDetail({ detail, assets, selfPuuid, subjectPuuid = null, loading, error, onRetry, onPlayerClick }) {
  const [tab, setTab] = useState('summary')
  const adapted = detail?.akari?.adapted || null
  const participants = adapted?.participants || []
  const teams = useMemo(() => groupTeams(participants), [participants])
  const teamStatMap = adapted?.teams?.teamStatMap || {}
  const frames = adapted?.frames || []
  const perksAvailable = useMemo(
    () => participants.some((p) => (p.perks?.styles || []).some((s) => (s.selections || []).some((sel) => sel.perk !== 0))),
    [participants]
  )
  const tabs = useMemo(
    () => TABS.filter(([key]) => {
      if (key === 'runes') return perksAvailable
      if (key === 'builds') return adapted?.basicInfo?.dataSource === 'sgp'
      return true
    }),
    [perksAvailable, adapted]
  )
  const activeTab = tabs.some(([key]) => key === tab) ? tab : 'summary'
  const gameMode = adapted?.basicInfo?.gameMode
  const gameDuration = adapted?.basicInfo?.gameDuration || 0
  const augmentSlots = useMemo(() => {
    if (gameMode === 'CHERRY' || gameMode === 'KIWI') {
      return participants.some((p) => (p.augments || [])[5]) ? 6 : 5
    }
    return 0
  }, [gameMode, participants])

  if (loading) {
    return <div className="mg-detail loading"><span className="spin" aria-label="加载中" /> 正在读取对局详情…</div>
  }
  if (error) {
    return (
      <div className="mg-detail error" role="alert">
        <span>对局详情读取失败：{error}</span>
        {onRetry ? <button className="btn" onClick={onRetry}>重试</button> : null}
      </div>
    )
  }
  if (!detail?.game) return null
  if (!adapted) {
    return (
      <div className="mg-detail error" role="alert">
        <span>对局详情读取失败：{detail.akariError || '缺少 SGP 对局详情（请连接客户端后重试）'}</span>
        {onRetry ? <button className="btn" onClick={onRetry}>重试</button> : null}
      </div>
    )
  }

  return (
    <div className="mg-detail mg2-detail">
      <div className="mg2-head">
        <div className="mg2-tabs" role="tablist" aria-label="对局详情页签">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={'mg2-tab' + (activeTab === key ? ' is-on' : '')}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mg2-meta">
          {adapted.basicInfo ? `${adapted.basicInfo.gameMode} · ${fmtClock(adapted.basicInfo.gameDuration)}` : ''}
        </div>
      </div>

      {activeTab === 'summary' ? (
        <div className="mg2-summary">
          {teams.map((team) => (
            <TeamSummary
              key={team.key}
              team={team}
              teamStats={teamStatMap[team.key]}
              assets={assets}
              selfPuuid={selfPuuid}
              onPlayerClick={onPlayerClick}
              augmentSlots={augmentSlots}
              gameDuration={gameDuration}
            />
          ))}
        </div>
      ) : null}
      {activeTab === 'details' ? <DetailsTable participants={participants} assets={assets} /> : null}
      {activeTab === 'runes' ? <RunesTab participants={participants} assets={assets} /> : null}
      {activeTab === 'events' ? <EventsTab frames={frames} participants={participants} assets={assets} /> : null}
      {activeTab === 'builds' ? <BuildsTab participants={participants} frames={frames} assets={assets} /> : null}
      {activeTab === 'timeline' ? <TimelineTab frames={frames} participants={participants} /> : null}
    </div>
  )
}
