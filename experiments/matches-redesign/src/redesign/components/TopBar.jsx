import { BrandMark } from './Icons.jsx'

const APP_TABS = ['总览', '皮肤', '活动', '战绩', '魄罗', '方案', '聊天', '蓝色精粹购买']

export default function TopBar({ storedGames }) {
  return (
    <header className="rd-topbar">
      <div className="rd-brand">
        <BrandMark size={32} />
        <div className="rd-brand-text">
          <b>LEAGUEBUDDY</b>
          <span>MATCH INTELLIGENCE</span>
        </div>
      </div>
      <nav className="rd-nav" aria-label="应用导航（风格示意）">
        {APP_TABS.map((label) => (
          <span key={label} className={'rd-nav-item' + (label === '战绩' ? ' is-active' : '')}>
            {label}
          </span>
        ))}
      </nav>
      <div className="rd-top-right">
        <span className="rd-lab-tag">LAB · STAGE 03</span>
        <div className="rd-store-status" title="静态离线快照，不连接客户端">
          <span className="rd-live-dot" aria-hidden="true" />
          <div>
            <b>LOCAL STORE</b>
            <span>离线快照 · {storedGames ?? '—'} 场</span>
          </div>
        </div>
      </div>
    </header>
  )
}
