import { describeAutoSync } from '../../lib/matchStats.js'
import MatchModeSwitch from './MatchModeSwitch.jsx'

export const MATCH_VIEWS = [
  { key: 'dashboard', label: '战绩指挥台', en: 'COMMAND DECK' },
  { key: 'archive', label: '详细战绩', en: 'MATCH ARCHIVE' },
  { key: 'live', label: '当前对局', en: 'LIVE GAME' },
]

export default function MatchViewSwitcher({
  value = 'dashboard',
  onChange,
  autoSync = null,
  liveActive = false,
  mode = 'all',
  modeOrder = [],
  overview = {},
  onSelectMode,
  switchBusy = false,
}) {
  const index = Math.max(0, MATCH_VIEWS.findIndex((item) => item.key === value))
  const autoText = describeAutoSync(autoSync)
  const autoStage = autoSync ? autoSync.stage : ''

  return (
    <div className="rd-viewbar">
      <div
        className="rd-viewsw"
        role="tablist"
        aria-label="战绩视图"
        style={{ '--rd-view-index': index }}
      >
        <span className="rd-viewsw-thumb" aria-hidden="true" />
        {MATCH_VIEWS.map((item) => {
          const active = item.key === value
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={'rd-viewsw-btn' + (active ? ' is-active' : '')}
              onClick={() => {
                if (!active && onChange) onChange(item.key)
              }}
            >
              <span className="rd-viewsw-label">{item.label}</span>
              <em className="rd-viewsw-en">{item.en}</em>
              {item.key === 'live' ? (
                <i className={'rd-viewsw-dot' + (liveActive ? ' is-on' : '')} aria-hidden="true" />
              ) : null}
            </button>
          )
        })}
      </div>
      <MatchModeSwitch
        mode={mode}
        modeOrder={modeOrder}
        overview={overview}
        onSelect={onSelectMode}
        busy={switchBusy}
      />
      <div className="rd-viewbar-side">
        {autoText ? (
          <span
            className={
              'rd-autosync' +
              (autoStage === 'auto-sync-error' ? ' is-error' : '') +
              (autoStage === 'auto-sync-start' ? ' is-busy' : '')
            }
            role="status"
          >
            <i aria-hidden="true" />
            {autoText}
          </span>
        ) : (
          <span className="rd-autosync-hint">
            <i aria-hidden="true" /> 每局结束后自动刷新战绩
          </span>
        )}
      </div>
    </div>
  )
}
