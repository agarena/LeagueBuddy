import { IconRefresh, IconDownload, IconShare } from '../Icon.jsx'
import { MODE_KEYS, MODE_META, fmtDateTime, sampleLevelOf } from '../../lib/matchDeck.js'
import { describeExcluded, describeSyncResult, describeSyncStage, formatPercent } from '../../lib/matchStats.js'

function ModeTab({ modeKey, active, overview, onSelect, busy }) {
  const meta = MODE_META[modeKey]
  const info = overview?.[modeKey]
  const games = info?.games ?? 0
  const level = sampleLevelOf(games)
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={'rd-mode-tab' + (active ? ' is-active' : '') + (level.key === 'low' || level.key === 'empty' ? ' is-low' : '')}
      disabled={busy}
      onClick={() => {
        if (!active) onSelect(modeKey)
      }}
    >
      <span className="rd-mode-tab-top">
        <b>{meta.label}</b>
        <em>{meta.code}</em>
      </span>
      <span className="rd-mode-tab-bottom">
        <b>{games}</b>
        <span>场</span>
        <em className={'is-' + level.key}>{level.short}</em>
      </span>
    </button>
  )
}

export default function ScopeBar({
  mode,
  modeOrder = [],
  overview = {},
  dash,
  onSelectMode,
  onSync,
  onExport,
  onReport,
  syncBusy,
  syncProgress,
  syncDone,
  syncError,
  notice,
  reportBusy,
  canAct,
  needsSync,
  connected,
  onImmediateSync,
  switchBusy
}) {
  const ordered = [...MODE_KEYS].sort((a, b) => {
    const rank = new Map(modeOrder.map((key, index) => [key, index]))
    return (rank.get(a) ?? 99) - (rank.get(b) ?? 99)
  })
  const windowInfo = dash?.meta?.window || dash?.stats?.window || null
  const summary = dash?.summary || {}
  const excluded = describeExcluded(dash?.stats?.excluded)
  const windowStatus = windowInfo
    ? windowInfo.capped || windowInfo.count >= windowInfo.limit
      ? `本模式 ${windowInfo.limit} 场窗口已满`
      : windowInfo.exhausted
        ? `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 源端可读历史已全部收录`
        : `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 历史窗口继续补足中`
    : '等待窗口数据'

  return (
    <section className={'rd-scope' + (switchBusy ? ' is-busy' : '')} aria-label="分析范围与模式">
      <div className="rd-scope-top">
        <div className="rd-page-title-block">
          <div className="cd-eyebrow">
            <i className="cd-eyebrow-tick" aria-hidden="true" />
            MATCH INTELLIGENCE <em>//</em> MODULE 0
          </div>
          <h1 className="cd-page-title">战绩指挥台</h1>
          <p className="cd-page-sub">四个模式各自统计最近 1000 场有效对局，进入页签会自动增量刷新；切换模式后，下方指标、走势、时段、英雄、队友与对局日志全部只读当前模式窗口。</p>
        </div>
        <div className="rd-scope-actions">
          <button type="button" className="btn primary" onClick={onSync} disabled={syncBusy}>
            {syncBusy ? <span className="spin" aria-label="同步中" /> : <IconRefresh size={14} />}
            {syncBusy ? '同步中…' : '同步战绩'}
          </button>
          <button type="button" className="btn" onClick={onExport} disabled={!canAct}>
            <IconDownload size={14} /> 导出 JSON
          </button>
          <button type="button" className="btn" onClick={onReport} disabled={!canAct || reportBusy}>
            {reportBusy ? <span className="spin" aria-label="生成中" /> : <IconShare size={14} />}
            {reportBusy ? '生成中…' : '生成分享图'}
          </button>
        </div>
      </div>

      <div className="rd-mode-tabs" role="tablist" aria-label="模式">
        {ordered.map((key) => (
          <ModeTab key={key} modeKey={key} active={key === mode} overview={overview} onSelect={onSelectMode} busy={switchBusy} />
        ))}
      </div>

      <div className="rd-scope-strip cd-strip">
        <span className="cd-strip-item">
          <label>模式</label>
          <b>{MODE_META[mode]?.label || mode}</b>
        </span>
        <span className="cd-strip-item">
          <label>窗口范围</label>
          <b>{windowInfo?.start ? `${fmtDateRangeSafe(windowInfo.start, windowInfo.end)}（北京时间）` : '—'}</b>
        </span>
        <span className="cd-strip-item">
          <label>最近对局</label>
          <b>{dash?.latest ? fmtDateTime(dash.latest) : '—'}</b>
        </span>
        <span className="cd-strip-item">
          <label>有效样本</label>
          <b>{summary.games ?? 0} 场 · {formatPercent(summary.winRate ?? null)}</b>
        </span>
        <span className="cd-strip-item">
          <label>窗口状态</label>
          <b>{windowStatus}</b>
        </span>
        <span className="cd-strip-item">
          <label>时区</label>
          <b>UTC+8 · 北京时间</b>
        </span>
        {excluded ? (
          <details className="rd-excluded">
            <summary>口径与排除</summary>
            <span>{excluded}</span>
          </details>
        ) : null}
      </div>

      {switchBusy ? <div className="rd-sample-mask" role="status"><span>重新采样 {MODE_META[mode]?.label} 窗口…</span></div> : null}

          {syncBusy || syncError || syncDone ? (
            <div
              className={'rd-sync-banner' + (syncError ? ' is-error' : (!syncBusy && syncDone && syncDone.warning ? ' is-warn' : ''))}
              role={syncError ? 'alert' : 'status'}
            >
              <div className="rd-sync-line">
                <b>{syncError ? '同步失败' : syncBusy ? '正在同步四模式独立窗口' : (syncDone && syncDone.warning ? '同步部分完成' : '同步完成')}</b>
                <span>
                  {syncError ||
                    (syncBusy
                      ? describeSyncStage(syncProgress)
                      : (syncDone && syncDone.warning
                        ? syncDone.warning
                        : (syncDone?.scanExhausted ? '四模式独立窗口已更新' : '四模式独立窗口已更新，历史窗口继续补足中')))}
                </span>
              </div>
              {!syncBusy && syncDone ? <div className="rd-sync-sub">{describeSyncResult(syncDone).replace(/^同步完成：/, '')}</div> : null}
              {syncBusy ? <div className="rd-sync-bar"><i /></div> : null}
            </div>
          ) : null}

      {notice ? <div className="rd-notice" role="status">{notice}</div> : null}

      {needsSync ? (
        <div className="rd-empty-cta">
          <div>
            <b>本地还没有当前模式的战绩窗口</b>
            <span>
              {connected
                ? '点击「立即同步」将按四个模式分别拉取各自最近 1000 场有效对局，建立当前模式的独立窗口；进入页签后也会自动增量刷新。'
                : '请先启动英雄联盟客户端并登录大厅；连接后本页会自动刷新，随后可同步四个模式的独立窗口。'}
            </span>
          </div>
          <button type="button" className="btn primary" onClick={onImmediateSync || onSync} disabled={syncBusy}>
            {syncBusy ? <span className="spin" /> : null} 立即同步
          </button>
        </div>
      ) : null}
    </section>
  )
}

function fmtDateRangeSafe(start, end) {
  const dot = (ms) => {
    const d = new Date(Number(ms))
    if (Number.isNaN(d.getTime())) return '—'
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  return `${dot(start)} → ${dot(end)}`
}
