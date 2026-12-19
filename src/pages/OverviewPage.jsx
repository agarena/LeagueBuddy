import { useEffect, useMemo, useRef, useState } from 'react'
import { rarityClass, fmtRp, ROLE_LABELS } from '../lib.js'
import ChampAvatar from '../components/ChampAvatar.jsx'
import Thumb from '../components/Thumb.jsx'
import AnalysisModal from '../components/AnalysisModal.jsx'
import NotConnected from '../components/NotConnected.jsx'
import LoadingState from '../components/LoadingState.jsx'
import SkinMiniCard from '../components/SkinMiniCard.jsx'
import { IconPlus, IconArrowUp, IconImage } from '../components/Icon.jsx'
import { PageHead } from '../components/deck/index.js'
import { summonerNameText, useShowSummonerName } from '../lib/nameVisibility.js'

const GEM = {
  kUltimate: { n: 9, label: '终极' },
  kMythic: { n: 8, label: '神话' },
  kExalted: { n: 10, label: '卓越' },
  kTranscendent: { n: 11, label: '圣堂' },
  kLegendary: { n: 5, label: '传说' },
  kEpic: { n: null, label: '史诗' },
  kRare: { n: 7, label: '稀有' },
  kNoRarity: { n: 7, label: '普通' },
}
const GEM_ORDER = ['kUltimate', 'kMythic', 'kExalted', 'kTranscendent', 'kLegendary', 'kEpic', 'kRare', 'kNoRarity']

function ChampIconRow({ list, tierMap, max = 13 }) {
  const [open, setOpen] = useState(false)
  if (!list.length) return <div className="small dim">无</div>
  const shown = open ? list : list.slice(0, max)
  return (
    <>
      <div className="icon-row">
        {shown.map((c) => (
          <div key={c.id} className="icon-cell" title={`${c.name}${tierMap[c.id] ? ' · T' + tierMap[c.id] : ''}`}>
            <ChampAvatar id={c.id} name={c.name} size={32} radius={6} />
            {tierMap[c.id] ? <span className={'tier-chip t' + tierMap[c.id] + ' icon-tier'}>T{tierMap[c.id]}</span> : null}
          </div>
        ))}
      </div>
      {list.length > max ? (
        <button className="fg-more" onClick={() => setOpen((v) => !v)}>
          {open ? '收起' : `展开全部（${list.length} 位）`}
        </button>
      ) : null}
    </>
  )
}

function FavCard({ champ, tier, lv, ownedSkins, missingSkins, total, priceMap }) {

  const ownedSorted = ownedSkins
    .slice()
    .sort((a, b) => (b.rarityRank || 0) - (a.rarityRank || 0) || (b.releaseAt || 0) - (a.releaseAt || 0))
    .slice(0, 3)

  const promoOf = (id) => {
    const p = priceMap && priceMap[id]
    if (!p) return null
    const parts = []
    if (p.limitedTime) parts.push('限时销售')
    if (p.discountPct > 0) parts.push('-' + p.discountPct + '%')
    else if (p.mythicSale) parts.push('-' + p.mythicSale.discountPct + '%')
    return parts.length ? { text: parts.join(' '), onSale: true } : null
  }

  const missingSorted = missingSkins
    .map((s) => ({ ...s, promo: promoOf(s.id) }))
    .sort((a, b) => {
      const pa = a.promo ? 1 : 0
      const pb = b.promo ? 1 : 0
      if (pa !== pb) return pb - pa
      return (b.releaseAt || 0) - (a.releaseAt || 0)
    })

  const COL = 5
  const need = COL * 2 - ownedSorted.length
  const fill = missingSorted.slice(0, Math.max(0, need))
  const cells = [
    ...ownedSorted.map((s) => ({ ...s, owned: true })),
    ...fill.map((s) => ({ ...s, owned: false })),
  ]

  return (
    <div className="fav-card-v2">
      <div className="fc-head">
        <ChampAvatar id={champ.id} name={champ.name} size={36} radius={8} />
        <span className="fc-champ">{champ.name}</span>
        {tier ? <span className={'tier-chip t' + tier}>T{tier}</span> : null}
        {lv ? <span className="fc-lv">LV.{lv}</span> : null}
        <div className="spacer" />
        <span className="fc-count">
          {ownedSkins.length}/{total}
        </span>
      </div>

      <div className="fc-grid">
        {cells.map((s) => (
          <SkinMiniCard key={s.id + (s.owned ? '-o' : '-m')} skin={s} />
        ))}
        {!cells.length ? <div className="fc-empty">该英雄还没有皮肤</div> : null}
      </div>
    </div>
  )
}
const PLACEHOLDER =
  '输入你抽到的皮肤名称，结合皮肤质量与已拥有皮肤等数据，帮你选择更适合你的皮肤，如「山海绘卷 科加斯 ；逆命 塔里克」，也可以直接粘贴方案口令。'

