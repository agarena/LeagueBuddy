import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ChatPage from './ChatPage.jsx'
import VoicePanel from './VoicePanel.jsx'
import CapsuleView from '../float/CapsuleView.jsx'
import HextechAssistant from './HextechAssistant.jsx'
import ChampionPicker from '../components/ChampionPicker.jsx'
import EventRulesEditor from '../components/EventRulesEditor.jsx'
import { useAppSettings, AUTO_PICK_BAN_MODES, DEFAULT_APP_SETTINGS, LOAD_COUNT_OPTIONS } from '../lib/settings.js'
import { buildBattlePreview } from '../lib/battlePreview.js'
import namesDoc from '../../data/champion-names.json'
import '../float/capsule.css'
import '../styles/battle.css'

const ROLES = [
  ['top', '上路'],
  ['jungle', '打野'],
  ['mid', '中路'],
  ['bottom', '下路'],
  ['utility', '辅助'],
]

const CHAMP_OPTIONS = Object.entries((namesDoc && namesDoc.names) || {})
  .map(([id, name]) => ({ id: Number(id), name }))
  .filter((c) => Number.isFinite(c.id) && c.name)
  .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))

const clone = (value) => JSON.parse(JSON.stringify(value))

function editableFromSettings(settings) {
  const src = settings || {}
  const cs = src.champSelect || {}
  const apb = src.autoPickBan || {}
  return {
    defaultLoadCount: Number(src.defaultLoadCount) || 50,
    champSelect: {
      overlayEnabled: cs.overlayEnabled !== false,
      showTeammates: cs.showTeammates !== false,
      showEnemies: cs.showEnemies !== false,
      showSide: cs.showSide !== false,
      showItems: cs.showItems !== false,
      showCommonChampions: cs.showCommonChampions !== false,
      inGameCapsule: cs.inGameCapsule !== false,
      suggestButton: cs.suggestButton !== false,
      sendSideHint: !!cs.sendSideHint,
    },
    autoPickBan: {
      enabled: !!apb.enabled,
      mode: apb.mode || 'just-show',
      pickDelayMs: Number(apb.pickDelayMs) || 0,
      banDelayMs: Number(apb.banDelayMs) || 0,
      picks: Object.fromEntries(ROLES.map(([role]) => [
        role,
        (Array.isArray(apb.picks && apb.picks[role]) ? apb.picks[role] : []).map(Number).filter(Boolean),
      ])),
      bans: Array.isArray(apb.bans) ? apb.bans.map(Number).filter(Boolean) : [],
    },
    automation: {
      autoAccept: !!(src.automation && src.automation.autoAccept),
      autoStartMatchmaking: !!(src.automation && src.automation.autoStartMatchmaking),
      autoReturnToLobby: !!(src.automation && src.automation.autoReturnToLobby),
      autoHonor: !!(src.automation && src.automation.autoHonor),
      autoReconnect: !!(src.automation && src.automation.autoReconnect),
    },
    inGameSend: {
      openChatKey: (src.inGameSend && src.inGameSend.openChatKey) || 'Enter',
      sendKey: (src.inGameSend && src.inGameSend.sendKey) || 'Enter',
      preOpenDelayMs: src.inGameSend && src.inGameSend.preOpenDelayMs != null ? Number(src.inGameSend.preOpenDelayMs) : 20,
      prePasteDelayMs: src.inGameSend && src.inGameSend.prePasteDelayMs != null ? Number(src.inGameSend.prePasteDelayMs) : 20,
      preSendDelayMs: src.inGameSend && src.inGameSend.preSendDelayMs != null ? Number(src.inGameSend.preSendDelayMs) : 100,
      lineIntervalMs: src.inGameSend && src.inGameSend.lineIntervalMs != null ? Number(src.inGameSend.lineIntervalMs) : 65,
      preferClipboardPaste: !!(src.inGameSend && src.inGameSend.preferClipboardPaste),
      blockKeyProtection: !(src.inGameSend && src.inGameSend.blockKeyProtection === false),
      channel: (src.inGameSend && src.inGameSend.channel) || 'team',
      tauntEnabled: !!(src.inGameSend && src.inGameSend.tauntEnabled),
    },
    voiceInput: {
      mode: (src.voiceInput && src.voiceInput.mode) || 'hold',
      channel: (src.voiceInput && src.voiceInput.channel) || 'current',
      hotkey: (src.voiceInput && src.voiceInput.hotkey) || 'CapsLock',
      autoSend: !(src.voiceInput && src.voiceInput.autoSend === false),
      hotkeyEnabled: !(src.voiceInput && src.voiceInput.hotkeyEnabled === false),
      hotwords: (src.voiceInput && src.voiceInput.hotwords) || '',
      processEnabled: !(src.voiceInput && src.voiceInput.processEnabled === false),
      filter: !(src.voiceInput && src.voiceInput.filter === false),
      recordsMode: (src.voiceInput && src.voiceInput.recordsMode) || 'capped',
      recordsMax: src.voiceInput && src.voiceInput.recordsMax != null ? Number(src.voiceInput.recordsMax) : 1000,
    },
    eventRules: {
      enabled: !!(src.eventRules && src.eventRules.enabled),
      rules: Array.isArray(src.eventRules && src.eventRules.rules)
        ? clone(src.eventRules.rules)
        : clone(DEFAULT_APP_SETTINGS.eventRules.rules),
    },
    clipRecorder: {
      enabled: !!(src.clipRecorder && src.clipRecorder.enabled),
      onPentakill: !(src.clipRecorder && src.clipRecorder.onPentakill === false),
      onDeath: !(src.clipRecorder && src.clipRecorder.onDeath === false),
      durationSec: src.clipRecorder && src.clipRecorder.durationSec != null ? Number(src.clipRecorder.durationSec) : 20,
    },
  }
}

