import { useEffect, useMemo, useState } from 'react'
import { Panel, Overlay } from '../deck/index.js'
import { IconChevronRight, IconSearch } from '../Icon.jsx'
import { MODE_META, championOf, queueLabel } from '../../lib/matchDeck.js'

const MAIN_LIMIT = 5
const PAGE_SIZE = 20

export default function MatchLogPanel({ dash, onOpenArchive, renderGameCard, loading }) {
  const games = dash?.gamesAll || []
  const rows = games.slice(0, MAIN_LIMIT)
  const modeLabel = MODE_META[dash?.mode]?.label || ''

  return (
    <Panel
      code="M6"
      title="对局日志"
      en="MATCH LOG"
      className="rd-panel rd-panel-log"
      delay={340}
      meta={
        <>
          <span className="rd-meta-mono">{modeLabel}窗口 · 共 {games.length} 场</span>
          <button type="button" className="btn rd-more-btn" onClick={onOpenArchive} disabled={!games.length}>
            全部对局档案 <IconChevronRight size={13} />
          </button>
        </>
      }
    >
      {loading ? (
        <div className="cd-empty-mini"><span className="spin" /> 正在读取当前模式对局…</div>
      ) : rows.length ? (
        <div className="rd-log-list" role="list">
          {rows.map((row) => renderGameCard(row))}
        </div>
      ) : (
        <div className="cd-empty-mini">当前模式窗口没有可展示的对局；同步后再查看。</div>
      )}
      <div className="rd-log-foot">
        <span>卡片完整展示双招、符文、KDA、伤害占比、补兵、装备、标签与 10 人阵容；点击右侧箭头展开双方 10 人复盘。</span>
        <span className="rd-log-foot-note">默认展示最近 {Math.min(MAIN_LIMIT, games.length)} 场 · 全部对局档案支持胜负 / 英雄 / 搜索筛选与分页</span>
      </div>
    </Panel>
  )
}

export function ArchiveDrawer({ open, onClose, dash, renderGameCard, assets, level = 'normal' }) {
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
  }, [mode, open])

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

  useEffect(() => { setPage(1) }, [result, championId, query])

  return (
    <Overlay open={open} variant="right" title={`${modeLabel}对局档案`} code="M6 · ARCHIVE" onClose={onClose} className="rd-archive-drawer">
      <div className="rd-archive-bar">
        <div className="cd-segmented" role="tablist" aria-label="胜负筛选">
          {[['all', '全部', counts.all], ['win', '胜', counts.win], ['loss', '负', counts.loss]].map(([key, label, count]) => (
            <button key={key} type="button" role="tab" aria-selected={result === key} className={'cd-seg-btn' + (result === key ? ' is-active' : '')} onClick={() => setResult(key)}>
              {label} <b>{count}</b>
            </button>
          ))}
        </div>
        <select className="select rd-archive-select" value={championId} onChange={(event) => setChampionId(event.target.value)} aria-label="按英雄筛选">
          <option value="all">全部英雄</option>
          {champions.map(([id, name]) => <option key={id} value={String(id)}>{name || `英雄 ${id}`}</option>)}
        </select>
        <label className="rd-archive-search">
          <IconSearch size={14} />
          <input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索英雄 / 队列 / 玩家" aria-label="搜索对局" />
        </label>
      </div>
      <div className="rd-archive-meta">筛选结果 <b>{filtered.length}</b> / {games.length} 场 · 当前模式最近 1000 场窗口 · 每页 {PAGE_SIZE} 场</div>
      <div className="rd-log-list rd-archive-list" key={`${result}-${championId}-${query}-${safePage}`}>
        {pageGames.map((row) => renderGameCard(row))}
        {!pageGames.length ? <div className="cd-empty-mini">当前筛选下没有对局。</div> : null}
      </div>
      {totalPages > 1 ? (
        <div className="rd-archive-pager">
          <button type="button" className="btn" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))}>上一页</button>
          <span className="rd-meta-mono">PAGE {String(safePage).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}</span>
          <button type="button" className="btn" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))}>下一页</button>
        </div>
      ) : null}
      {!open ? null : null}
    </Overlay>
  )
}
