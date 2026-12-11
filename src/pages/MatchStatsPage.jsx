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
import {
  MATCH_MODES,
  SAMPLE_COUNTS,
  buildHeatmapData,
  buildModeChartData,
  buildTeammateRows,
  formatPercent,
  getHeatmapTooltip,
  getModeTooltip,
  getRecommendationCopy,
  getStatsMessage,
  loadMatchStatsData,
} from '../lib/matchStats.js'

ChartJS.register(CategoryScale, LinearScale, BarElement, MatrixController, MatrixElement, Tooltip, Legend)

const textColor = '#aab4c5'
const gridColor = 'rgba(255,255,255,.07)'

export default function MatchStatsPage({ api, visible = true }) {
  const [mode, setMode] = useState('all')
  const [count, setCount] = useState(300)
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [sortBy, setSortBy] = useState('winRate')
  const requestRef = useRef(0)
  const client = api || window.lol
  const minimumSample = data?.minimumSample || 5

  useEffect(() => {
    if (!visible) return
    const requestId = ++requestRef.current
    setStatus('loading')
    setError('')
    setData(null)
    loadMatchStatsData(client, { mode, count })
      .then((result) => {
        if (requestId !== requestRef.current) return
        setData(result)
        setStatus('success')
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return
        setError(err.message || '未知错误')
        setStatus('error')
      })
    return () => { requestRef.current += 1 }
  }, [client, visible, mode, count])

  const refresh = useCallback(() => {
    if (!visible) return
    const requestId = ++requestRef.current
    setStatus('loading')
    setError('')
    setData(null)
    loadMatchStatsData(client, { mode, count, force: true })
      .then((result) => {
        if (requestId !== requestRef.current) return
        setData(result)
        setStatus('success')
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return
        setError(err.message || '未知错误')
        setStatus('error')
      })
  }, [client, visible, mode, count])

  const heatmap = useMemo(() => buildHeatmapData(data?.timeGrid, minimumSample), [data, minimumSample])
  const modeChart = useMemo(() => buildModeChartData(data?.modes, minimumSample), [data, minimumSample])
  const teammates = useMemo(() => buildTeammateRows(data?.teammates, minimumSample, sortBy), [data, minimumSample, sortBy])
  const summary = data?.summary || {}
  const message = getStatsMessage({ status, error, summary })
  const tooltip = useCallback((context) => getHeatmapTooltip({ ...context, minimumSample }), [minimumSample])
  const hasGames = status === 'success' && summary.games > 0

  return (
    <section className="stats-page" aria-busy={status === 'loading'} hidden={!visible}>
      <div className="stats-head">
        <div>
          <h2>战绩统计</h2>
          <p className="stats-subtitle">基于客户端战绩汇总，仅保存在本机；时间按北京时间（Asia/Shanghai）统计。</p>
        </div>
        <div className="stats-controls">
          <label>
            模式
            <select value={mode} onChange={(event) => setMode(event.target.value)} aria-label="模式">
              {MATCH_MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            样本量
            <select value={count} onChange={(event) => setCount(Number(event.target.value))} aria-label="样本量">
              {SAMPLE_COUNTS.map((value) => <option key={value} value={value}>{value} 场</option>)}
            </select>
          </label>
          <button className="btn" onClick={refresh} disabled={status === 'loading'}>
            {status === 'loading' ? <span className="spin" aria-label="加载中" /> : null}
            刷新
          </button>
        </div>
      </div>

      {message ? <div className={'stats-message ' + status} role={status === 'error' ? 'alert' : 'status'}>{message}</div> : null}
      {data ? <p className="stats-meta">
        请求 {data.summary.requestedCount} 场 · 获取 {data.summary.fetchedCount} 场 · 有效 {data.summary.filteredCount} 场
        {data.cached ? ' · 缓存结果' : ''} · 更新时间 {new Date(data.generatedAt).toLocaleString('zh-CN')}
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
            <h3>7×4 时段热力图</h3>
            <span>颜色越绿胜率越高；灰色表示样本不足（至少 {minimumSample} 场）</span>
          </div>
          <div className="stats-canvas" role="img" aria-label="星期与时段胜率热力图，可悬停查看胜率和样本数">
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
          <small>只比较达到最低样本量的时段；优先胜率，其次场次。不会把样本不足的时段作为推荐。</small>
        </div>
      </div>
    </section>
  )
}
