import { IconRefresh, IconDownload, IconShare } from '../Icon.jsx'
import { MODE_META, fmtDateTime } from '../../lib/matchDeck.js'
import { describeExcluded, describeSyncResult, describeSyncStage, formatPercent } from '../../lib/matchStats.js'
import { summonerNameText, useShowSummonerName } from '../../lib/nameVisibility.js'

export default function ScopeBar({
  view = 'dashboard',
  mode,
  dash,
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
  switchBusy,
  isOther = false,
  subjectName = '',
  onOpenElo = null
}) {
  const showName = useShowSummonerName()
  const windowInfo = dash?.meta?.window || dash?.stats?.window || null
  const summary = dash?.summary || {}
  const excluded = describeExcluded(dash?.stats?.excluded)
  const subjectText = summonerNameText(showName, subjectName, '该玩家')
  const windowStatus = windowInfo
    ? windowInfo.source === 'sgp-player'
      ? `公开战绩 ${windowInfo.count}/${windowInfo.limit} 场 · 可在详细战绩里调整拉取场数`
      : mode === 'all'
        ? `全部模式 ${windowInfo.count}/${windowInfo.limit} 场 · 四模式合并最近 ${windowInfo.limit} 场`
        : windowInfo.capped || windowInfo.count >= windowInfo.limit
          ? `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 当前场次已加载满`
          : windowInfo.exhausted
            ? `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 模式历史库已归档`
            : `本模式 ${windowInfo.count}/${windowInfo.limit} 场 · 正在继续加载`
    : '等待窗口数据'

  const compact = view === 'archive'
  if (compact) return null

  return (
    <section className={'rd-scope' + (switchBusy ? ' is-busy' : '') + (compact ? ' is-compact' : '')} aria-label="分析范围与模式">
      {!compact ? (
        <>
          <div className="rd-scope-top">
            <div className="rd-page-title-block">
              <div className="cd-eyebrow">
                <i className="cd-eyebrow-tick" aria-hidden="true" />
                MATCH INTELLIGENCE <em>//</em> MODULE 0
              </div>
              <p className="cd-page-sub rd-scope-desc">
                {isOther
                  ? `正在查看 ${subjectText} 的战绩指挥台：按当前已拉取的公开战绩（可在详细战绩里调整到最多 1000 场）汇总，模块口径与本人一致。`
                  : '四个模式各自归档最近最多 1000 场历史，当前按所选场数与模式统计；可切到「全部」合并查看，也可在详细战绩里调整拉取场数；每局结束后会自动增量刷新。'}
              </p>
            </div>
            <div className="rd-scope-actions">
              <button type="button" className="btn primary" onClick={onSync} disabled={syncBusy || isOther} title={isOther ? '仅本人战绩可同步' : undefined}>
                {syncBusy ? <span className="spin" aria-label="同步中" /> : <IconRefresh size={14} />}
                {syncBusy ? '同步中…' : '同步战绩'}
              </button>
              <button type="button" className="btn" onClick={onExport} disabled={!canAct || isOther} title={isOther ? '仅本人战绩可导出' : undefined}>
                <IconDownload size={14} /> 导出 JSON
              </button>
              <button type="button" className="btn" onClick={onReport} disabled={!canAct || reportBusy || isOther} title={isOther ? '仅本人战绩可生成分享图' : undefined}>
                {reportBusy ? <span className="spin" aria-label="生成中" /> : <IconShare size={14} />}
                {reportBusy ? '生成中…' : '生成分享图'}
              </button>
              {onOpenElo ? <button type="button" className="btn" onClick={onOpenElo}>Elo实验室</button> : null}
            </div>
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
                口径：每模式归档最近最多 1000 场历史，页面统计与「总览」跟随当前选择的场次和模式；国服接口只提供账号最近约 1000 场全局历史，按模式归档后随新对局持续累计。
                {excluded ? ` · ${excluded}` : ''}
              </span>
            </details>
          </div>
        </>
      ) : null}

      {!isOther && syncBusy ? <div className="rd-sample-mask" role="status"><span>重新采样 {MODE_META[mode]?.label} 窗口…</span></div> : null}

      {!isOther && (syncBusy || syncError || syncDone) ? (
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

      {!isOther && notice ? <div className="rd-notice" role="status">{notice}</div> : null}

      {!isOther && needsSync ? (
        <div className="rd-empty-cta">
          <div>
            <b>本地还没有当前模式的战绩窗口</b>
            <span>
              {connected
                ? '点击「立即同步」会拉取账号最近约 1000 场全局历史并按模式归档成四个独立历史库，用于离线缓存与后续统计；每局结束后也会自动增量刷新。'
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
