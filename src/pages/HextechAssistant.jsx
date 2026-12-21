import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import augmentsDoc from '../../data/augments.json'
import {
  VERDICT_ORDER,
  verdictTone,
  classifyFacts,
  factEntityKeys,
  formatGameTime,
  factSourceUrl,
  confidenceLabel,
} from '../lib/hextechAssistant.js'
import '../styles/hextech.css'

const SEARCH_LIMIT = 30
const AUGMENT_ICONS = (augmentsDoc && augmentsDoc.augments) || {}

function getApi() {
  if (typeof window === 'undefined') return null
  const api = window.lol
  return api && typeof api.knowledgeMeta === 'function' ? api : null
}

async function safeCall(name, payload) {
  const api = getApi()
  if (!api || typeof api[name] !== 'function') return { ok: false, error: '当前环境没有连接知识库接口' }
  try {
    const result = await api[name](payload)
    if (!result || result.ok === false) return { ok: false, error: (result && result.error) || '调用失败' }
    return { ok: true, data: result.data }
  } catch (e) {
    return { ok: false, error: (e && e.message) || '调用失败' }
  }
}

function openLink(url) {
  if (!url) return
  const api = getApi()
  if (api && typeof api.openExternal === 'function') {
    api.openExternal(url).catch(() => {})
    return
  }
  if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener')
}

function iconCandidates(kind, id) {
  if (!id) return []
  if (kind === 'champion') {
    return [
      `lcu://lol-game-data/assets/v1/champion-icons/${id}.png`,
      `./champion-icons/${id}.png`,
      `https://cdn.communitydragon.org/latest/champion/${id}/square`,
    ]
  }
  if (kind === 'hextech') {
    const meta = AUGMENT_ICONS[String(id)]
    return meta && meta.icon ? [meta.icon] : []
  }
  if (kind === 'item') {
    return [
      `lcu://lol-game-data/assets/v1/item-icons/${id}.png`,
      `lcu://lol-game-data/assets/v1/items/${id}.png`,
    ]
  }
  return []
}

function EntityIcon({ kind, id, name, size = 22 }) {
  const candidates = useMemo(() => iconCandidates(kind, id), [kind, id])
  const [index, setIndex] = useState(0)
  useEffect(() => { setIndex(0) }, [kind, id])
  const failed = !id || index >= candidates.length
  if (failed) {
    return (
      <span className={'hx-mono hx-mono-' + kind} style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.44)) }} aria-hidden="true">
        {String(name || '?').trim().slice(0, 1) || '?'}
      </span>
    )
  }
  return (
    <img
      className="hx-icon"
      style={{ width: size, height: size }}
      width={size}
      height={size}
      src={candidates[index]}
      alt=""
      draggable={false}
      onError={() => setIndex((value) => value + 1)}
    />
  )
}

function EntityChip({ entity, matched = false, onRemove }) {
  const name = entity.canonical_name || entity.name || ''
  const cls = 'hx-entity' + (matched ? ' is-match' : '')
  return (
    <span className={cls} title={name}>
      <EntityIcon kind={entity.type} id={entity.riot_id} name={name} size={16} />
      <span>{name}</span>
      {onRemove ? (
        <button type="button" className="hx-entity-x" onClick={onRemove} aria-label={`移除 ${name}`}>×</button>
      ) : null}
    </span>
  )
}