function CfgSection({ index, title, hint, children }) {
  return (
    <section className="btx-section">
      <header>
        <span className="btx-index">{index}</span>
        <div><h3>{title}</h3><p>{hint}</p></div>
      </header>
      {children}
    </section>
  )
}

function CfgSwitch({ label, hint, checked, onChange }) {
  return (
    <label className="btx-row">
      <div className="btx-row-text"><b>{label}</b>{hint ? <span>{hint}</span> : null}</div>
      <span className="btx-switch">
        <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
        <i />
      </span>
    </label>
  )
}

function CfgField({ label, hint, children }) {
  return (
    <label className="btx-field">
      <span>{label}{hint ? <em>{hint}</em> : null}</span>
      {children}
    </label>
  )
}

function msToSec(ms) {
  return Math.round((Number(ms) || 0)) / 1000
}

function secToMs(sec) {
  return Math.max(0, Math.round((Number(sec) || 0) * 1000))
}

function SecondsInput({ valueMs, onChange, step = 0.1, max = 60 }) {
  return (
    <span className="btx-num">
      <input
        type="number"
        min="0"
        max={max}
        step={step}
        value={msToSec(valueMs)}
        onChange={(e) => onChange(secToMs(e.target.value))}
      />
      <i>秒</i>
    </span>
  )
}

