import ProfileAvatar from './ProfileAvatar.jsx'
import { hiddenNameCode, useShowSummonerName } from '../../lib/nameVisibility.js'

function displayName(showName, info, fallback, seed = '') {
  if (!showName) return hiddenNameCode(seed || fallback)
  if (info && info.gameName) return `${info.gameName}${info.tagLine ? `#${info.tagLine}` : ''}`
  return fallback
}

export default function PlayerTabs({ tabs = [], activeKey = 'self', view = 'archive', selfInfo = null, assets = null, onSelect, onClose }) {
  const showName = useShowSummonerName()
  return (
    <div className="rd-tabs" role="tablist" aria-label="查看的玩家">
      {tabs.map((tab) => {
        const isSelf = tab.key === 'self'
        const info = isSelf ? selfInfo : tab
        const active = tab.key === activeKey
        const name = displayName(showName, info, isSelf ? '我' : '玩家', (info && info.puuid) || tab.key)
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            className={'rd-tab' + (active ? ' is-active' : '')}
            onClick={() => onSelect && onSelect(tab.key)}
          >
            <ProfileAvatar
              profileIconId={info && info.profileIconId}
              assets={assets}
              size={20}
              rounded={4}
              title={name}
            />
            <span className="rd-tab-name">{name}</span>
            {isSelf ? <em className="tag-self">我</em> : <em className="tag-other">他</em>}
            {!isSelf ? (
              <span
                className="x"
                role="button"
                tabIndex={0}
                title="关闭页签"
                onClick={(event) => {
                  event.stopPropagation()
                  if (onClose) onClose(tab.key)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    event.stopPropagation()
                    if (onClose) onClose(tab.key)
                  }
                }}
              >
                ×
              </span>
            ) : null}
          </button>
        )
      })}
      <span className="rd-tabs-hint">
        {view === 'dashboard'
          ? '切换页签看不同玩家的战绩指挥台；在「详细战绩」点名单可打开新页签'
          : '点击右侧名单里的任意玩家，可打开他的战绩页；切到指挥台也能看他的'}
      </span>
    </div>
  )
}
