import { useEffect, useMemo, useState } from 'react'
import { Panel } from '../deck/index.js'
import { IconSearch } from '../Icon.jsx'
import { MODE_META, championOf, queueLabel, pct } from '../../lib/matchDeck.js'
import { pickSignatureArts } from '../../lib/archiveArt.js'
import ArchiveSplashRail from './ArchiveSplashRail.jsx'

const PAGE_SIZE = 20

export default function MatchLogPanel({ dash, assets = null, collection = null, friendsSource = 'none', renderGameCard, loading = false }) {
  const [result, setResult] = useState('all')
  const [championId, setChampionId] = useState('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const games = dash?.gamesAll || []
  const mode = dash?.mode
  const modeLabel = MODE_META[mode]?.label || ''

  useEffect(() => {
    setResult('all')
    setChampionId('all')
    setQuery('')
    setPage(1)
  }, [mode])

  const counts = useMemo(() => {
    const wins = games.filter((game) => game.win).length
    return { all: games.length, win: wins, loss: games.length - wins }
  }, [games])

  const champions = useMemo(() => {
    const map = new Map()
    for (const game of games) {
      if (!map.has(game.championId)) map.set(game.championId, championOf(assets, game.championId).name)
    }
    return [...map.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'zh-Hans-CN'))
  }, [games, assets])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return games.filter((game) => {
      if (result === 'win' && !game.win) return false
      if (result === 'loss' && game.win) return false
      if (championId !== 'all' && String(game.championId) !== String(championId)) return false
      if (q) {
        const champ = championOf(assets, game.championId).name
        const haystack = [
          champ,
          queueLabel(game.queueId),
          game.gameMode,
          ...(game.players || []).map((p) => `${p.gameName || ''}${p.tagLine ? `#${p.tagLine}` : ''}`)
        ].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [games, result, championId, query, assets])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageGames = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [result, championId, query])

  const winRate = counts.all ? counts.win / counts.all : null
  const signatureArts = useMemo(() => pickSignatureArts(dash, collection, assets, 2), [dash, collection, assets])
  const friendLegend = !friendsSource || friendsSource === 'none'
    ? '好友列表暂不可用'
    : friendsSource === 'cache'
      ? '绿色框 = 我（加粗）/ 我的好友（上次缓存）'
      : '绿色框 = 我（加粗）/ 我的好友'

  return (
    <div className="rd-archive-shell">
      <ArchiveSplashRail art={signatureArts[0] || null} side="left" />
      <Panel
        code="M6"
        title="对局日志"
        en="MATCH ARCHIVE"
        className="rd-panel rd-panel-archive"
        meta={
          <div className="rd-panel-meta-row">
            <span className="rd-meta-mono">{modeLabel}窗口 · 共 {counts.all} 场 · 胜率 {pct(winRate)}</span>
          </div>
        }
      >
      <div className="rd-archive-bar">
        <div className="cd-segmented rd-archive-result" role="tablist" aria-label="胜负筛选">
          {[['all', '全部', counts.all], ['win', '胜', counts.win], ['loss', '负', counts.loss]].map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={result === key}
              className={'cd-seg-btn' + (result === key ? ' is-active' : '')}
              onClick={() => setResult(key)}
            >
              {label} <b>{count}</b>
            </button>
          ))}
        </div>
        <select
          className="select rd-archive-select"
          value={championId}
          onChange={(event) => setChampionId(event.target.value)}
          aria-label="按英雄筛选"
        >
          <option value="all">全部英雄</option>
          {champions.map(([id, name]) => (
            <option key={id} value={String(id)}>{name || `英雄 ${id}`}</option>
          ))}
        </select>
        <label className="rd-archive-search">
          <IconSearch size={14} />
          <input
            className="input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索英雄 / 队列 / 玩家"
            aria-label="搜索对局"
          />
        </label>
      </div>
      <div className="rd-archive-meta">
        <span>
          筛选结果 <b>{filtered.length}</b> / {games.length} 场 · {mode === 'all' ? '四模式合并最近 1000 场' : `${modeLabel}模式最近 1000 场窗口`} · 每页 {PAGE_SIZE} 场
        </span>
        <span className="rd-archive-legend" title="直接读取英雄联盟客户端好友列表；客户端未连接时使用上次缓存的好友列表">{friendLegend}</span>
      </div>
      {loading ? (
        <div className="cd-empty-mini"><span className="spin" /> 正在读取对局列表…</div>
      ) : (
        <div className="rd-log-list rd-archive-list" key={`${result}-${championId}-${query}-${safePage}-${mode}`}>
          {pageGames.map((row) => renderGameCard(row))}
          {!pageGames.length ? (
            <div className="cd-empty-mini">
              {games.length ? '当前筛选条件下没有对局，换个筛选或清空搜索试试。' : '当前模式窗口还没有可展示的对局；同步后再查看。'}
            </div>
          ) : null}
        </div>
      )}
      {totalPages > 1 ? (
        <div className="rd-archive-pager">
          <button type="button" className="btn" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))}>上一页</button>
          <span className="rd-meta-mono">PAGE {String(safePage).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}</span>
          <button type="button" className="btn" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))}>下一页</button>
        </div>
      ) : null}
      <div className="rd-log-foot">
        <span>点击任意对局右侧箭头展开双方 10 人复盘。右侧名单每人一行：KDA、本场伤害（K，保留一位小数）；剑标 = 全队最高伤害，盾标 = 全队最高承伤；绿色边框为「我」或「我的好友」，每人单独框出，我的名字加粗。</span>
        <span className="rd-log-foot-note">默认按时间从新到旧 · 每页 {PAGE_SIZE} 场</span>
      </div>
      </Panel>
      <ArchiveSplashRail art={signatureArts[1] || null} side="right" />
    </div>
  )
}
