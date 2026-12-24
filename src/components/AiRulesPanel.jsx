import { useCallback, useEffect, useRef, useState } from 'react'

const DEFAULT_CONFIG = {
  version: 1,
  habits: { flashSlot: 'F', runePageId: 0, itemSetId: 0, preferredChampions: { all: [] } },
  autoStart: { enabled: false, friendIds: [], restartOnDecline: true },
  champSelect: { enabled: false, autoPick: true, autoSummonerSpells: true, autoRunes: true, autoItemSet: true, coachAdvice: true },
  live: { jungleGankReminder: true, equipmentLeadThreshold: 1500, equipmentLeadRepeatStep: 1500, cooldownSec: 60 },
  rules: [],
}

const MAX_ACTIONS = 10

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config))
}

function toNonNegInt(value, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.round(num))
}

function normalizeConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const habits = source.habits && typeof source.habits === 'object' ? source.habits : {}
  const autoStart = source.autoStart && typeof source.autoStart === 'object' ? source.autoStart : {}
  const champSelect = source.champSelect && typeof source.champSelect === 'object' ? source.champSelect : {}
  const live = source.live && typeof source.live === 'object' ? source.live : {}
  const preferred = habits.preferredChampions && typeof habits.preferredChampions === 'object' && !Array.isArray(habits.preferredChampions)
    ? habits.preferredChampions
    : { all: [] }
  return {
    version: toNonNegInt(source.version, DEFAULT_CONFIG.version) || DEFAULT_CONFIG.version,
    habits: {
      flashSlot: habits.flashSlot === 'D' ? 'D' : 'F',
      runePageId: toNonNegInt(habits.runePageId, DEFAULT_CONFIG.habits.runePageId),
      itemSetId: toNonNegInt(habits.itemSetId, DEFAULT_CONFIG.habits.itemSetId),
      preferredChampions: preferred,
    },
    autoStart: {
      enabled: autoStart.enabled === true,
      friendIds: Array.isArray(autoStart.friendIds) ? autoStart.friendIds : [],
      restartOnDecline: autoStart.restartOnDecline !== false,
    },
    champSelect: {
      enabled: champSelect.enabled === true,
      autoPick: champSelect.autoPick !== false,
      autoSummonerSpells: champSelect.autoSummonerSpells !== false,
      autoRunes: champSelect.autoRunes !== false,
      autoItemSet: champSelect.autoItemSet !== false,
      coachAdvice: champSelect.coachAdvice !== false,
    },
    live: {
      jungleGankReminder: live.jungleGankReminder !== false,
      equipmentLeadThreshold: toNonNegInt(live.equipmentLeadThreshold, DEFAULT_CONFIG.live.equipmentLeadThreshold),
      equipmentLeadRepeatStep: toNonNegInt(live.equipmentLeadRepeatStep, DEFAULT_CONFIG.live.equipmentLeadRepeatStep),
      cooldownSec: toNonNegInt(live.cooldownSec, DEFAULT_CONFIG.live.cooldownSec),
    },
    rules: Array.isArray(source.rules) ? source.rules : [],
  }
}

