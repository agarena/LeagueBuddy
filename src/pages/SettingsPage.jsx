import { useState } from 'react'
import { fmtRp } from '../lib.js'
import AutoClaimPanel from '../components/claim/AutoClaimPanel.jsx'
import ChatStatusPanel from '../components/chat/ChatStatusPanel.jsx'
import GameplayCards from '../components/settings/GameplayCards.jsx'
import DiagnosticExport from '../components/DiagnosticExport.jsx'
import AiRulesPanel from '../components/AiRulesPanel.jsx'
import AiActionLog from '../components/AiActionLog.jsx'
import { useAppSettings, LOAD_COUNT_OPTIONS } from '../lib/settings.js'
import { useClientLink } from '../lib/clientLink.js'
import { buildUpdateDiagnostic, copyDiagnosticText, formatUpdateBytes } from '../lib/update.js'

export default function SettingsPage({
  api,
  info,
  catalogInfo,
  probe,
  priceMode,
  setPriceMode,
  onProbe,
  onRefreshCatalog,
  onClearCatalog,
  onReconnect,
  connected,
  busy,
  updateInfo,
  checkBusy,
  updateState,
  updateActionError,
  updateResult,
  onCheckUpdate,
  onShowUpdate,
  onDownloadUpdate,
  onCancelUpdate,
  onOpenUpdateLog,
}) {
  const { settings, updateSettings } = useAppSettings()
  const { gameInfo, gameBusy, onLaunchWeGame, onChooseWeGamePath } = useClientLink()
  const [loadNotice, setLoadNotice] = useState('')
  const [autoNotice, setAutoNotice] = useState('')
  const [copiedUpdateError, setCopiedUpdateError] = useState(false)
  const loadCount = settings.defaultLoadCount || 50
  const automation = settings.automation || {}
  const compat = settings.compat || { lowSpecMode: false }
  const acceptDelay = Number(automation.autoAcceptDelaySec) || 0
  const startDelay = Number(automation.autoStartDelaySec) || 0
  const changeAutomationDelay = async (key, raw, max) => {
    const value = Math.max(0, Math.min(max, Math.round(Number(raw) || 0)))
    setAutoNotice('')
    const result = await updateSettings({ automation: { ...automation, [key]: value } })
    setAutoNotice(result && result.ok
      ? `已保存：${key === 'autoAcceptDelaySec' ? '自动接受' : '自动开始'}延迟 ${value} 秒`
      : ((result && result.error) || '保存失败'))
  }
  const upState = updateState || { status: 'idle' }
  const upDownloading = upState.status === 'downloading' || upState.status === 'verifying'
  const latest = updateInfo && updateInfo.latest
  const upReady = upState.status === 'ready' && latest && (!upState.version || upState.version === latest.version)
  const upError = updateActionError || (upState.status === 'error' ? {
    error: upState.error || '更新失败',
    code: upState.errorCode || 'UPDATE_DOWNLOAD_FAILED',
    known: upState.known || null,
    diagnostic: '',
  } : null)
  const checkErrorCode = updateInfo && updateInfo.error ? (updateInfo.errorCode || 'UPDATE_CHECK_FAILED') : ''
  const hasAnyError = !!(upError || (updateInfo && updateInfo.error) || (updateResult && updateResult.status === 'failed'))
  const errorCode = upError
    ? (upError.code || 'UPDATE_DOWNLOAD_FAILED')
    : (updateInfo && updateInfo.error ? checkErrorCode : ((updateResult && updateResult.code) || 'UPDATE_APPLY_FAILED'))
  const errorMessage = upError
    ? (upError.error || '更新失败')
    : ((updateInfo && updateInfo.error) || (updateResult && updateResult.message) || '更新失败')
  const errorKnown = upError && upError.known ? upError.known : null
  const copyUpdateError = async () => {
    const text = buildUpdateDiagnostic({
      currentVersion: info && info.version,
      targetVersion: latest && latest.version,
      downloadUrl: latest && latest.downloadUrl,
      code: errorCode,
      title: errorKnown && errorKnown.title,
      reason: errorKnown && errorKnown.reason,
      message: errorMessage,
      diagnostic: upError && upError.diagnostic,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      href: typeof location !== 'undefined' ? location.href : '',
      logFile: info && info.userData ? info.userData + '\\update.log' : '',
    })
    const ok = await copyDiagnosticText(text)
    if (ok) {
      setCopiedUpdateError(true)
      setTimeout(() => setCopiedUpdateError(false), 2000)
    }
  }
  const changeLoadCount = async (value) => {
    setLoadNotice('')
    const result = await updateSettings({ defaultLoadCount: Number(value) })
    setLoadNotice(result.ok ? `已改为 ${Number(value)} 场，详细战绩默认加载与查看他人默认拉取会同步更新` : (result.error || '保存失败'))
  }
  return (
    <div className="pane">
      <div style={{ maxWidth: 860, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* 连接 */}
        <div className="card">
          <h3>客户端连接</h3>
          <div className="row" style={{ gap: 10 }}>
            <span className={'dot ' + (connected ? 'on' : 'off')} />
            <span>{connected ? '已连接（本地 LCU）' : '未检测到客户端'}</span>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            后台自动检测英雄联盟客户端，关闭游戏后自动断开，重新打开后自动连接，无需手动刷新。
            未连接时首屏可一键启动 WeGame，登录英雄联盟后自动连上。
          </div>
          <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
            <span className="k" style={{ minWidth: 80 }}>WeGame</span>
            <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
              {gameInfo?.executablePath || gameInfo?.weGamePath || gameInfo?.weGameLauncherPath || (gameInfo && !gameInfo.ok ? '未找到 WeGame' : '检测中…')}
            </span>
            <div className="spacer" />
            {gameInfo?.ok ? (
              <button className="btn" onClick={onLaunchWeGame} disabled={gameBusy}>启动 WeGame</button>
            ) : null}
            <button className="btn ghost" onClick={onChooseWeGamePath} disabled={gameBusy}>选择 WeGame 位置</button>
          </div>
          {gameInfo && !gameInfo.ok && gameInfo.reason ? (
            <div className="hint" style={{ marginTop: 8, color: 'var(--gold)' }}>{gameInfo.reason}</div>
          ) : null}
        </div>

        {/* 外观主题 */}
        <div className="card">
          <h3>外观主题</h3>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={'btn' + (settings.theme !== 'light' ? ' primary' : '')}
              onClick={() => updateSettings({ theme: 'dark' })}
            >夜间模式</button>
            <button
              type="button"
              className={'btn' + (settings.theme === 'light' ? ' primary' : '')}
              onClick={() => updateSettings({ theme: 'light' })}
            >日间模式</button>
            <span className="muted">当前：{settings.theme === 'light' ? '日间模式' : '夜间模式'}（顶部栏的太阳/月亮按钮也能一键切换）</span>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            默认是夜间模式；日间模式把整个界面切换为浅色配色，偏好会保存在本机。
          </div>
        </div>

        {/* 低配兼容模式 */}
        <div className="card">
          <h3>低配兼容模式</h3>
          <div className="row">
            <label className="switch">
              <input
                type="checkbox"
                checked={!!compat.lowSpecMode}
                onChange={(e) => updateSettings({ compat: { ...compat, lowSpecMode: e.target.checked } })}
              />
              <span className="track" />
            </label>
            <span>{compat.lowSpecMode ? '已开启：关闭全局键鼠钩子、局内实时轮询与硬件加速' : '未开启'}</span>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            电脑配置较低、进入游戏黑屏或符文页卡住时可开启。开启后预设快捷键、语音热键和局内实时面板会暂停；关闭硬件加速需要重启程序后生效。
          </div>
        </div>

        <ChatStatusPanel api={api} connected={connected} />

        <AutoClaimPanel api={api} />

        {/* 战绩与对局 */}
        <div className="card">
          <h3>战绩与对局</h3>
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <label htmlFor="default-load-count" style={{ minWidth: 96 }}>默认加载局数</label>
            <select
              id="default-load-count"
              className="select"
              value={loadCount}
              onChange={(e) => changeLoadCount(e.target.value)}
              style={{ width: 140 }}
            >
              {LOAD_COUNT_OPTIONS.includes(loadCount) ? null : <option value={loadCount}>{loadCount} 场</option>}
              {LOAD_COUNT_OPTIONS.map((n) => <option key={n} value={n}>{n} 场</option>)}
            </select>
            <span className="muted">当前：近 {loadCount} 场</span>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            统一控制详细战绩默认加载数（自己和他人）、查看他人战绩默认拉取数、选人队友卡/当前对局近期战绩以及左侧「总览」的统计场次；战绩指挥台固定按最近最多 1000 场统计，详细战绩里的临时「拉取场数」只影响当前查看的玩家。
          </div>
          {loadNotice ? <div className="hint" style={{ marginTop: 8, color: 'var(--green)' }}>{loadNotice}</div> : null}
        </div>

        {/* 赛前自动化延迟 */}
        <div className="card">
          <h3>赛前自动化延迟</h3>
          <div className="row" style={{ gap: 10, alignItems: 'center', marginTop: 4 }}>
            <label htmlFor="auto-accept-delay" style={{ minWidth: 110 }}>自动接受对局</label>
            <input
              id="auto-accept-delay"
              type="number"
              className="input"
              min="0"
              max="30"
              step="1"
              defaultValue={acceptDelay}
              key={`accept-${acceptDelay}`}
              onBlur={(e) => changeAutomationDelay('autoAcceptDelaySec', e.target.value, 30)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              style={{ width: 110 }}
              aria-label="自动接受对局延迟秒数"
            />
            <span className="muted">秒（0–30，0 表示立即接受）</span>
          </div>
          <div className="row" style={{ gap: 10, alignItems: 'center', marginTop: 10 }}>
            <label htmlFor="auto-start-delay" style={{ minWidth: 110 }}>自动开始匹配</label>
            <input
              id="auto-start-delay"
              type="number"
              className="input"
              min="0"
              max="60"
              step="1"
              defaultValue={startDelay}
              key={`start-${startDelay}`}
              onBlur={(e) => changeAutomationDelay('autoStartDelaySec', e.target.value, 60)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              style={{ width: 110 }}
              aria-label="自动开始匹配延迟秒数"
            />
            <span className="muted">秒（0–60，0 表示立即开始）</span>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            自动接受 / 自动开始匹配也可在「客户端」页房间右上角切换；开关见下方「赛前与结算自动化开关」。这里设置各自等待多少秒再执行，离开输入框或按回车即保存到本机。
          </div>
          {autoNotice ? <div className="hint" style={{ marginTop: 8, color: 'var(--green)' }}>{autoNotice}</div> : null}
        </div>

        <GameplayCards api={api} settings={settings} updateSettings={updateSettings} />

        {/* 商城价格（可选模块） */}
        <div className="card">
          <h3>商城价格（可选）</h3>
          <div className="row">
            <label className="switch">
              <input type="checkbox" checked={priceMode} onChange={(e) => setPriceMode(e.target.checked)} />
              <span className="track" />
            </label>
            <span>{priceMode ? '已开启：尝试读取在售价与限时折扣' : '已关闭：只按等级与拥有情况排序'}</span>
            <div className="spacer" />
            <button className="btn" onClick={onProbe} disabled={busy || !connected}>
              {busy === 'probe' ? <span className="spin" /> : '探测'} 商城接口
            </button>
          </div>

          {probe ? (
            <>
              <div className="hint" style={{ marginTop: 10, color: probe.available ? 'var(--green)' : 'var(--gold)' }}>
                {probe.note}
              </div>
              <table className="status-table" style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>接口</th>
                    <th>路径</th>
                    <th>状态</th>
                    <th>条数</th>
                  </tr>
                </thead>
                <tbody>
                  {probe.endpoints.map((e) => (
                    <tr key={e.key}>
                      <td>{e.label}</td>
                      <td className="mono dim" style={{ fontSize: 12 }}>
                        {e.path}
                      </td>
                      <td className={e.ok ? 'ok' : 'bad'}>{e.status || 'ERR'}</td>
                      <td className="muted">{e.count ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <div className="hint" style={{ marginTop: 10 }}>
              点「探测」看本区服的商城接口是否返回数据。国服部分区服该接口由运营后端接管，返回空是正常现象，
              关掉开关即可，推荐逻辑不受影响。
            </div>
          )}
        </div>

        {/* 元数据 */}
        <div className="card">
          <h3>皮肤元数据</h3>
          <div className="kv">
            <span className="k">来源</span>
            <span className="v">
              {catalogInfo?.source === 'lcu-game-data' ? '客户端内置 lol-game-data（离线可用）' : catalogInfo?.source || '未加载'}
            </span>
            <span className="k">皮肤条目</span>
            <span className="v">{catalogInfo?.skinCount ?? '—'}</span>
            <span className="k">英雄条目</span>
            <span className="v">{catalogInfo?.championCount ?? '—'}</span>
            <span className="k">更新时间</span>
            <span className="v">
              {catalogInfo?.fetchedAt ? new Date(catalogInfo.fetchedAt).toLocaleString('zh-CN') : '—'}
            </span>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => onRefreshCatalog(true)} disabled={!connected || !!busy}>
              重新拉取
            </button>
            <button className="btn ghost" onClick={onClearCatalog}>
              清空缓存
            </button>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            等级（稀有度）、中文名、系列、绝版标记都来自这里；6 小时自动过期重拉。
          </div>
        </div>

        {/* 软件版本 */}
        <div className="card">
          <h3>软件版本</h3>
          <div className="row" style={{ gap: 10 }}>
            <span>当前 v{info?.version || '—'}</span>
            <div className="spacer" />
            <button className="btn" onClick={onCheckUpdate} disabled={checkBusy}>
              {checkBusy ? <span className="spin" /> : null} 检查更新
            </button>
          </div>
          {upDownloading ? (
            <div className="upd-progress-box" style={{ marginTop: 10 }}>
              <div className="upd-progress-head">
                <span>{upState.status === 'verifying' ? '正在校验更新包…' : '正在下载更新包…'}</span>
                <span>{Math.max(0, Math.min(100, Math.round(Number(upState.progress) || 0)))}%</span>
              </div>
              <div className="upd-progress-track">
                <div className="upd-progress-bar" style={{ width: Math.max(0, Math.min(100, Math.round(Number(upState.progress) || 0))) + '%' }} />
              </div>
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <span className="upd-progress-meta">
                  {Number(upState.received) > 0 ? `${formatUpdateBytes(upState.received)} / ${formatUpdateBytes(upState.total) || '未知大小'}` : '准备中…'}
                </span>
                <div className="spacer" />
                {typeof onCancelUpdate === 'function' ? (
                  <button className="btn ghost" onClick={onCancelUpdate}>取消下载</button>
                ) : null}
              </div>
            </div>
          ) : upReady ? (
            <div className="row" style={{ marginTop: 10, gap: 10 }}>
              <span style={{ color: 'var(--green)' }}>更新包已下载并通过校验（v{upState.version}）</span>
              <div className="spacer" />
              <button className="btn ghost" onClick={onShowUpdate}>查看并重启更新</button>
            </div>
          ) : updateInfo?.hasUpdate ? (
            <div className="row" style={{ marginTop: 10, gap: 10 }}>
              <span style={{ color: 'var(--gold)' }}>发现新版本 v{updateInfo.latest.version}</span>
              <div className="spacer" />
              <button className="btn ghost" onClick={onShowUpdate}>
                查看更新内容
              </button>
              <button className="btn primary" onClick={() => onDownloadUpdate && onDownloadUpdate()}>
                立即更新
              </button>
            </div>
          ) : updateInfo?.error ? null : updateInfo ? (
            <div className="hint" style={{ marginTop: 8 }}>
              已是最新版本
            </div>
          ) : (
            <div className="hint" style={{ marginTop: 8 }}>
              启动时自动检查一次，24 小时内不重复请求。发现新版本会提示更新内容，可在程序内下载校验后重启安装，不会静默强制重启。
            </div>
          )}
          {updateResult && updateResult.status === 'installed' && !hasAnyError ? (
            <div className="hint" style={{ marginTop: 8, color: 'var(--green)' }}>
              上次已自动安装更新 v{updateResult.version}。
            </div>
          ) : null}
          {hasAnyError ? (
            <div className="upd-error-box" style={{ marginTop: 10 }}>
              {errorKnown ? (
                <>
                  <div className="upd-error-title">{errorKnown.title}</div>
                  <div className="upd-error-reason">{errorKnown.reason}</div>
                  {errorKnown.solutions && errorKnown.solutions.length ? (
                    <ol className="upd-error-solutions">
                      {errorKnown.solutions.map((s, i) => <li key={i}>{s}</li>)}
                    </ol>
                  ) : null}
                </>
              ) : (
                <>
                  <div className="upd-error-title">{updateResult && updateResult.status === 'failed' && !upError && !updateInfo?.error ? '上次自动更新未完成' : '更新失败'}</div>
                  <div className="upd-error-reason">{errorMessage}。不影响正常使用，可重试或复制错误信息发给开发者。</div>
                </>
              )}
              <div className="upd-error-code mono">错误码 {errorCode}</div>
              <div className="upd-error-actions">
                <button className="btn ghost" onClick={copyUpdateError}>
                  {copiedUpdateError ? '已复制错误信息' : '复制错误信息'}
                </button>
                <button className="btn ghost" onClick={() => onOpenUpdateLog && onOpenUpdateLog()}>
                  打开更新日志
                </button>
                <button className="btn ghost" onClick={() => onCheckUpdate && onCheckUpdate()} disabled={checkBusy}>
                  重试检查
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <AiRulesPanel api={api} />

        <AiActionLog api={api} />

        <DiagnosticExport api={api} />

        {/* 说明 */}
        <div className="card">
          <h3>说明</h3>
          <div className="hint">
            · 全部数据来自本机客户端 LCU 的只读接口，不注入、不修改客户端文件、不代付下单。
            <br />
            · 价格与折扣属于可选模块：拿到就显示，拿不到自动降级为纯优先级排序。
            <br />
            · 战利品里的皮肤碎片不计入「已拥有」，避免误判。
          </div>
          {info ? (
            <div className="kv small" style={{ marginTop: 12 }}>
              <span className="k">版本</span>
              <span className="v">{info.version}</span>
              <span className="k">Electron</span>
              <span className="v">{info.electron}</span>
              <span className="k">数据目录</span>
              <span className="v mono" style={{ fontSize: 12 }}>
                {info.userData}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
