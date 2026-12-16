import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  Legend,
} from 'chart.js'
import { MatrixController, MatrixElement } from 'chartjs-chart-matrix'
import { Bar, Chart as ChartWrapper } from 'react-chartjs-2'
import MatchGameDetail from '../components/MatchGameDetail.jsx'
import {
  MATCH_MODES,
  MATCH_SAMPLE_COUNT,
  HEATMAP_DAY_MODES,
  buildChampionChartData,
  buildHeatmapData,
  buildModeChartData,
  buildTeammateRows,
  championIconUrl,
  describeExcluded,
  describeSyncResult,
  describeSyncStage,
  formatGameClock,
  formatGameDay,
  formatPercent,
  getChampionName,
  getChampionTooltip,
  getHeatmapTooltip,
  getModeTooltip,
  getRecommendationCopy,
  getStatsMessage,
  loadGameAssets,
  loadGameDetail,
  loadGameList,
  loadLocalStats,
  loadStatsWithRetry,
  orderMatchModes,
  positionLabel,
  queueLabel,
  syncMatchStore,
} from '../lib/matchStats.js'

ChartJS.register(CategoryScale, LinearScale, BarElement, MatrixController, MatrixElement, Tooltip, Legend)

const textColor = '#aab4c5'
const gridColor = 'rgba(255,255,255,.07)'
const PAGE_SIZE = 20

const RESULT_LABELS = { win: '胜', loss: '败', remake: '重开', abort: '中断' }

function ResultBadge({ result }) {
  return <span className="mg-result" data-result={result}>{RESULT_LABELS[result] || '—'}</span>
}

