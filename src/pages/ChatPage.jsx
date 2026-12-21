import { useCallback, useEffect, useState } from 'react'
import {
  EMPTY_PRESET,
  MAX_TEXT_LENGTH,
  canSavePreset,
  codePointLength,
  hotkeyFromKeyboardEvent,
  isValidHotkeyDraft,
  insertTemplateVariable,
  requestPresetSave,
  savePresetEditor,
} from '../lib/chatPage.js'
import templateModule from '../../core/chat/template.js'
const { TEMPLATE_VARIABLES } = templateModule
import VoicePanel from './VoicePanel.jsx'

const TABS = [
  { key: 'presets', label: '预设喊话' },
  { key: 'voice', label: '语音' },
]

const EMPTY = EMPTY_PRESET

function statusText(item) {
  if (item.status === 'sent') return '已发送'
  if (item.status === 'aborted') return '已停止'
  if (item.status === 'skipped') return '已跳过'
  if (item.status === 'failed') return '失败'
  return '等待中'
}

export default function ChatPage({ visible, embedded = false }) {
  const [tab, setTab] = useState('presets')
  const activeTab = embedded ? 'presets' : tab
  const [presets, setPresets] = useState([])
  const [draft, setDraft] = useState(EMPTY)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [results, setResults] = useState([])
  const [dirty, setDirty] = useState(false)

  const load = useCallback(async () => {
    if (!window.lol?.chatPresetsLoad) {
      setError('聊天接口不可用，请重启桌面端')
      return
    }
    setLoading(true)
    try {
      const response = await window.lol.chatPresetsLoad()
      if (!response?.ok) throw new Error(response?.error || '预设读取失败')
      setPresets(response.data || [])
      setError('')
    } catch (e) {
      setError(e.message || '预设读取失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (visible) load()
  }, [visible, load])

  useEffect(() => () => { window.lol?.chatStop?.() }, [])

  async function persist(next, success = '预设已保存') {
    setSaving(true)
    try {
      const result = await requestPresetSave(window.lol.chatPresetsSave, next)
      if (!result.ok) {
        setError(result.error)
        return false
      }
      setPresets(result.data)
      setDirty(false)
      setNotice(success)
      setError('')
      return true
    } finally {
      setSaving(false)
    }
  }

  async function save() {
    if (draft.hotkey && !isValidHotkeyDraft(draft.hotkey)) { setError('快捷键格式不支持，请按 Ctrl+F1 / Alt+1 / F8 这类写法'); return }
    const nextEditor = await savePresetEditor({ draft, editingId }, presets, persist)
    setDraft(nextEditor.draft)
    setEditingId(nextEditor.editingId)
  }

  function captureHotkey(e) {
    if (e.key === 'Tab') return
    e.preventDefault()
    if (e.key === 'Backspace' || e.key === 'Delete') {
      setDraft((prev) => ({ ...prev, hotkey: '' }))
      setDirty(true)
      return
    }
    const combo = hotkeyFromKeyboardEvent(e)
    if (combo === null) return
    setDraft((prev) => ({ ...prev, hotkey: combo }))
    setDirty(true)
    if (e.key === 'Escape') e.currentTarget?.blur?.()
  }

  function insertVariable(key) {
    setDraft((prev) => ({ ...prev, text: insertTemplateVariable(prev.text, key) }))
    setDirty(true)
  }

  function edit(item) {
    setEditingId(item.id)
    setDraft({ id: item.id, text: item.text, enabled: item.enabled, hotkey: item.hotkey || '' })
    setNotice('')
  }

  async function patch(id, changes, success) {
    await persist(presets.map((item) => item.id === id ? { ...item, ...changes } : item), success)
  }

  async function move(index, delta) {
    const target = index + delta
    if (target < 0 || target >= presets.length) return
    const next = [...presets]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    await persist(next, '顺序已更新')
  }

  async function remove(id) {
    await persist(presets.filter((item) => item.id !== id), '预设已删除')
    if (editingId === id) {
      setEditingId(null)
      setDraft(EMPTY)
    }
  }

  async function sendLines(lines) {
    if (sending) return
    if (!lines.length || lines.some((line) => !line.trim())) {
      setError('没有可发送的内容')
      return
    }
    setSending(true)
    setError('')
    setResults(lines.map((line) => ({ line, status: 'pending', ok: false })))
    try {
      const response = await window.lol.chatSend(lines)
      if (!response?.ok) throw new Error(response?.error || '发送失败')
      const data = response.data || { results: [], sent: 0 }
      setResults(data.results || [])
      setNotice(`发送完成：成功 ${data.sent || 0} / ${lines.length} 条`)
    } catch (e) {
      setError(e.message || '发送失败')
    } finally {
      setSending(false)
    }
  }

  const canSave = canSavePreset(draft, {
    presetCount: presets.length,
    editingId,
    saving,
    sending,
  })

  return (
    <section className="chat-page">
      {!embedded ? (<> 
      <header className="chat-head">
        <div>
          <h2>聊天助手</h2>
          <p>预设只保存在本机。大厅 / 选人通过 LCU 发送，局内通过安全输入闸门逐条发送。</p>
        </div>
        <button className="chat-refresh" onClick={load} disabled={loading || sending}>{loading ? '读取中' : '刷新预设'}</button>
      </header>

      <div className="tabs chat-tabs" role="tablist" aria-label="聊天功能">
        {TABS.map((item) => (
          <button key={item.key} role="tab" aria-selected={item.key === tab} disabled={item.upcoming}
            className={'tab' + (item.key === tab ? ' active' : '')}
            onClick={() => setTab(item.key)}>
            {item.label}{item.upcoming ? <span className="chat-soon">后续</span> : null}
          </button>
        ))}
      </div>
      </>) : null}

      {error ? <div className="chat-banner error" role="alert">{error}</div> : null}
      {notice ? <div className="chat-banner ok" role="status">{notice}</div> : null}

      <div className="chat-layout" hidden={activeTab !== 'presets'}>
        <div className="card chat-editor">
          <h3>{editingId ? '编辑预设' : '新增预设'}</h3>
          <label className="chat-field">
            <span>喊话内容 <em>{codePointLength(draft.text)}/{MAX_TEXT_LENGTH}</em></span>
            <textarea value={draft.text} rows={4} disabled={sending || saving}
              placeholder="例如：稳住，我们能赢！"
              onChange={(e) => { setDraft({ ...draft, text: e.target.value }); setDirty(true) }} />
          </label>
          <p className="chat-hint">单行文本，不支持换行或控制字符（渲染后最多 {MAX_TEXT_LENGTH} 字）；最多保存 10 条。</p>
          <div className="chat-vars">
            <div className="chat-vars-head"><b>可用变量</b><span>点击插入，发送时替换成当前值；取不到时为空</span></div>
            <div className="chat-vars-list">
              {TEMPLATE_VARIABLES.map((item) => (
                <button key={item.key} type="button" className="chat-var" title={`${item.label}（${item.group}），例：${item.example}`} disabled={sending || saving} onClick={() => insertVariable(item.key)}>{`{${item.key}}`}</button>
              ))}
            </div>
          </div>
          <label className="chat-field chat-hotkey-field">
            <span>触发快捷键 <em>全局生效，留空不绑定</em></span>
            <div className="chat-hotkey-row">
              <input
                className="chat-hotkey-input"
                value={draft.hotkey || ''}
                readOnly
                placeholder="点这里后直接按组合键，例如 Ctrl+F1 / Alt+1 / F8"
                disabled={sending || saving}
                onKeyDown={captureHotkey}
              />
              {draft.hotkey ? <button type="button" className="btn" disabled={sending || saving} onClick={() => { setDraft({ ...draft, hotkey: '' }); setDirty(true) }}>清除</button> : null}
            </div>
          </label>
          <label className="chat-check">
            <input type="checkbox" checked={draft.enabled} disabled={sending || saving}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
            启用此预设
          </label>
          <div className="chat-actions">
            <button className="btn primary" onClick={save} disabled={!canSave || !dirty && !editingId}>{saving ? '保存中' : editingId ? '保存修改' : '添加预设'}</button>
            {editingId ? <button className="btn" onClick={() => { setEditingId(null); setDraft(EMPTY); setDirty(false) }}>取消编辑</button> : null}
          </div>
        </div>

        <div className="card chat-list-panel">
          <div className="chat-list-head">
            <h3>预设列表 <span>{presets.length}/10</span></h3>
            <div className="chat-actions">
              <button className="btn primary" disabled={sending || !presets.some((item) => item.enabled)} onClick={() => sendLines(presets.filter((item) => item.enabled).map((item) => item.text))}>全部发送</button>
              <button className="btn" disabled={!sending} onClick={() => window.lol.chatStop()}>停止</button>
            </div>
          </div>
          {!presets.length && !loading ? <div className="chat-empty">还没有预设，先在左侧添加一条吧。</div> : null}
          <div className="chat-list">
            {presets.map((item, index) => (
              <article key={item.id} className={'chat-item' + (item.enabled ? '' : ' off')}>
                <div className="chat-order">
                  <button title="上移" aria-label={`上移 ${item.text}`} disabled={index === 0 || sending || saving} onClick={() => move(index, -1)}>↑</button>
                  <button title="下移" aria-label={`下移 ${item.text}`} disabled={index === presets.length - 1 || sending || saving} onClick={() => move(index, 1)}>↓</button>
                </div>
                <div className="chat-item-body">
                  <p>{item.text}</p>
                  <span className="chat-item-state">{item.enabled ? '已启用' : '已停用'}{item.hotkey ? ` · 快捷键 ${item.hotkey}` : ''}</span>
                </div>
                <div className="chat-item-actions">
                  <button className="btn" disabled={sending || saving} onClick={() => edit(item)}>编辑</button>
                  <button className="btn" disabled={sending || saving} onClick={() => sendLines([item.text])}>发送</button>
                  <button className="btn" disabled={sending || saving} onClick={() => patch(item.id, { enabled: !item.enabled }, item.enabled ? '预设已停用' : '预设已启用')}>{item.enabled ? '停用' : '启用'}</button>
                  <button className="btn danger" disabled={sending || saving} onClick={() => remove(item.id)}>删除</button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>

      {!embedded ? <VoicePanel visible={visible && activeTab === 'voice'} hidden={activeTab !== 'voice'} /> : null}

      <div className="card chat-status" hidden={activeTab !== 'presets'}>
        <h3>发送状态 {sending ? <span className="chat-sending">发送中…</span> : null}</h3>
        {!results.length ? <p className="chat-hint">发送后这里会逐条显示结果；任一条失败后，剩余内容不会发送。</p> : null}
        {results.map((item, index) => (
          <div key={index} className={'chat-result ' + item.status}>
            <span className="chat-result-mark">{item.status === 'sent' ? '✓' : item.status === 'failed' ? '✗' : item.status === 'aborted' ? '■' : item.status === 'skipped' ? '－' : '…'}</span>
            <span className="chat-result-line">{item.line}</span>
            <b>{statusText(item)}</b>
            {item.error ? <span className="chat-result-error">{item.error}</span> : null}
          </div>
        ))}
      </div>
    </section>
  )
}
