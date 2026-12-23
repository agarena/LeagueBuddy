import { useEffect, useMemo, useState } from 'react'
import ChampionPicker from './ChampionPicker.jsx'
import defaultEventRules from '../../data/event-rules-default.json'

const TYPE_LABELS = {
  dragon_soul: '听牌龙提醒',
  solo_kill: '被单杀安抚',
  death: '关注玩家阵亡',
}

const POSITION_OPTIONS = [
  ['', '任意分路'],
  ['TOP', '上路'],
  ['JUNGLE', '打野'],
  ['MIDDLE', '中路'],
  ['BOTTOM', '下路'],
  ['UTILITY', '辅助'],
]

const clone = (value) => JSON.parse(JSON.stringify(value))

function templateFor(type, rules) {
  const list = Array.isArray(defaultEventRules.rules) ? defaultEventRules.rules : []
  const base = list.find((rule) => rule && rule.type === type)
  if (!base) return null
  const rule = clone(base)
  let n = 1
  let id = `${rule.id || type}-${n}`
  const used = new Set((rules || []).map((item) => item && item.id))
  while (used.has(id)) {
    n += 1
    id = `${rule.id || type}-${n}`
  }
  rule.id = id
  rule.enabled = true
  return rule
}

function hasAction(rule, type) {
  return (rule.actions || []).some((action) => action && action.type === type)
}

function setAction(rule, type, enabled) {
  const actions = Array.isArray(rule.actions) ? rule.actions : []
  const rest = actions.filter((action) => !(action && action.type === type))
  if (!enabled) return rest.length ? rest : [{ type: 'notice' }]
  if (type === 'notice' || type === 'mark') return [...rest, { type }]
  if (type === 'question') return [...rest, { type: 'question', channel: 'team' }]
  return [...rest, { type: 'chat', channel: 'team' }]
}

function patchAction(rule, type, patch) {
  const actions = Array.isArray(rule.actions) ? rule.actions : []
  return actions.map((action) => (action && action.type === type ? { ...action, ...patch } : action))
}

function RuleParams({ rule, patchRule, champOptions }) {
  const params = rule.params || {}
  if (rule.type === 'dragon_soul') {
    return (
      <div className="btx-grid2">
        <label className="btx-field">
          <span>关注哪一方</span>
          <select className="btx-select" value={params.team || 'enemy'} onChange={(e) => patchRule({ params: { ...params, team: e.target.value } })}>
            <option value="enemy">敌方</option>
            <option value="ally">我方</option>
            <option value="both">双方</option>
          </select>
        </label>
        <label className="btx-field">
          <span>已有几条龙后提示</span>
          <input className="btx-input" type="number" min="1" max="4" value={params.threshold ?? 2} onChange={(e) => patchRule({ params: { ...params, threshold: Number(e.target.value) || 2 } })} />
        </label>
        <label className="btx-field">
          <span>提前几秒提醒</span>
          <input className="btx-input" type="number" min="0" max="120" value={params.leadSeconds ?? 10} onChange={(e) => patchRule({ params: { ...params, leadSeconds: Number(e.target.value) || 0 } })} />
        </label>
        <label className="btx-field">
          <span>龙刷新间隔（秒）</span>
          <input className="btx-input" type="number" min="60" max="900" step="10" value={params.respawnSeconds ?? 300} onChange={(e) => patchRule({ params: { ...params, respawnSeconds: Number(e.target.value) || 300 } })} />
        </label>
        <label className="btx-field btx-rule-wide">
          <span>提醒文案<em>可用 {'{seconds}'} {'{teamLabel}'}</em></span>
          <input className="btx-input" type="text" value={params.text || ''} onChange={(e) => patchRule({ params: { ...params, text: e.target.value } })} />
        </label>
      </div>
    )
  }
  if (rule.type === 'solo_kill') {
    return (
      <div className="btx-grid2">
        <label className="btx-field">
          <span>被单杀的分路</span>
          <select className="btx-select" value={params.position || ''} onChange={(e) => patchRule({ params: { ...params, position: e.target.value } })}>
            {POSITION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="btx-field">
          <span>被单杀的是哪一方</span>
          <select className="btx-select" value={params.team || 'ally'} onChange={(e) => patchRule({ params: { ...params, team: e.target.value } })}>
            <option value="ally">我方</option>
            <option value="enemy">敌方</option>
            <option value="any">任意</option>
          </select>
        </label>
        <label className="btx-field btx-rule-wide">
          <span>安抚文案<em>可用 {'{victim}'} {'{killer}'}</em></span>
          <input className="btx-input" type="text" value={params.text || ''} onChange={(e) => patchRule({ params: { ...params, text: e.target.value } })} />
        </label>
        <label className="btx-check btx-rule-wide">
          <input type="checkbox" checked={params.soloOnly !== false} onChange={(e) => patchRule({ params: { ...params, soloOnly: e.target.checked } })} />
          <span>只在单杀（无助攻）时触发</span>
        </label>
      </div>
    )
  }
  if (rule.type === 'death') {
    const target = params.target || {}
    const idsText = Array.isArray(target.ids) ? target.ids.join(', ') : ''
    return (
      <div className="btx-rule-targets">
        <div className="btx-rule-checks">
          <label className="btx-check"><input type="checkbox" checked={!!target.party} onChange={(e) => patchRule({ params: { ...params, target: { ...target, party: e.target.checked } } })} /><span>组队队友</span></label>
          <label className="btx-check"><input type="checkbox" checked={!!target.friends} onChange={(e) => patchRule({ params: { ...params, target: { ...target, friends: e.target.checked } } })} /><span>好友</span></label>
          <label className="btx-check"><input type="checkbox" checked={!!target.self} onChange={(e) => patchRule({ params: { ...params, target: { ...target, self: e.target.checked } } })} /><span>自己</span></label>
        </div>
        <label className="btx-field">
          <span>特定 ID（玩家名#标签、名字或 PUUID，逗号分隔）</span>
          <input
            className="btx-input"
            type="text"
            value={idsText}
            placeholder="例如：小明#12345, 123e4567-..."
            onChange={(e) => patchRule({ params: { ...params, target: { ...target, ids: String(e.target.value).split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean) } } })}
          />
        </label>
        <div className="btx-field-block">
          <span className="btx-field-label">特定英雄 <em>搜索勾选，数量不限</em></span>
          <ChampionPicker
            options={champOptions || []}
            value={Array.isArray(target.championIds) ? target.championIds : []}
            onChange={(list) => patchRule({ params: { ...params, target: { ...target, championIds: list } } })}
            addLabel="添加英雄"
            emptyLabel="未指定英雄"
          />
        </div>
        <label className="btx-field">
          <span>提醒文案<em>可用 {'{name}'} {'{champion}'} {'{respawn}'}</em></span>
          <input className="btx-input" type="text" value={params.text || ''} onChange={(e) => patchRule({ params: { ...params, text: e.target.value } })} />
        </label>
      </div>
    )
  }
  return null
}

