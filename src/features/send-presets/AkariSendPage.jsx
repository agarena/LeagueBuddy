import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CONTROLS_TEXT,
  CUSTOM_TEMPLATE_TEXT,
  FOOTER_TEXT,
  PRESET_TABS,
  PRESET_TARGETS,
  SETTINGS_TEXT,
} from './akariI18n.js'
import {
  DEFAULT_JUNGLE_OPTIONS,
  DEFAULT_PREMADE_OPTIONS,
  DEFAULT_RATING_OPTIONS,
  createInitialCustomItems,
  createInitialFixedItems,
} from './presetScripts.js'
import { ShortcutSelector, SettingsRow } from './ak/controls.jsx'
import { SendEnvContext } from './sendEnv.js'
import NativePresetPane from './ak/NativePanes.jsx'
import FixedTextPane from './ak/FixedTextPane.jsx'
import CustomTemplatePane from './ak/CustomTemplatePane.jsx'

function clone(v) {
  return JSON.parse(JSON.stringify(v))
}

function defaultOptionsState() {
  return {
    ratingPresetOptions: clone(DEFAULT_RATING_OPTIONS),
    junglePresetOptions: clone(DEFAULT_JUNGLE_OPTIONS),
    premadePresetOptions: clone(DEFAULT_PREMADE_OPTIONS),
    fixedTextPresetItems: createInitialFixedItems(),
    customTemplateItems: createInitialCustomItems(),
    customTemplateRiskNoticeShown: false,
    cancelShortcut: null,
    sendInterval: 65,
  }
}

const DEFAULT_CONTEXT = {
  gamePhase: 'other',
  canSend: false,
  nativeInput: { available: false, shortcutReason: '' },
  teams: [],
  selfPuuid: '',
  selection: { ratingPuuids: [], junglePuuids: [], premadeIndices: [], rosterKey: '' },
}

function unwrap(res) {
  if (res && typeof res === 'object' && 'ok' in res) {
    if (res.ok) return res.data
    const err = new Error(res.error || '操作失败')
    err.code = res.code
    throw err
  }
  return res
}

