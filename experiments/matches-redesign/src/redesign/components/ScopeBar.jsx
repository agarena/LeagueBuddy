import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MODE_ORDER, MODE_META, fmtDateDot, fmtDateTime } from '../data.js'
import { IconSync, IconDownload, IconShare, IconInfo } from './Icons.jsx'

export default function ScopeBar({ mode, onSelectMode, summaries, meta, dash, busy, onAction }) {
  const tabsRef = useRef(null)
  const btnRefs = useRef({})
  const caliberRef = useRef(null)
  const [indicator, setIndicator] = useState({ left: 0, width: 0 })
  const [caliberOpen, setCaliberOpen] = useState(false)

  useLayoutEffect(() => {
    const measure = () => {
      const el = btnRefs.current[mode]
      if (el) setIndicator({ left: el.offsetLeft, width: el.offsetWidth })
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !tabsRef.current) return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(tabsRef.current)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [mode])

  useEffect(() => {
    if (!caliberOpen) return undefined
    const onPointer = (event) => {
      if (caliberRef.current && !caliberRef.current.contains(event.target)) setCaliberOpen(false)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setCaliberOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [caliberOpen])

  const coverage = Object.values(summaries || {}).reduce((sum, item) => sum + (item?.games || 0), 0)
  const excluded = dash?.excluded || {}
  const exclusionRows = [
    ['重开', excluded.remake],
    ['中断', excluded.abort],
    ['自定义 / 其他', excluded.nonMatched],
    ['人机', excluded.pve],
    ['不属于当前模式', excluded.mode],
  ].filter(([, count]) => Number(count) > 0)

  return (
    <section className={'rd-scope' + (busy ? ' is-busy' : '')} aria-label="分析范围与模式">
      <div className="rd-scope-top">
        <div className="rd-scope-title">
          <div className="rd-eyebrow">
            <i className="rd-eyebrow-tick" aria-hidden="true" />
            MATCH INTELLIGENCE <em>//</em> MODULE 0
          </div>
          <h1>战绩指挥台</h1>
        </div>

        <div className="rd-mode-tabs" role="tablist" aria-label="模式" ref={tabsRef}>
          <span
            className="rd-mode-indicator"
            aria-hidden="true"
            style={{
              width: `${indicator.width}px`,
              transform: `translateX(${indicator.left}px)`,
              opacity: indicator.width ? 1 : 0,
            }}
          />
          {MODE_ORDER.map((key) => {
            const info = MODE_META[key]
            const item = summaries?.[key]
            const games = item?.games ?? 0
            const low = games > 0 && games < 60
            const active = key === mode
            return (
              <button
                key={key}
                ref={(el) => {
                  btnRefs.current[key] = el
                }}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={'rd-mode-tab' + (active ? ' is-active' : '')}
                onClick={() => {
                  if (!busy && key !== mode) onSelectMode(key)
                }}
                title={`${info.label} · ${info.sub} · ${games} 场${low ? '（样本偏少）' : ''}`}
              >
                <span className="rd-mode-name">
                  <b>{info.label}</b>
                  <small>{info.code}</small>
                </span>
                <span className="rd-mode-count">
                  <b>{games}</b>
                  <small>场</small>
                </span>
                {low ? <i className="rd-mode-low" aria-label="样本偏少" /> : null}
              </button>
            )
          })}
        </div>

        <div className="rd-scope-actions">
          <button type="button" className="rd-action-btn is-primary" onClick={() => onAction('同步战绩')} title="静态原型：不执行真实同步">
            <IconSync />
            <span>同步</span>
          </button>
          <button type="button" className="rd-action-btn" onClick={() => onAction('导出 JSON')} title="静态原型：不执行真实导出">
            <IconDownload />
            <span>导出</span>
          </button>
          <button type="button" className="rd-action-btn" onClick={() => onAction('生成分享图')} title="静态原型：不执行真实导出">
            <IconShare />
            <span>分享</span>
          </button>
        </div>
      </div>

      <div className="rd-scope-strip">
        {busy ? (
          <span className="rd-strip-item is-sampling">
            <i className="rd-sample-dot" aria-hidden="true" />
            SAMPLING · 正在重新采样 {MODE_META[mode]?.label} 数据
          </span>
        ) : null}
        <span className="rd-strip-item">
          <label>样本范围</label>
          <b>
            {dash?.rangeStart ? `${fmtDateDot(dash.rangeStart)} — ${fmtDateDot(dash.rangeEnd)}` : '—'}
          </b>
        </span>
        <span className="rd-strip-item">
          <label>最近对局</label>
          <b>{dash?.latest ? fmtDateTime(dash.latest) : '—'}</b>
        </span>
        <span className="rd-strip-item">
          <label>当前样本</label>
          <b>
            {dash?.total ?? '—'} 场 · <em className={`is-${dash?.sampleLevel?.key || 'ok'}`}>{dash?.sampleLevel?.label || '—'}</em>
          </b>
        </span>
        <span className="rd-strip-item rd-strip-hide-md">
          <label>四档覆盖</label>
          <b>
            {coverage} / {meta?.storedGames ?? '—'} 场
          </b>
        </span>
        <span className="rd-strip-item rd-strip-hide-lg">
          <label>时间口径</label>
          <b>UTC+8 · 北京时间</b>
        </span>
        <div className="rd-caliber" ref={caliberRef}>
          <button
            type="button"
            className={'rd-caliber-btn' + (caliberOpen ? ' is-open' : '')}
            aria-expanded={caliberOpen}
            onClick={() => setCaliberOpen((open) => !open)}
          >
            <IconInfo size={13} />
            <span>口径说明</span>
          </button>
          {caliberOpen ? (
            <div className="rd-caliber-pop" role="dialog" aria-label="数据口径说明">
              <div className="rd-caliber-head">
                <b>数据口径</b>
                <span>SNAPSHOT CALIBER</span>
              </div>
              <p>
                当前为 <b>{MODE_META[mode]?.label}</b> 档，共 {dash?.total ?? 0} 场有效对局；四档合计 {coverage} 场，本机库{' '}
                {meta?.storedGames ?? '—'} 场。
              </p>
              <ul>
                {exclusionRows.map(([label, count]) => (
                  <li key={label}>
                    <span>{label}</span>
                    <b>{count} 场</b>
                  </li>
                ))}
              </ul>
              <p className="rd-caliber-note">
                另有 2 场有效对局（斗魂竞技场、队列 710）未归入四档映射，仅在口径中说明，不参与四档统计。
              </p>
              <p className="rd-caliber-note">
                快照生成时间 {meta?.generatedAt ? fmtDateTime(new Date(meta.generatedAt).getTime()) : '—'} · 只读本地对局库，运行期不访问客户端或外网。
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