function RuleActions({ rule, patchRule }) {
  const notice = hasAction(rule, 'notice')
  const chat = hasAction(rule, 'chat')
  const question = hasAction(rule, 'question')
  const mark = hasAction(rule, 'mark')
  const chatAction = (rule.actions || []).find((action) => action && action.type === 'chat') || null
  const questionAction = (rule.actions || []).find((action) => action && action.type === 'question') || null
  const toggle = (type, enabled) => patchRule({ actions: setAction(rule, type, enabled) })
  return (
    <div className="btx-rule-actions">
      <span className="btx-field-label">触发后做什么</span>
      <div className="btx-rule-checks">
        <label className="btx-check"><input type="checkbox" checked={notice} onChange={(e) => toggle('notice', e.target.checked)} /><span>弹窗提醒</span></label>
        <label className="btx-check"><input type="checkbox" checked={mark} onChange={(e) => toggle('mark', e.target.checked)} /><span>标记存活状态</span></label>
        <label className="btx-check"><input type="checkbox" checked={question} onChange={(e) => toggle('question', e.target.checked)} /><span>发问号（聊天框发 ?）</span></label>
        <label className="btx-check"><input type="checkbox" checked={chat} onChange={(e) => toggle('chat', e.target.checked)} /><span>自动发消息</span></label>
      </div>
      {chat ? (
        <div className="btx-grid2">
          <label className="btx-field">
            <span>消息内容<em>留空使用上方文案</em></span>
            <input className="btx-input" type="text" value={(chatAction && chatAction.text) || ''} placeholder="留空则用上方文案" onChange={(e) => patchRule({ actions: patchAction(rule, 'chat', { text: e.target.value }) })} />
          </label>
          <label className="btx-field">
            <span>发到哪个频道</span>
            <select className="btx-select" value={(chatAction && chatAction.channel) || 'team'} onChange={(e) => patchRule({ actions: patchAction(rule, 'chat', { channel: e.target.value }) })}>
              <option value="team">队伍</option>
              <option value="all">所有人</option>
            </select>
          </label>
        </div>
      ) : null}
      {question ? (
        <div className="btx-grid2">
          <label className="btx-field">
            <span>问号发到哪个频道</span>
            <select className="btx-select" value={(questionAction && questionAction.channel) || 'team'} onChange={(e) => patchRule({ actions: patchAction(rule, 'question', { channel: e.target.value }) })}>
              <option value="team">队伍</option>
              <option value="all">所有人</option>
            </select>
          </label>
        </div>
      ) : null}
    </div>
  )
}

