import { useEffect, useMemo, useState } from 'react'
import { PageHead } from '../components/deck/index.js'
import ChatPage from './ChatPage.jsx'
import VoicePanel from './VoicePanel.jsx'
import { useAppSettings, AUTO_PICK_BAN_MODES } from '../lib/settings.js'
import namesDoc from '../../data/champion-names.json'
import '../styles/battle.css'

const SECTIONS = [
  { key: 'champ', label: '选人助手', en: 'CHAMP SELECT' },
  { key: 'pickban', label: '预选与预搬', en: 'AUTO PICK / BAN' },
  { key: 'flow', label: '对局流程', en: 'LOBBY FLOW' },
  { key: 'send', label: '游戏内发送', en: 'IN-GAME CHAT' },
  { key: 'voice', label: '语音输入', en: 'VOICE INPUT' },
]

const ROLES = [
  ['top', '上路'],
  ['jungle', '打野'],
  ['mid', '中路'],
  ['bottom', '下路'],
  ['utility', '辅助'],
]

const PREVIEW_TEAM = [
  { name: '潮汐海灵', wins: 28, losses: 22, pos: '中路 90% · 打野 10%', played: true, cw: 4, cl: 2, score: 5.2, build: [0, 72, 28], common: ['阿狸 9场', '亚索 7场', '易 5场'] },
  { name: '战争之影', wins: 22, losses: 28, pos: '打野 100%', played: true, cw: 3, cl: 2, score: 4.8, build: [64, 0, 36], common: ['盲僧 8场', '盖伦 6场', '劫 4场'] },
  { name: '魔蛇之拥', wins: 0, losses: 0, pos: '', played: false, empty: true, build: null, common: [] },
  { name: '腕豪', wins: 20, losses: 30, pos: '上路 96% · 打野 4%', played: false, build: null, common: ['盖伦 9场', '锐雯 7场', '永恩 5场'] },
]

const PREVIEW_ENEMIES = [
  { name: '德莱文', tier: 'T5', roles: '下路 93%', counters: '吉格斯、卡莉丝塔、希维尔' },
  { name: '永恩', tier: 'T3', roles: '上路 T3 50% · 中路 T2 48%', counters: '提莫、卡蜜尔、孙悟空' },
  { name: null },
  { name: null },
  { name: null },
]

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="bt-toggle-row">
      <span className={'bt-switch' + (checked ? ' is-on' : '')}>
        <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
        <i />
      </span>
      <span className="bt-toggle-text">
        <b>{label}</b>
        {hint ? <em>{hint}</em> : null}
      </span>
    </label>
  )
}

function NumField({ label, value, min, max, step = 1, suffix = '', onChange, hint, readOnly = false }) {
  return (
    <label className="bt-field">
      <span>{label}{hint ? <em>{hint}</em> : null}</span>
      <span className="bt-num-wrap">
        <input className="select" type="number" value={value} min={min} max={max} step={step} readOnly={readOnly} disabled={readOnly} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix ? <i>{suffix}</i> : null}
      </span>
    </label>
  )
}

