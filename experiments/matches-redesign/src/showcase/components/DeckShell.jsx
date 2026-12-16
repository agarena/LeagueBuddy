import { useState } from 'react'
import { BrandMark } from '../../redesign/components/Icons.jsx'
import {
  IconEye,
  IconEyeOff,
  IconRefresh,
  IconSettings,
  IconMinimize,
  IconMaximize,
  IconX,
  IconGithub,
  IconDownload,
} from '../../../../../src/components/Icon.jsx'
import { fmtEssence, fmtRp, showcaseAccount } from '../data.js'

const NAV_ITEMS = [
  { key: 'overview', label: '总览' },
  { key: 'skins', label: '皮肤' },
  { key: 'activities', label: '活动' },
  { key: 'stats', label: '战绩' },
  { key: 'elo', label: 'Elo实验室' },
  { key: 'poro', label: '魄罗' },
  { key: 'plans', label: '方案' },
  { key: 'chat', label: '聊天' },
  { key: 'blueEssence', label: '蓝色精粹购买' },
]

export default function DeckShell({ tab, onNavigate, onRefresh, refreshing, onAction, children }) {
  const [showName, setShowName] = useState(true)
  const acc = showcaseAccount

  return (
    <>
      <header className="cd-topbar">
        <div className="cd-brand" onClick={() => onNavigate('overview')} role="button" tabIndex={0} onKeyDown={(event) => event.key === 'Enter' && onNavigate('overview')}>
          <BrandMark size={30} />
          <div className="cd-brand-text">
            <b>LEAGUEBUDDY</b>
            <span>COMMAND DECK</span>
          </div>
        </div>

        <nav className="cd-nav" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const active = item.key === tab
            return (
              <button
                key={item.key}
                type="button"
                className={'cd-nav-item' + (active ? ' is-active' : '') + (item.key === 'overview' || item.key === 'skins' ? '' : ' is-pending')}
                aria-current={active ? 'page' : undefined}
                title={active ? undefined : item.key === 'stats' ? '打开战绩指挥台原型' : '后续批次接入统一风格'}
                onClick={() => onNavigate(item.key)}
              >
                {item.label}
              </button>
            )
          })}
        </nav>

        <div className="cd-top-right">
          <div className="cd-account">
            <span className="rd-live-dot" aria-hidden="true" />
            <div className="cd-account-text">
              <b>{showName ? `${acc.gameName}#${acc.tagLine}` : '●●●●●●'}</b>
              <span>Lv.{acc.level} · 已连接</span>
            </div>
            <button
              type="button"
              className="cd-account-eye"
              title={showName ? '隐藏召唤师名' : '显示召唤师名'}
              aria-label={showName ? '隐藏召唤师名' : '显示召唤师名'}
              onClick={() => setShowName((value) => !value)}
            >
              {showName ? <IconEye size={13} /> : <IconEyeOff size={13} />}
            </button>
          </div>

          <div className="cd-wallet" tabIndex={0} aria-label="账户资产">
            <span className="cd-wallet-rp">
              <small>点券</small>
              <b>{fmtRp(acc.rp)}</b>
            </span>
            <span className="cd-wallet-ess">
              <i className="cd-ess-dot is-blue" aria-hidden="true" />
              <b>{fmtEssence(acc.blueEssence)}</b>
              <i className="cd-ess-dot is-orange" aria-hidden="true" />
              <b>{fmtRp(acc.orangeEssence)}</b>
              <i className="cd-ess-dot is-mythic" aria-hidden="true" />
              <b>{fmtRp(acc.mythicEssence)}</b>
            </span>
            <span className="cd-wallet-pop" role="tooltip">
              <span className="cd-wallet-pop-row">
                <i className="cd-ess-dot is-blue" aria-hidden="true" />
                蓝色精粹
                <b>{fmtRp(acc.blueEssence)}</b>
              </span>
              <span className="cd-wallet-pop-row">
                <i className="cd-ess-dot is-orange" aria-hidden="true" />
                橙色精粹
                <b>{fmtRp(acc.orangeEssence)}</b>
              </span>
              <span className="cd-wallet-pop-row">
                <i className="cd-ess-dot is-mythic" aria-hidden="true" />
                神话精萃
                <b>{fmtRp(acc.mythicEssence)}</b>
              </span>
            </span>
          </div>

          <div className="cd-top-actions">
            <button
              type="button"
              className="cd-icon-btn"
              title="刷新示例数据"
              aria-label="刷新示例数据"
              onClick={onRefresh}
              disabled={refreshing}
            >
              <IconRefresh size={15} className={refreshing ? 'cd-spin' : undefined} />
            </button>
            <button type="button" className="cd-icon-btn" title="设置（后续批次统一改造）" aria-label="设置" onClick={() => onAction('设置抽屉')}>
              <IconSettings size={15} />
            </button>
          </div>

          <div className="cd-win-controls" aria-label="窗口控制（桌面端）">
            <button type="button" title="最小化" aria-label="最小化" onClick={() => onAction('窗口最小化')}>
              <IconMinimize size={13} />
            </button>
            <button type="button" title="最大化" aria-label="最大化" onClick={() => onAction('窗口最大化')}>
              <IconMaximize size={13} />
            </button>
            <button type="button" className="is-close" title="关闭" aria-label="关闭" onClick={() => onAction('关闭窗口')}>
              <IconX size={13} />
            </button>
          </div>
        </div>
      </header>

      {children}

      <footer className="cd-footer">
        <div className="cd-footer-left">
          <BrandMark size={17} />
          <b>LeagueBuddy</b>
          <span>本地处理 · 数据来自英雄联盟客户端（当前为示例快照）</span>
        </div>
        <div className="cd-footer-right">
          <span className="cd-foot-lab">UI LAB · COMMAND DECK</span>
          <button type="button" className="cd-foot-link" onClick={() => onAction('打开 GitHub Releases')}>
            <IconGithub size={13} />
            <span>GitHub</span>
          </button>
          <button type="button" className="cd-foot-link is-primary" onClick={() => onAction('下载最新版')}>
            <IconDownload size={13} />
            <span>下载</span>
          </button>
          <span className="cd-foot-ver">v0.2.0</span>
        </div>
      </footer>
    </>
  )
}
