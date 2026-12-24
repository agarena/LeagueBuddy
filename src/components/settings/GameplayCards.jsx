// 设置抽屉里的对局增强卡片：自动化开关、局内事件提醒规则、五杀/死亡紧急录制、进行时应急工具。
// 从 BattlePage 拆出来接到「设置」里，让这些功能在主导航中真正可达。
import { useEffect, useMemo, useState } from 'react'
import EventRulesEditor from '../EventRulesEditor.jsx'
import defaultEventRules from '../../../data/event-rules-default.json'
import '../../styles/battle.css'
import namesDoc from '../../../data/champion-names.json'

const clone = (value) => JSON.parse(JSON.stringify(value))

const CHAMP_OPTIONS = Object.entries((namesDoc && namesDoc.names) || {})
  .map(([id, name]) => ({ id: Number(id), name }))
  .filter((c) => Number.isFinite(c.id) && c.name)
  .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))

const AUTOMATION_ITEMS = [
  ['autoAccept', '自动接受对局', '匹配成功弹出「接受」时自动点（延迟在下方设置）'],
  ['autoStartMatchmaking', '自动开始匹配', '自己是房主且队伍就绪后自动开始匹配'],
  ['autoReturnToLobby', '结算后自动返回房间', '结算后自动点「再来一局」，有可点赞名单时先点赞再回'],
  ['autoHonor', '结算自动点赞', '把点赞票投给队友（优先房间内己方，其次其他己方与对手）'],
  ['autoReconnect', '断线自动重连', '对局断线进入「重新连接」10 秒后自动请求重连'],
]

function rulesEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

