import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ELO_SCOPES,
  confidenceInfo,
  describeFetchReason,
  describeVerdict,
  entryStatusInfo,
  filterLedgerByScope,
  formatDateTime,
  formatInterval,
  formatPercent,
  formatPp as formatPpRaw,
  formatSigned,
  summarizeEntries,
} from '../lib/elo.js'
import { summonerNameText, useShowSummonerName } from '../lib/nameVisibility.js'

function formatPp(value) {
  const text = formatPpRaw(value)
  return text === '—' ? text : `${text.replace(/pp$/, '')} 个百分点`
}

const BASELINE_LABELS = {
  coin: '硬币 50%',
  baseRate: '历史基准率',
  recent10: '近 10 场收缩胜率',
  state: '个人状态(MAP)',
  bayes: '贝叶斯个人',
  ensemble: '模型平均',
}

const CANDIDATE_ROWS = [
  ['ensemble', '模型平均'],
  ['bayes', '贝叶斯个人（后验预测）'],
  ['state', '个人状态（MAP）'],
  ['recent10', '近 10 场收缩胜率'],
  ['baseRate', '历史基准率'],
  ['coin', '硬币 50%'],
]

const SOURCE_LABELS = {
  local: '本地',
  cache: '缓存',
  fetched: '刚拉取',
  stale: '过期缓存',
  none: '无数据',
}

function Section({ title, meta, children, className = '' }) {
  return (
    <section className={`elo-card ${className}`}>
      <div className="elo-card-head">
        <h3>{title}</h3>
        {meta ? <span>{meta}</span> : null}
      </div>
      {children}
    </section>
  )
}

function Metric({ label, value, sub, tone }) {
  return (
    <div className={`elo-metric${tone ? ` ${tone}` : ''}`}>
      <span>{label}</span>
      <b>{value}</b>
      {sub != null ? <small>{sub}</small> : null}
    </div>
  )
}

function Badge({ tone = 'neutral', children }) {
  return <span className={`elo-badge ${tone}`}>{children}</span>
}

function streakText(streak) {
  const value = Number(streak) || 0
  if (value > 0) return `${value} 连胜`
  if (value < 0) return `${-value} 连败`
  return '无连胜连败'
}