export default function AkariSendPage({ api, gamePhase: gamePhaseProp }) {
  const realApi = api || (typeof window !== 'undefined' ? window.lol : null)
  const initial = useMemo(defaultOptionsState, [])

  const [activeTab, setActiveTab] = useState('rating')
  const [ratingOptions, setRatingOptions] = useState(initial.ratingPresetOptions)
  const [jungleOptions, setJungleOptions] = useState(initial.junglePresetOptions)
  const [premadeOptions, setPremadeOptions] = useState(initial.premadePresetOptions)
  const [fixedItems, setFixedItems] = useState(initial.fixedTextPresetItems)
  const [customItems, setCustomItems] = useState(initial.customTemplateItems)
  const [lastErrors, setLastErrors] = useState({})
  const [riskNoticeShown, setRiskNoticeShown] = useState(initial.customTemplateRiskNoticeShown)
  const [cancelShortcut, setCancelShortcut] = useState(initial.cancelShortcut)
  const [sendInterval, setSendInterval] = useState(initial.sendInterval)
  const [context, setContext] = useState(DEFAULT_CONTEXT)
  const [toast, setToast] = useState(null)

  const toastTimerRef = useRef(null)
  const pendingWritesRef = useRef(0)
  const intervalTimerRef = useRef(null)
  const mountedRef = useRef(true)

  const gamePhase = gamePhaseProp || context.gamePhase || 'other'
  const canSend = !!context.canSend && ['lobby', 'champ-select', 'in-game'].includes(gamePhase)
  const selection = context.selection || DEFAULT_CONTEXT.selection
  const nativeInput = context.nativeInput || DEFAULT_CONTEXT.nativeInput

  const applyServerState = useCallback((s) => {
    if (!s || typeof s !== 'object') return
    if (s.ratingPresetOptions) setRatingOptions(s.ratingPresetOptions)
    if (s.junglePresetOptions) setJungleOptions(s.junglePresetOptions)
    if (s.premadePresetOptions) setPremadeOptions(s.premadePresetOptions)
    if (Array.isArray(s.fixedTextPresetItems)) setFixedItems(s.fixedTextPresetItems)
    if (Array.isArray(s.customTemplateItems)) setCustomItems(s.customTemplateItems)
    setRiskNoticeShown(!!s.customTemplateRiskNoticeShown)
    if ('cancelShortcut' in s) setCancelShortcut(s.cancelShortcut || null)
    if (typeof s.sendInterval === 'number') setSendInterval(s.sendInterval)
  }, [])

  const savePatch = useCallback((patch) => {
    if (!realApi || typeof realApi.sendPresetsUpdate !== 'function') return Promise.resolve(null)
    pendingWritesRef.current += 1
    return Promise.resolve(realApi.sendPresetsUpdate(patch))
      .then((res) => {
        const data = unwrap(res)
        if (data && pendingWritesRef.current === 1) applyServerState(data)
        return data
      })
      .catch((error) => {
        if (mountedRef.current) showToast(error?.message || '保存设置失败')
        return null
      })
      .finally(() => {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1)
      })
  }, [realApi, applyServerState])

  useEffect(() => {
    mountedRef.current = true
    if (!realApi || typeof realApi.sendPresetsGet !== 'function') {
      return () => { mountedRef.current = false }
    }

    const offCtx = typeof realApi.onSendPresetsContext === 'function'
      ? realApi.onSendPresetsContext((next) => { if (next) setContext((prev) => ({ ...prev, ...next })) })
      : null
    const offState = typeof realApi.onSendPresetsState === 'function'
      ? realApi.onSendPresetsState((payload) => {
        if (payload && payload.state && pendingWritesRef.current === 0) applyServerState(payload.state)
      })
      : null
    const offErrors = typeof realApi.onSendPresetsErrors === 'function'
      ? realApi.onSendPresetsErrors((errors) => setLastErrors(errors || {}))
      : null

    Promise.resolve(realApi.sendPresetsGet())
      .then(unwrap)
      .then((data) => {
        if (!mountedRef.current || !data) return
        if (data.state) applyServerState(data.state)
        if (data.context) setContext((prev) => ({ ...prev, ...data.context }))
        if (data.lastErrors) setLastErrors(data.lastErrors)
      })
      .catch((error) => {
        if (mountedRef.current) showToast(error?.message || '读取发送预设配置失败')
      })

    const onFocus = () => {
      if (typeof realApi.sendPresetsRefresh === 'function') {
        Promise.resolve(realApi.sendPresetsRefresh())
          .then(unwrap)
          .then((next) => { if (mountedRef.current && next) setContext((prev) => ({ ...prev, ...next })) })
          .catch(() => {})
      }
    }
    window.addEventListener('focus', onFocus)

    return () => {
      mountedRef.current = false
      window.removeEventListener('focus', onFocus)
      if (typeof offCtx === 'function') offCtx()
      if (typeof offState === 'function') offState()
      if (typeof offErrors === 'function') offErrors()
      if (intervalTimerRef.current) clearTimeout(intervalTimerRef.current)
    }
  }, [realApi, applyServerState])

  const showToast = useCallback((text) => {
    if (!text) return
    setToast({ text })
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => { if (mountedRef.current) setToast(null) }, 2600)
  }, [])

  const sendTargetLabel = useCallback((targetId) => {
    return PRESET_TARGETS.find((t) => t.id === targetId)?.label || targetId
  }, [])

  // 原生三预设：在主进程组装真实战绩/打野时间线并生成与发送
  const handleNativeDryRun = useCallback(async (kind, targetId) => {
    if (!realApi?.sendPresetsDryRun) return []
    return unwrap(await realApi.sendPresetsDryRun({ kind, target: targetId }))
  }, [realApi])

  const handleNativeSend = useCallback((kind, presetLabel) => async (targetId) => {
    if (!realApi?.sendPresetsSend) return
    try {
      const res = unwrap(await realApi.sendPresetsSend({ kind, target: targetId }))
      if (res && !res.empty && res.ok && !res.cancelled) {
        showToast(CONTROLS_TEXT.sendSucceeded(presetLabel, sendTargetLabel(targetId)))
      }
    } catch (error) {
      showToast(error?.message || '发送失败')
    }
  }, [realApi, sendTargetLabel, showToast])

  // 高级模式脚本：主进程 vm 沙盒执行（dryRun 返回预览，send 执行已保存脚本并发送）
  const handleDryRunScript = useCallback(async (id, targetId) => {
    if (!realApi?.sendPresetsDryRun) return { ok: false }
    try {
      const lines = unwrap(await realApi.sendPresetsDryRun({ kind: 'custom', id, target: targetId }))
      setLastErrors((m) => { const next = { ...m }; delete next[id]; return next })
      return { ok: true, lines }
    } catch {
      return { ok: false }
    }
  }, [realApi])

  const handleRunSendScript = useCallback(async (id, targetId) => {
    if (!realApi?.sendPresetsSend) return false
    try {
      const res = unwrap(await realApi.sendPresetsSend({ kind: 'custom', id, target: targetId }))
      setLastErrors((m) => { const next = { ...m }; delete next[id]; return next })
      const label = customItems.find((it) => it.id === id)?.title.trim() || CUSTOM_TEMPLATE_TEXT.unnamed
      if (res && !res.empty && res.ok && !res.cancelled) {
        showToast(CONTROLS_TEXT.sendSucceeded(label, sendTargetLabel(targetId)))
      }
      return true
    } catch {
      // 错误红点由主进程 send-presets:errors 推送更新
      return false
    }
  }, [realApi, customItems, sendTargetLabel, showToast])

  // 固定文案：已保存内容发送
  const handleFixedSend = useCallback(async (lines, done, fixedId) => {
    if (!realApi?.sendPresetsSend) return
    try {
      const res = unwrap(await realApi.sendPresetsSend({ kind: 'fixed', id: fixedId }))
      if (res && !res.empty && res.ok && !res.cancelled) {
        if (done) done()
      }
    } catch (error) {
      showToast(error?.message || '发送失败')
    }
  }, [realApi, showToast])

  const updateSelection = useCallback((key, nextValue) => {
    setContext((prev) => ({
      ...prev,
      selection: { ...prev.selection, [key]: nextValue },
    }))
    savePatch({ selection: { ...selection, [key]: nextValue, rosterKey: selection.rosterKey || context.selection?.rosterKey || '' } })
  }, [context.selection, savePatch, selection])

  const updatePresetOptions = useCallback((kind, patch) => {
    if (kind === 'rating') {
      const next = { ...ratingOptions, ...patch }
      setRatingOptions(next)
      savePatch({ ratingPresetOptions: next })
    } else if (kind === 'jungle') {
      const next = { ...jungleOptions, ...patch }
      setJungleOptions(next)
      savePatch({ junglePresetOptions: next })
    } else {
      const next = { ...premadeOptions, ...patch }
      setPremadeOptions(next)
      savePatch({ premadePresetOptions: next })
    }
  }, [ratingOptions, jungleOptions, premadeOptions, savePatch])

  const occupiedMap = useMemo(() => {
    const map = {}
    const add = (combo, targetId) => { if (combo) map[combo] = { targetId, reserved: false } }
    for (const r of ['Alt+F4', 'Ctrl+Shift+R', 'Ctrl+Shift+I']) map[r] = { targetId: '__reserved__', reserved: true }
    add(cancelShortcut, 'cancel-shortcut')
    for (const [prefix, opts] of [['rating', ratingOptions], ['jungle', jungleOptions], ['premade', premadeOptions]]) {
      for (const t of PRESET_TARGETS) add(opts.targetShortcuts?.[t.id], `${prefix}-${t.id}`)
    }
    for (const it of fixedItems) add(it.shortcut, `fixed-${it.id}`)
    for (const it of customItems) {
      for (const t of PRESET_TARGETS) add(it.targetShortcuts?.[t.id], `custom-${it.id}-${t.id}`)
    }
    return map
  }, [cancelShortcut, customItems, fixedItems, jungleOptions, premadeOptions, ratingOptions])

  const sendEnv = useMemo(() => ({
    shortcutUnavailableReason: nativeInput.available ? '' : (nativeInput.shortcutReason || ''),
    inGameNativeReason: nativeInput.available ? '' : (nativeInput.shortcutReason || ''),
  }), [nativeInput.available, nativeInput.shortcutReason])

  const fixedSelection = selection.ratingPuuids || []

  return (
    <SendEnvContext.Provider value={sendEnv}>
      <div className="ak-page">
        <section className="ak-settings-section">
          <header className="ak-section-header"><span className="ak-section-title">{SETTINGS_TEXT.presetsTitle}</span></header>

          <div className="ak-section-body ak-presets-body">
            <div className="ak-presets-shell">
              <nav className="ak-vertical-tabs" aria-label="预设分类">
                {PRESET_TABS.slice(0, 4).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    className={'ak-vtab' + (activeTab === tab.key ? ' is-active' : '')}
                    onClick={() => setActiveTab(tab.key)}
                  >{tab.label}</button>
                ))}
                <div className="ak-vtab-divider" />
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'advanced'}
                  className={'ak-vtab' + (activeTab === 'advanced' ? ' is-active' : '')}
                  onClick={() => setActiveTab('advanced')}
                >高级模式</button>
              </nav>

              <div className="ak-tab-content" role="tabpanel">
                {activeTab === 'rating' || activeTab === 'jungle' || activeTab === 'premade' ? (
                  <NativePresetPane
                    key={activeTab}
                    kind={activeTab}
                    options={activeTab === 'rating' ? ratingOptions : activeTab === 'jungle' ? jungleOptions : premadeOptions}
                    onUpdateOptions={(patch) => updatePresetOptions(activeTab, patch)}
                    gamePhase={gamePhase}
                    canSend={canSend}
                    teams={context.teams || []}
                    selectedPuuids={activeTab === 'jungle' ? (selection.junglePuuids || []) : fixedSelection}
                    onSelectedPuuidsChange={(next) => updateSelection(activeTab === 'jungle' ? 'junglePuuids' : 'ratingPuuids', next)}
                    selectedIndices={selection.premadeIndices || []}
                    onSelectedIndicesChange={(next) => updateSelection('premadeIndices', next)}
                    occupiedMap={occupiedMap}
                    onDryRunLines={(targetId) => handleNativeDryRun(activeTab, targetId)}
                    onSendTarget={handleNativeSend(activeTab, activeTab === 'rating' ? '表现评分' : activeTab === 'jungle' ? '打野偏好' : '组队状况')}
                    onToast={showToast}
                  />
                ) : null}

                {activeTab === 'fixed' ? (
                  <FixedTextPane
                    items={fixedItems}
                    onChangeItems={(next) => {
                      setFixedItems(next)
                      savePatch({ fixedTextPresetItems: next })
                    }}
                    gamePhase={gamePhase}
                    canSend={canSend}
                    occupiedMap={occupiedMap}
                    onSendLines={(lines, done, id) => handleFixedSend(lines, done, id)}
                    onToast={showToast}
                  />
                ) : null}

                {activeTab === 'advanced' ? (
                  <CustomTemplatePane
                    items={customItems}
                    onChangeItems={(next) => {
                      setCustomItems(next)
                      savePatch({ customTemplateItems: next })
                    }}
                    gamePhase={gamePhase}
                    canSend={canSend}
                    occupiedMap={occupiedMap}
                    onDryRunScript={handleDryRunScript}
                    onRunSendScript={handleRunSendScript}
                    onToast={showToast}
                    lastErrors={lastErrors}
                    setLastErrors={setLastErrors}
                    riskNoticeShown={riskNoticeShown}
                    onMarkRiskNoticeShown={() => {
                      setRiskNoticeShown(true)
                      savePatch({ customTemplateRiskNoticeShown: true })
                    }}
                  />
                ) : null}
              </div>
            </div>
          </div>

          <footer className="ak-section-footer">
            {sendEnv.shortcutUnavailableReason ? (
              <div className="ak-footer-warn">{`当前「快捷键」不可用，${sendEnv.shortcutUnavailableReason}。`}</div>
            ) : null}
            {FOOTER_TEXT.map((line) => <div key={line}>{line}</div>)}
          </footer>
        </section>

        <section className="ak-settings-section ak-mt-4">
          <header className="ak-section-header"><span className="ak-section-title">{SETTINGS_TEXT.settingsTitle}</span></header>
          <div className="ak-section-body">
            <div className="ak-settings-inner-pad">
              <SettingsRow label={SETTINGS_TEXT.cancelLabel} labelDescription={SETTINGS_TEXT.cancelDesc} labelWidth={260} gap={48} noXPadding={false}>
                <ShortcutSelector
                  shortcutId={cancelShortcut}
                  targetId="cancel-shortcut"
                  occupiedMap={occupiedMap}
                  onChange={(id) => { setCancelShortcut(id); savePatch({ cancelShortcut: id }) }}
                />
              </SettingsRow>
              <SettingsRow label={SETTINGS_TEXT.intervalLabel} labelDescription={SETTINGS_TEXT.intervalDesc} labelWidth={260} gap={48} noXPadding={false}>
                <input
                  type="number"
                  className="ak-input ak-number-input"
                  min={10}
                  max={3500}
                  step={15}
                  value={sendInterval}
                  aria-label="发送间隔 (ms)"
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    if (!Number.isFinite(v)) return
                    const next = Math.min(3500, Math.max(10, Math.round(v)))
                    setSendInterval(next)
                    if (intervalTimerRef.current) clearTimeout(intervalTimerRef.current)
                    intervalTimerRef.current = setTimeout(() => savePatch({ sendInterval: next }), 250)
                  }}
                />
              </SettingsRow>
            </div>
          </div>
        </section>
        {toast ? <div className="ak-message-toast" role="status">{toast.text}</div> : null}
      </div>
    </SendEnvContext.Provider>
  )
}
