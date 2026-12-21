import { useState } from 'react'
import { IconGamepad, IconLock, IconRefresh } from './Icon.jsx'
import { useClientLink } from '../lib/clientLink.js'

export default function NotConnected({ status, onRefresh, onElevate, busy, hint }) {
  const [localBusy, setLocalBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const { gameInfo, gameBusy, onLaunchWeGame, onChooseWeGamePath, onRefreshGameInfo } = useClientLink()
  const needsElevation = !!(status && status.needsElevation)
  const initialConnecting = !status || status.state === 'connecting'
  const isBusy = busy || localBusy
  const busyNow = initialConnecting || isBusy
  const offline = !initialConnecting && !needsElevation && !(status && status.clientRunning)
  const connecting = status && status.state === 'connecting'
  const known = status && status.known
  const hasGame = !!(gameInfo && gameInfo.executablePath)
  const missingGame = !!(gameInfo && !gameInfo.ok)

  const doRefresh = async () => {
    setLocalBusy(true)
    try {
      if (onRefresh) await onRefresh()
    } finally {
      setLocalBusy(false)
    }
  }

  const doLaunch = async () => {
    setLocalBusy(true)
    try {
      if (onLaunchWeGame) await onLaunchWeGame()
    } finally {
      setLocalBusy(false)
    }
  }

  const copyStatus = async () => {
    const text = JSON.stringify({
      time: new Date().toISOString(),
      code: status && status.code,
      reason: status && status.reason,
      error: status && status.error,
      state: status && status.state,
      clientRunning: status && status.clientRunning,
      needsElevation: status && status.needsElevation,
    }, null, 2)
    try {
      if (window.lol && typeof window.lol.copyText === 'function') await window.lol.copyText(text)
      else if (navigator.clipboard) await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      /* ignore */
    }
  }

  const title = initialConnecting
    ? '正在连接客户端…'
    : needsElevation
      ? '需要管理员权限才能读取客户端凭据'
      : connecting
        ? '正在连接客户端…'
        : status && status.clientRunning
          ? '已检测到客户端，但连接失败'
          : '未检测到英雄联盟客户端'

  const desc = initialConnecting || connecting
    ? '正在自动检测英雄联盟客户端与登录状态，连接完成后会自动读取页面数据。'
    : needsElevation
      ? (known && known.reason) || '客户端凭据只能从进程启动参数读取，需要管理员权限。点击下方按钮重启即可。'
      : (known && known.reason) || status?.reason || hint || '点击下方按钮启动 WeGame，登录英雄联盟后会自动连接。'

  return (
    <div className="nc-wrap">
      <div className="nc-card">
        <div className="nc-head">
          <div className={'nc-icon' + (needsElevation ? ' is-warn' : '')}>
            {needsElevation ? <IconLock size={24} /> : <IconGamepad size={24} />}
          </div>
          <div className="nc-heading">
            <div className="cd-eyebrow">
              <i className="cd-eyebrow-tick" aria-hidden="true" />
              CLIENT LINK <em>//</em> {initialConnecting || connecting ? 'CONNECTING' : needsElevation ? 'ELEVATION REQUIRED' : offline ? 'OFFLINE' : 'CONNECTION ISSUE'}
            </div>
            <h2 className="nc-title">{title}</h2>
          </div>
        </div>

        <p className="nc-desc">{desc}</p>

        {offline ? (
          <ol className="nc-steps">
            <li>
              <span className="nc-step-num">01</span>
              <span className="nc-step-text">
                {missingGame
                  ? '还没有找到 WeGame，点击下方「选择 WeGame 位置」手动指定 wegame.exe'
                  : '点击下方「启动 WeGame」，或者手动打开 WeGame'}
              </span>
            </li>
            <li>
              <span className="nc-step-num">02</span>
              <span className="nc-step-text">
                在 WeGame 中启动并登录英雄联盟，停在<b>大厅界面</b>
              </span>
            </li>
            <li>
              <span className="nc-step-num">03</span>
              <span className="nc-step-text">
                工具会<b>自动连接</b>并刷新数据，不需要手动刷新
              </span>
            </li>
          </ol>
        ) : null}

        {hasGame ? (
          <div className="nc-detail" title={gameInfo.executablePath}>
            WeGame：{gameInfo.executablePath}
          </div>
        ) : null}

        {known && Array.isArray(known.solutions) && known.solutions.length ? (
          <div style={{ margin: '12px 0', padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 8 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>可以这样处理</div>
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              {known.solutions.map((item, index) => <li key={index} style={{ margin: '3px 0' }}>{item}</li>)}
            </ol>
          </div>
        ) : null}

        <div className="nc-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {needsElevation && onElevate ? (
            <button className="btn primary nc-btn" onClick={onElevate}>
              以管理员身份重启
            </button>
          ) : offline && missingGame ? (
            <button className="btn primary nc-btn" onClick={onChooseWeGamePath} disabled={isBusy || gameBusy}>
              {gameBusy ? <span className="spin" /> : null} 选择 WeGame 位置
            </button>
          ) : offline ? (
            <button className="btn primary nc-btn" onClick={doLaunch} disabled={busyNow || gameBusy}>
              {busyNow || gameBusy ? <span className="spin" /> : <IconGamepad size={15} />} {busyNow || gameBusy ? '正在启动…' : '启动 WeGame'}
            </button>
          ) : (
            <button className="btn primary nc-btn" onClick={doRefresh} disabled={busyNow}>
              {busyNow ? <span className="spin" /> : <IconRefresh size={15} />} {busyNow ? '加载中…' : '刷新连接'}
            </button>
          )}
          {!needsElevation && (!offline || !missingGame) ? (
            <button className="btn nc-btn" onClick={doRefresh} disabled={busyNow}>
              {busyNow && !connecting ? <span className="spin" /> : <IconRefresh size={15} />} 刷新连接
            </button>
          ) : null}
          {missingGame && !needsElevation ? (
            <button className="btn nc-btn" onClick={() => onRefreshGameInfo && onRefreshGameInfo()} disabled={busyNow || gameBusy}>重新检测 WeGame</button>
          ) : null}
          {status && status.code ? (
            <button className="btn ghost nc-btn" onClick={copyStatus}>{copied ? '已复制错误信息' : '复制错误信息'}</button>
          ) : null}
        </div>

        {status && status.reason && !needsElevation && !known ? (
          <div className="nc-detail">{status.reason}</div>
        ) : null}
      </div>
    </div>
  )
}