export default function MatchStatsPage({ api, visible = true, connected = false }) {
  const [mode, setMode] = useState(MATCH_MODES[0][0])
  const [modeOrder, setModeOrder] = useState(null)
  const [dayMode, setDayMode] = useState(HEATMAP_DAY_MODES[0][0])
  const [data, setData] = useState(null)
  const [gameList, setGameList] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [assets, setAssets] = useState(null)
  const [sortBy, setSortBy] = useState('winRate')
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncProgress, setSyncProgress] = useState(null)
  const [syncDone, setSyncDone] = useState(null)
  const [syncError, setSyncError] = useState('')
  const [notice, setNotice] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [page, setPage] = useState(1)
  const [expandedGameId, setExpandedGameId] = useState(null)
  const [detailStates, setDetailStates] = useState({})
  const detailCache = useRef(new Map())
  const requestRef = useRef(0)
  const detailRequestRef = useRef(0)
  const modeAutoPicked = useRef(false)
  const [version, setVersion] = useState(0)
  const client = api || window.lol
  const minimumSample = data?.minimumSample || 5

  // 图标素材（英雄名/符文/召唤师技能）；未拿到时在连接状态变化/切回页签后重试
  useEffect(() => {
    if (!visible || assets) return
    let cancelled = false
    loadGameAssets(client).then((result) => {
      if (!cancelled) setAssets(result)
    })
    return () => { cancelled = true }
  }, [client, visible, assets, connected])

  // 本地统计 + 对局列表（同参数、同版本号共同刷新）
  // loadStatsWithRetry：首次失败（冷启动瞬时竞态）静默重试一次，仍失败才进入错误态。
  // connected 参与依赖：客户端后启动/在首页重新连接后，页面自动重新加载，无需手动重试。
  useEffect(() => {
    if (!visible) return
    const requestId = ++requestRef.current
    setStatus('loading')
    setError('')
    setData(null)
    setGameList(null)
    loadStatsWithRetry(() => Promise.all([
      loadLocalStats(client, { mode, count: MATCH_SAMPLE_COUNT }),
      loadGameList(client, { mode, count: MATCH_SAMPLE_COUNT }).catch(() => null),
    ]), { retries: 1, delayMs: 600, isCancelled: () => requestId !== requestRef.current })
      .then(([statsResult, listResult]) => {
        if (requestId !== requestRef.current) return
        setData(statsResult)
        setGameList(listResult)
        if (Array.isArray(statsResult?.modeOrder) && statsResult.modeOrder.length) setModeOrder(statsResult.modeOrder)
        setStatus('success')
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return
        setError(err.message || '未知错误')
        setStatus('error')
      })
    return () => { requestRef.current += 1 }
  }, [client, visible, mode, version, connected])

  // 客户端连上后清掉此前“未检测到客户端”类失败提示，页面自动回到可操作状态
  useEffect(() => {
    if (connected) setSyncError('')
  }, [connected])

  // 首次拿到近 7 天模式顺序后，默认选中最近一周玩得最多的模式（仅自动一次，不打断手动切换）
  useEffect(() => {
    if (modeAutoPicked.current || !Array.isArray(modeOrder) || !modeOrder.length) return
    modeAutoPicked.current = true
    const top = modeOrder[0]
    if (top && top !== mode) setMode(top)
  }, [modeOrder, mode])

  // 订阅同步进度广播
  useEffect(() => {
    if (!visible || !client.onMatchSyncProgress) return
    return client.onMatchSyncProgress((progress) => {
      setSyncProgress(progress)
      if (progress?.stage === 'done') {
        setSyncDone(progress)
        setSyncBusy(false)
        setVersion((v) => v + 1)
        setPage(1)
      }
    })
  }, [client, visible])

  const runSync = useCallback(async () => {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError('')
    setSyncDone(null)
    setSyncProgress(null)
    try {
      const result = await syncMatchStore(client, { count: MATCH_SAMPLE_COUNT })
      // onMatchSyncProgress 的 done 事件负责刷新数据；此处兜底（进度通道不可用时）
      setSyncDone(result)
      setVersion((v) => v + 1)
      setPage(1)
    } catch (err) {
      setSyncError(err.code ? `${err.message || '同步失败'}（${err.code}）` : (err.message || '同步失败'))
    } finally {
      setSyncBusy(false)
    }
  }, [client, syncBusy])

  const runExport = useCallback(async () => {
    setNotice('')
    try {
      const response = await client.matchExport({})
      if (response?.ok) {
        if (response.data?.canceled) return
        setNotice(`已导出 ${response.data?.gameCount ?? 0} 场对局到：${response.data?.outPath || ''}`)
      } else {
        setNotice(`导出失败：${response?.error || '未知错误'}`)
      }
    } catch (err) {
      setNotice(`导出失败：${err.message || '未知错误'}`)
    }
  }, [client])

  const runReportExport = useCallback(async () => {
    if (reportBusy) return
    setNotice('')
    setReportBusy(true)
    try {
      const response = await client.matchReportExport({})
      if (response?.ok) {
        if (response.data?.canceled) return
        setNotice(`分享长图已生成：${response.data?.outPath || ''}（${response.data?.width ?? '?'}×${response.data?.height ?? '?'}）`)
      } else {
        setNotice(`分享图生成失败：${response?.error || '未知错误'}`)
      }
    } catch (err) {
      setNotice(`分享图生成失败：${err.message || '未知错误'}`)
    } finally {
      setReportBusy(false)
    }
  }, [client, reportBusy])

  const toggleGame = useCallback(async (gameId) => {
    if (expandedGameId === gameId) {
      setExpandedGameId(null)
      return
    }
    setExpandedGameId(gameId)
    if (detailCache.current.has(gameId)) return
    const token = ++detailRequestRef.current
    setDetailStates((prev) => ({ ...prev, [gameId]: { loading: true, error: '' } }))
    try {
      const detail = await loadGameDetail(client, gameId)
      if (token !== detailRequestRef.current) return
      detailCache.current.set(gameId, detail)
      setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: '' } }))
    } catch (err) {
      if (token !== detailRequestRef.current) return
      setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: err.message || '读取失败' } }))
    }
  }, [client, expandedGameId])

  const retryDetail = useCallback((gameId) => {
    const token = ++detailRequestRef.current
    setDetailStates((prev) => ({ ...prev, [gameId]: { loading: true, error: '' } }))
    loadGameDetail(client, gameId)
      .then((detail) => {
        if (token !== detailRequestRef.current) return
        detailCache.current.set(gameId, detail)
        setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: '' } }))
      })
      .catch((err) => {
        if (token !== detailRequestRef.current) return
        setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: err.message || '读取失败' } }))
      })
  }, [client])

  const nameOf = useCallback((championId) => getChampionName(assets, championId), [assets])
  const heatmap = useMemo(() => {
    const built = buildHeatmapData(data?.timeGrid, minimumSample, dayMode)
    const columns = Math.max(1, built.xLabels.length)
    const rows = Math.max(1, built.yLabels.length)
    return {
      ...built,
      // chartjs-chart-matrix 只读取 dataset 级脚本化选项：逐格颜色与尺寸必须在这里映射
      datasets: built.datasets.map((dataset) => ({
        ...dataset,
        backgroundColor: (ctx) => (ctx.raw && ctx.raw.backgroundColor) || 'transparent',
        borderColor: 'rgba(10, 14, 20, 0.85)',
        borderWidth: 1,
        borderRadius: 3,
        width: (ctx) => {
          const area = ctx.chart && ctx.chart.chartArea
          return area ? Math.max(8, area.width / columns - 5) : 20
        },
        height: (ctx) => {
          const area = ctx.chart && ctx.chart.chartArea
          return area ? Math.max(8, area.height / rows - 5) : 20
        },
      })),
    }
  }, [data, minimumSample, dayMode])
  const modeChart = useMemo(() => buildModeChartData(data?.modes, minimumSample), [data, minimumSample])
  const championChart = useMemo(() => buildChampionChartData(data?.champions || [], nameOf, minimumSample), [data, nameOf, minimumSample])
  const teammates = useMemo(() => buildTeammateRows(data?.teammates, minimumSample, sortBy), [data, minimumSample, sortBy])
  const summary = data?.summary || {}
  const excludedCopy = useMemo(() => describeExcluded(data?.excluded), [data])
  const message = getStatsMessage({ status, error, summary })
  const tooltip = useCallback((context) => getHeatmapTooltip({ ...context, minimumSample }), [minimumSample])
  const championTooltip = useCallback((context) => getChampionTooltip(context), [])
  const hasGames = status === 'success' && summary.games > 0
  const listGames = gameList?.games || []
  const totalPages = Math.max(1, Math.ceil(listGames.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageGames = listGames.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const storedCount = summary.storedCount ?? 0
  const needsSync = status === 'success' && storedCount === 0
  const orderedModes = useMemo(() => orderMatchModes(modeOrder), [modeOrder])
  const modeIndex = Math.max(0, orderedModes.findIndex(([value]) => value === mode))
  const dayModeIndex = Math.max(0, HEATMAP_DAY_MODES.findIndex(([value]) => value === dayMode))

  return (
    <section className="stats-page" aria-busy={status === 'loading'} hidden={!visible}>
      <div className="stats-head">
        <div>
          <h2>战绩统计</h2>
          <p className="stats-subtitle">本地对局库驱动，秒开秒筛；同步一次，多处复用。时间按北京时间统计。</p>
        </div>
        <div className="stats-controls">
          <div className="mode-slider" role="tablist" aria-label="模式">
            <span
              className="mode-slider-thumb"
              aria-hidden="true"
              style={{ transform: `translateX(${modeIndex * 100}%)` }}
            />
            {orderedModes.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                className={'mode-slider-btn' + (mode === value ? ' on' : '')}
                onClick={() => { modeAutoPicked.current = true; if (mode !== value) { setMode(value); setPage(1) } }}
              >
                {label}
              </button>
            ))}
          </div>
          <button className="btn primary" onClick={runSync} disabled={syncBusy}>
            {syncBusy ? <span className="spin" aria-label="同步中" /> : null}
            {syncBusy ? '同步中…' : '同步战绩'}
          </button>
          <button className="btn ghost" onClick={runExport} disabled={!hasGames}>导出 JSON</button>
          <button className="btn ghost" onClick={runReportExport} disabled={!hasGames || reportBusy}>
            {reportBusy ? <span className="spin" aria-label="生成中" /> : null}
            {reportBusy ? '生成中…' : '生成分享图'}
          </button>
        </div>
      </div>

      {syncBusy || syncError || syncDone ? (
        <div className={'stats-sync ' + (syncError ? 'error' : 'active')} role={syncError ? 'alert' : 'status'}>
          <div className="stats-sync-text">
            {syncError ? `同步失败：${syncError}` : describeSyncStage(syncBusy ? syncProgress : { stage: 'done' })}
            {!syncBusy && syncDone ? describeSyncResult(syncDone) : ''}
          </div>
          {syncBusy ? <div className="stats-sync-bar"><span className="indeterminate" /></div> : null}
        </div>
      ) : null}

      {notice ? <div className="stats-message notice" role="status">{notice}</div> : null}
      {message ? <div className={'stats-message ' + status} role={status === 'error' ? 'alert' : 'status'}>
        {message}
        {status === 'error' ? <button className="btn ghost stats-retry" onClick={() => setVersion((v) => v + 1)}>重试</button> : null}
      </div> : null}
      {needsSync ? (
        <div className="stats-empty-cta">
          <p>
            {connected
              ? '本地还没有战绩数据。点「立即同步」（默认 1000 场）后，这里会变成你的完整对局库。'
              : '本地还没有战绩数据。请先启动英雄联盟客户端并登录到大厅，连接后本页会自动更新；随后点「立即同步」（默认 1000 场）即可生成你的对局库。'}
          </p>
          <button className="btn primary" onClick={runSync} disabled={syncBusy}>
            {syncBusy ? <span className="spin" aria-label="同步中" /> : null}
            立即同步
          </button>
        </div>
      ) : null}
      {data ? <p className="stats-meta">
        来源 本地对局库{data.serverId ? ` · ${data.serverId}` : ''} · 库内 {storedCount} 场
        {gameList ? ` · 当前筛选 ${gameList.filteredTotal ?? listGames.length} 场` : ''}
        {excludedCopy ? ` · ${excludedCopy}` : ''}
        {data.generatedAt ? ` · 统计时间 ${new Date(data.generatedAt).toLocaleString('zh-CN')}` : ''}
      </p> : null}

      <div className="stats-cards">
        {[
          ['有效对局', summary.games ?? '—', '当前模式下的有效样本'],
          ['胜场', summary.wins ?? '—', '胜利对局'],
          ['败场', summary.losses ?? '—', '失败对局'],
          ['总胜率', summary.games ? formatPercent(summary.winRate) : '—', '胜场 / 有效对局'],
        ].map(([label, value, hint]) => (
          <div className="card stats-card" key={label}>
            <span>{label}</span>
            <b>{value}</b>
            <small>{hint}</small>
          </div>
        ))}
      </div>

      <div className="stats-grid">
        <div className="card stats-chart-card stats-heatmap">
          <div className="stats-card-head">
            <div className="heatmap-title">
              <h3>时段热力图</h3>
              <div className="mode-slider compact" role="tablist" aria-label="日期分组">
                <span
                  className="mode-slider-thumb"
                  aria-hidden="true"
                  style={{ transform: `translateX(${dayModeIndex * 100}%)` }}
                />
                {HEATMAP_DAY_MODES.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={dayMode === value}
                    className={'mode-slider-btn' + (dayMode === value ? ' on' : '')}
                    onClick={() => setDayMode(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <span>颜色越绿胜率越高；灰色表示样本不足（至少 {minimumSample} 场）</span>
          </div>
          <div className="stats-canvas" style={{ height: heatmap.yLabels.length === 1 ? 150 : 210 }} role="img" aria-label="时段胜率热力图，可悬停查看胜率和样本数">
            {hasGames ? <ChartWrapper
              type="matrix"
              data={heatmap}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                plugins: {
                  legend: { display: false },
                  tooltip: { callbacks: { title: () => '', label: tooltip } },
                },
                scales: {
                  x: { type: 'category', labels: heatmap.xLabels, offset: true, grid: { display: false }, ticks: { color: textColor }, border: { color: gridColor } },
                  y: { type: 'category', labels: heatmap.yLabels, offset: true, grid: { display: false }, ticks: { color: textColor }, border: { color: gridColor } },
                },
              }}
            /> : <div className="stats-chart-empty">暂无可绘制的战绩</div>}
          </div>
        </div>

        <div className="card stats-chart-card stats-modes">
          <div className="stats-card-head"><h3>模式胜率</h3><span>胜率与场次对照；浅色表示样本不足（至少 {minimumSample} 场）</span></div>
          <div className="stats-canvas" role="img" aria-label="各游戏模式胜率柱状图">
            {hasGames && data.modes.length ? <Bar
              data={modeChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: textColor } }, tooltip: { callbacks: {
                  title: (items) => getModeTooltip({ ...items[0], minimumSample }, minimumSample)[0],
                  label: (item) => getModeTooltip({ ...item, minimumSample }, minimumSample)[1],
                } } },
                scales: {
                  x: { ticks: { color: textColor }, grid: { display: false } },
                  y: { min: 0, max: 100, title: { display: true, text: '胜率 (%)', color: textColor }, ticks: { color: textColor }, grid: { color: gridColor } },
                  y1: { position: 'right', min: 0, title: { display: true, text: '场次', color: textColor }, ticks: { color: textColor, precision: 0 }, grid: { display: false } },
                },
              }}
            /> : <div className="stats-chart-empty">暂无模式数据</div>}
          </div>
        </div>

        <div className="card stats-chart-card stats-champions">
          <div className="stats-card-head"><h3>英雄榜</h3><span>按场次排序的前 10 个英雄；浅色表示样本不足</span></div>
          <div className="stats-canvas" role="img" aria-label="常用英雄胜率柱状图">
            {hasGames && data.champions?.length ? <Bar
              data={championChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: textColor } }, tooltip: { callbacks: {
                  title: (items) => getChampionTooltip(items[0])[0],
                  label: (item) => getChampionTooltip(item)[1],
                } } },
                scales: {
                  x: { ticks: { color: textColor, maxRotation: 45, minRotation: 0 }, grid: { display: false } },
                  y: { min: 0, max: 100, title: { display: true, text: '胜率 (%)', color: textColor }, ticks: { color: textColor }, grid: { color: gridColor } },
                  y1: { position: 'right', min: 0, title: { display: true, text: '场次', color: textColor }, ticks: { color: textColor, precision: 0 }, grid: { display: false } },
                },
              }}
            /> : <div className="stats-chart-empty">暂无英雄数据</div>}
          </div>
        </div>

        <div className="card stats-chart-card stats-team">
          <div className="stats-card-head"><h3>组队胜率</h3><span>仅统计同队场次</span></div>
          <div className="stats-table-wrap">
            <table className="stats-table">
              <thead><tr>
                <th>队友</th>
                <th aria-sort={sortBy === 'games' ? 'descending' : 'none'}>
                  <button className="stats-sort" onClick={() => setSortBy('games')}>同队场次 {sortBy === 'games' ? '↓' : '↕'}</button>
                </th>
                <th>胜场</th><th>败场</th>
                <th aria-sort={sortBy === 'winRate' ? 'descending' : 'none'}>
                  <button className="stats-sort" onClick={() => setSortBy('winRate')}>胜率 {sortBy === 'winRate' ? '↓' : '↕'}</button>
                </th>
                <th>样本</th>
              </tr></thead>
              <tbody>
                {teammates.map((row) => <tr key={row.puuid}>
                  <td title={row.puuid}>{row.name}</td>
                  <td>{row.games}</td><td>{row.wins}</td><td>{row.losses}</td>
                  <td>{formatPercent(row.winRate)}</td>
                  <td>{row.sampleSufficient ? '充足' : `样本不足（至少 ${minimumSample} 场）`}</td>
                </tr>)}
                {!teammates.length ? <tr><td colSpan={6} className="stats-chart-empty">暂无组队记录</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card stats-chart-card stats-recommend">
          <div className="stats-card-head"><h3>推荐时段</h3><span>仅供参考，不影响游戏决策</span></div>
          <p>{getRecommendationCopy(data?.recommendation, minimumSample)}</p>
          <small>只比较达到最低样本数的时段；优先胜率，其次场次。不会把样本不足的时段作为推荐。</small>
        </div>
      </div>

      <div className="card stats-games">
        <div className="stats-card-head">
          <h3>对局明细</h3>
          <span>
            共 {listGames.length} 场 · 点击行展开双方 10 人详情
            {listGames.length > PAGE_SIZE ? ` · 第 ${safePage}/${totalPages} 页` : ''}
          </span>
        </div>
        <div className="mg-list" role="list">
          {pageGames.map((row) => {
            const expanded = expandedGameId === row.gameId
            const detailState = detailStates[row.gameId] || { loading: false, error: '' }
            const champName = getChampionName(assets, row.championId) || (row.championId ? `英雄 ${row.championId}` : '—')
            return (
              <div className="mg-item" role="listitem" key={row.gameId}>
                <button className="mg-row" onClick={() => toggleGame(row.gameId)} aria-expanded={expanded}>
                  <ResultBadge result={row.result} />
                  <img className="mg-champ" src={assets?.champions?.[row.championId]?.icon || championIconUrl(row.championId)} alt="" loading="lazy" draggable={false} onError={(event) => { event.currentTarget.style.visibility = 'hidden' }} />
                  <span className="mg-champ-name">
                    <b>{champName}</b>
                    <small>{positionLabel(row.position) || queueLabel(row.queueId)}</small>
                  </span>
                  <span className="mg-row-kda">{row.kills}/{row.deaths}/{row.assists}</span>
                  <span className="mg-row-meta">
                    <b>{queueLabel(row.queueId) || row.gameMode}{row.isRanked ? ' · 排位' : ''}</b>
                    <small>{formatGameClock(row.durationSec)} · {formatGameDay(row.creation)}</small>
                  </span>
                  <span className={'mg-chevron' + (expanded ? ' open' : '')} aria-hidden="true">▾</span>
                </button>
                {expanded ? (
                  <MatchGameDetail
                    detail={detailCache.current.get(row.gameId)}
                    assets={assets}
                    selfPuuid={data?.puuid}
                    loading={detailState.loading}
                    error={detailState.error}
                    onRetry={() => retryDetail(row.gameId)}
                  />
                ) : null}
              </div>
            )
          })}
          {!pageGames.length && status === 'success' ? (
            <div className="stats-chart-empty">当前筛选下没有对局；试试切换模式。</div>
          ) : null}
          {status === 'loading' ? <div className="stats-chart-empty"><span className="spin" aria-label="加载中" /> 正在读取本地战绩…</div> : null}
        </div>
        {totalPages > 1 ? (
          <div className="mg-pager">
            <button className="btn ghost" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}>上一页</button>
            <span>{safePage} / {totalPages}</span>
            <button className="btn ghost" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>下一页</button>
          </div>
        ) : null}
      </div>
    </section>
  )
}