function FactCard({ fact, currentKeys }) {
  const tone = verdictTone(fact.verdict)
  const source = factSourceUrl(fact)
  const confidence = confidenceLabel(fact.confidence)
  const entities = useMemo(() => {
    const list = Array.isArray(fact.entities)
      ? fact.entities.filter((e) => e && e.role !== 'context' && e.id_key && ['champion', 'hextech', 'item'].includes(e.type))
      : []
    const seen = new Set()
    const result = []
    for (const entity of list) {
      if (seen.has(entity.id_key)) continue
      seen.add(entity.id_key)
      result.push(entity)
    }
    return result.slice(0, 6)
  }, [fact.entities])
  return (
    <article className={'hx-fact tone-' + tone}>
      <header className="hx-fact-top">
        <span className={'hx-verdict tone-' + tone}>{fact.verdict || '说明'}</span>
        {fact.needs_review ? <span className="hx-flag">待核实</span> : null}
        {confidence ? <span className="hx-confidence">{confidence}</span> : null}
        {source ? <span className="hx-date">{fact.upload_date || ''}</span> : null}
      </header>
      <p className="hx-claim">{fact.claim}</p>
      {fact.numbers ? <div className="hx-numbers">{fact.numbers}</div> : null}
      {entities.length ? (
        <div className="hx-fact-entities">
          {entities.map((entity, index) => (
            <EntityChip
              key={`${entity.type}-${entity.riot_id != null ? entity.riot_id : entity.name}-${index}`}
              entity={entity}
              matched={!!(entity.id_key && currentKeys.has(entity.id_key))}
            />
          ))}
        </div>
      ) : null}
      {fact.detail ? (
        <details className="hx-detail">
          <summary>详细解释</summary>
          <p>{fact.detail}</p>
        </details>
      ) : null}
      {source ? (
        <footer className="hx-fact-foot">
          <button type="button" className="hx-link" onClick={() => openLink(source)}>原视频 · {fact.upload_date || '来源'}</button>
        </footer>
      ) : null}
    </article>
  )
}