function TeamColumn({ title, team, players, summary, isAlly }) {
  const showName = useShowSummonerName()
  return (
    <div className={`elo-team ${isAlly ? 'ally' : 'enemy'}`}>
      <div className="elo-team-head">
        <b>{title}</b>
        <span>
          均胜率 {formatPercent(summary.avgWinRate)} · 场均 KDA {summary.avgKda ?? '—'} · 有数据 {summary.withData}/{summary.players}
        </span>
      </div>
      <div className="elo-team-list">
        {players.map((p) => {
          const form = p.form || {}
          const hasData = form.n > 0
          return (
            <div className="elo-player" key={p.puuid}>
              <div className="elo-player-main">
                <div className="elo-player-name">
                  {p.isSelf ? <Badge tone="gold">我</Badge> : null}
                  <span title={showName ? p.puuid : '召唤师名已隐藏'}>{summonerNameText(showName, p.name, '未知玩家', p.puuid || p.name)}</span>
                </div>
                <div className="elo-player-sub">
                  英雄 {p.championId || '—'}
                  {p.position ? ` · ${p.position}` : ''}
                  {' · '}
                  <span className={`elo-src ${p.source}`}>{SOURCE_LABELS[p.source] || p.source || '—'}</span>
                </div>
              </div>
              {hasData ? (
                <div className="elo-player-form">
                  <b>{formatPercent(form.winRate)}</b>
                  <span>
                    近 {form.n} 场 {form.wins} 胜 {form.losses} 负 · KDA {form.avgKda ?? '—'} · {streakText(form.streak)}
                  </span>
                </div>
              ) : (
                <div className="elo-player-form muted">
                  <b>中性 50%</b>
                  <span>{p.error ? '暂无数据（拉取失败/未连接）' : '暂无近期战绩数据'}</span>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function EloLabPage({ api, visible = true }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [scope, setScope] = useState('all')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [predictBusy, setPredictBusy] = useState(false)
  const [lineup, setLineup] = useState(null)
  const [lineupBusy, setLineupBusy] = useState(false)
  const [lineupError, setLineupError] = useState('')

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!client || typeof client.eloAnalysis !== 'function') {
      setError('当前环境不支持 Elo 分析，请在 LeagueBuddy 桌面客户端中打开。')
      return
    }
    if (!silent) setLoading(true)
    try {
      const response = await client.eloAnalysis({ scope })
      if (response && response.ok) {
        setData(response.data)
        setError('')
      } else if (!silent) {
        setError((response && response.error) || 'Elo 分析加载失败')
      }
    } catch (err) {
      if (!silent) setError((err && err.message) || 'Elo 分析加载失败')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [client, scope])

  useEffect(() => {
    if (!visible) return
    setNotice('')
    setLineup(null)
    setLineupError('')
    load({ silent: false })
  }, [visible, load])

  const analysis = data && data.analysis
  const meta = analysis && analysis.meta
  const ledgerEntries = useMemo(() => {
    if (!data || !data.ledger || !meta) return []
    return filterLedgerByScope(data.ledger.entries, meta.scope)
  }, [data, meta])
  const ledgerSummary = useMemo(() => summarizeEntries(ledgerEntries), [ledgerEntries])
  const pendingEntry = useMemo(() => ledgerEntries.find((entry) => entry.status === 'pending') || null, [ledgerEntries])

  const handlePredict = async () => {
    if (!client || typeof client.eloPredict !== 'function') return
    setPredictBusy(true)
    setNotice('')
    try {
      const response = await client.eloPredict({ scope })
      if (response && response.ok) {
        setData(response.data)
        setNotice('已记录本次「下一把」预测：等下一局同步进本地库后会自动结算对账。')
      } else {
        setNotice((response && response.error) || '预测生成失败')
      }
    } catch (err) {
      setNotice((err && err.message) || '预测生成失败')
    } finally {
      setPredictBusy(false)
    }
  }

  const handleVoid = async () => {
    if (!client || typeof client.eloVoid !== 'function') return
    try {
      const response = await client.eloVoid({ scope })
      if (response && response.ok) {
        setData((prev) => (prev ? { ...prev, ledger: response.data } : prev))
        setNotice('已作废待结算预测。')
      } else {
        setNotice((response && response.error) || '作废失败')
      }
    } catch (err) {
      setNotice((err && err.message) || '作废失败')
    }
  }

  const handleLineup = async (force = false) => {
    if (!client || typeof client.eloLineup !== 'function') return
    setLineupBusy(true)
    setLineupError('')
    try {
      const response = await client.eloLineup({ gameId: analysis?.lineup?.gameId, force })
      if (response && response.ok) setLineup(response.data)
      else setLineupError((response && response.error) || '双方近期战绩加载失败')
    } catch (err) {
      setLineupError((err && err.message) || '双方近期战绩加载失败')
    } finally {
      setLineupBusy(false)
    }
  }

  const hasClient = client && typeof client.eloAnalysis === 'function'

  return (
    <div className="elo-page">
      <header className="elo-hero">
        <div>
          <h2>Elo 实验室</h2>
          <p>
            基于本地对局库的数学建模：下一把胜率、连玩节奏、系统安排检验、双方近期战绩与预测对账。
            只看胜负与表现/时间数据。
          </p>
        </div>
        <div className="elo-scope-tabs">
          {ELO_SCOPES.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`elo-scope-btn${scope === key ? ' on' : ''}`}
              onClick={() => setScope(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {loading && !data ? <div className="elo-message">正在训练模型并回测历史对局…</div> : null}
      {error ? (
        <div className="elo-message error">
          <span>{error}</span>
          <button type="button" className="btn" onClick={() => load()}>重试</button>
        </div>
      ) : null}
      {!hasClient && !error ? <div className="elo-message">当前环境不支持 Elo 分析。</div> : null}

      {data && analysis && meta ? (
        <>
          <div className="elo-summary-bar">
            <span><b>{meta.scopeLabel}</b> · 有效 {meta.validGames} 场（{meta.wins} 胜 {meta.losses} 负）· 总胜率 {formatPercent(meta.winRate)}</span>
            <span>
              {meta.firstCreation ? `${formatDateTime(meta.firstCreation).slice(0, 10)} ~ ${formatDateTime(meta.lastCreation).slice(0, 10)}` : '—'}
              {' · '}模型 {meta.modelVersion} · 样本下限 {meta.minModelGames} 局
            </span>
          </div>
          {!meta.sufficient ? (
            <div className="elo-message warn">
              当前范围只有 {meta.validGames} 场有效对局，少于 {meta.minModelGames} 局：暂不输出胜率预测与回测，下面保留节奏画像与系统安排检验供参考。
            </div>
          ) : null}

          <div className="elo-grid two">
            <Section title="下一把预测" meta="P(胜 | 截至上一局的历史)" className="elo-next-card">
              {analysis.nextGame ? (
                <>
                  <div className="elo-next-top">
                    <div className="elo-prob-wrap">
                      <span className="elo-prob-label">下一把胜率（模型平均）</span>
                      <b className="elo-prob">{formatPercent(analysis.nextGame.probability, 0)}</b>
                      <span className="elo-prob-range">80% 区间 {formatInterval(analysis.nextGame.low, analysis.nextGame.high)}</span>
                      <span className="elo-prob-range">
                        贝叶斯个人子模型 {formatPercent(analysis.nextGame.modelProbability)} · 权重 硬币 {formatPercent(analysis.nextGame.weights?.coin, 0)} / 基准 {formatPercent(analysis.nextGame.weights?.baseRate, 0)} / 近10场 {formatPercent(analysis.nextGame.weights?.recent10, 0)} / 贝叶斯 {formatPercent(analysis.nextGame.weights?.bayes, 0)}
                      </span>
                    </div>
                    <div className="elo-next-side">
                      <Badge tone={confidenceInfo(analysis.nextGame.confidence).cls}>{confidenceInfo(analysis.nextGame.confidence).label}</Badge>
                      <p className="elo-context">
                        当前状态：{streakText(analysis.nextGame.context?.streakAfter)} ·{' '}
                        {analysis.nextGame.context?.inSession
                          ? `本次 session 已打 ${analysis.nextGame.context.playedInSession} 局`
                          : '距上局已超过 2 小时（新 session）'}
                      </p>
                      <p className="elo-context subtle">模型给出的概率接近 50% 是常态：匹配系统本身在平衡胜率。</p>
                    </div>
                  </div>
                  <div className="elo-factors">
                    {analysis.nextGame.factors && analysis.nextGame.factors.length ? analysis.nextGame.factors.map((factor) => {
                      const abs = Math.abs(factor.deltaPp || 0)
                      const width = Math.min(100, Math.round((abs / 6) * 100))
                      return (
                        <div className="elo-factor" key={factor.key}>
                          <span className="elo-factor-label">{factor.label}</span>
                          <div className="elo-factor-track">
                            <i className={factor.deltaPp >= 0 ? 'pos' : 'neg'} style={{ width: `${Math.max(4, width)}%` }} />
                          </div>
                          <b className={factor.deltaPp >= 0 ? 'pos' : 'neg'}>{formatPp(factor.deltaPp)}</b>
                        </div>
                      )
                    }) : <span className="elo-muted">各因子影响都很小。</span>}
                  </div>
                  <p className="elo-advice">{analysis.nextGame.advice}</p>
                  <div className="elo-actions">
                    <button type="button" className="btn primary" onClick={handlePredict} disabled={predictBusy}>
                      {predictBusy ? '记录中…' : pendingEntry ? '重新预测下一把（替换待结算）' : '预测下一把'}
                    </button>
                    {pendingEntry ? (
                      <button type="button" className="btn ghost" onClick={handleVoid}>作废待结算</button>
                    ) : null}
                    {pendingEntry ? (
                      <span className="elo-pending-note">
                        待结算：{formatDateTime(pendingEntry.createdAt)} 预测 {formatPercent(pendingEntry.probability)}，等下一局同步后对账
                      </span>
                    ) : null}
                  </div>
                  {notice ? <div className="elo-notice">{notice}</div> : null}
                </>
              ) : (
                <div className="elo-muted">样本不足，暂无法预测下一把。</div>
              )}
            </Section>

            <Section title="模型自证（贝叶斯模型平均）" meta={`Walk-forward 因果回测 · ${analysis.backtest.n} 局`}>
              {analysis.backtest.model ? (
                <>
                  <div className="elo-metrics">
                    <Metric label="模型平均 Brier" value={analysis.backtest.model.brier} sub={`最优单模型 ${BASELINE_LABELS[analysis.backtest.bestBaseline] || analysis.backtest.bestBaseline} ${analysis.backtest.baselines?.[analysis.backtest.bestBaseline]?.brier ?? '—'}`} />
                    <Metric
                      label="Brier 优势（基线−模型，正=更好）"
                      value={formatSigned(analysis.backtest.deltaVsBest?.brier, 4)}
                      sub={`95% CI ${formatSigned(analysis.backtest.deltaVsBest?.brierCi95?.[0], 4)} ~ ${formatSigned(analysis.backtest.deltaVsBest?.brierCi95?.[1], 4)}`}
                      tone={analysis.backtest.hasSignal ? 'good' : 'plain'}
                    />
                    <Metric label="AUC" value={analysis.backtest.model.auc ?? '—'} sub={`命中率 ${formatPercent(analysis.backtest.model.accuracy)}`} />
                    <Metric label="LogLoss 优势（基线−模型）" value={formatSigned(analysis.backtest.deltaVsBest?.logLoss, 4)} sub={`95% CI ${formatSigned(analysis.backtest.deltaVsBest?.logLossCi95?.[0], 4)} ~ ${formatSigned(analysis.backtest.deltaVsBest?.logLossCi95?.[1], 4)}`} />
                  </div>
                  <div className={`elo-verdict ${analysis.backtest.hasSignal ? 'good' : 'plain'}`}>
                    {analysis.backtest.hasSignal
                      ? '模型平均在因果回测中显著优于所有单模型（Brier 与 LogLoss 的 95% CI 均大于 0），预测有微弱但真实的优势。'
                      : '预测力未超过最优单模型：匹配系统在平衡胜率，模型平均会自动把权重压向硬币/基准率；下方因子仍可描述你的状态。'}
                  </div>
                  <p className="elo-inline-note">
                    模型平均权重（贝叶斯逐局更新）：硬币 {formatPercent(analysis.backtest.weights?.coin, 0)} · 历史基准率 {formatPercent(analysis.backtest.weights?.baseRate, 0)} · 近 10 场收缩 {formatPercent(analysis.backtest.weights?.recent10, 0)} · 贝叶斯个人 {formatPercent(analysis.backtest.weights?.bayes, 0)}；经验贝叶斯先验精度 α = {analysis.backtest.weights?.priorAlpha}。
                  </p>
                  <p className="elo-inline-note">
                    高信心局（预测偏离 50% ≥ {Math.round((analysis.backtest.highConfidence?.margin ?? 0.05) * 100)} 个百分点）：
                    {analysis.backtest.highConfidence && analysis.backtest.highConfidence.n > 0 ? (
                      <>
                        {' '}{analysis.backtest.highConfidence.n} 场，命中 {analysis.backtest.highConfidence.hits} 场（{formatPercent(analysis.backtest.highConfidence.hitRate)}，95% CI {formatPercent(analysis.backtest.highConfidence.ci?.[0])} ~ {formatPercent(analysis.backtest.highConfidence.ci?.[1])}），覆盖率 {formatPercent(analysis.backtest.highConfidence.coverage)}。
                        {analysis.backtest.highConfidence.sufficient ? '' : ' 样本不足 20 场，仅供参考。'}
                      </>
                    ) : ' 没有预测偏离 50% 超过阈值的对局。'}
                  </p>
                  <div className="elo-table-wrap">
                    <table className="elo-table compact">
                      <thead>
                        <tr><th>候选模型</th><th>Brier</th><th>LogLoss</th><th>AUC</th><th>命中率</th><th>平均预测</th></tr>
                      </thead>
                      <tbody>
                        {CANDIDATE_ROWS.map(([key, label]) => {
                          const row = analysis.backtest.candidates?.[key]
                          if (!row) return null
                          return (
                            <tr key={key} className={key === 'ensemble' ? 'sig' : ''}>
                              <td>{label}</td>
                              <td>{row.brier ?? '—'}</td>
                              <td>{row.logLoss ?? '—'}</td>
                              <td>{row.auc ?? '—'}</td>
                              <td>{formatPercent(row.accuracy)}</td>
                              <td>{formatPercent(row.meanPredicted)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <table className="elo-table compact">
                    <thead>
                      <tr><th>预测区间（校准）</th><th>平均预测</th><th>实际胜率</th><th>样本</th></tr>
                    </thead>
                    <tbody>
                      {analysis.backtest.calibration.map((row) => (
                        <tr key={row.key}>
                          <td>{row.label}</td>
                          <td>{formatPercent(row.predicted)}</td>
                          <td>{formatPercent(row.actual)}</td>
                          <td>{row.n}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : (
                <div className="elo-muted">回测样本不足（至少需要 60 局历史后才会产生逐局预测）。</div>
              )}
            </Section>
          </div>

          {analysis.factors && analysis.factors.length ? (
            <Section title="贝叶斯规律因子榜" meta="高斯先验 + 拉普拉斯后验 · 每 +1 个标准差的胜率影响（个百分点）">
              <div className="elo-table-wrap">
                <table className="elo-table">
                  <thead>
                    <tr>
                      <th>因子</th>
                      <th>每 +1 标准差 Δ胜率</th>
                      <th>95% CI（个百分点）</th>
                      <th>标准化系数</th>
                      <th>是否显著</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.factors.map((row) => (
                      <tr key={row.key} className={row.significant ? 'sig' : ''}>
                        <td>{row.label}</td>
                        <td className={row.deltaPp >= 0 ? 'pos' : 'neg'}>{formatPp(row.deltaPp)}</td>
                        <td>{formatPp(row.deltaPpCi95?.[0])} ~ {formatPp(row.deltaPpCi95?.[1])}</td>
                        <td>{formatSigned(row.coefStd, 3)}</td>
                        <td>{row.significant ? <Badge tone="gold">显著</Badge> : <span className="elo-muted">不显著</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="elo-note">系数来自经验贝叶斯先验精度的贝叶斯逻辑回归（α 越大收缩越强），区间由拉普拉斯后验协方差近似得到；CI 跨 0 视为不显著，仅表示与胜负相关、不代表因果。</p>
            </Section>
          ) : null}

          <Section title="节奏画像" meta="Session 切分口径：两局间隔 > 2 小时视为新 session">
            <div className="elo-metrics">
              <Metric label="Session 数" value={analysis.rhythm.sessions.count} sub={`场均 ${analysis.rhythm.sessions.meanGames ?? '—'} 局`} />
              <Metric label="Session 中位数" value={`${analysis.rhythm.sessions.medianGames ?? '—'} 局`} sub="按 session 场数统计" />
              <Metric
                label="当前 session"
                value={analysis.rhythm.remaining.inSession ? `已打 ${analysis.rhythm.remaining.played} 局` : '未在连打中'}
                sub={analysis.rhythm.remaining.inSession ? (analysis.rhythm.remaining.expectedMore != null ? `预计还会再打 ${analysis.rhythm.remaining.expectedMore} 局` : '停手模型样本不足') : '距上一局结束超过 2 小时'}
              />
              <Metric
                label="局间间隔（session 内）"
                value={analysis.rhythm.gap.medianMin != null ? `${analysis.rhythm.gap.medianMin} 分钟` : '—'}
                sub={analysis.rhythm.gap.medianMin != null ? `P25 ${analysis.rhythm.gap.p25Min} · P75 ${analysis.rhythm.gap.p75Min} · P90 ${analysis.rhythm.gap.p90Min} 分钟` : '暂无数据'}
              />
            </div>
            {analysis.rhythm.wait && analysis.rhythm.wait.continueProb != null ? (
              <p className="elo-inline-note">
                距上一局结束已过 {analysis.rhythm.wait.elapsedMin} 分钟 → 按历史节奏继续开一把的概率 {formatPercent(analysis.rhythm.wait.continueProb)}（基于 {analysis.rhythm.wait.sampleN} 个更长的局间间隔）。
              </p>
            ) : analysis.rhythm.wait && analysis.rhythm.wait.elapsedMin <= 120 && analysis.rhythm.wait.elapsedMin >= 0 ? (
              <p className="elo-inline-note">上一局结束 {analysis.rhythm.wait.elapsedMin} 分钟，局间间隔样本不足以估计「接下来是否继续」。</p>
            ) : null}

            <div className="elo-rhythm-split">
              <div>
                <h4>Session 长度分布</h4>
                <div className="elo-hist">
                  {analysis.rhythm.sessions.histogram.map((row) => {
                    const maxCount = Math.max(1, ...analysis.rhythm.sessions.histogram.map((r) => r.count))
                    return (
                      <div className="elo-hist-row" key={row.key}>
                        <span>{row.label}</span>
                        <div className="elo-hist-track"><i style={{ width: `${Math.round((row.count / maxCount) * 100)}%` }} /></div>
                        <b>{row.count}</b>
                        <small>{formatPercent(row.share, 0)}</small>
                      </div>
                    )
                  })}
                </div>
                <h4>开打时段分布（session 起始）</h4>
                <div className="elo-slots">
                  {analysis.rhythm.nextStart.slotShares.map((row) => (
                    <div key={row.slot} className="elo-slot">
                      <span>{row.label}</span>
                      <b>{formatPercent(row.share, 0)}</b>
                      <small>{row.sessions} 个 session</small>
                    </div>
                  ))}
                </div>
                {analysis.rhythm.nextStart.topWindows.length ? (
                  <p className="elo-inline-note">
                    最常开打窗口：
                    {analysis.rhythm.nextStart.topWindows.map((w) => `${w.weekdayLabel} ${w.slotLabel}（${w.sessions} 次，${formatPercent(w.share, 0)}）`).join('；')}
                  </p>
                ) : null}
              </div>

              <div>
                <h4>本局后停手概率（第几局 × 当前状态）</h4>
                <div className="elo-table-wrap">
                  <table className="elo-table compact">
                    <thead>
                      <tr>
                        <th>本次第几局</th>
                        {analysis.rhythm.stopHazard.columns.map((col) => <th key={col.key}>{col.label}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.rhythm.stopHazard.rows.map((row) => (
                        <tr key={row.afterGames}>
                          <td>第 {row.label} 局</td>
                          {analysis.rhythm.stopHazard.columns.map((col) => {
                            const cell = row.cells[col.key]
                            if (!cell || !cell.n) return <td key={col.key} className="elo-muted">—</td>
                            return (
                              <td key={col.key} title={`${cell.stops}/${cell.n} 停手 · 95% CI ${formatPercent(cell.ci?.[0])} ~ ${formatPercent(cell.ci?.[1])}`}>
                                {formatPercent(cell.stopRate, 0)} <small>({cell.n})</small>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <h4>上局胜负 × 休息间隔 → 下一局胜率</h4>
                <div className="elo-table-wrap">
                  <table className="elo-table compact">
                    <thead>
                      <tr>
                        <th>上局结果</th>
                        <th>立刻再开（&lt;10 分钟）</th>
                        <th>短休（10–60 分钟）</th>
                        <th>长休（&gt;60 分钟/跨 session）</th>
                      </tr>
                    </thead>
                    <tbody>
                      {['win', 'loss'].map((last) => (
                        <tr key={last}>
                          <td>{last === 'win' ? '上局胜' : '上局负'}</td>
                          {['short', 'medium', 'long'].map((bucket) => {
                            const group = analysis.rhythm.restEffect.find((g) => g.last === last && g.bucket === bucket)
                            if (!group || !group.n) return <td key={bucket} className="elo-muted">—</td>
                            return (
                              <td key={bucket} title={`${group.wins}/${group.n} 胜 · 95% CI ${formatPercent(group.ci?.[0])} ~ ${formatPercent(group.ci?.[1])}`}>
                                {formatPercent(group.winRate, 0)} <small>({group.n} 局)</small>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {analysis.rhythm.restTakeaway ? <p className="elo-inline-note">{analysis.rhythm.restTakeaway}</p> : null}
              </div>
            </div>
          </Section>

          <Section title="系统在安排你吗（实验检验）" meta={`整体差值 ${formatSigned(analysis.arrangement.overall?.diff, 2)} 分位 · n=${analysis.arrangement.overall?.n ?? 0}`}>
            <div className="elo-arrangement-head">
              <Badge tone={describeVerdict(analysis.arrangement.verdict).cls}>{describeVerdict(analysis.arrangement.verdict).label}</Badge>
              <span className="elo-muted">按赛前连胜/连败状态分组，比较本局队友与对手的平均表现分（0–100）</span>
            </div>
            <div className="elo-table-wrap">
              <table className="elo-table">
                <thead>
                  <tr>
                    <th>赛前状态</th>
                    <th>样本 n</th>
                    <th>我方队友表现分</th>
                    <th>敌方对手表现分</th>
                    <th>差值（我方−敌方）</th>
                    <th>95% CI</th>
                    <th>判定</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.arrangement.groups.map((row) => (
                    <tr key={row.state}>
                      <td>{row.label}</td>
                      <td>{row.n}</td>
                      <td>{row.allyScore ?? '—'}</td>
                      <td>{row.enemyScore ?? '—'}</td>
                      <td className={row.diff > 0 ? 'pos' : row.diff < 0 ? 'neg' : ''}>{row.diff != null ? formatSigned(row.diff, 2) : '—'}</td>
                      <td>{row.diffCi ? `${formatSigned(row.diffCi[0], 2)} ~ ${formatSigned(row.diffCi[1], 2)}` : '—'}</td>
                      <td>
                        {!row.sufficient ? <span className="elo-muted">样本不足</span> : row.significant ? <Badge tone="warn">异常</Badge> : <span className="elo-muted">平稳</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="elo-note">{analysis.arrangement.note}</p>
          </Section>

          <Section
            title="双方近期战绩（最新一局）"
            meta={analysis.lineup?.gameId ? `目标对局 ${analysis.lineup.gameId}` : '暂无可分析对局'}
          >
            <div className="elo-lineup-toolbar">
              <p className="elo-muted">
                用目标局开始前每位玩家自己的近期战绩（本人取本地库；其余 9 人通过客户端按 puuid 拉取最近 20 场并缓存 24 小时）。
              </p>
              <div className="elo-actions">
                <button type="button" className="btn primary" onClick={() => handleLineup(false)} disabled={lineupBusy || !analysis.lineup?.gameId}>
                  {lineupBusy ? '拉取中…' : lineup ? '更新（用缓存）' : '拉取双方近期战绩'}
                </button>
                <button type="button" className="btn ghost" onClick={() => handleLineup(true)} disabled={lineupBusy || !analysis.lineup?.gameId}>
                  强制刷新
                </button>
              </div>
            </div>
            {lineupError ? <div className="elo-message error">{lineupError}</div> : null}
            {lineup ? (
              !lineup.available ? (
                <div className="elo-message warn">暂不可用：{describeFetchReason(lineup.reason)}</div>
              ) : (
                <>
                  <div className="elo-lineup-summary">
                    <Metric label="目标对局" value={lineup.gameId} sub={`${formatDateTime(lineup.gameCreation)} · 队列 ${lineup.queueId ?? '—'}`} />
                    <Metric label="我方近期均胜率" value={formatPercent(lineup.summary.ally.avgWinRate)} sub={`有数据 ${lineup.summary.ally.withData}/${lineup.summary.ally.players} 人 · 场均 KDA ${lineup.summary.ally.avgKda ?? '—'}`} />
                    <Metric label="敌方近期均胜率" value={formatPercent(lineup.summary.enemy.avgWinRate)} sub={`有数据 ${lineup.summary.enemy.withData}/${lineup.summary.enemy.players} 人 · 场均 KDA ${lineup.summary.enemy.avgKda ?? '—'}`} />
                    <Metric
                      label="实验性参考胜率"
                      value={formatPercent(lineup.summary.referenceProbability, 0)}
                      sub={`λ=${lineup.summary.lambda} · 仅按双方近期战绩启发式 · 本局实际：${lineup.actualWin ? '胜' : '负'}`}
                    />
                  </div>
                  {lineup.fetch?.degraded ? (
                    <div className="elo-message warn">{describeFetchReason(lineup.fetch.reason)}</div>
                  ) : null}
                  <div className="elo-teams">
                    <TeamColumn title="我方" team="ally" players={lineup.teams.ally} summary={lineup.summary.ally} isAlly />
                    <TeamColumn title="敌方" team="enemy" players={lineup.teams.enemy} summary={lineup.summary.enemy} isAlly={false} />
                  </div>
                  <p className="elo-note">
                    拉取统计：新拉取 {lineup.fetch?.fetched ?? 0} 人 · 缓存命中 {lineup.fetch?.cached ?? 0} 人 · 失败 {lineup.fetch?.failed ?? 0} 人 · 过期缓存 {lineup.fetch?.stale ?? 0} 人。
                    参考胜率是把双方近期收缩胜率取 logit 后求差、乘以启发式权重 λ 得到，属于实验性指标，未经充分回测。
                  </p>
                </>
              )
            ) : (
              <p className="elo-muted">点击「拉取双方近期战绩」查看最近一局 10 名玩家在该局开始前的近期胜负与表现；未连接客户端时只能展示已缓存的数据。</p>
            )}
          </Section>

          <Section title="预测战绩本" meta={`${meta.scopeLabel} · 已结算 ${ledgerSummary.settled} 场 · 待结算 ${ledgerSummary.pending} 场`}>
            <div className="elo-metrics">
              <Metric label="命中率" value={formatPercent(ledgerSummary.hitRate)} sub={ledgerSummary.settled ? `${ledgerSummary.hits}/${ledgerSummary.settled} 场命中` : '还没有已结算预测'} />
              <Metric
                label="平均 Brier"
                value={ledgerSummary.brier != null ? ledgerSummary.brier.toFixed(4) : '—'}
                sub={`对比硬币基线 0.2500（越小越好）`}
              />
              <Metric
                label="平均 LogLoss"
                value={ledgerSummary.logLoss != null ? ledgerSummary.logLoss.toFixed(4) : '—'}
                sub={`对比硬币基线 ${ledgerSummary.coinLogLoss.toFixed(4)}`}
              />
              <Metric label="作废/替换" value={ledgerSummary.voided} sub="重复点击预测会替换旧的待结算条目" />
            </div>
            {ledgerEntries.length ? (
              <div className="elo-table-wrap">
                <table className="elo-table compact">
                  <thead>
                    <tr>
                      <th>预测时间</th>
                      <th>预测概率</th>
                      <th>区间</th>
                      <th>实际结果</th>
                      <th>对账</th>
                      <th>Brier</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledgerEntries.slice(0, 20).map((entry) => {
                      const info = entryStatusInfo(entry)
                      return (
                        <tr key={entry.id} className={`ledger-${info.cls}`}>
                          <td>{formatDateTime(entry.createdAt)}</td>
                          <td>{formatPercent(entry.probability)}</td>
                          <td>{entry.low != null && entry.high != null ? formatInterval(entry.low, entry.high) : '—'}</td>
                          <td>{entry.status === 'settled' ? <b className={entry.actualWin ? 'pos' : 'neg'}>{info.result}</b> : '—'}</td>
                          <td>{entry.status === 'settled' ? <span className={entry.hit ? 'pos' : 'neg'}>{info.detail}</span> : info.result}</td>
                          <td>{entry.brier != null ? entry.brier.toFixed(4) : '—'}</td>
                          <td>{info.label}{entry.status === 'void' ? `（${info.detail}）` : ''}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="elo-muted">还没有预测记录：点击上方「预测下一把」生成第一条，下一局同步后自动结算。</p>
            )}
            <p className="elo-note">这里的命中率按预测概率 ≥50% 判胜、&lt;50% 判负计算；Brier 越低越准，随机猜（50%）的长期基准是 0.25。</p>
          </Section>
        </>
      ) : null}
    </div>
  )
}