export default function OverviewPage({ status, onRefresh, onElevate, collection, usage, stats, analysis, analysisPlanId, picked, onAnalyze, onTogglePick, onPickAll, analyzeBusy, onOpenSkins }) {
  const showName = useShowSummonerName()
  const s = (collection && collection.stats) || {}
  const champs = (collection && collection.champions) || []
  const usageMap = (usage && usage.byChampion) || {}
  const statsMap = (stats && stats.byChampion) || {}

  const [text, setText] = useState('')
  const [imgNote, setImgNote] = useState('')
  const [modalStage, setModalStage] = useState(null)
  const [planName, setPlanName] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const confirmRef = useRef(null)
  const [matchItems, setMatchItems] = useState([])
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [searchQ, setSearchQ] = useState('')
  const [allSkins, setAllSkins] = useState(null)
  const [priceMap, setPriceMap] = useState({})
  const [parsing, setParsing] = useState(false)

  useEffect(() => {
    if (!window.lol || !window.lol.storeItems) return
    window.lol.storeItems({ view: 'all' }).then((r) => {
      if (!r || !r.ok) return
      const m = {}
      for (const x of r.data.items || []) m[x.skinId] = x
      setPriceMap(m)
    })
  }, [])

  const tierOf = (id) => (statsMap[id] && statsMap[id].ranked ? statsMap[id].ranked.tier : null)
  const tierMap = useMemo(() => {
    const m = {}
    for (const c of champs) m[c.id] = tierOf(c.id)
    return m
  }, [champs, statsMap])

  const gemStats = useMemo(() => {
    const all = []
    for (const c of champs) for (const sk of c.skins || []) if (!sk.isBase) all.push(sk)
    const map = new Map()
    for (const sk of all) {
      const r = sk.rarity || 'kNoRarity'
      if (!map.has(r)) map.set(r, { owned: 0, total: 0 })
      const e = map.get(r)
      e.total += 1
      if (sk.owned) e.owned += 1
    }
    return GEM_ORDER.filter((k) => map.has(k)).map((k) => ({
      key: k,
      label: (GEM[k] || {}).label || k,
      gem: (GEM[k] || {}).n || null,
      ...map.get(k),
    }))
  }, [champs])

  const favs = useMemo(() => {
    return champs
      .map((c) => ({ ...c, u: usageMap[c.id] }))
      .filter((c) => c.owned && c.u)
      .sort((a, b) => (b.u.score || 0) - (a.u.score || 0))
      .slice(0, 6)
      .map((c) => {
        const skins = (c.skins || []).filter((x) => !x.isBase)
        const ownedSk = skins.filter((x) => x.owned).sort((a, b) => (b.releaseAt || 0) - (a.releaseAt || 0))
        const missSk = skins.filter((x) => !x.owned).sort((a, b) => (b.releaseAt || 0) - (a.releaseAt || 0))
        return { champ: c, ownedSk, missSk, total: skins.length, lv: c.u && c.u.masteryLevel, tier: tierOf(c.id) }
      })
  }, [champs, usageMap, statsMap])

  const zeroSkin = useMemo(
    () =>
      champs
        .filter((c) => c.owned && c.ownedSkinCount === 0)
        .sort((a, b) => ((usageMap[b.id] || {}).score || 0) - ((usageMap[a.id] || {}).score || 0)),
    [champs, usageMap]
  )
  const noEpic = useMemo(() => champs.filter((c) => c.owned && (c.maxOwnedRarityRank || 0) < 3), [champs])
  const noLegend = useMemo(() => champs.filter((c) => c.owned && (c.maxOwnedRarityRank || 0) < 4), [champs])

  const ctxMap = useMemo(() => {
    const byChamp = {}
    const byTier = {}
    const byChroma = {}
    const byRarity = {}
    for (const c of champs) {
      const skins = (c.skins || []).filter((x) => !x.isBase)
      byChamp[c.id] = {
        skinOwned: c.ownedSkinCount || 0,
        skinTotal: skins.length,
        maxOwnedLabel: c.maxOwnedRarityLabel || '无',
        masteryLevel: (usageMap[c.id] && usageMap[c.id].masteryLevel) || 0,
      }
      const st = statsMap[c.id]
      byTier[c.id] = {
        ranked: st && st.ranked ? st.ranked.tier : null,
        aram: st && st.aram ? st.aram.tier : null,
      }

      byRarity[c.id] = {}
      for (const sk of skins) {
        if (sk.owned) byRarity[c.id][sk.rarity] = (byRarity[c.id][sk.rarity] || 0) + 1
      }

      for (const sk of skins) {
        const list = sk.chromaList || []
        if (!list.length) continue
        let co = 0
        let po = 0
        for (const x of list) {
          if (!x.owned) continue
          if (x.prestige) po += 1
          else co += 1
        }
        byChroma[sk.id] = {
          chromaOwned: co,
          chromaTotal: list.filter((x) => !x.prestige).length,
          prestigeOwned: po,
          prestigeTotal: list.filter((x) => x.prestige).length,
        }
      }
    }
    return { byChamp, byTier, byChroma, byRarity }
  }, [champs, usageMap, statsMap])

  const pct = s.skinTotal ? (s.skinOwned / s.skinTotal) * 100 : 0

  const makeDefaultPlanName = async () => {
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const day = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    let n = 1
    try {
      const r = await window.lol.listPlans()
      const list = (r && r.ok && r.data.plans) || []
      n = list.filter((p) => String(p.name || '').startsWith(day)).length + 1
    } catch {
      /* 忽略 */
    }
    return day + ' 方案' + n
  }

  const handleImage = () => {
    setImgNote('已不再支持图片识别，请直接输入皮肤名，或粘贴方案分享码')
  }

  const send = async (overrideText) => {
    const raw = typeof overrideText === 'string' ? overrideText : text || ''
    if (!raw.trim()) return
    setParsing(true)
    setImgNote('')
    try {

      if (/咕咕[\s\S]{2,400}嘎嘎/.test(raw)) {
        const ir = await window.lol.importPlan({ code: raw })
        if (!ir || !ir.ok) {
          setImgNote((ir && ir.error) || '分享码解析失败')
          return
        }
        const ids = (ir.data.plan && ir.data.plan.skinIds) || []
        if (!ids.length) {
          setImgNote('分享码里没有皮肤')
          return
        }

        const byId = new Map()
        for (const c of (collection && collection.champions) || []) {
          for (const sk of c.skins || []) {
            if (sk.isBase) continue
            byId.set(sk.id, {
              skinId: sk.id,
              skinName: sk.name,
              championId: c.id,
              championName: c.name,
              rarity: sk.rarity,
              rarityLabel: sk.rarityLabel,
              tilePath: sk.tilePath,
              splashPath: sk.splashPath,
              releaseLabel: sk.releaseLabel,
              releaseAt: sk.releaseAt,
              owned: !!sk.owned,
            })
          }
        }

        const items = ids.map((id) => byId.get(id)).filter(Boolean)
        if (!items.length) {
          setImgNote('分享码解出 ' + ids.length + ' 款，但藏品里没找到（可能客户端未连接）')
          return
        }
        setMatchItems(items)
        setSelectedIds(new Set(items.map((x) => x.skinId)))
        setPlanName(await makeDefaultPlanName())
        setExpiresAt(ir.data.plan.expiresAt || '')
        setModalStage('confirm')
        return
      }

      const r = await window.lol.skinParse({ text: raw })
      if (!r || !r.ok) {
        setImgNote((r && r.error) || '解析失败')
        return
      }
      const items = r.data.items || []
      if (!items.length) {
        setImgNote('一个皮肤都没匹配上，检查下名字写法')
        return
      }
      setMatchItems(items)
      setSelectedIds(new Set(items.map((x) => x.skinId)))
      setPlanName(await makeDefaultPlanName())
      setExpiresAt((r.data && r.data.expiresAt) || '')
      setModalStage('confirm')

      if (!allSkins && window.lol.storeItems) {
        window.lol.storeItems({ view: 'all' }).then((rr) => {
          if (rr && rr.ok) setAllSkins(rr.data.items || [])
        })
      }
    } catch (e) {
      setImgNote('解析失败：' + (e && e.message ? e.message : String(e)))
    } finally {
      setParsing(false)
    }
  }

  const confirmGo = async () => {
    const names = matchItems.filter((x) => selectedIds.has(x.skinId)).map((x) => x.skinName)
    if (!names.length) return
    setModalStage('result')

    await onAnalyze(names.join('\n'), planName, expiresAt)
  }
  confirmRef.current = confirmGo

  const toggleSel = (id) => {
    setSelectedIds((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const searchHits = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    if (!q || !allSkins) return []
    const inList = new Set(matchItems.map((x) => x.skinId))
    return allSkins
      .filter((x) => !inList.has(x.skinId))
      .filter((x) => x.name.toLowerCase().includes(q) || String(x.championName || '').toLowerCase().includes(q))
      .slice(0, 12)
  }, [searchQ, allSkins, matchItems])

  const addSearchHit = (x) => {
    setMatchItems((prev) => [...prev, { skinId: x.skinId, skinName: x.name, championName: x.championName, tilePath: x.tilePath, rarity: x.rarity, rarityLabel: x.rarityLabel }])
    setSelectedIds((prev) => new Set(prev).add(x.skinId))
    setSearchQ('')
  }

  if (!collection) {
    if (status && status.connected) {
      return <LoadingState title="正在读取收藏数据" hint="连接已建立，正在同步藏品与资产，马上就好" />
    }
    return <NotConnected status={status} onRefresh={onRefresh} onElevate={onElevate} hint="连接客户端后，这里会显示你的收藏完成度、稀有度分布、常玩英雄和皮肤分析" />
  }

  const champPct = s.championTotal ? (s.championOwned / s.championTotal) * 100 : 0
  const sm = collection.summoner || {}

  return (
    <div className="ov-cd-page">
      <PageHead
        code="OVERVIEW"
        en="COLLECTION COMMAND"
        title="收藏总览"
        meta={<p>从收藏完成度、缺口英雄到常玩英雄，一屏定位下一步补哪款皮肤；底部输入想比较的皮肤生成分级建议。</p>}
        actions={
          <>
            <button type="button" className="btn" onClick={onRefresh}>同步藏品</button>
            <button type="button" className="btn primary" onClick={() => onOpenSkins && onOpenSkins(null)}>打开皮肤图鉴</button>
          </>
        }
        strip={[
          { label: '召唤师', value: sm.gameName ? summonerNameText(showName, `${sm.gameName}${sm.tagLine ? `#${sm.tagLine}` : ''}`, '已连接') : '已连接' },
          { label: '藏品目录', value: `${Number(s.skinTotal || 0).toLocaleString('en-US')} 款皮肤` },
          { label: '英雄名册', value: `${s.championTotal || 0} 位英雄` },
          { label: '数据源', value: '本地藏品库' }
        ]}
      />

      <div className="ov-kpis">
        <div className="cd-kpi is-teal">
          <div className="cd-kpi-label"><span>皮肤收藏率</span><span>{s.skinOwned ?? 0} / {s.skinTotal ?? 0}</span></div>
          <div className="cd-kpi-value">{pct.toFixed(1)}<small>%</small></div>
          <div className="cd-bar" style={{ marginTop: 8 }}><i style={{ width: `${Math.min(100, pct)}%` }} /></div>
        </div>
        <div className="cd-kpi">
          <div className="cd-kpi-label"><span>英雄覆盖</span><span>{s.championOwned ?? 0} / {s.championTotal ?? 0}</span></div>
          <div className="cd-kpi-value">{champPct.toFixed(1)}<small>%</small></div>
          <div className="cd-kpi-hint">已拥有英雄占图鉴总数</div>
        </div>
        <div className="cd-kpi is-amber">
          <div className="cd-kpi-label"><span>零皮肤英雄</span><span>ZERO SKIN</span></div>
          <div className="cd-kpi-value">{zeroSkin.length}<small> 位</small></div>
          <div className="cd-kpi-hint">已拥有英雄中尚无任何皮肤</div>
        </div>
        <div className="cd-kpi is-red">
          <div className="cd-kpi-label"><span>高阶缺口</span><span>LEGEND+</span></div>
          <div className="cd-kpi-value">{noLegend.length}<small> 位</small></div>
          <div className="cd-kpi-hint">无传说及以上 · 其中 {noEpic.length} 位无史诗及以上</div>
        </div>
      </div>

      <div className="ov-top">
        <section className="cd-panel ov-left">
          <header className="cd-panel-head">
            <div className="cd-panel-id">
              <span className="cd-panel-code">O2</span>
              <h2 className="cd-panel-title">收藏缺口</h2>
              <span className="cd-panel-en">COLLECTION GAPS</span>
            </div>
            <div className="cd-panel-meta">稀有度覆盖 · 缺口英雄</div>
          </header>
          <div className="cd-panel-body ov-left-body">
            <div className="ov-rarity-bars">
              {gemStats.map((g) => (
                <div className="ov-rarity-row" key={g.key}>
                  <span className="ov-rarity-label">{g.label}</span>
                  <div className="cd-bar"><i style={{ width: `${g.total ? (g.owned / g.total) * 100 : 0}%` }} /></div>
                  <b>{g.owned}<small>/{g.total}</small></b>
                </div>
              ))}
            </div>
            <div className="ov-sec">
              <div className="ov-sec-head"><span>零皮肤英雄</span><b>{zeroSkin.length}</b></div>
              <ChampIconRow list={zeroSkin} tierMap={tierMap} />
            </div>
            <div className="ov-sec">
              <div className="ov-sec-head"><span>无史诗及以上皮肤</span><b>{noEpic.length}</b></div>
              <ChampIconRow list={noEpic} tierMap={tierMap} />
            </div>
            <div className="ov-sec">
              <div className="ov-sec-head"><span>无传说及以上皮肤</span><b>{noLegend.length}</b></div>
              <ChampIconRow list={noLegend} tierMap={tierMap} />
            </div>
          </div>
        </section>

        <section className="cd-panel ov-right">
          <header className="cd-panel-head">
            <div className="cd-panel-id">
              <span className="cd-panel-code">O3</span>
              <h2 className="cd-panel-title">常玩英雄</h2>
              <span className="cd-panel-en">MOST PLAYED</span>
            </div>
            <div className="cd-panel-meta">按综合熟练度排序 · 前 6 位</div>
          </header>
          <div className="cd-panel-body ov-right-body">
            <div className="fav-list">
              {favs.map((f) => (
                <FavCard
                  key={f.champ.id}
                  champ={f.champ}
                  tier={f.tier}
                  lv={f.lv}
                  ownedSkins={f.ownedSk}
                  missingSkins={f.missSk}
                  total={f.total}
                  priceMap={priceMap}
                />
              ))}
              {!favs.length ? <div className="dim small">还没有英雄成就数据</div> : null}
            </div>
          </div>
        </section>
      </div>

      <section className="cd-panel ov-bottom">
        <header className="cd-panel-head">
          <div className="cd-panel-id">
            <span className="cd-panel-code">O4</span>
            <h2 className="cd-panel-title">AI 选皮肤顾问</h2>
            <span className="cd-panel-en">SKIN ADVISOR</span>
          </div>
          <div className="cd-panel-meta">输入皮肤名、粘贴方案口令，确认后生成分级建议</div>
        </header>
        <div className="cd-panel-body">
        <div className="ds-box">
          <textarea
            className="ds-textarea"
            placeholder={PLACEHOLDER}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
          />

          {imgNote ? <div className="ds-note">{imgNote}</div> : null}

          <div className="ds-actions">
            <button className="ds-plus" title="图片识别已移除，请直接输入皮肤名" onClick={handleImage}>
              <IconImage size={16} />
            </button>
            <div className="spacer" />
            <button className="ds-send" disabled={!text.trim() || analyzeBusy} onClick={() => send()} title="开始比较">
              {analyzeBusy ? <span className="spin" /> : <IconArrowUp size={17} />}
            </button>
          </div>
        </div>
        </div>
        {/* 弹窗承载确认与结果，这里不再内嵌 */}
      </section>

      {modalStage ? (
        <AnalysisModal
          stage={modalStage}
          matchItems={matchItems}
          selectedIds={selectedIds}
          onToggle={toggleSel}
          onAddSkin={addSearchHit}
          allSkins={allSkins}
          analysis={analysis}
          picked={picked}
          onTogglePick={onTogglePick}
          onConfirm={confirmGo}
          busy={analyzeBusy}
          ctxMap={ctxMap}
          planId={analysisPlanId}
          onOpenSkins={onOpenSkins}
          planName={planName}
          setPlanName={setPlanName}
          expiresAt={expiresAt}
          setExpiresAt={setExpiresAt}
          onClose={() => setModalStage(null)}
        />
      ) : null}
    </div>
  )
}
