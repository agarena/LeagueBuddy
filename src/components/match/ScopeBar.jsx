import { IconRefresh, IconDownload, IconShare } from '../Icon.jsx'
import { MODE_KEYS, MODE_META, fmtDateTime, modeTabSummary } from '../../lib/matchDeck.js'
import { describeExcluded, describeSyncResult, describeSyncStage, formatPercent } from '../../lib/matchStats.js'
import { useShowSummonerName } from '../../lib/nameVisibility.js'

function ModeTab({ modeKey, active, overview, onSelect, busy, index }) {
  const meta = MODE_META[modeKey]
  const { games, level } = modeTabSummary(overview, modeKey)
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={'rd-mode-tab' + (active ? ' is-active' : '') + (level.key === 'low' || level.key === 'empty' ? ' is-low' : '')}
      disabled={busy}
      style={{ '--rd-tab-index': index }}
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
  view = 'dashboard',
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
  const showName = useShowSummonerName()
  const ordered = [...MODE_KEYS].sort((a, b) => {
    const rank = new Map(modeOrder.map((key, index) => [key, index]))
    return (rank.get(a) ?? 99) - (rank.get(b) ?? 99)
  })
  const tabs = ['all', ...ordered]
  const activeIndex = Math.max(0, tabs.indexOf(mode))
  const windowInfo = dash?.meta?.window || dash?.stats?.window || null
  const summary = dash?.summary || {}
  const excluded = describeExcluded(dash?.stats?.excluded)
  const windowStatus = windowInfo
    ? mode === 'all'
      ? `全部模式 ${windowInfo.count}/${windowInfo.limit} 场 · 四模式合并最近 ${windowInfo.limit} 场`
      : windowInfo.capped || windowInfo.count >= windowInfo.limit
        ? `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · ${windowInfo.limit} 场窗口已满`
        : windowInfo.exhausted
          ? `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 源端约 1000 场全局历史已归档`
          : `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 历史窗口继续补足中`
    : '等待窗口数据'

  return (
    <section className={'rd-scope' + (switchBusy ? ' is-busy' : '')} aria-label="分析范围与模式">
      <div className="rd-scope-top">
        <div className="rd-page-title-block">
          <div className="cd-eyebrow">
            <i className="cd-eyebrow-tick" aria-hidden="true" />
            MATCH INTELLIGENCE <em>//</em> {view === 'archive' ? 'ARCHIVE' : 'MODULE 0'}
          </div>
          <p className="cd-page-sub rd-scope-desc">
            {view === 'archive'
              ? '全部已归档对局按模式窗口分页展示，支持胜负 / 英雄 / 搜索筛选；点击任意对局展开双方 10 人复盘。'
              : '四个模式各自维护最近 1000 场有效对局窗口，也可切到「全部」把四模式合并查看；每局结束后会自动增量刷新，下方所有模块只读当前模式窗口。'}
          </p>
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

      <div
        className="rd-mode-tabs"
        role="tablist"
        aria-label="模式"
        style={{ '--rd-mode-index': activeIndex, '--rd-mode-count': tabs.length }}
      >
        <span className="rd-mode-thumb" aria-hidden="true" />
        {tabs.map((key, index) => (
          <ModeTab
            key={key}
            modeKey={key}
            index={index}
            active={key === mode}
            overview={overview}
            onSelect={onSelectMode}
            busy={switchBusy}
          />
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
        <details className="rd-excluded">
          <summary>口径与排除</summary>
          <span>
            口径：每模式各自保留最近 1000 场；国服接口只提供账号最近约 1000 场全局历史，按模式归档后随新对局持续累计。
            「全部」把四个模式窗口合并后取最近 1000 场统计。
            {excluded ? ` · ${excluded}` : ''}
          </span>
        </details>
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
                  ? describeSyncStage(syncProgress, showName)
                  : (syncDone && syncDone.warning
                    ? syncDone.warning
                    : (syncDone?.scanExhausted ? '四模式独立窗口已更新 · 源端全局历史已按模式归档' : '四模式独立窗口已更新，历史窗口继续补足中')))}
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
                ? '点击「立即同步」会拉取账号最近约 1000 场全局历史并按模式归档成四个独立窗口（每模式各自保留最近 1000 场，后续新对局持续累计）；每局结束后也会自动增量刷新。'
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