function TextField({ label, value, onChange, hint }) {
  return (
    <label className="bt-field">
      <span>{label}{hint ? <em>{hint}</em> : null}</span>
      <input className="select" type="text" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function SelectField({ label, value, options, onChange, hint }) {
  return (
    <label className="bt-field">
      <span>{label}{hint ? <em>{hint}</em> : null}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
      </select>
    </label>
  )
}

function ChampSelect({ value, onChange }) {
  return (
    <select className="select bt-champ-select" value={value || 0} onChange={(e) => onChange(Number(e.target.value) || 0)}>
      <option value={0}>不设置</option>
      {CHAMP_OPTIONS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  )
}

const CHAMP_OPTIONS = Object.entries((namesDoc && namesDoc.names) || {})
  .map(([id, name]) => ({ id: Number(id), name }))
  .filter((c) => Number.isFinite(c.id) && c.name)
  .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))

export default function BattlePage({ visible = true }) {
  const { settings, loadCount, updateSettings } = useAppSettings()
  const [tab, setTab] = useState('champ')
  const [notice, setNotice] = useState('')
  const [liveState, setLiveState] = useState(null)

  useEffect(() => {
    if (!visible || !window.lol || typeof window.lol.ingameGetState !== 'function') return undefined
    let mounted = true
    window.lol.ingameGetState().then((r) => { if (mounted && r?.ok) setLiveState(r.data) }).catch(() => {})
    const off = typeof window.lol.onIngameState === 'function' ? window.lol.onIngameState((next) => setLiveState(next)) : null
    return () => { mounted = false; if (typeof off === 'function') off() }
  }, [visible])

  const patch = async (section, values) => {
    setNotice('')
    const result = await updateSettings({ [section]: values })
    if (!result.ok) setNotice(result.error || '保存失败')
    else setNotice('已保存')
  }

  const cs = settings.champSelect || {}
  const apb = settings.autoPickBan || {}
  const flow = settings.automation || {}
  const send = settings.inGameSend || {}
  const voice = settings.voiceInput || {}

  const setPick = (role, index, id) => {
    const current = Array.isArray(apb.picks?.[role]) ? [...apb.picks[role]] : []
    const next = [current[0] || 0, current[1] || 0, current[2] || 0]
    next[index] = id
    patch('autoPickBan', { ...apb, picks: { ...(apb.picks || {}), [role]: next.filter((n) => n > 0) } })
  }
  const setBan = (index, id) => {
    const next = [apb.bans?.[0] || 0, apb.bans?.[1] || 0, apb.bans?.[2] || 0]
    next[index] = id
    patch('autoPickBan', { ...apb, bans: next.filter((n) => n > 0) })
  }

  return (
    <section className="battle-page" aria-label="对局">
      <PageHead
        code="IN-GAME TOOLS"
        en="BATTLE CONTROL"
        title="对局"
        meta={<p>选人覆盖层、预选预搬、自动接受与返回房间、游戏内喊话和语音输入都集中在这里。所有自动功能默认关闭，开启前请先看清说明。</p>}
        strip={[
          { label: '默认加载局数', value: loadCount, after: '场' },
          { label: '选人覆盖层', value: cs.overlayEnabled !== false ? '已开启' : '已关闭' },
          { label: '预选与预搬', value: apb.enabled ? '已开启' : '已关闭' },
          { label: '对局自动', value: [flow.autoAccept && '接受', flow.autoStartMatchmaking && '匹配', flow.autoReturnToLobby && '返回'].filter(Boolean).join(' / ') || '全部关闭' },
        ]}
      />
      <nav className="bt-tabs" role="tablist" aria-label="对局功能分类">
        {SECTIONS.map((item) => (
          <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={'bt-tab' + (tab === item.key ? ' is-active' : '')} onClick={() => setTab(item.key)}>
            <b>{item.label}</b><em>{item.en}</em>
          </button>
        ))}
      </nav>
      {notice ? <div className="bt-notice" role="status">{notice}</div> : null}

      {tab === 'champ' ? (
        <div className="bt-pane">
          <div className="bt-grid">
            <section className="bt-card">
              <h3>覆盖层显示</h3>
              <Toggle checked={cs.overlayEnabled !== false} onChange={(v) => patch('champSelect', { ...cs, overlayEnabled: v })} label="选人界面覆盖层" hint="贴在英雄联盟客户端右侧/左侧空白处，只在选人阶段且客户端在前台时显示" />
              <div className="bt-subgrid">
                <Toggle checked={cs.showTeammates !== false} onChange={(v) => patch('champSelect', { ...cs, showTeammates: v })} label="队友近期信息" hint="近 N 场胜负、常用位置、当前英雄场次与评分、当前英雄出装倾向、常用英雄" />
                <Toggle checked={cs.showEnemies !== false} onChange={(v) => patch('champSelect', { ...cs, showEnemies: v })} label="敌方梯度与建议" hint="OP.GG 韩服梯队、常用分路、克制英雄" />
                <Toggle checked={cs.showSide !== false} onChange={(v) => patch('champSelect', { ...cs, showSide: v })} label="我方蓝红方" hint="蓝色方（左下侧）/ 红色方（右上侧）" />
                <Toggle checked={cs.showItems !== false} onChange={(v) => patch('champSelect', { ...cs, showItems: v })} label="出装倾向 AD / AP / 肉" />
                <Toggle checked={cs.showCommonChampions !== false} onChange={(v) => patch('champSelect', { ...cs, showCommonChampions: v })} label="常用英雄" />
                <Toggle checked={!!cs.sendSideHint} onChange={(v) => patch('champSelect', { ...cs, sendSideHint: v })} label="选人时发送阵营提示" hint="默认关闭；开启后每局选人在聊天里发一次阵营说明" />
              </div>
            </section>
            <section className="bt-card">
              <h3>位置与缩放微调</h3>
              <div className="bt-two">
                <NumField label="水平偏移" hint="正值向右" value={cs.xOffset || 0} min={-400} max={400} suffix="px" onChange={(v) => patch('champSelect', { ...cs, xOffset: v })} />
                <NumField label="垂直偏移" hint="正值向下" value={cs.yOffset || 0} min={-400} max={400} suffix="px" onChange={(v) => patch('champSelect', { ...cs, yOffset: v })} />
                <NumField label="整体缩放" value={cs.scale || 1} min={0.6} max={1.6} step={0.05} onChange={(v) => patch('champSelect', { ...cs, scale: v })} />
                <NumField label="近期统计场次" hint="在设置里修改默认加载局数" value={loadCount} min={1} max={1000} readOnly onChange={() => {}} />
              </div>
              <p className="bt-hint">默认按 1600×900 客户端客户区校准，1280×720 / 1920×1080 会自动等比缩放；位置不准时用偏移和缩放微调并保存。</p>
              <p className="bt-hint">{liveState?.active ? `当前选人阶段：${liveState.sideLabel || ''}` : '当前不在选人阶段；下方为效果预览（真实数据会在选人时填入）。'}</p>
            </section>
          </div>
          <section className="bt-card bt-preview-card">
            <h3>覆盖层效果预览 <small>无卡片排版 · 贴在客户端行右侧</small></h3>
            <div className="bt-preview">
              <div className="bt-preview-side">{liveState?.sideLabel ? `我方：${liveState.sideLabel}` : '我方：蓝色方（左下侧）'}</div>
              <div className="bt-preview-col">
                {PREVIEW_TEAM.map((c) => (
                  <article key={c.name} className={'bt-pv-mate' + (c.losses > c.wins ? ' is-down' : '') + (c.empty ? ' is-empty' : '')}>
                    <div className="bt-pv-head">
                      {c.empty ? <span className="bt-pv-record is-dim">—</span> : <span className="bt-pv-record"><b className="up">{c.wins}胜</b><b className="down">{c.losses}负</b></span>}
                      <span className="bt-pv-scope">近 <b>{loadCount}</b> 场{c.empty ? <em>暂无记录</em> : null}</span>
                    </div>
                    <div className="bt-pv-pos">{c.empty ? '位置未知' : c.pos}</div>
                    <div className="bt-pv-champ">
                      <b>{c.name}</b>
                      {c.empty ? <span className="bt-pv-note">暂无近期战绩</span>
                        : c.played ? <><span>{c.cw + c.cl}场</span><i>·</i><span className={c.cw >= c.cl ? 'up' : 'down'}>{c.cw}胜{c.cl}负</span><i>·</i><span className="bt-pv-score">{c.score.toFixed(1)}分</span></>
                          : <span className="bt-pv-note">近 {loadCount} 场未玩</span>}
                    </div>
                    {c.build ? (
                      <div className="bt-pv-build"><span className="ad">AD {c.build[0]}</span><span className="ap">AP {c.build[1]}</span><span className="tank">肉 {c.build[2]}</span>
                        <i className="bt-pv-bbar"><b className="ad" style={{ width: `${c.build[0]}%` }} /><b className="ap" style={{ width: `${c.build[1]}%` }} /><b className="tank" style={{ width: `${c.build[2]}%` }} /></i>
                      </div>
                    ) : null}
                    {c.common.length ? <div className="bt-pv-common">{c.common.map((n) => <span key={n}>{n}</span>)}</div> : null}
                  </article>
                ))}
              </div>
              <div className="bt-preview-col bt-preview-enemy">
                {PREVIEW_ENEMIES.map((e, i) => (
                  e.name ? (
                    <article key={i} className="bt-pv-enemy">
                      <div className="bt-pv-ehead"><b>{e.name}</b><span className="bt-tier">{e.tier}</span><span className="bt-pv-egrow" /><button type="button" className="bt-send-btn">发送建议</button></div>
                      <div className="bt-pv-pos">{e.roles}</div>
                      <div className="bt-pv-counters">克制 {e.counters}</div>
                    </article>
                  ) : <div key={i} className="bt-pv-enemy is-empty" aria-hidden="true" />
                ))}
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {tab === 'pickban' ? (
        <div className="bt-pane">
          <section className="bt-card">
            <h3>预选与预搬</h3>
            <Toggle checked={!!apb.enabled} onChange={(v) => patch('autoPickBan', { ...apb, enabled: v })} label="开启自动预选 / 预搬" hint="照阿卡丽逻辑：选人前亮出意向、到自己回合按策略展示或锁定；没配置英雄时不会操作" />
            <div className="bt-mode-row" role="radiogroup" aria-label="预选预搬策略">
              {AUTO_PICK_BAN_MODES.map((item) => (
                <label key={item.key} className={'bt-mode' + (apb.mode === item.key ? ' is-active' : '')}>
                  <input type="radio" name="apb-mode" checked={apb.mode === item.key} onChange={() => patch('autoPickBan', { ...apb, mode: item.key })} />
                  <b>{item.label}</b><em>{item.hint}</em>
                </label>
              ))}
            </div>
            <div className="bt-two">
              <NumField label="锁定延迟" hint="展示后等多久再锁" value={apb.pickDelayMs || 0} min={0} max={60000} suffix="ms" onChange={(v) => patch('autoPickBan', { ...apb, pickDelayMs: v })} />
              <NumField label="预搬延迟" value={apb.banDelayMs || 0} min={0} max={60000} suffix="ms" onChange={(v) => patch('autoPickBan', { ...apb, banDelayMs: v })} />
            </div>
            <p className="bt-hint">倒计时校准：等待时间取「配置延迟」「剩余时间」的较小值，绝不超过倒计时结束；动作变化或阶段切走立即取消。</p>
          </section>
          <section className="bt-card">
            <h3>分路预选（每路最多 3 个优先级）</h3>
            <div className="bt-pick-grid">
              {ROLES.map(([role, label]) => (
                <div key={role} className="bt-pick-row">
                  <b>{label}</b>
                  {[0, 1, 2].map((idx) => (
                    <ChampSelect key={idx} value={apb.picks?.[role]?.[idx] || 0} onChange={(id) => setPick(role, idx, id)} />
                  ))}
                </div>
              ))}
            </div>
            <h3>预搬英雄（最多 3 个）</h3>
            <div className="bt-pick-row bt-ban-row">
              {[0, 1, 2].map((idx) => (
                <ChampSelect key={idx} value={apb.bans?.[idx] || 0} onChange={(id) => setBan(idx, id)} />
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {tab === 'flow' ? (
        <div className="bt-pane">
          <section className="bt-card">
            <h3>对局流程自动化</h3>
            <Toggle checked={!!flow.autoAccept} onChange={(v) => patch('automation', { ...flow, autoAccept: v })} label="自动接受对局" hint="出现「接受」按钮时自动点接受；每次只接受一次" />
            <Toggle checked={!!flow.autoStartMatchmaking} onChange={(v) => patch('automation', { ...flow, autoStartMatchmaking: v })} label="自动开始匹配" hint="仅在自己是房主且客户端允许开始时，进入房间 1.5 秒后自动点开始匹配" />
            <Toggle checked={!!flow.autoReturnToLobby} onChange={(v) => patch('automation', { ...flow, autoReturnToLobby: v })} label="自动返回房间" hint="对局结束后按阶段等待后点「再来一局」：等待结算 10 秒 / 结算前 3.25 秒 / 结算 1.575 秒" />
            <p className="bt-hint">三个开关默认全部关闭，仅在客户端阶段满足条件时动作；关闭开关或离开大厅 / 对局会立即停止。</p>
          </section>
        </div>
      ) : null}

      {tab === 'send' ? (
        <div className="bt-pane">
          <section className="bt-card">
            <h3>游戏内发送（照 Kotone 时序）</h3>
            <div className="bt-two">
              <SelectField label="默认频道" value={send.channel || 'team'} options={[{ value: 'team', label: '队伍' }, { value: 'all', label: '所有人（Shift+Enter）' }]} onChange={(v) => patch('inGameSend', { ...send, channel: v })} />
              <SelectField label="粘贴方式" value={send.preferClipboardPaste ? 'clip' : 'unicode'} options={[{ value: 'unicode', label: '逐字 Unicode 输入（推荐）' }, { value: 'clip', label: '剪贴板粘贴（自动恢复原剪贴板）' }]} onChange={(v) => patch('inGameSend', { ...send, preferClipboardPaste: v === 'clip' })} />
              <TextField label="开聊键" hint="默认 Enter" value={send.openChatKey || 'Enter'} onChange={(v) => patch('inGameSend', { ...send, openChatKey: v })} />
              <TextField label="发送键" value={send.sendKey || 'Enter'} onChange={(v) => patch('inGameSend', { ...send, sendKey: v })} />
              <NumField label="打开聊天框等待" value={send.preOpenDelayMs ?? 20} min={0} max={5000} suffix="ms" onChange={(v) => patch('inGameSend', { ...send, preOpenDelayMs: v })} />
              <NumField label="发送前等待" value={send.preSendDelayMs ?? 100} min={0} max={5000} suffix="ms" onChange={(v) => patch('inGameSend', { ...send, preSendDelayMs: v })} />
              <NumField label="每条间隔" value={send.lineIntervalMs ?? 65} min={0} max={2000} suffix="ms" onChange={(v) => patch('inGameSend', { ...send, lineIntervalMs: v })} />
            </div>
            <Toggle checked={send.blockKeyProtection !== false} onChange={(v) => patch('inGameSend', { ...send, blockKeyProtection: v })} label="挡键保护" hint="发送文字期间短暂吞掉玩家误按的按键，避免发消息时误触技能" />
            <p className="bt-hint">全局输入锁排队，等修饰键松开后再打字；每行发送前检查游戏是否在前台，失焦立即中止；失败不重试、不补发。</p>
          </section>
          <div className="bt-embed">
            <ChatPage visible={visible && tab === 'send'} embedded />
          </div>
        </div>
      ) : null}

      {tab === 'voice' ? (
        <div className="bt-pane">
          <section className="bt-card">
            <h3>语音输入设置（照 Kotone）</h3>
            <div className="bt-two">
              <SelectField label="说话方式" value={voice.mode || 'hold'} options={[
                { value: 'hold', label: '按住说话（默认）' },
                { value: 'auto', label: '自动：点一下说一句，长按则按住说话' },
                { value: 'sentence', label: '说一句就走（说完自动停）' },
                { value: 'recorder', label: '录音笔（先看文字再决定发不发）' },
                { value: 'always', label: '一直听（再按一次停）' },
              ]} onChange={(v) => patch('voiceInput', { ...voice, mode: v })} />
              <SelectField label="发到哪个频道" value={voice.channel || 'current'} options={[
                { value: 'current', label: '照选的频道（默认）' },
                { value: 'team', label: '队伍' },
                { value: 'all', label: '所有人' },
              ]} onChange={(v) => patch('voiceInput', { ...voice, channel: v })} />
              <TextField label="说话热键" hint="默认 CapsLock，填键名如 CapsLock / F8" value={voice.hotkey || 'CapsLock'} onChange={(v) => patch('voiceInput', { ...voice, hotkey: v })} />
              <SelectField label="识别记录" value={voice.recordsMode || 'capped'} options={[
                { value: 'capped', label: '保留最近几条' },
                { value: 'all', label: '全部保留' },
                { value: 'off', label: '不记录' },
              ]} onChange={(v) => patch('voiceInput', { ...voice, recordsMode: v })} />
              <NumField label="保留最近" value={voice.recordsMax || 1000} min={1} max={100000} suffix="条" onChange={(v) => patch('voiceInput', { ...voice, recordsMax: v })} />
            </div>
            <Toggle checked={voice.processEnabled !== false} onChange={(v) => patch('voiceInput', { ...voice, processEnabled: v })} label="文字处理" hint="发之前按下面开关处理，并记一条识别记录" />
            <div className="bt-subgrid">
              <Toggle checked={voice.filter !== false} onChange={(v) => patch('voiceInput', { ...voice, filter: v })} label="屏蔽词" hint="默认开启；替换为内置英雄联盟友好用语表" />
              <Toggle checked={false} onChange={() => {}} label="润色（暂未接入）" hint="需要额外模型接口，本次置灰" />
              <Toggle checked={false} onChange={() => {}} label="翻译（暂未接入）" hint="需要额外模型接口，本次置灰" />
            </div>
            <label className="bt-field bt-hotwords">
              <span>自定义热词<em>每行一个，连同内置英雄/装备术语一起送给识别器</em></span>
              <textarea className="select" rows={3} value={voice.hotwords || ''} onChange={(e) => patch('voiceInput', { ...voice, hotwords: e.target.value })} placeholder="例如：德莱文&#10;永恩&#10;海克斯闪现" />
            </label>
            <p className="bt-hint">热键由底层键盘钩子全局捕获（默认 CapsLock，按住说话；其它模式为按一下开始 / 再按结束），引擎启动后生效；修改热词后重新进入本页或重启识别器生效。识别仍使用下方现有本地/在线引擎，发送走上面的游戏内发送时序与挡键保护。</p>
          </section>
          <VoicePanel visible={visible && tab === 'voice'} hidden={false} voiceMode={voice.mode || 'hold'} />
        </div>
      ) : null}
    </section>
  )
}