export default function HextechAssistant({ visible = true }) {
  const [meta, setMeta] = useState(null)
  const [live, setLive] = useState(null)
  const [entities, setEntities] = useState(null)
  const [heroManual, setHeroManual] = useState(0)
  const [itemsManual, setItemsManual] = useState([])
  const [localAugments, setLocalAugments] = useState([])
  const [notice, setNotice] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [augBusy, setAugBusy] = useState(false)
  const [rules, setRules] = useState({ loading: true, facts: [], error: '' })
  const [showSingles, setShowSingles] = useState(false)

  const [search, setSearch] = useState({ query: '', verdict: 'all', includeContext: false })
  const [searchRes, setSearchRes] = useState({ loading: true, facts: [], total: 0, error: '' })
  const [moreLoading, setMoreLoading] = useState(false)

  const [hexQuery, setHexQuery] = useState('')
  const [hexList, setHexList] = useState([])
  const [hexLoading, setHexLoading] = useState(true)

  const liveRef = useRef(null)
  useEffect(() => { liveRef.current = live }, [live])

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    const [metaRes, liveRes, entityRes] = await Promise.all([
      safeCall('knowledgeMeta'),
      safeCall('knowledgeLiveState'),
      safeCall('knowledgeSearchEntities', { query: '', type: 'all' }),
    ])
    if (metaRes.ok) setMeta(metaRes.data)
    if (liveRes.ok) setLive(liveRes.data)
    if (entityRes.ok && entityRes.data) {
      setEntities(entityRes.data.entities || null)
      setHexList((entityRes.data.entities && entityRes.data.entities.hextech) || [])
    } else {
      setNotice(entityRes.error || '知识库接口不可用')
    }
    setRefreshing(false)
  }, [])

  useEffect(() => {
    if (!visible) return undefined
    loadAll()
    const api = getApi()
    let off = () => {}
    if (api && typeof api.onKnowledgeLive === 'function') {
      try {
        const result = api.onKnowledgeLive((state) => {
          if (state && typeof state === 'object') setLive(state)
        })
        if (typeof result === 'function') off = result
      } catch {}
    }
    return () => { off() }
  }, [visible, loadAll])

  useEffect(() => {
    if (!visible) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      setHexLoading(true)
      const result = await safeCall('knowledgeSearchEntities', { query: hexQuery, type: 'hextech' })
      if (cancelled) return
      if (result.ok && result.data) setHexList((result.data.entities && result.data.entities.hextech) || [])
      setHexLoading(false)
    }, 180)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [visible, hexQuery])

  const inScopeGame = !!(live && live.connected && live.inGame && live.inScope)
  const liveSelf = live && live.self ? live.self : null

  const liveChampionId = liveSelf && Number(liveSelf.championId) ? Number(liveSelf.championId) : 0
  const heroId = heroManual || liveChampionId
  const heroName = useMemo(() => {
    if (!heroId) return ''
    const found = entities && entities.champions ? entities.champions.find((c) => Number(c.id) === heroId) : null
    if (found) return found.name
    if (liveSelf && Number(liveSelf.championId) === heroId) return liveSelf.championName || `英雄 ${heroId}`
    return `英雄 ${heroId}`
  }, [heroId, entities, liveSelf])

  const itemNameById = useCallback((id) => {
    const found = entities && entities.items ? entities.items.find((item) => Number(item.id) === Number(id)) : null
    if (found) return found.name
    if (liveSelf && Array.isArray(liveSelf.items)) {
      const hit = liveSelf.items.find((item) => Number(item.canonical_item_id || item.itemId) === Number(id))
      if (hit) return hit.name || `装备 ${id}`
    }
    return `装备 ${id}`
  }, [entities, liveSelf])

  const configItems = useMemo(() => {
    const result = []
    const seen = new Set()
    const autoItems = liveSelf && Array.isArray(liveSelf.items) ? liveSelf.items : []
    for (const item of autoItems) {
      const id = Number(item.canonical_item_id || item.itemId)
      if (!Number.isFinite(id) || seen.has(id)) continue
      seen.add(id)
      result.push({ id, name: itemNameById(id), auto: true })
    }
    for (const raw of itemsManual) {
      const id = Number(raw)
      if (!Number.isFinite(id) || seen.has(id)) continue
      seen.add(id)
      result.push({ id, name: itemNameById(id), auto: false })
    }
    return result
  }, [liveSelf, itemsManual, itemNameById])

  const activeAugments = useMemo(() => {
    if (inScopeGame && liveSelf && Array.isArray(liveSelf.augmentIds)) return liveSelf.augmentIds.map(Number).filter(Number.isFinite)
    return localAugments
  }, [inScopeGame, liveSelf, localAugments])

  const augmentNameById = useCallback((id) => {
    const entitiesHex = entities && entities.hextech ? entities.hextech : []
    const hit = entitiesHex.find((h) => Number(h.id) === Number(id))
    if (hit) return hit.name
    const metaHit = AUGMENT_ICONS[String(id)]
    return (metaHit && metaHit.name) || `海克斯 ${id}`
  }, [entities])

  const currentKeys = useMemo(() => {
    const keys = new Set()
    if (heroId) keys.add(`champion:${heroId}`)
    for (const item of configItems) keys.add(`item:${item.id}`)
    for (const id of activeAugments) keys.add(`hextech:${id}`)
    return keys
  }, [heroId, configItems, activeAugments])

  const configKey = [
    heroId,
    configItems.map((item) => item.id).join(','),
    activeAugments.join(','),
  ].join('|')

  useEffect(() => {
    if (!visible) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      if (!heroId && !configItems.length && !activeAugments.length) {
        setRules({ loading: false, facts: [], error: '' })
        return
      }
      setRules((prev) => ({ ...prev, loading: true, error: '' }))
      const result = await safeCall('knowledgeQuery', {
        championId: heroId || undefined,
        itemIds: configItems.map((item) => item.id),
        augmentIds: activeAugments,
      })
      if (cancelled) return
      if (result.ok && result.data) setRules({ loading: false, facts: result.data.facts || [], error: '' })
      else setRules({ loading: false, facts: [], error: result.error || '查询失败' })
    }, 180)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [visible, configKey])

  const groups = useMemo(() => classifyFacts(rules.facts), [rules.facts])

  const searchKey = `${search.query}|${search.verdict}|${search.includeContext}`
  useEffect(() => {
    if (!visible) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      setSearchRes((prev) => ({ ...prev, loading: true, error: '' }))
      const payload = {
        query: search.query.trim() || undefined,
        verdict: search.verdict !== 'all' ? search.verdict : undefined,
        includeContext: !!search.includeContext,
        limit: SEARCH_LIMIT,
        offset: 0,
      }
      const result = await safeCall('knowledgeSearch', payload)
      if (cancelled) return
      if (result.ok && result.data) {
        setSearchRes({ loading: false, facts: result.data.facts || [], total: result.data.total || 0, error: '' })
      } else {
        setSearchRes({ loading: false, facts: [], total: 0, error: result.error || '搜索失败' })
      }
    }, 220)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [visible, searchKey])

  const loadMoreSearch = useCallback(async () => {
    if (moreLoading || searchRes.facts.length >= searchRes.total) return
    setMoreLoading(true)
    const offset = searchRes.facts.length
    const result = await safeCall('knowledgeSearch', {
      query: search.query.trim() || undefined,
      verdict: search.verdict !== 'all' ? search.verdict : undefined,
      includeContext: !!search.includeContext,
      limit: SEARCH_LIMIT,
      offset,
    })
    if (result.ok && result.data) {
      setSearchRes((prev) => ({
        loading: false,
        facts: [...prev.facts, ...(result.data.facts || [])],
        total: result.data.total || prev.total,
        error: '',
      }))
    } else {
      setNotice(result.error || '加载更多失败')
    }
    setMoreLoading(false)
  }, [moreLoading, searchRes, search])

  const setAugments = useCallback(async (next) => {
    setNotice('')
    const unique = []
    for (const raw of next) {
      const id = Number(raw)
      if (Number.isFinite(id) && !unique.includes(id)) unique.push(id)
    }
    if (!inScopeGame) {
      setLocalAugments(unique)
      return
    }
    setAugBusy(true)
    const result = await safeCall('knowledgeSetAugments', unique)
    if (result.ok && result.data) {
      if (result.data.state) setLive(result.data.state)
    } else {
      setNotice(result.error || '写入海克斯失败')
    }
    setAugBusy(false)
  }, [inScopeGame])

  const toggleAugment = useCallback((id) => {
    const numeric = Number(id)
    const next = activeAugments.includes(numeric)
      ? activeAugments.filter((value) => value !== numeric)
      : [...activeAugments, numeric]
    setAugments(next)
  }, [activeAugments, setAugments])

  const addItem = useCallback((raw) => {
    const id = Number(raw)
    if (!Number.isFinite(id)) return
    setItemsManual((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }, [])

  const removeItem = useCallback((id) => {
    setItemsManual((prev) => prev.filter((value) => Number(value) !== Number(id)))
  }, [])

  const clearManual = useCallback(() => {
    setHeroManual(0)
    setItemsManual([])
    if (!inScopeGame) setLocalAugments([])
    else setAugments([])
  }, [inScopeGame, setAugments])

  const statusLine = useMemo(() => {
    if (!live) return '正在读取对局状态…'
    if (!live.connected) return '未连接游戏客户端，可在下面手动选择英雄、装备和海克斯演练'
    if (!live.inGame) return '已连接客户端，当前不在对局中，可手动演练或直接搜索攻略'
    if (!live.inScope) return `当前模式不是海克斯大乱斗（${(live.game && live.game.mode) || '未知模式'}），规则不会自动匹配`
    const time = live.game && live.game.time != null ? formatGameTime(live.game.time) : '--:--'
    return `海克斯大乱斗对局中 · ${time} · 英雄与装备自动识别`
  }, [live])

  const stats = (meta && meta.stats) || {}
  const factCount = (meta && meta.fact_count) || stats.facts || 0
  const reviewCount = stats.facts_needs_review || 0
  const championOptions = useMemo(() => {
    const list = (entities && entities.champions) || []
    return list.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'))
  }, [entities])
  const itemOptions = useMemo(() => {
    const list = (entities && entities.items) || []
    return list.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'))
  }, [entities])

  const liveAddedIds = useMemo(() => {
    const added = live && live.changes && Array.isArray(live.changes.itemsAdded) ? live.changes.itemsAdded : []
    return added.map((item) => Number(item.canonical_item_id || item.itemId)).filter(Number.isFinite)
  }, [live])

  const configEmpty = !heroId && !configItems.length && !activeAugments.length
  const rulesLoading = rules.loading && !rules.facts.length

  return (
    <div className="hx-wrap">
      <header className="hx-head">
        <div className="hx-head-main">
          <div className="btx-eyebrow"><i /> HEXTECH MAYHEM <em>//</em> KNOWLEDGE ASSISTANT</div>
          <h1>海克斯大乱斗助手</h1>
          <p className="btx-lede">自动认出这一局的英雄和装备，把可能触发的联动、bug 和坑提前排出来。海克斯三选一游戏接口读不到，在右边点一下补上，它会把相关规则一起算进来。</p>
        </div>
        <div className="hx-head-side">
          <div className={'hx-live' + (inScopeGame ? ' is-on' : '')}>
            <i />
            <span>{inScopeGame ? '对局中' : (live && live.connected && live.inGame && !live.inScope ? '非海克斯模式' : '未连接对局')}</span>
          </div>
          <button type="button" className="btx-btn" onClick={loadAll} disabled={refreshing}>{refreshing ? '刷新中…' : '刷新状态'}</button>
        </div>
      </header>

      {notice ? <div className="btx-error" role="alert">{notice}</div> : null}

      <div className="hx-grid">
        <div className="hx-main">
          <section className="hx-card hx-config">
            <header className="hx-card-head">
              <div className="hx-card-title"><span className="hx-idx">01</span><h2>本局配置</h2></div>
              <button type="button" className="hx-ghost-btn" onClick={clearManual}>清空手动选择</button>
            </header>

            <div className="hx-hero-row">
              <EntityIcon kind="champion" id={heroId} name={heroName} size={44} />
              <div className="hx-hero-txt">
                <b>{heroName || '还没选英雄'}</b>
                <span>{statusLine}</span>
              </div>
              <label className="hx-inline-field">
                <span>英雄</span>
                <select
                  className="hx-select"
                  value={heroManual || ''}
                  onChange={(e) => setHeroManual(Number(e.target.value) || 0)}
                >
                  <option value="">自动识别{liveChampionId ? ` · ${heroName}` : ''}</option>
                  {championOptions.map((champ) => (
                    <option key={champ.id} value={champ.id}>{champ.name}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="hx-block">
              <div className="hx-block-head">
                <span className="hx-label">当前装备</span>
                <em>自动识别 {liveSelf && liveSelf.items ? liveSelf.items.length : 0} 件 · 手动 {itemsManual.length} 件</em>
              </div>
              <div className="hx-chips">
                {configItems.length ? configItems.map((item) => (
                  <span key={item.id} className={'hx-entity hx-item-chip' + (liveAddedIds.includes(item.id) ? ' is-new' : '')}>
                    <EntityIcon kind="item" id={item.id} name={item.name} size={16} />
                    <span>{item.name}</span>
                    {!item.auto ? (
                      <button type="button" className="hx-entity-x" onClick={() => removeItem(item.id)} aria-label={`移除 ${item.name}`}>×</button>
                    ) : null}
                  </span>
                )) : <span className="hx-empty-inline">暂无装备。对局中会自动出现，也可以手动加一件来演练。</span>}
              </div>
              <select
                className="hx-select hx-add-item"
                value=""
                onChange={(e) => { if (e.target.value) addItem(e.target.value) }}
                aria-label="添加装备"
              >
                <option value="">＋ 添加装备（用来手动演练出装搭配）</option>
                {itemOptions.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </div>

            <div className="hx-block">
              <div className="hx-block-head">
                <span className="hx-label">已选海克斯</span>
                <em>{activeAugments.length ? `已选 ${activeAugments.length} 个` : '从右侧「海克斯速选」里点选'}</em>
              </div>
              <div className="hx-chips">
                {activeAugments.length ? activeAugments.map((id) => (
                  <span key={id} className="hx-entity hx-aug-chip">
                    <EntityIcon kind="hextech" id={id} name={augmentNameById(id)} size={16} />
                    <span>{augmentNameById(id)}</span>
                    <button type="button" className="hx-entity-x" onClick={() => toggleAugment(id)} aria-label={`移除 ${augmentNameById(id)}`}>×</button>
                  </span>
                )) : <span className="hx-empty-inline">还没补海克斯。补上之后，和当前英雄、装备能组合触发的规则会出现在下面。</span>}
              </div>
              {!inScopeGame ? (
                <p className="hx-hint">现在不在海克斯大乱斗对局里：上面这些只用来演练，不会写进游戏；进入对局后点选会直接作用到这一局。</p>
              ) : null}
            </div>
          </section>

          <section className="hx-card hx-risk-card">
            <header className="hx-card-head">
              <div className="hx-card-title">
                <span className="hx-idx">02</span>
                <h2>现在要注意的</h2>
                {groups.risks.length ? <span className="hx-count is-risk">{groups.risks.length}</span> : null}
              </div>
              <span className="hx-card-sub">当前配置里有 ≥2 项同时命中的风险规则</span>
            </header>
            {rules.error ? <div className="hx-inline-error">{rules.error}</div> : null}
            {rulesLoading ? (
              <div className="hx-loading">正在匹配知识库…</div>
            ) : groups.risks.length ? (
              <div className="hx-facts">
                {groups.risks.map((fact) => <FactCard key={fact.uid} fact={fact} currentKeys={currentKeys} />)}
              </div>
            ) : (
              <div className="hx-calm">
                <i />
                <div>
                  <b>{configEmpty ? '先告诉我你这局的英雄、装备或海克斯' : (rules.facts.length ? '暂时没有需要警惕的组合' : '当前配置没有命中任何规则')}</b>
                  <span>{configEmpty ? '可以在上面选英雄、加装备，或从右侧点海克斯；也可以直接在下面搜关键词。' : '当前只命中了单件相关的说明，见下方「单件相关」。继续补海克斯后这里会自动更新。'}</span>
                </div>
              </div>
            )}
          </section>

          <section className="hx-card">
            <header className="hx-card-head">
              <div className="hx-card-title">
                <span className="hx-idx">03</span>
                <h2>推荐给你</h2>
                {groups.recommends.length ? <span className="hx-count">{groups.recommends.length}</span> : null}
              </div>
              <span className="hx-card-sub">当前配置里能联动、能用上的正向规则</span>
            </header>
            {groups.recommends.length ? (
              <div className="hx-facts">
                {groups.recommends.map((fact) => <FactCard key={fact.uid} fact={fact} currentKeys={currentKeys} />)}
              </div>
            ) : (
              <p className="hx-empty-line">{configEmpty ? '配置齐之后，这里会列出属于你这套组合的玩法和联动。' : '还没发现可以一起用的联动，可以补一个海克斯或装备再看看。'}</p>
            )}
          </section>

          <section className="hx-card hx-singles-card">
            <header className="hx-card-head">
              <div className="hx-card-title">
                <span className="hx-idx">04</span>
                <h2>单件相关</h2>
                {groups.singles.length ? <span className="hx-count is-quiet">{groups.singles.length}</span> : null}
              </div>
              <button type="button" className="hx-ghost-btn" onClick={() => setShowSingles((value) => !value)} disabled={!groups.singles.length}>
                {showSingles ? '收起' : '展开'}
              </button>
            </header>
            <p className="hx-card-sub">只和当前某一个英雄 / 装备 / 海克斯有关的规则，不一定和整套配置一起触发。</p>
            {showSingles && groups.singles.length ? (
              <div className="hx-facts">
                {groups.singles.map((fact) => <FactCard key={fact.uid} fact={fact} currentKeys={currentKeys} />)}
              </div>
            ) : null}
          </section>

          <section className="hx-card hx-search-card">
            <header className="hx-card-head">
              <div className="hx-card-title"><span className="hx-idx">05</span><h2>搜索全部攻略</h2></div>
              <span className="hx-card-sub">知识库共 {factCount || '—'} 条规则</span>
            </header>
            <div className="hx-search-bar">
              <input
                className="hx-input"
                type="search"
                value={search.query}
                onChange={(e) => setSearch((prev) => ({ ...prev, query: e.target.value }))}
                placeholder="搜英雄、装备、海克斯或结论，例如：拯救 奥拉夫 / 全屏身法 / bug"
                aria-label="搜索攻略关键词"
              />
              {search.query ? (
                <button type="button" className="hx-ghost-btn" onClick={() => setSearch((prev) => ({ ...prev, query: '' }))}>清空</button>
              ) : null}
            </div>
            <div className="hx-verdict-bar" role="tablist" aria-label="按结论类型筛选">
              <button
                type="button"
                role="tab"
                aria-selected={search.verdict === 'all'}
                className={'hx-verdict-chip' + (search.verdict === 'all' ? ' is-active' : '')}
                onClick={() => setSearch((prev) => ({ ...prev, verdict: 'all' }))}
              >全部</button>
              {VERDICT_ORDER.map((verdict) => (
                <button
                  key={verdict}
                  type="button"
                  role="tab"
                  aria-selected={search.verdict === verdict}
                  className={'hx-verdict-chip tone-' + verdictTone(verdict) + (search.verdict === verdict ? ' is-active' : '')}
                  onClick={() => setSearch((prev) => ({ ...prev, verdict }))}
                >{verdict}</button>
              ))}
            </div>
            <label className="hx-check">
              <input
                type="checkbox"
                checked={search.includeContext}
                onChange={(e) => setSearch((prev) => ({ ...prev, includeContext: e.target.checked }))}
              />
              <span>把「只是顺口提到」的规则也算进来</span>
            </label>
            <div className="hx-search-meta">
              {searchRes.loading ? '搜索中…' : `找到 ${searchRes.total} 条${searchRes.facts.length < searchRes.total ? `，已显示 ${searchRes.facts.length} 条` : ''}`}
            </div>
            {searchRes.error ? <div className="hx-inline-error">{searchRes.error}</div> : null}
            {!searchRes.loading && !searchRes.error && !searchRes.facts.length ? (
              <div className="hx-empty-line">没找到匹配的攻略，换个关键词或把结论类型切到「全部」试试。</div>
            ) : null}
            <div className="hx-facts">
              {searchRes.facts.map((fact) => <FactCard key={fact.uid} fact={fact} currentKeys={currentKeys} />)}
            </div>
            {searchRes.facts.length < searchRes.total ? (
              <button type="button" className="hx-more-btn" onClick={loadMoreSearch} disabled={moreLoading}>
                {moreLoading ? '加载中…' : `加载更多（还有 ${searchRes.total - searchRes.facts.length} 条）`}
              </button>
            ) : null}
          </section>
        </div>

        <aside className="hx-side">
          <section className="hx-card hx-picker-card">
            <header className="hx-card-head">
              <div className="hx-card-title"><span className="hx-idx">A</span><h2>海克斯速选</h2></div>
              {activeAugments.length ? (
                <button type="button" className="hx-ghost-btn" onClick={() => setAugments([])} disabled={augBusy}>清空已选</button>
              ) : null}
            </header>
            <input
              className="hx-input"
              type="search"
              value={hexQuery}
              onChange={(e) => setHexQuery(e.target.value)}
              placeholder="搜海克斯名称，例如：拯救、潘多拉"
              aria-label="搜索海克斯"
            />
            <p className="hx-hint">点一下加入当前配置，再点一下移除{inScopeGame ? '；会同步到这一局。' : '。'}</p>
            <div className="hx-hex-list">
              {hexLoading && !hexList.length ? <div className="hx-loading">正在加载海克斯…</div> : null}
              {!hexLoading && !hexList.length ? <div className="hx-empty-line">没有找到这个海克斯。</div> : null}
              {hexList.map((hex) => {
                const on = activeAugments.includes(Number(hex.id))
                return (
                  <button
                    key={hex.id}
                    type="button"
                    className={'hx-hex-row' + (on ? ' is-on' : '')}
                    onClick={() => toggleAugment(hex.id)}
                  >
                    <EntityIcon kind="hextech" id={hex.id} name={hex.name} size={22} />
                    <span className="hx-hex-name">{hex.name}</span>
                    <span className="hx-hex-mark">{on ? '已选' : '＋'}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="hx-card hx-about-card">
            <header className="hx-card-head">
              <div className="hx-card-title"><span className="hx-idx">B</span><h2>知识库小档案</h2></div>
            </header>
            <dl className="hx-stats">
              <div><dt>规则总数</dt><dd>{factCount || '—'}</dd></div>
              <div><dt>待核实</dt><dd>{reviewCount || '—'}</dd></div>
              <div><dt>覆盖模式</dt><dd className="is-text">海克斯大乱斗</dd></div>
            </dl>
            <p className="hx-hint">数据来自公开攻略视频整理。游戏接口拿不到海克斯三选一的候选，所以需要手动补选到的海克斯；英雄和装备进入对局后会自动识别。</p>
          </section>
        </aside>
      </div>
    </div>
  )
}
