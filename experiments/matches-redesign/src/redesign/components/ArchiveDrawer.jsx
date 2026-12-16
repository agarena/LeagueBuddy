import { useEffect, useMemo, useRef, useState } from 'react'
import { MODE_META } from '../data.js'
import { IconArrowLeft, IconArrowRight, IconClose } from './Icons.jsx'
import MatchRow from './MatchRow.jsx'

const PAGE_SIZE = 20
const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'win', label: '胜' },
  { key: 'loss', label: '负' },
]

export default function ArchiveDrawer({ open, onClose, dash, assets, loadDetail }) {
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const listRef = useRef(null)
  const closeRef = useRef(null)

  const games = dash?.gamesAll || []
  const modeInfo = dash ? MODE_META[dash.mode] : null

  const counts = useMemo(() => {
    const wins = games.filter((game) => game.win).length
    return { all: games.length, win: wins, loss: games.length - wins }
  }, [games])

  const filtered = useMemo(() => {
    if (filter === 'win') return games.filter((game) => game.win)
    if (filter === 'loss') return games.filter((game) => !game.win)
    return games
  }, [games, filter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageGames = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => {
    if (!open) return undefined
    setPage(1)
    const timer = window.setTimeout(() => closeRef.current?.focus(), 60)
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [open, onClose])

  useEffect(() => {
    setPage(1)
  }, [dash?.mode])

  const changeFilter = (next) => {
    setFilter(next)
    setPage(1)
    if (listRef.current) listRef.current.scrollTop = 0
  }

  const changePage = (next) => {
    setPage(Math.min(totalPages, Math.max(1, next)))
    if (listRef.current) listRef.current.scrollTop = 0
  }

  return (
    <div className={'rd-drawer-root' + (open ? ' is-open' : '')} aria-hidden={!open}>
      <button type="button" className="rd-drawer-backdrop" tabIndex={-1} aria-label="关闭全部对局档案" onClick={onClose} />
      <aside className="rd-drawer" role="dialog" aria-modal="true" aria-label="全部对局档案">
        <header className="rd-drawer-head">
          <div>
            <div className="rd-eyebrow">
              <i className="rd-eyebrow-tick" aria-hidden="true" />
              MATCH ARCHIVE <em>//</em> ALL GAMES
            </div>
            <h2>{modeInfo?.label || ''}对局档案</h2>
          </div>
          <div className="rd-drawer-head-right">
            <span className="rd-meta-mono">
              PAGE {String(safePage).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
            </span>
            <button type="button" className="rd-drawer-close" onClick={onClose} ref={closeRef} aria-label="关闭">
              <IconClose size={18} />
            </button>
          </div>
        </header>

        <div className="rd-drawer-bar">
          <div className="rd-filter-tabs" role="tablist" aria-label="结果筛选">
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={filter === item.key}
                className={'rd-filter-tab' + (filter === item.key ? ' is-active' : '')}
                onClick={() => changeFilter(item.key)}
              >
                <span>{item.label}</span>
                <b>{counts[item.key]}</b>
              </button>
            ))}
          </div>
          <span className="rd-drawer-count">
            筛选结果 <b>{filtered.length}</b> 场 · 每页 {PAGE_SIZE} 场
          </span>
        </div>

        <div className="rd-drawer-list" ref={listRef}>
          <div className="rd-log-list" key={`${filter}-${safePage}`}>
            {pageGames.map((game, index) => (
              <MatchRow
                key={game.gameId}
                game={game}
                index={index}
                assets={assets}
                selfPuuid={dash?.meta?.puuid}
                loadDetail={loadDetail}
                compact
              />
            ))}
            {!pageGames.length ? <div className="rd-empty-line">当前筛选下没有对局。</div> : null}
          </div>
        </div>

        <footer className="rd-drawer-foot">
          <button type="button" className="rd-page-btn" disabled={safePage <= 1} onClick={() => changePage(safePage - 1)}>
            <IconArrowLeft size={14} />
            <span>上一页</span>
          </button>
          <div className="rd-page-indicator" aria-label={`第 ${safePage} 页，共 ${totalPages} 页`}>
            <span>PAGE</span>
            <b>{String(safePage).padStart(2, '0')}</b>
            <i>/</i>
            <span>{String(totalPages).padStart(2, '0')}</span>
          </div>
          <button type="button" className="rd-page-btn" disabled={safePage >= totalPages} onClick={() => changePage(safePage + 1)}>
            <span>下一页</span>
            <IconArrowRight size={14} />
          </button>
        </footer>
      </aside>
    </div>
  )
}
