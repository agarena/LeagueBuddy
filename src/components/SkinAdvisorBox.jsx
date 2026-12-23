// AI 选皮肤顾问输入框 + 分级建议弹窗（从总览页拆出，放在皮肤页右上角）。
import { useMemo, useState } from 'react'
import AnalysisModal from './AnalysisModal.jsx'
import { IconArrowUp, IconImage } from './Icon.jsx'

const PLACEHOLDER =
  '输入你抽到的皮肤名称，结合皮肤质量与已拥有皮肤等数据，帮你选择更适合你的皮肤，如「山海绘卷 科加斯 ；逆命 塔里克」，也可以直接粘贴方案口令。'

export default function SkinAdvisorBox({
  collection,
  usage,
  stats,
  analysis,
  analysisPlanId,
  picked,
  onAnalyze,
  onTogglePick,
  onPickAll,
  analyzeBusy,
  onOpenSkins,
  variant = 'panel',
}) {
  const champs = (collection && collection.champions) || []
  const usageMap = (usage && usage.byChampion) || {}
  const statsMap = (stats && stats.byChampion) || {}

  const [text, setText] = useState('')
  const [imgNote, setImgNote] = useState('')
  const [modalStage, setModalStage] = useState(null)
  const [planName, setPlanName] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [matchItems, setMatchItems] = useState([])
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [searchQ, setSearchQ] = useState('')
  const [allSkins, setAllSkins] = useState(null)
  const [parsing, setParsing] = useState(false)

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
    if (typeof onAnalyze === 'function') await onAnalyze(names.join('\n'), planName, expiresAt)
  }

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

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }

  const modal = modalStage ? (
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
  ) : null

  if (variant === 'compact') {
    return (
      <div className="skin-advisor-compact" role="region" aria-label="AI 选皮肤顾问">
        <div className="skin-advisor-field">
          <textarea
            className="skin-advisor-input"
            rows={2}
            placeholder="输入皮肤名或粘贴方案口令，AI 帮你选皮肤（如：山海绘卷 科加斯；逆命 塔里克）"
            aria-label="输入皮肤名或方案口令，AI 帮你选皮肤"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className="skin-advisor-send"
            title="开始比较"
            aria-label="开始比较"
            disabled={!text.trim() || analyzeBusy || parsing}
            onClick={() => send()}
          >
            {analyzeBusy || parsing ? <span className="spin" /> : <IconArrowUp size={16} />}
          </button>
        </div>
        {imgNote ? <div className="skin-advisor-note">{imgNote}</div> : null}
        {modal}
      </div>
    )
  }

  return (
    <div className="skin-advisor-panel">
      <div className="ds-box">
        <textarea
          className="ds-textarea"
          placeholder={PLACEHOLDER}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {imgNote ? <div className="ds-note">{imgNote}</div> : null}
        <div className="ds-actions">
          <button className="ds-plus" title="图片识别已移除，请直接输入皮肤名" onClick={handleImage}>
            <IconImage size={16} />
          </button>
          <div className="spacer" />
          <button className="ds-send" disabled={!text.trim() || analyzeBusy || parsing} onClick={() => send()} title="开始比较">
            {analyzeBusy || parsing ? <span className="spin" /> : <IconArrowUp size={17} />}
          </button>
        </div>
      </div>
      {modal}
    </div>
  )
}