export default function BattlePage({ visible = true }) {
  const { settings, updateSettings } = useAppSettings()
  const baselineRef = useRef(editableFromSettings(settings))
  const [draft, setDraft] = useState(() => editableFromSettings(settings))
  const [stage, setStage] = useState('select')
  const [previewExpanded, setPreviewExpanded] = useState(true)
  const [toolboxTab, setToolboxTab] = useState('presets')
  const [mode, setMode] = useState('assistant')
  const [saving, setSaving] = useState(false)
  const [toolBusy, setToolBusy] = useState('')
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const toastTimer = useRef(null)

  const baseline = useMemo(() => editableFromSettings(settings), [settings])
  const baselineJson = useMemo(() => JSON.stringify(baseline), [baseline])
  const draftJson = useMemo(() => JSON.stringify(draft), [draft])
  const dirty = draftJson !== baselineJson

  useEffect(() => {
    const prevBaseline = JSON.stringify(baselineRef.current)
    const next = editableFromSettings(settings)
    baselineRef.current = next
    if (draftJson === prevBaseline) setDraft(next)
  }, [settings, draftJson])

  useEffect(() => () => clearTimeout(toastTimer.current), [])

  const showToast = useCallback((text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2600)
  }, [])

  const patchSection = useCallback((section, values) => {
    setError('')
    setDraft((prev) => ({ ...prev, [section]: typeof values === 'function' ? values(prev[section]) : { ...prev[section], ...values } }))
  }, [])

  const patchField = useCallback((section, key, value) => {
    setError('')
    setDraft((prev) => ({ ...prev, [section]: { ...prev[section], [key]: value } }))
  }, [])

  const setLoadCount = (value) => {
    setError('')
    setDraft((prev) => ({ ...prev, defaultLoadCount: Number(value) || 50 }))
  }

  const setPicks = (role, list) => {
    setError('')
    setDraft((prev) => ({
      ...prev,
      autoPickBan: { ...prev.autoPickBan, picks: { ...(prev.autoPickBan.picks || {}), [role]: list } },
    }))
  }

  const setBans = (list) => {
    setError('')
    setDraft((prev) => ({ ...prev, autoPickBan: { ...prev.autoPickBan, bans: list } }))
  }

  const save = useCallback(async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const result = await updateSettings({
        defaultLoadCount: draft.defaultLoadCount,
        champSelect: draft.champSelect,
        autoPickBan: draft.autoPickBan,
        automation: draft.automation,
        inGameSend: draft.inGameSend,
        voiceInput: draft.voiceInput,
        eventRules: draft.eventRules,
        clipRecorder: draft.clipRecorder,
      })
      if (!result || result.ok === false) setError((result && result.error) || '保存失败')
      else showToast('已保存并应用到桌面胶囊')
    } catch (e) {
      setError((e && e.message) || '保存失败')
    } finally {
      setSaving(false)
    }
  }, [draft, saving, showToast, updateSettings])

  const resetDraft = () => {
    setError('')
    setDraft(editableFromSettings(DEFAULT_APP_SETTINGS))
  }

  const runTool = useCallback(async (type, label, okText) => {
    if (toolBusy) return
    const api = typeof window !== 'undefined' ? window.lol : null
    if (!api || typeof api.clientAction !== 'function') {
      showToast('客户端操作接口不可用')
      return
    }
    setToolBusy(type)
    try {
      const res = await api.clientAction({ type })
      const ok = !!(res && res.ok !== false && (!res.data || res.data.ok !== false))
      if (!ok) {
        const message = (res && res.error) || (res && res.data && res.data.error) || '操作失败'
        showToast(`${label}失败：${message}`)
        return
      }
      showToast(okText || `${label}成功`)
    } catch (e) {
      showToast(`${label}失败：${(e && e.message) || '操作失败'}`)
    } finally {
      setToolBusy('')
    }
  }, [toolBusy, showToast])

  const preview = useMemo(
    () => buildBattlePreview({ stage, limit: draft.defaultLoadCount, draft }),
    [stage, draft]
  )
  const cs = draft.champSelect
  const apb = draft.autoPickBan
  const flow = draft.automation
  const send = draft.inGameSend
  const voice = draft.voiceInput
  const er = draft.eventRules
  const clip = draft.clipRecorder
  const limit = draft.defaultLoadCount

  const capsuleVisible = stage === 'ingame'
    ? (cs.overlayEnabled !== false && cs.inGameCapsule !== false)
    : cs.overlayEnabled !== false

  const onToggleExpanded = useCallback((next) => setPreviewExpanded(!!next), [])
  const onToggleAutomation = useCallback((key, next) => {
    if (key === 'autoAccept') patchField('automation', 'autoAccept', next)
    else patchField('automation', 'autoStartMatchmaking', next)
  }, [patchField])
  const onSendPreview = useCallback((member) => {
    const primary = member.opgg && member.opgg.roles && member.opgg.roles[0]
    if (!primary) return
    showToast(`已发送建议：${member.championName}，${primary.roleLabel}${primary.tier || ''}，建议选择 ${(primary.counters || []).map((c) => c.name).join(' / ')}`)
  }, [showToast])

  return (
    <section className="battle-page" aria-label="对局助手配置">
      <div className="btx-modebar" role="tablist" aria-label="对局页模式">
        <button type="button" role="tab" aria-selected={mode === 'assistant'} className={mode === 'assistant' ? 'is-active' : ''} onClick={() => setMode('assistant')}>对局助手</button>
        <button type="button" role="tab" aria-selected={mode === 'hextech'} className={mode === 'hextech' ? 'is-active' : ''} onClick={() => setMode('hextech')}>海克斯大乱斗</button>
      </div>

      {mode === 'hextech' ? <HextechAssistant visible={visible} /> : (<>
      <header className="btx-head">
        <div className="btx-head-main">
          <div className="btx-eyebrow"><i /> MATCH ASSISTANT <em>//</em> CAPSULE CONFIG</div>
          <h1>对局助手配置</h1>
          <p className="btx-lede">左边是桌面胶囊的真实样子，点开就能试。右边改任何一项，左边立刻跟着变；只有点「保存并应用」，才会真正作用到游戏里的胶囊。</p>
        </div>
        <div className="btx-head-actions">
          <span className={'btx-dirty' + (dirty ? ' is-dirty' : '')}><i />{saving ? '保存中…' : (dirty ? '有未保存更改' : '已同步')}</span>
          <button type="button" className="btx-btn" onClick={resetDraft} disabled={saving}>恢复默认</button>
          <button type="button" className="btx-btn is-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : '保存并应用'}</button>
        </div>
      </header>

      {error ? <div className="btx-error" role="alert">{error}</div> : null}

      <div className="btx-workspace">
        <section className="btx-stage-panel">
          <div className="btx-stage-toolbar">
            <div className="btx-stage-title"><b>实时预览</b><span>点下面切换阶段，胶囊会跟着变</span></div>
            <div className="btx-stage-tabs" role="tablist" aria-label="对局阶段预览">
              {[['match', '匹配中'], ['select', '选人展开'], ['ingame', '对局中']].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={stage === key}
                  className={stage === key ? 'is-active' : ''}
                  onClick={() => { setStage(key); setPreviewExpanded(key !== 'match') }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="btx-stage-canvas">
            <div className="btx-stage-orbit" aria-hidden="true" />
            {capsuleVisible ? (
              <div className="btx-capsule-demo">
                <CapsuleView
                  preview
                  state={preview.state}
                  panel={preview.panel}
                  expanded={previewExpanded}
                  settings={preview.settings}
                  onToggleExpanded={onToggleExpanded}
                  onToggleAutomation={onToggleAutomation}
                  onSend={onSendPreview}
                />
              </div>
            ) : (
              <div className="btx-stage-off">
                <b>{stage === 'ingame' ? '对局中胶囊已关闭' : '桌面胶囊已关闭'}</b>
                <span>{stage === 'ingame' ? '在右侧打开「对局中保留胶囊」后，进入游戏仍会显示时间、比分与双方 10 人。' : '在右侧打开「桌面胶囊悬浮窗」后，匹配、选人与对局中都会显示这个小窗。'}</span>
              </div>
            )}
            <div className="btx-stage-note">胶囊会记住你拖动的位置 · 进入对局自动收起，展开看双方 10 人</div>
          </div>
        </section>

        <aside className="btx-config" aria-label="对局助手设置">
          <div className="btx-config-scroll">
            <CfgSection index="01" title="胶囊显示什么" hint="决定展开面板里出现哪些信息">
              <CfgSwitch label="桌面胶囊悬浮窗" hint="赛前、选人、对局中都显示这个小窗" checked={cs.overlayEnabled} onChange={(v) => patchField('champSelect', 'overlayEnabled', v)} />
              <CfgSwitch label="队友近期战绩" hint={`近 ${limit} 场几胜几负、常用位置、当前英雄表现`} checked={cs.showTeammates} onChange={(v) => patchField('champSelect', 'showTeammates', v)} />
              <CfgSwitch label="出装倾向" hint="只统计当前英雄对局，折算成 AD / AP / 肉" checked={cs.showItems} onChange={(v) => patchField('champSelect', 'showItems', v)} />
              <CfgSwitch label="常用英雄" hint={`展示近 ${limit} 场最常玩的几个英雄`} checked={cs.showCommonChampions} onChange={(v) => patchField('champSelect', 'showCommonChampions', v)} />
              <CfgSwitch label="敌方梯度与克制" hint="韩服 T 级、常用分路、三个克制英雄头像" checked={cs.showEnemies} onChange={(v) => patchField('champSelect', 'showEnemies', v)} />
              <CfgSwitch label="对局中保留胶囊" hint="收起只显示时间/比分/KDA，展开看双方 10 人" checked={cs.inGameCapsule} onChange={(v) => patchField('champSelect', 'inGameCapsule', v)} />
              <CfgSwitch label="显示我方阵营" hint="展开面板顶部标出蓝色方 / 红色方" checked={cs.showSide} onChange={(v) => patchField('champSelect', 'showSide', v)} />
            </CfgSection>

            <CfgSection index="02" title="赛前自动流程" hint="不用盯着客户端，自动完成这些动作">
              <CfgSwitch label="自动接受对局" hint="弹出「接受」时自动点，每局只点一次" checked={flow.autoAccept} onChange={(v) => patchField('automation', 'autoAccept', v)} />
              <CfgSwitch label="自动开始匹配" hint="只有自己是房主时才生效" checked={flow.autoStartMatchmaking} onChange={(v) => patchField('automation', 'autoStartMatchmaking', v)} />
              <CfgSwitch label="自动返回房间" hint="结算后自动点「再来一局」（有可点赞名单时先点赞再回）" checked={flow.autoReturnToLobby} onChange={(v) => patchField('automation', 'autoReturnToLobby', v)} />
              <CfgSwitch label="自动点赞" hint="结算时把点赞票投给队友（优先房间里的己方，其次其他己方与对手）" checked={flow.autoHonor} onChange={(v) => patchField('automation', 'autoHonor', v)} />
              <CfgSwitch label="断线自动重连" hint="对局断线进入「重新连接」10 秒后自动请求重连" checked={flow.autoReconnect} onChange={(v) => patchField('automation', 'autoReconnect', v)} />
            </CfgSection>

            <CfgSection index="03" title="预选与预搬" hint="照阿卡丽逻辑：亮出意向，到回合自动展示或锁定">
              <CfgSwitch label="开启自动预选 / 预搬" hint="没配置英雄时不会操作" checked={apb.enabled} onChange={(v) => patchField('autoPickBan', 'enabled', v)} />
              <div className="btx-field-block">
                <span className="btx-field-label">预选策略</span>
                <div className="btx-seg btx-seg-3">
                  {AUTO_PICK_BAN_MODES.map((item) => (
                    <button key={item.key} type="button" className={apb.mode === item.key ? 'is-active' : ''} title={item.hint} onClick={() => patchField('autoPickBan', 'mode', item.key)}>{item.label}</button>
                  ))}
                </div>
              </div>
              <div className="btx-grid2">
                <CfgField label="锁定延迟" hint="展示后等多久再锁">
                  <SecondsInput valueMs={apb.pickDelayMs} onChange={(ms) => patchField('autoPickBan', 'pickDelayMs', ms)} step={0.5} max={60} />
                </CfgField>
                <CfgField label="预搬延迟" hint="轮到预搬后等多久">
                  <SecondsInput valueMs={apb.banDelayMs} onChange={(ms) => patchField('autoPickBan', 'banDelayMs', ms)} step={0.5} max={60} />
                </CfgField>
              </div>
              <div className="btx-field-block">
                <span className="btx-field-label">分路预选 <em>搜索勾选，拖动标签排序，数量不限</em></span>
                <div className="btx-pick-lanes">
                  {ROLES.map(([role, label]) => (
                    <div key={role} className="btx-pick-lane">
                      <b>{label}</b>
                      <ChampionPicker
                        options={CHAMP_OPTIONS}
                        value={apb.picks?.[role] || []}
                        onChange={(list) => setPicks(role, list)}
                        addLabel="添加英雄"
                        emptyLabel="未配置预选"
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div className="btx-field-block">
                <span className="btx-field-label">预搬英雄 <em>搜索勾选，拖动标签排序，数量不限</em></span>
                <ChampionPicker
                  options={CHAMP_OPTIONS}
                  value={apb.bans || []}
                  onChange={setBans}
                  addLabel="添加预搬英雄"
                  searchPlaceholder="搜索要预搬的英雄"
                  emptyLabel="未配置预搬"
                />
              </div>
              <p className="btx-note">等待时间取「配置延迟」「剩余时间」的较小值，绝不超过倒计时结束；动作变化或阶段切走立即取消。</p>
            </CfgSection>

            <CfgSection index="04" title="喊话与语音" hint="选人建议、快捷喊话、嘲讽和语音输入">
              <CfgSwitch label="敌方「发送建议」按钮" hint="点一下把克制建议发到选人聊天框" checked={cs.suggestButton} onChange={(v) => patchField('champSelect', 'suggestButton', v)} />
              <CfgSwitch label="选人阵营提示" hint="进入选人后发一次蓝方/红方说明" checked={cs.sendSideHint} onChange={(v) => patchField('champSelect', 'sendSideHint', v)} />
              <CfgSwitch label="英雄嘲讽 Ctrl+1~5" hint="对局中在所有人聊天发当前英雄台词" checked={send.tauntEnabled} onChange={(v) => patchField('inGameSend', 'tauntEnabled', v)} />
              <CfgSwitch label="全局语音热键" hint={`默认 ${voice.hotkey || 'CapsLock'}，按住说话，识别完成后自动发送`} checked={voice.hotkeyEnabled} onChange={(v) => patchField('voiceInput', 'hotkeyEnabled', v)} />
              <details className="btx-details">
                <summary>游戏内发送时序（高级）</summary>
                <div className="btx-grid2">
                  <CfgField label="默认频道">
                    <select className="btx-select" value={send.channel} onChange={(e) => patchField('inGameSend', 'channel', e.target.value)}>
                      <option value="team">队伍</option>
                      <option value="all">所有人（Shift+Enter）</option>
                    </select>
                  </CfgField>
                  <CfgField label="粘贴方式">
                    <select className="btx-select" value={send.preferClipboardPaste ? 'clip' : 'unicode'} onChange={(e) => patchField('inGameSend', 'preferClipboardPaste', e.target.value === 'clip')}>
                      <option value="unicode">逐字 Unicode 输入</option>
                      <option value="clip">剪贴板粘贴</option>
                    </select>
                  </CfgField>
                  <CfgField label="开聊键">
                    <input className="btx-input" type="text" value={send.openChatKey} onChange={(e) => patchField('inGameSend', 'openChatKey', e.target.value)} />
                  </CfgField>
                  <CfgField label="发送键">
                    <input className="btx-input" type="text" value={send.sendKey} onChange={(e) => patchField('inGameSend', 'sendKey', e.target.value)} />
                  </CfgField>
                  <CfgField label="打开聊天框等待">
                    <SecondsInput valueMs={send.preOpenDelayMs} onChange={(ms) => patchField('inGameSend', 'preOpenDelayMs', ms)} step={0.01} max={5} />
                  </CfgField>
                  <CfgField label="粘贴前等待">
                    <SecondsInput valueMs={send.prePasteDelayMs} onChange={(ms) => patchField('inGameSend', 'prePasteDelayMs', ms)} step={0.01} max={5} />
                  </CfgField>
                  <CfgField label="发送前等待">
                    <SecondsInput valueMs={send.preSendDelayMs} onChange={(ms) => patchField('inGameSend', 'preSendDelayMs', ms)} step={0.01} max={5} />
                  </CfgField>
                  <CfgField label="每条间隔">
                    <SecondsInput valueMs={send.lineIntervalMs} onChange={(ms) => patchField('inGameSend', 'lineIntervalMs', ms)} step={0.01} max={2} />
                  </CfgField>
                </div>
                <CfgSwitch label="挡键保护" hint="发送文字期间短暂吞掉误按的按键，避免误触技能" checked={send.blockKeyProtection} onChange={(v) => patchField('inGameSend', 'blockKeyProtection', v)} />
              </details>
              <details className="btx-details">
                <summary>语音输入设置</summary>
                <div className="btx-grid2">
                  <CfgField label="说话方式">
                    <select className="btx-select" value={voice.mode} onChange={(e) => patchField('voiceInput', 'mode', e.target.value)}>
                      <option value="hold">按住说话</option>
                      <option value="auto">自动：点一下说一句</option>
                      <option value="sentence">说一句就走</option>
                      <option value="recorder">录音笔</option>
                      <option value="always">一直听</option>
                    </select>
                  </CfgField>
                  <CfgField label="发到哪个频道">
                    <select className="btx-select" value={voice.channel} onChange={(e) => patchField('voiceInput', 'channel', e.target.value)}>
                      <option value="current">照选的频道</option>
                      <option value="team">队伍</option>
                      <option value="all">所有人</option>
                    </select>
                  </CfgField>
                  <CfgField label="说话热键" hint="CapsLock / F8 等">
                    <input className="btx-input" type="text" value={voice.hotkey} onChange={(e) => patchField('voiceInput', 'hotkey', e.target.value)} />
                  </CfgField>
                  <CfgField label="识别记录">
                    <select className="btx-select" value={voice.recordsMode} onChange={(e) => patchField('voiceInput', 'recordsMode', e.target.value)}>
                      <option value="capped">保留最近几条</option>
                      <option value="all">全部保留</option>
                      <option value="off">不记录</option>
                    </select>
                  </CfgField>
                  <CfgField label="保留最近">
                    <span className="btx-num"><input type="number" min="1" max="100000" value={voice.recordsMax} onChange={(e) => patchField('voiceInput', 'recordsMax', Number(e.target.value) || 1)} /><i>条</i></span>
                  </CfgField>
                </div>
                <CfgSwitch label="识别完自动发送" hint="按住说话 / 自动 / 说一句就走 / 一直听识别完成后直接发出去；录音笔模式仍先看文字" checked={voice.autoSend} onChange={(v) => patchField('voiceInput', 'autoSend', v)} />
                <CfgSwitch label="文字处理" hint="发之前按下面开关处理，并记一条识别记录" checked={voice.processEnabled} onChange={(v) => patchField('voiceInput', 'processEnabled', v)} />
                <CfgSwitch label="屏蔽词" hint="替换为内置英雄联盟友好用语表" checked={voice.filter} onChange={(v) => patchField('voiceInput', 'filter', v)} />
                <CfgField label="自定义热词" hint="每行一个，连同内置术语一起送给识别器">
                  <textarea className="btx-textarea" rows={3} value={voice.hotwords} onChange={(e) => patchField('voiceInput', 'hotwords', e.target.value)} placeholder="例如：德莱文&#10;永恩&#10;海克斯闪现" />
                </CfgField>
              </details>
            </CfgSection>

            <CfgSection index="05" title="局内事件提醒（个性化规则）" hint="本地事件监听：听牌龙、单杀、关注玩家阵亡，命中后弹提醒 / 发消息 / 发问号">
              <CfgSwitch label="开启局内事件提醒" hint="总开关；规则里可单独启用或停用，保存后生效" checked={er.enabled} onChange={(v) => patchField('eventRules', 'enabled', v)} />
              <EventRulesEditor
                rules={er.rules}
                champOptions={CHAMP_OPTIONS}
                onChange={(rules) => { setError(''); setDraft((prev) => ({ ...prev, eventRules: { ...prev.eventRules, rules } })) }}
              />
            </CfgSection>

            <CfgSection index="06" title="五杀 / 死亡紧急录制" hint="拿到五杀或自己阵亡时，自动录一段游戏画面存到本地">
              <CfgSwitch label="开启紧急录制" hint="录制游戏窗口画面（无声音），保存为 webm" checked={clip.enabled} onChange={(v) => patchField('clipRecorder', 'enabled', v)} />
              <CfgSwitch label="拿到五杀时录制" hint="局内事件流检测到自己五杀触发" checked={clip.onPentakill} onChange={(v) => patchField('clipRecorder', 'onPentakill', v)} />
              <CfgSwitch label="自己阵亡时录制" hint="自己从存活变为阵亡时触发" checked={clip.onDeath} onChange={(v) => patchField('clipRecorder', 'onDeath', v)} />
              <CfgField label="录制时长" hint="默认 20 秒，5-120 秒">
                <span className="btx-num"><input type="number" min="5" max="120" value={clip.durationSec} onChange={(e) => patchField('clipRecorder', 'durationSec', Math.min(120, Math.max(5, Number(e.target.value) || 20)))} /><i>秒</i></span>
              </CfgField>
              <p className="btx-note">片段存在用户数据目录的 clips 文件夹里；录制中再次触发会延长本次录制。录制失败会在主界面弹出提示。</p>
              <div className="btx-rule-add">
                <button
                  type="button"
                  className="btx-btn"
                  onClick={async () => {
                    try {
                      const res = await window.lol?.clipOpenFolder?.()
                      const ok = !!(res && res.ok !== false && (!res.data || res.data.ok !== false))
                      showToast(ok ? '已打开片段文件夹' : '打开片段文件夹失败')
                    } catch {
                      showToast('打开片段文件夹失败')
                    }
                  }}
                >打开片段文件夹</button>
              </div>
            </CfgSection>

            <CfgSection index="07" title="数据口径" hint="队友与对局中面板看多少场">
              <div className="btx-field-block">
                <span className="btx-field-label">默认加载局数</span>
                <div className="btx-seg btx-seg-4">
                  {LOAD_COUNT_OPTIONS.map((n) => (
                    <button key={n} type="button" className={limit === n ? 'is-active' : ''} onClick={() => setLoadCount(n)}>{n}</button>
                  ))}
                </div>
                <p className="btx-note">选人面板、对局中面板、战绩页、总览统一使用这个数字。</p>
              </div>
            </CfgSection>

            <CfgSection index="08" title="进行时应急工具" hint="照搬阿卡丽「进行时」工具：客户端卡住时强制退出结算页面、退出房间或选人秒退">
              <p className="btx-note">按钮只在对应阶段生效（结算页 / 房间 / 选人），其它阶段点击会直接提示原因，不会发出请求。选人秒退视同主动退出选人，可能触发客户端的队列惩罚。</p>
              <div className="btx-rule-add">
                <button type="button" className="btx-btn" disabled={!!toolBusy} onClick={() => runTool('playAgain', '退出结算页面', '已请求退出结算页面（回到房间）')}>
                  {toolBusy === 'playAgain' ? '处理中…' : '退出结算页面'}
                </button>
                <button type="button" className="btx-btn" disabled={!!toolBusy} onClick={() => runTool('lobby:leave', '退出房间', '已退出当前房间')}>
                  {toolBusy === 'lobby:leave' ? '处理中…' : '退出房间'}
                </button>
                <button type="button" className="btx-btn" disabled={!!toolBusy} onClick={() => runTool('champSelect:dodge', '选人秒退', '已退出当前选人')}>
                  {toolBusy === 'champSelect:dodge' ? '处理中…' : '选人秒退'}
                </button>
              </div>
            </CfgSection>

          </div>
        </aside>
      </div>

      <section className="btx-toolbox">
        <header className="btx-toolbox-head">
          <div>
            <h2>喊话与语音工作台</h2>
            <p>预设喊话、全局快捷键、语音识别与发送记录。这里的操作随点随存，不跟随上面的「保存并应用」。</p>
          </div>
          <div className="btx-toolbox-tabs" role="tablist" aria-label="喊话与语音工具">
            <button type="button" role="tab" aria-selected={toolboxTab === 'presets'} className={toolboxTab === 'presets' ? 'is-active' : ''} onClick={() => setToolboxTab('presets')}>预设喊话</button>
            <button type="button" role="tab" aria-selected={toolboxTab === 'voice'} className={toolboxTab === 'voice' ? 'is-active' : ''} onClick={() => setToolboxTab('voice')}>语音识别</button>
          </div>
        </header>
        <div className="btx-toolbox-body">
          {toolboxTab === 'presets' ? <ChatPage visible={visible} embedded /> : null}
          <VoicePanel hidden={!(visible && toolboxTab === 'voice')} />
        </div>
      </section>

      {toast ? <div className="btx-toast" role="status">{toast}</div> : null}
      </>)}
    </section>
  )
}