export default function GameplayCards({ api, settings, updateSettings }) {
  const automation = settings.automation || {}
  const clip = settings.clipRecorder || { enabled: false, onPentakill: true, onDeath: true, durationSec: 20 }
  const savedEventRules = useMemo(() => ({
    enabled: !!(settings.eventRules && settings.eventRules.enabled),
    rules: clone(settings.eventRules && Array.isArray(settings.eventRules.rules) ? settings.eventRules.rules : defaultEventRules.rules),
  }), [settings.eventRules])
  const [rulesDraft, setRulesDraft] = useState(() => clone(savedEventRules))
  const [rulesDirty, setRulesDirty] = useState(false)
  const [rulesNotice, setRulesNotice] = useState('')
  const [autoNotice, setAutoNotice] = useState('')
  const [clipNotice, setClipNotice] = useState('')
  const [toolNotice, setToolNotice] = useState('')
  const [toolBusy, setToolBusy] = useState('')

  useEffect(() => {
    if (!rulesDirty) setRulesDraft(clone(savedEventRules))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedEventRules])

  const saveRules = async (next, okText) => {
    const value = next || rulesDraft
    setRulesNotice('')
    const res = await updateSettings({ eventRules: { enabled: !!value.enabled, rules: value.rules } })
    if (res && res.ok === false) {
      setRulesNotice(res.error || '保存失败')
      return false
    }
    setRulesDirty(false)
    setRulesNotice(okText || `已保存 ${value.rules.length} 条规则`)
    return true
  }

  const toggleEventRules = async (enabled) => {
    const next = { ...rulesDraft, enabled }
    setRulesDraft(next)
    await saveRules(next, enabled ? '已开启局内事件提醒' : '已关闭局内事件提醒')
  }

  const resetRules = async () => {
    const next = { enabled: rulesDraft.enabled, rules: clone(defaultEventRules.rules) }
    setRulesDraft(next)
    setRulesDirty(false)
    await saveRules(next, '已恢复默认规则')
  }

  const toggleAutomation = async (key, value) => {
    setAutoNotice('')
    const res = await updateSettings({ automation: { ...automation, [key]: value } })
    if (res && res.ok === false) setAutoNotice(res.error || '保存失败')
  }

  const patchClip = async (patch, okText) => {
    setClipNotice('')
    const res = await updateSettings({ clipRecorder: { ...clip, ...patch } })
    if (res && res.ok === false) {
      setClipNotice(res.error || '保存失败')
      return
    }
    if (okText) setClipNotice(okText)
  }

  const openClipFolder = async () => {
    try {
      const target = api && typeof api.clipOpenFolder === 'function' ? api : (typeof window !== 'undefined' ? window.lol : null)
      const res = target && typeof target.clipOpenFolder === 'function' ? await target.clipOpenFolder() : null
      const ok = !!(res && res.ok !== false && (!res.data || res.data.ok !== false))
      setClipNotice(ok ? '已打开片段文件夹' : '打开片段文件夹失败')
    } catch {
      setClipNotice('打开片段文件夹失败')
    }
  }

  const runTool = async (type, label, okText) => {
    if (toolBusy) return
    const target = api && typeof api.clientAction === 'function' ? api : (typeof window !== 'undefined' ? window.lol : null)
    if (!target || typeof target.clientAction !== 'function') {
      setToolNotice('客户端操作接口不可用')
      return
    }
    setToolBusy(type)
    setToolNotice('')
    try {
      const res = await target.clientAction({ type })
      const ok = !!(res && res.ok !== false && (!res.data || res.data.ok !== false))
      if (!ok) {
        const message = (res && res.error) || (res && res.data && res.data.error) || '操作失败'
        setToolNotice(`${label}失败：${message}`)
        return
      }
      setToolNotice(okText || `${label}成功`)
    } catch (error) {
      setToolNotice(`${label}失败：${(error && error.message) || '操作失败'}`)
    } finally {
      setToolBusy('')
    }
  }

  const clipDuration = Number(clip.durationSec) || 20

  return (
    <>
      {/* 自动化开关 */}
      <div className="card">
        <h3>赛前与结算自动化开关</h3>
        {AUTOMATION_ITEMS.map(([key, label, hint]) => (
          <div className="row" key={key} style={{ gap: 10, alignItems: 'center', marginTop: 8 }}>
            <label className="switch">
              <input type="checkbox" checked={!!automation[key]} onChange={(e) => toggleAutomation(key, e.target.checked)} />
              <span className="track" />
            </label>
            <div style={{ minWidth: 0 }}>
              <div>{label}</div>
              <div className="hint" style={{ marginTop: 2 }}>{hint}</div>
            </div>
          </div>
        ))}
        {autoNotice ? <div className="hint" style={{ marginTop: 8, color: 'var(--red)' }}>{autoNotice}</div> : null}
      </div>

      {/* 局内事件提醒 */}
      <div className="card">
        <h3>局内事件提醒（个性化规则）</h3>
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <label className="switch">
            <input type="checkbox" checked={!!rulesDraft.enabled} onChange={(e) => toggleEventRules(e.target.checked)} />
            <span className="track" />
          </label>
          <span>{rulesDraft.enabled ? '已开启：命中规则时提醒 / 自动发言 / 标记存活状态' : '已关闭：规则不会触发'}</span>
        </div>
        <div className="hint" style={{ marginTop: 6 }}>
          本地事件监听（每秒读取局内数据）：内置敌方听牌龙倒计时、上单被单杀安抚、关注玩家阵亡；规则 JSON 可让 AI 按格式生成后粘贴回来。规则默认关闭，开启后保存生效。
        </div>
        <div className="battle-page btx-embed">
          <EventRulesEditor
            rules={rulesDraft.rules}
            champOptions={CHAMP_OPTIONS}
            onChange={(rules) => {
              setRulesDirty(true)
              setRulesNotice('')
              setRulesDraft((prev) => ({ ...prev, rules }))
            }}
          />
        </div>
        <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
          <button type="button" className="btn primary" onClick={() => saveRules()} disabled={rulesEqual(rulesDraft, savedEventRules)}>保存事件规则</button>
          <button type="button" className="btn" onClick={resetRules}>恢复默认规则</button>
          {rulesNotice ? <span className="hint" style={{ color: 'var(--green)' }}>{rulesNotice}</span> : null}
        </div>
      </div>

      {/* 紧急录制 */}
      <div className="card">
        <h3>五杀 / 死亡紧急录制</h3>
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <label className="switch">
            <input type="checkbox" checked={!!clip.enabled} onChange={(e) => patchClip({ enabled: e.target.checked })} />
            <span className="track" />
          </label>
          <span>{clip.enabled ? '已开启：拿到五杀或自己阵亡时自动录一段游戏画面（无声音）' : '已关闭'}</span>
        </div>
        <div className="row" style={{ gap: 16, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
            <label className="switch">
              <input type="checkbox" checked={clip.onPentakill !== false} onChange={(e) => patchClip({ onPentakill: e.target.checked })} />
              <span className="track" />
            </label>
            拿到五杀时录制
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
            <label className="switch">
              <input type="checkbox" checked={clip.onDeath !== false} onChange={(e) => patchClip({ onDeath: e.target.checked })} />
              <span className="track" />
            </label>
            自己阵亡时录制
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <label htmlFor="clip-duration" className="muted">时长</label>
            <input
              id="clip-duration"
              type="number"
              className="input"
              min="5"
              max="120"
              defaultValue={clipDuration}
              key={`clip-${clipDuration}`}
              onBlur={(e) => patchClip({ durationSec: Math.min(120, Math.max(5, Math.round(Number(e.target.value) || 20))) }, '录制时长已保存')}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              style={{ width: 78 }}
              aria-label="紧急录制时长（秒）"
            />
            <span className="muted">秒（5–120，默认 20）</span>
          </span>
          <button type="button" className="btn" onClick={openClipFolder}>打开片段文件夹</button>
        </div>
        <div className="hint" style={{ marginTop: 8 }}>
          片段保存为用户数据目录 clips 文件夹下的 webm 文件，录制中再次触发会延长本次录制；录制失败会在主界面弹出提示。
        </div>
        {clipNotice ? <div className="hint" style={{ marginTop: 8, color: 'var(--green)' }}>{clipNotice}</div> : null}
      </div>

      {/* 进行时应急工具 */}
      <div className="card">
        <h3>进行时应急工具</h3>
        <div className="hint" style={{ marginBottom: 8 }}>
          照搬阿卡丽「进行时」工具：客户端卡住时强制退出结算页面、退出房间或选人秒退。按钮只在对应阶段生效（结算页 / 房间 / 选人），其它阶段点击会直接提示原因；选人秒退视同主动退出选人，可能触发队列惩罚。
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" disabled={!!toolBusy} onClick={() => runTool('playAgain', '退出结算页面', '已请求退出结算页面（回到房间）')}>
            {toolBusy === 'playAgain' ? '处理中…' : '退出结算页面'}
          </button>
          <button type="button" className="btn" disabled={!!toolBusy} onClick={() => runTool('lobby:leave', '退出房间', '已退出当前房间')}>
            {toolBusy === 'lobby:leave' ? '处理中…' : '退出房间'}
          </button>
          <button type="button" className="btn" disabled={!!toolBusy} onClick={() => runTool('champSelect:dodge', '选人秒退', '已退出当前选人')}>
            {toolBusy === 'champSelect:dodge' ? '处理中…' : '选人秒退'}
          </button>
        </div>
        {toolNotice ? <div className="hint" style={{ marginTop: 8, color: 'var(--green)' }}>{toolNotice}</div> : null}
      </div>
    </>
  )
}
