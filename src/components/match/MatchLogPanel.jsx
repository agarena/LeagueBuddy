import { useEffect, useMemo, useState } from 'react'
import { IconSearch } from '../Icon.jsx'
import { MODE_META, championOf, queueLabel, pct } from '../../lib/matchDeck.js'
import { summonerNameText, useShowSummonerName } from '../../lib/nameVisibility.js'

const PAGE_SIZE = 20

export default function MatchLogPanel({
  dash,
  assets = null,
  friendsSource = 'none',
  renderGameCard,
  loading = false,
  isOther = false,
  subjectName = '',
  subjectPuuid = '',
  loadCount = 20,
  loadOptions = null,
  onLoadCountChange = null,
  loadingMore = false,
  onBackToSelf,
}) {
  const showName = useShowSummonerName()
  const [result, setResult] = useState('all')
  const [championId, setChampionId] = useState('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const games = dash?.gamesAll || []
  const mode = dash?.mode
  const modeLabel = MODE_META[mode]?.label || ''
  const windowInfo = dash?.meta?.window || dash?.stats?.window || null

  useEffect(() => {
    setResult('all')
    setChampionId('all')
    setQuery('')
    setPage(1)
  }, [mode, subjectPuuid, loadCount])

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
  const friendLegend = isOther
    ? '绿色框 = 我（加粗）/ 金色框 = 当前查看的玩家'
    : !friendsSource || friendsSource === 'none'
      ? '好友列表暂不可用'
      : friendsSource === 'cache'
        ? '绿色框 = 我（加粗）/ 我的好友（上次缓存）'
        : '绿色框 = 我（加粗）/ 我的好友'
  const subjectText = summonerNameText(showName, subjectName, '该玩家')
  const countOptions = Array.isArray(loadOptions) && loadOptions.length ? loadOptions : [20, 40, 100, 200, 500, 1000]
  const scopeText = isOther
    ? `公开战绩 · 拉取最近 ${loadCount} 场（最多 1000 场，可切换）`
    : windowInfo && windowInfo.source === 'sgp-player'
      ? `公开战绩最多 ${windowInfo.limit} 场`
      : mode === 'all'
        ? '四模式合并最近 1000 场'
        : `${modeLabel}模式最近 1000 场窗口`

  return (
    <section className="rd-archive-main" aria-label="对局日志">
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
        {isOther ? (
          <label className="rd-archive-count">
            <span>拉取场数</span>
            <select
              className="select rd-archive-select rd-archive-count-select"
              value={loadCount}
              disabled={loadingMore || !onLoadCountChange}
              onChange={(event) => {
                const next = Number(event.target.value)
                if (next !== loadCount && onLoadCountChange) onLoadCountChange(next)
              }}
              aria-label="拉取场数"
            >
              {countOptions.map((count) => (
                <option key={count} value={count}>{count} 场</option>
              ))}
            </select>
          </label>
        ) : null}
        {isOther && loadingMore ? (
          <span className="rd-archive-more" role="status"><span className="spin" /> 正在加载更早的对局…</span>
        ) : null}
        <span className="rd-archive-meta">
          筛选结果 <b>{filtered.length}</b> / {games.length} 场 · 模式 <b>{modeLabel || '全部'}</b> · 每页 {PAGE_SIZE} 场
        </span>
      </div>

      {isOther ? (
        <div className="rd-subject-note">
          <span>
            正在查看 <b>{subjectText}</b> 的详细战绩：默认先读取最近 20 场公开战绩，可在上方把拉取场数切换到 40 / 100 / 200 / 500 / 1000 场；结构与「我的详细战绩」一致，左侧「他和我的历史对局」来自本地对局库
          </span>
          <button type="button" className="rd-back-btn" onClick={onBackToSelf}>← 返回我的战绩</button>
        </div>
      ) : null}

      <div className="rd-archive-meta-line">
        <span>{scopeText}</span>
        <span className="rd-archive-legend">{friendLegend}</span>
      </div>

      {loading ? (
        <div className="cd-empty-mini"><span className="spin" /> 正在读取对局列表…</div>
      ) : (
        <div className="rd-log-list rd-archive-list" key={`${result}-${championId}-${query}-${safePage}-${mode}-${subjectPuuid}-${loadCount}`}>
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
        <span>
          {isOther
            ? '点击任意对局右侧箭头展开双方 10 人复盘。右侧名单每人一行：KDA、本场伤害（K，保留一位小数）；剑标 = 全队最高伤害，盾标 = 全队最高承伤；绿色边框为「我」，金色边框为当前查看的玩家，我的名字加粗。'
            : '点击任意对局右侧箭头展开双方 10 人复盘。右侧名单每人一行：KDA、本场伤害（K，保留一位小数）；剑标 = 全队最高伤害，盾标 = 全队最高承伤；绿色边框为「我」或「我的好友」，每人单独框出，我的名字加粗。点击名单里的任意玩家可切换到他的战绩页。'}
        </span>
        <span className="rd-log-foot-note">默认按时间从新到旧 · 每页 {PAGE_SIZE} 场</span>
      </div>
    </section>
  )
}