function parseFriendIds(text) {
  const items = String(text || '')
    .split(/[\s,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  const seen = new Set()
  const out = []
  for (const item of items) {
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(/^\d+$/.test(item) ? Number(item) : item)
  }
  return out
}

function formatFriendIds(ids) {
  return (Array.isArray(ids) ? ids : []).map((id) => String(id)).join('\n')
}

function formatActionTime(at) {
  const num = Number(at)
  if (!Number.isFinite(num) || num <= 0) return '—'
  const date = new Date(num)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatActionLine(action) {
  const item = action && typeof action === 'object' ? action : {}
  const time = formatActionTime(item.at)
  const capability = item.capability || '—'
  const result = item.ok ? '成功' : '失败'
  const rule = item.ruleId || '—'
  return `${time} · ${capability} · ${result} · ${rule}`
}

function ToggleRow({ label, checked, onChange, disabled }) {
  return (
    <div className="ai-rules-toggle">
      <label className="switch">
        <input
          type="checkbox"
          checked={!!checked}
          disabled={!!disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-label={label}
        />
        <span className="track" />
      </label>
      <span className="ai-rules-toggle-label">{label}</span>
    </div>
  )
}

function NumberField({ id, label, value, onChange, disabled, hint }) {
  return (
    <div className="ai-rules-field">
      <label className="ai-rules-field-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        className="input ai-rules-number"
        min="0"
        step="1"
        value={value}
        disabled={!!disabled}
        onChange={(e) => onChange(toNonNegInt(e.target.value, 0))}
      />
      {hint ? <span className="muted ai-rules-field-hint">{hint}</span> : null}
    </div>
  )
}

export default function AiRulesPanel({ api }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [config, setConfig] = useState(() => cloneConfig(DEFAULT_CONFIG))
  const [friendIdsText, setFriendIdsText] = useState('')
  const [actions, setActions] = useState([])
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const [backupName, setBackupName] = useState('')
  const mountedRef = useRef(true)

  const canGet = !!(client && typeof client.aiConfigGet === 'function')
  const canSave = !!(client && typeof client.aiConfigSave === 'function')
  const canReset = !!(client && typeof client.aiConfigReset === 'function')
  const canBackup = !!(client && typeof client.aiConfigBackup === 'function')
  const canRestore = !!(client && typeof client.aiConfigRestore === 'function')
  const canGateGet = !!(client && typeof client.aiGateGet === 'function')
  const disabled = !canGet || !!busy

  const applyConfig = useCallback((raw) => {
    const next = normalizeConfig(raw)
    setConfig(next)
    setFriendIdsText(formatFriendIds(next.autoStart.friendIds))
  }, [])

  const loadActions = useCallback(async () => {
    if (!canGateGet) {
      setActions([])
      return
    }
    try {
      const response = await client.aiGateGet()
      if (!mountedRef.current) return
      const list = response && response.ok && response.data && Array.isArray(response.data.recentActions)
        ? response.data.recentActions
        : []
      setActions(list.slice(0, MAX_ACTIONS))
    } catch {
      if (mountedRef.current) setActions([])
    }
  }, [client, canGateGet])

  const loadConfig = useCallback(async () => {
    if (!canGet) return
    setBusy('load')
    try {
      const response = await client.aiConfigGet()
      if (!mountedRef.current) return
      if (response && response.ok && response.data) {
        applyConfig(response.data.config)
        const errors = Array.isArray(response.data.errors) ? response.data.errors.filter(Boolean) : []
        setWarning(errors.length ? `配置校验提示：${errors.join('；')}` : '')
        setError('')
      } else {
        setError((response && response.error) || '读取 AI 规则配置失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '读取 AI 规则配置失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [client, canGet, applyConfig])

  useEffect(() => {
    mountedRef.current = true
    loadConfig()
    loadActions()
    return () => { mountedRef.current = false }
  }, [loadConfig, loadActions])

  const patchConfig = useCallback((section, key, value) => {
    setConfig((prev) => ({ ...prev, [section]: { ...prev[section], [key]: value } }))
  }, [])

  const buildPatch = useCallback(() => {
    const normalized = normalizeConfig(config)
    return {
      habits: { ...normalized.habits, preferredChampions: config.habits.preferredChampions },
      autoStart: { ...normalized.autoStart, friendIds: parseFriendIds(friendIdsText) },
      champSelect: { ...normalized.champSelect },
      live: { ...normalized.live },
    }
  }, [config, friendIdsText])

  const handleSave = useCallback(async () => {
    if (busy) return
    if (!canSave) {
      setError('当前版本未接入 AI 规则保存接口')
      return
    }
    setBusy('save')
    setNotice('')
    setWarning('')
    setError('')
    try {
      const response = await client.aiConfigSave(buildPatch())
      if (!mountedRef.current) return
      if (response && response.ok && response.data) {
        applyConfig(response.data.config)
        const errors = Array.isArray(response.data.errors) ? response.data.errors.filter(Boolean) : []
        setWarning(errors.length ? `已保存，但配置校验有提示：${errors.join('；')}` : '')
        setNotice('已保存 AI 规则与习惯')
        loadActions()
      } else {
        setError((response && response.error) || '保存 AI 规则与习惯失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '保存 AI 规则与习惯失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canSave, client, buildPatch, applyConfig, loadActions])

  const handleReset = useCallback(async () => {
    if (busy) return
    if (!canReset) {
      setError('当前版本未接入 AI 规则恢复默认接口')
      return
    }
    setBusy('reset')
    setNotice('')
    setWarning('')
    setError('')
    try {
      const response = await client.aiConfigReset()
      if (!mountedRef.current) return
      if (response && response.ok && response.data) {
        applyConfig(response.data.config)
        setNotice('已恢复默认配置')
      } else {
        setError((response && response.error) || '恢复默认配置失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '恢复默认配置失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canReset, client, applyConfig])

  const handleBackup = useCallback(async () => {
    if (busy) return
    if (!canBackup) {
      setError('当前版本未接入 AI 规则备份接口')
      return
    }
    setBusy('backup')
    setNotice('')
    setError('')
    try {
      const response = await client.aiConfigBackup()
      if (!mountedRef.current) return
      if (response && response.ok && response.data) {
        const name = response.data.name || '最新备份'
        setBackupName(name)
        setNotice(`已备份当前配置：${name}`)
      } else {
        setError((response && response.error) || '备份当前配置失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '备份当前配置失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canBackup, client])

  const handleRestore = useCallback(async () => {
    if (busy) return
    if (!canRestore) {
      setError('当前版本未接入 AI 规则恢复备份接口')
      return
    }
    setBusy('restore')
    setNotice('')
    setWarning('')
    setError('')
    try {
      const response = await client.aiConfigRestore('latest')
      if (!mountedRef.current) return
      if (response && response.ok && response.data) {
        applyConfig(response.data.config)
        const name = response.data.name || backupName
        if (name) setBackupName(name)
        setNotice(name ? `已从备份恢复：${name}` : '已从最近备份恢复配置')
        loadActions()
      } else {
        setError((response && response.error) || '从最近备份恢复失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '从最近备份恢复失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canRestore, client, applyConfig, backupName, loadActions])

  const missingConfigApi = !canGet
  const missingActionText = missingConfigApi
    ? '当前版本未接入 AI 规则配置接口（aiConfigGet 不可用），以下控件已禁用。'
    : ''

  return (
    <div className="card ai-rules">
      <h3>AI 规则与习惯</h3>
      <div className="hint">
        AI 自动操作总开关在顶栏（关闭即停止）；这里只管规则与偏好。
      </div>
      {missingActionText ? (
        <div className="hint ai-rules-warn" role="status">{missingActionText}</div>
      ) : null}

      {/* 自动开局 */}
      <section className="ai-rules-section">
        <div className="ai-rules-section-title cd-fw-strong">自动开局</div>
        <ToggleRow
          label="启用自动开局"
          checked={config.autoStart.enabled}
          disabled={disabled}
          onChange={(checked) => patchConfig('autoStart', 'enabled', checked)}
        />
        <div className="ai-rules-field ai-rules-field-col">
          <label className="ai-rules-field-label" htmlFor="ai-rules-friend-ids">好友 ID 列表</label>
          <textarea
            id="ai-rules-friend-ids"
            className="input ai-rules-textarea"
            rows={3}
            value={friendIdsText}
            disabled={disabled}
            placeholder="逗号或换行分隔，例如 123456 或 小A#0823"
            onChange={(e) => setFriendIdsText(e.target.value)}
          />
          <span className="muted ai-rules-field-hint">逗号或换行分隔；保存时会去重并转为数组。</span>
        </div>
        <ToggleRow
          label="有人未接受回大厅后自动重开"
          checked={config.autoStart.restartOnDecline}
          disabled={disabled}
          onChange={(checked) => patchConfig('autoStart', 'restartOnDecline', checked)}
        />
      </section>

      {/* 选人自动配置 */}
      <section className="ai-rules-section">
        <div className="ai-rules-section-title cd-fw-strong">选人自动配置</div>
        <ToggleRow
          label="启用选人自动配置"
          checked={config.champSelect.enabled}
          disabled={disabled}
          onChange={(checked) => patchConfig('champSelect', 'enabled', checked)}
        />
        <div className="ai-rules-toggle-grid">
          <ToggleRow
            label="自动选英雄"
            checked={config.champSelect.autoPick}
            disabled={disabled}
            onChange={(checked) => patchConfig('champSelect', 'autoPick', checked)}
          />
          <ToggleRow
            label="自动配召唤师技能"
            checked={config.champSelect.autoSummonerSpells}
            disabled={disabled}
            onChange={(checked) => patchConfig('champSelect', 'autoSummonerSpells', checked)}
          />
          <ToggleRow
            label="自动配符文"
            checked={config.champSelect.autoRunes}
            disabled={disabled}
            onChange={(checked) => patchConfig('champSelect', 'autoRunes', checked)}
          />
          <ToggleRow
            label="自动配出装"
            checked={config.champSelect.autoItemSet}
            disabled={disabled}
            onChange={(checked) => patchConfig('champSelect', 'autoItemSet', checked)}
          />
          <ToggleRow
            label="教练建议"
            checked={config.champSelect.coachAdvice}
            disabled={disabled}
            onChange={(checked) => patchConfig('champSelect', 'coachAdvice', checked)}
          />
        </div>
      </section>

      {/* 我的习惯 */}
      <section className="ai-rules-section">
        <div className="ai-rules-section-title cd-fw-strong">我的习惯</div>
        <div className="ai-rules-field">
          <label className="ai-rules-field-label" htmlFor="ai-rules-flash-slot">闪现位置</label>
          <select
            id="ai-rules-flash-slot"
            className="select ai-rules-select"
            value={config.habits.flashSlot}
            disabled={disabled}
            onChange={(e) => patchConfig('habits', 'flashSlot', e.target.value === 'D' ? 'D' : 'F')}
          >
            <option value="F">F（D 放另一个技能）</option>
            <option value="D">D（F 放另一个技能）</option>
          </select>
        </div>
        <NumberField
          id="ai-rules-rune-page-id"
          label="符文页 ID"
          value={config.habits.runePageId}
          disabled={disabled}
          onChange={(value) => patchConfig('habits', 'runePageId', value)}
          hint="0 表示自动"
        />
        <NumberField
          id="ai-rules-item-set-id"
          label="出装方案 ID"
          value={config.habits.itemSetId}
          disabled={disabled}
          onChange={(value) => patchConfig('habits', 'itemSetId', value)}
          hint="0 表示自动"
        />
      </section>

      {/* 局内提醒 */}
      <section className="ai-rules-section">
        <div className="ai-rules-section-title cd-fw-strong">局内提醒</div>
        <ToggleRow
          label="打野抓人提醒"
          checked={config.live.jungleGankReminder}
          disabled={disabled}
          onChange={(checked) => patchConfig('live', 'jungleGankReminder', checked)}
        />
        <NumberField
          id="ai-rules-lead-threshold"
          label="装备领先提醒阈值"
          value={config.live.equipmentLeadThreshold}
          disabled={disabled}
          onChange={(value) => patchConfig('live', 'equipmentLeadThreshold', value)}
          hint="金"
        />
        <NumberField
          id="ai-rules-lead-step"
          label="重复提醒步长"
          value={config.live.equipmentLeadRepeatStep}
          disabled={disabled}
          onChange={(value) => patchConfig('live', 'equipmentLeadRepeatStep', value)}
          hint="金"
        />
        <NumberField
          id="ai-rules-cooldown"
          label="冷却秒数"
          value={config.live.cooldownSec}
          disabled={disabled}
          onChange={(value) => patchConfig('live', 'cooldownSec', value)}
          hint="秒"
        />
      </section>

      {/* 操作 */}
      <div className="ai-rules-actions-bar">
        <button
          type="button"
          className="btn primary"
          onClick={handleSave}
          disabled={disabled || !canSave}
        >
          {busy === 'save' ? <span className="spin" /> : null} 保存
        </button>
        <button
          type="button"
          className="btn"
          onClick={handleReset}
          disabled={disabled || !canReset}
        >
          {busy === 'reset' ? <span className="spin" /> : null} 恢复默认
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={handleBackup}
          disabled={!!busy || !canBackup}
        >
          {busy === 'backup' ? <span className="spin" /> : null} 备份当前配置
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={handleRestore}
          disabled={!!busy || !canRestore}
        >
          {busy === 'restore' ? <span className="spin" /> : null} 从最近备份恢复
        </button>
      </div>
      {backupName ? (
        <div className="hint ai-rules-meta">最近备份：{backupName}</div>
      ) : null}
      {notice ? <div className="hint ai-rules-ok" role="status">{notice}</div> : null}
      {warning ? <div className="hint ai-rules-warn" role="status">{warning}</div> : null}
      {error ? <div className="hint ai-rules-err" role="alert">{error}</div> : null}

      {/* 最近操作记录 */}
      <section className="ai-rules-section ai-rules-recent">
        <div className="ai-rules-section-head">
          <div className="ai-rules-section-title cd-fw-strong">最近操作记录</div>
          <button
            type="button"
            className="btn ghost ai-rules-refresh"
            onClick={loadActions}
            disabled={!canGateGet}
          >
            刷新记录
          </button>
        </div>
        {!canGateGet ? (
          <div className="hint">当前版本未接入操作记录接口（aiGateGet 不可用）。</div>
        ) : actions.length ? (
          <div className="ai-rules-action-list">
            {actions.slice(0, MAX_ACTIONS).map((item, index) => (
              <div className="ai-rules-action-row mono" key={`${(item && item.at) || 0}-${index}`}>
                {formatActionLine(item)}
              </div>
            ))}
          </div>
        ) : (
          <div className="ai-rules-action-empty">暂无自动操作记录</div>
        )}
      </section>
    </div>
  )
}
