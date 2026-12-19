import { useState } from 'react'
import { IconGamepad, IconLock, IconRefresh } from './Icon.jsx'

export default function NotConnected({ status, onRefresh, onElevate, busy, hint }) {
  const [localBusy, setLocalBusy] = useState(false)
  const needsElevation = !!(status && status.needsElevation)
  const initialConnecting = !status
  const isBusy = busy || localBusy
  const busyNow = initialConnecting || isBusy
  const offline = !initialConnecting && !needsElevation && !(status && status.clientRunning)

  const doRefresh = async () => {
    setLocalBusy(true)
    try {
      if (onRefresh) await onRefresh()
    } finally {
      setLocalBusy(false)
    }
  }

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
              CLIENT LINK <em>//</em> {initialConnecting ? 'CONNECTING' : needsElevation ? 'ELEVATION REQUIRED' : offline ? 'OFFLINE' : 'CONNECTION ISSUE'}
            </div>
            <h2 className="nc-title">
              {initialConnecting
                ? '正在连接客户端…'
                : needsElevation
                  ? '需要管理员权限才能读取客户端凭据'
                  : status && status.clientRunning
                    ? '已检测到客户端，但连接失败'
                    : '未检测到英雄联盟客户端'}
            </h2>
          </div>
        </div>

        <p className="nc-desc">
          {initialConnecting
            ? '正在自动检测英雄联盟客户端与登录状态，请稍候；连接完成后会自动读取页面数据。'
            : needsElevation
              ? '国服客户端的凭据只存在于进程启动参数里，读取它需要管理员权限。点下面的按钮重启应用即可。'
              : status && status.clientRunning
                ? '客户端在运行，但本工具读不到登录凭据。请按下面的提示处理后点刷新。'
                : hint || '请先启动英雄联盟客户端并登录到大厅，然后点下面的刷新按钮。'}
        </p>

        {offline ? (
          <ol className="nc-steps">
            <li>
              <span className="nc-step-num">01</span>
              <span className="nc-step-text">
                启动英雄联盟客户端（从 WeGame 或桌面快捷方式启动，<b>不要</b>直接点 LeagueClient.exe）
              </span>
            </li>
            <li>
              <span className="nc-step-num">02</span>
              <span className="nc-step-text">
                登录账号，停在<b>大厅界面</b>（选人、对局中也可以）
              </span>
            </li>
            <li>
              <span className="nc-step-num">03</span>
              <span className="nc-step-text">
                回到这里点「刷新连接」重新检测
              </span>
            </li>
          </ol>
        ) : null}

        <div className="nc-actions">
          {needsElevation && onElevate ? (
            <button className="btn primary nc-btn" onClick={onElevate}>
              以管理员身份重启
            </button>
          ) : (
            <button className="btn primary nc-btn" onClick={doRefresh} disabled={busyNow}>
              {busyNow ? <span className="spin" /> : <IconRefresh size={15} />} {busyNow ? '加载中…' : '刷新连接'}
            </button>
          )}
        </div>

        {status && status.reason && !needsElevation ? (
          <div className="nc-detail">{status.reason}</div>
        ) : null}
      </div>
    </div>
  )
}