export default function EventRulesEditor({ rules, onChange, champOptions }) {
  const list = Array.isArray(rules) ? rules : []
  const [addType, setAddType] = useState('dragon_soul')
  const [jsonText, setJsonText] = useState(() => JSON.stringify(list, null, 2))
  const [jsonDirty, setJsonDirty] = useState(false)
  const [jsonNote, setJsonNote] = useState('')

  useEffect(() => {
    if (!jsonDirty) setJsonText(JSON.stringify(list, null, 2))
  }, [list, jsonDirty])

  const counts = useMemo(() => {
    const out = { dragon_soul: 0, solo_kill: 0, death: 0 }
    for (const rule of list) if (rule && out[rule.type] != null) out[rule.type] += 1
    return out
  }, [list])

  const addRule = () => {
    const rule = templateFor(addType, list)
    if (!rule) return
    onChange([...list, rule])
  }

  const patchRule = (id, patch) => {
    onChange(list.map((rule) => (rule && rule.id === id ? { ...rule, ...patch } : rule)))
  }

  const removeRule = (id) => {
    onChange(list.filter((rule) => !(rule && rule.id === id)))
  }

  const applyJson = () => {
    try {
      const parsed = JSON.parse(jsonText)
      const next = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.rules) ? parsed.rules : null)
      if (!Array.isArray(next)) {
        setJsonNote('JSON 需要是规则数组，或 { "rules": [...] }')
        return
      }
      onChange(next)
      setJsonDirty(false)
      setJsonNote(`已应用 ${next.length} 条规则，保存后生效`)
    } catch (error) {
      setJsonNote('JSON 解析失败：' + ((error && error.message) || error))
    }
  }

  return (
    <div className="btx-rules">
      <p className="btx-note">内置事件监听：听牌龙倒计时、单杀检测、关注玩家阵亡。规则只在「我们」自己本地运行；「AI 生成规则」可让 AI 按下方 JSON 格式输出后粘贴回来。</p>
      <div className="btx-rule-add">
        <select className="btx-select" value={addType} onChange={(e) => setAddType(e.target.value)}>
          <option value="dragon_soul">听牌龙提醒（{counts.dragon_soul}）</option>
          <option value="solo_kill">被单杀安抚（{counts.solo_kill}）</option>
          <option value="death">关注玩家阵亡（{counts.death}）</option>
        </select>
        <button type="button" className="btx-btn" onClick={addRule}>添加预设规则</button>
      </div>
      {list.map((rule) => {
        if (!rule) return null
        return (
          <div key={rule.id} className="btx-rule">
            <div className="btx-rule-head">
              <input className="btx-input" type="text" value={rule.name || ''} onChange={(e) => patchRule(rule.id, { name: e.target.value })} />
              <span className="btx-rule-type">{TYPE_LABELS[rule.type] || rule.type}</span>
              <label className="btx-check">
                <input type="checkbox" checked={rule.enabled !== false} onChange={(e) => patchRule(rule.id, { enabled: e.target.checked })} />
                <span>启用</span>
              </label>
              <button type="button" className="btx-btn" onClick={() => removeRule(rule.id)}>删除</button>
            </div>
            <RuleParams rule={rule} patchRule={(patch) => patchRule(rule.id, patch)} champOptions={champOptions} />
            <RuleActions rule={rule} patchRule={(patch) => patchRule(rule.id, patch)} />
          </div>
        )
      })}
      {!list.length ? <p className="btx-note">还没有规则，从上面添加一条预设规则。</p> : null}
      <details className="btx-details">
        <summary>规则 JSON（可让 AI 按此格式生成）</summary>
        <textarea
          className="btx-json"
          rows={10}
          value={jsonText}
          onChange={(e) => { setJsonText(e.target.value); setJsonDirty(true); setJsonNote('') }}
        />
        <div className="btx-rule-add">
          <button type="button" className="btx-btn" onClick={applyJson}>应用 JSON</button>
          <button type="button" className="btx-btn" onClick={() => { setJsonText(JSON.stringify(list, null, 2)); setJsonDirty(false); setJsonNote('') }}>从当前规则刷新</button>
          {jsonNote ? <small className="btx-json-note">{jsonNote}</small> : null}
        </div>
      </details>
    </div>
  )
}
