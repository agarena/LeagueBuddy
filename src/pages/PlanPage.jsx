import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtRp } from '../lib.js'
import { buildCtxMap } from '../lib/score.js'
import SkinCard from '../components/SkinCard.jsx'
import AnalysisModal from '../components/AnalysisModal.jsx'
import SkinMiniCard from '../components/SkinMiniCard.jsx'
import {
  buildChampInfoMap,
  buildChromaMap,
  buildStoreItemMap,
  loadStoreItems,
  toSkinCardSkin,
} from '../lib/skinCardData.js'
import ScorePopover from '../components/ScorePopover.jsx'
import { reportRefresh } from '../lib/refreshStatus.js'
import {
  IconCheck,
  IconTrash,
  IconShare,
  IconDownload,
  IconPlus,
  IconSearch,
  IconList,
  IconX,
} from '../components/Icon.jsx'

function SkinGrid({ skins, champInfoMap, chromaMap, ctxMap, onScore, selectable, selectedIds, onToggle, emptyText }) {
  if (!skins.length) {
    return <div className="plan-empty-skins">{emptyText || '这个方案的皮肤在藏品里没找到（客户端可能未连接）'}</div>
  }
  return (
    <div className="plan-skin-grid">
      {skins.map((s) => {
        const cm = chromaMap && chromaMap[s.id]
        const ci = champInfoMap && champInfoMap[s.championId]

        const sid = s.skinId != null ? s.skinId : s.id
        return (
          <SkinCard
            key={s.id}
            skin={s}
            champInfo={ci}
            chromaInfo={cm || (ctxMap && ctxMap.byChroma && ctxMap.byChroma[s.id]) || {}}
            ctxMap={ctxMap}
            onOpenChamp={() => {}}
            onScore={onScore}
            selectable={!!selectable}
            selected={!!(selectedIds && selectedIds.has(Number(sid)))}
            onToggle={onToggle}
          />
        )
      })}
    </div>
  )
}

export default function PlanPage({ collection, usage, stats, connected, onOpenSkins, visible, refreshToken = 0 }) {
  const [plans, setPlans] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importCode, setImportCode] = useState('')
  const [editingName, setEditingName] = useState(null)
  const [expireDraft, setExpireDraft] = useState(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [confirmDel, setConfirmDel] = useState(null)
  const [editMode, setEditMode] = useState(false)
  const [removeSel, setRemoveSel] = useState(() => new Set())
  const cancelExpireRef = useRef(false)
  const [scoreTarget, setScoreTarget] = useState(null)
  const [storeData, setStoreData] = useState(null)
  const [storeLoading, setStoreLoading] = useState(false)
  const [storeError, setStoreError] = useState(null)

  useEffect(() => {
    if (visible === false || !connected) return
    let alive = true
    setStoreLoading(true)
    loadStoreItems().then((r) => {
      if (!alive) return
      if (r.ok) setStoreData(r.data)
      else setStoreError(r.error)
      setStoreLoading(false)
    })
    return () => {
      alive = false
    }
  }, [visible, connected])

  const load = async () => {
    try {
      const r = await window.lol.listPlans()
      if (r && r.ok) {
        const list = r.data.plans || []
        setPlans(list)
        if (!activeId && list.length) setActiveId(list[0].id)
        reportRefresh('plans', { ok: true, note: `${list.length} 个方案` })
      } else {
        reportRefresh('plans', { ok: false, note: (r && r.error) || '读取方案失败' })
      }
    } catch (event) {
      reportRefresh('plans', { ok: false, note: (event && event.message) || '读取方案失败' })
    }
  }

  useEffect(() => {
    if (visible === false) return
    load()
  }, [visible, collection])

  // 顶栏全局刷新：重新读取方案列表
  useEffect(() => {
    if (!refreshToken) return
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  const skinMap = useMemo(() => {
    const m = new Map()
    for (const c of (collection && collection.champions) || []) {
      for (const s of c.skins || []) {
        if (s.isBase) continue
        m.set(s.id, { ...s, name: s.name, championId: c.id, championName: c.name })
      }
    }
    return m
  }, [collection])

  const ctxMap = useMemo(() => buildCtxMap(collection, usage, stats), [collection, usage, stats])
  const champInfoMap = useMemo(
    () => buildChampInfoMap(collection, usage, stats),
    [collection, usage, stats]
  )
  const chromaMap = useMemo(() => buildChromaMap(collection), [collection])
  const storeItemMap = useMemo(() => buildStoreItemMap(storeData), [storeData])
  const active = plans.find((p) => p.id === activeId) || null
  const activeSkins = useMemo(() => {
    if (!active) return []
    return (active.skinIds || [])
      .map((id) => toSkinCardSkin(skinMap.get(id), storeItemMap.get(id)))
      .filter(Boolean)
  }, [active, skinMap, storeItemMap])

  const planAnalysis = useMemo(() => {
    if (!active) return null
    const groups = { S: [], A: [], B: [], C: [], D: [], skip: [] }
    for (const s of activeSkins) {
      const sid = Number(s.skinId != null ? s.skinId : s.id)
      const originalRp = s.originalRp != null ? s.originalRp : (s.price && s.price.originalRp) || 0
      const rp = s.rp != null ? s.rp : (s.price && s.price.rp) || 0
      groups[s.owned ? 'skip' : 'B'].push({
        skinId: sid,
        skinName: s.name,
        championId: s.championId,
        championName: s.championName,
        rarity: s.rarity,
        rarityLabel: s.rarityLabel,
        rarityRank: s.rarityRank || 0,
        legacy: !!s.legacy,
        tilePath: s.tilePath,
        splashPath: s.splashPath,
        releaseLabel: s.releaseLabel || null,
        releaseAt: s.releaseAt || 0,
        price: { rp, originalRp, discountPct: s.discountPct || 0 },
      })
    }
    return { groups, items: activeSkins, summary: { matched: activeSkins.length } }
  }, [active, activeSkins])

  const totalRp = activeSkins.reduce((s, x) => s + (x.rp != null ? x.rp : (x.price && x.price.rp) || 0), 0)

  const shareById = async (id, name) => {
    const r = await window.lol.sharePlan(id)
    if (!r || !r.ok || !r.data) {
      setMsg((r && r.error) || '生成口令失败')
      setTimeout(() => setMsg(''), 4000)
      return
    }
    const exp = r.data.expiresAt ? ' 到期' + r.data.expiresAt : ''
    const full = '【' + (name || '方案') + '】口令 ' + r.data.code + exp
    const cp = await window.lol.copyText(full)
    setMsg(cp && cp.ok ? '已复制：' + full : '复制失败')
    setTimeout(() => setMsg(''), 6000)
  }

  const doShare = async () => {
    if (!active) return
    const r = await window.lol.sharePlan(active.id)
    if (!r || !r.ok || !r.data) {
      setMsg((r && r.error) || '生成口令失败')
      setTimeout(() => setMsg(''), 4000)
      return
    }

    const exp2 = r.data.expiresAt ? ' 到期' + r.data.expiresAt : ''
    const full = '【' + active.name + '】口令 ' + r.data.code + exp2
    const cp = await window.lol.copyText(full)
    if (cp && cp.ok) {
      setMsg(`已复制：${full}`)
    } else {
      setMsg('复制失败：' + ((cp && cp.error) || '未知错误'))
    }
    setTimeout(() => setMsg(''), 6000)
  }

  const doImport = async () => {
    if (!importCode.trim()) return
    setBusy(true)
    try {
      const r = await window.lol.importPlan({ code: importCode.trim() })
      if (r && r.ok) {
        setMsg('导入成功：' + (r.data.plan.skinIds || []).length + ' 款')
        setImportCode('')
        setImportOpen(false)
        await load()
      } else {
        setMsg((r && r.error) || '导入失败')
      }
      setTimeout(() => setMsg(''), 4000)
    } finally {
      setBusy(false)
    }
  }

  const doDelete = async (plan) => {
    const target = plan || active
    if (!target) return
    await window.lol.deletePlan(target.id)
    setConfirmDel(null)
    await load()

    if (activeId === target.id) {
      const rest = plans.filter((x) => x.id !== target.id)
      setActiveId(rest.length ? rest[0].id : null)
    }
  }

  const doRename = async (name) => {
    if (!active || !name.trim()) {
      setEditingName(null)
      return
    }
    await window.lol.savePlan({ id: active.id, name: name.trim() })
    setEditingName(null)
    await load()
  }

  useEffect(() => {
    setEditMode(false)
    setRemoveSel(new Set())
  }, [activeId])

  const toggleRemove = (skinId) => {
    const id = Number(skinId)
    setRemoveSel((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const doRemoveSelected = async () => {
    if (!active || !removeSel.size) return
    const next = (active.skinIds || []).filter((id) => !removeSel.has(Number(id)))
    const r = await window.lol.savePlan({ id: active.id, skinIds: next })
    if (!r || !r.ok) {
      setMsg((r && r.error) || '移出失败')
      setTimeout(() => setMsg(''), 4000)
      return
    }
    setMsg(`已从方案移出 ${removeSel.size} 款皮肤`)
    setTimeout(() => setMsg(''), 4000)
    setEditMode(false)
    setRemoveSel(new Set())
    await load()
  }

  const saveExpire = async () => {
    if (cancelExpireRef.current) {
      cancelExpireRef.current = false
      setExpireDraft(null)
      return
    }
    if (!active) return
    const clean = String(expireDraft || '').trim()
    if (clean && !/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      setMsg('格式不对，应为 2026-12-04 这种')
      setTimeout(() => setMsg(''), 3000)
      return
    }
    await window.lol.savePlan({ id: active.id, expiresAt: clean || null })
    setExpireDraft(null)
    await load()
  }

  const fmtDate = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }

  return (
    <div className="plan-page">
      {/* 左：方案列表 */}
      <aside className="plan-side">
        <div className="plan-side-head">
          <span className="plan-side-title">方案</span>
          <span className="plan-side-count">{plans.length}</span>
          <div className="spacer" />
          <button className="plan-mini-btn" onClick={() => setImportOpen((v) => !v)} title="导入口令">
            <IconDownload size={13} /> 导入
          </button>
        </div>

        {importOpen ? (
          <div className="plan-import-box">
            <input
              className="input"
              placeholder="粘贴 咕咕…嘎嘎 口令"
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') doImport()
              }}
              autoFocus
            />
            <button className="btn primary plan-import-go" onClick={doImport} disabled={busy || !importCode.trim()}>
              导入
            </button>
          </div>
        ) : null}

        <div className="plan-side-list">
          {!plans.length ? (
            <div className="plan-side-empty">
              <div>还没有方案</div>
              <div className="dim small">做一次比较就会自动生成</div>
            </div>
          ) : null}
          {plans.map((p) => (
            <div
              key={p.id}
              className={'plan-item' + (p.id === activeId ? ' on' : '')}
              onClick={() => setActiveId(p.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setActiveId(p.id)
              }}
            >
              <div className="plan-item-name">{p.name}</div>
              <div className="plan-item-meta">
                {p.skinIds.length} 款{p.expiresAt ? ' · 到期 ' + p.expiresAt : ''} · {fmtDate(p.updatedAt || p.createdAt)}
              </div>
              {/* 悬浮操作：直接分享 / 删除，不用先选中 */}
              <div className="plan-item-actions">
                <button
                  className="pia-btn"
                  title="分享口令"
                  onClick={(e) => {
                    e.stopPropagation()
                    shareById(p.id, p.name)
                  }}
                >
                  <IconShare size={12} /> 分享
                </button>
                <button
                  className="pia-btn danger"
                  title="删除方案"
                  onClick={(e) => {
                    e.stopPropagation()
                    setConfirmDel(p)
                  }}
                >
                  <IconTrash size={12} /> 删除
                </button>
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* 右：方案详情 */}
      <section className="plan-main">
        {!active ? (
          <div className="plan-main-empty">
            <div className="plan-main-empty-icon">
              <IconSearch size={34} />
            </div>
            <div>从左边选一个方案查看</div>
          </div>
        ) : (
          <>
            <div className="plan-main-head">
              <div className="plan-main-title-row">
                {editingName != null ? (
                  <input
                    className="input plan-name-input"
                    defaultValue={active.name}
                    autoFocus
                    onBlur={(e) => doRename(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') doRename(e.target.value)
                      if (e.key === 'Escape') setEditingName(null)
                    }}
                  />
                ) : (
                  <h2 className="plan-main-title" onClick={() => setEditingName(active.name)} title="点击改名">
                    {active.name}
                  </h2>
                )}
                {/* 到期时间跟在方案名后面：双击直接改，不再占一个按钮 */}
                {expireDraft !== null ? (
                  <input
                    className="input plan-expire-input"
                    type="date"
                    value={expireDraft}
                    autoFocus
                    onChange={(e) => setExpireDraft(e.target.value)}
                    onBlur={saveExpire}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveExpire()
                      if (e.key === 'Escape') {
                        cancelExpireRef.current = true
                        setExpireDraft(null)
                      }
                    }}
                  />
                ) : (
                  <span
                    className={'plan-expire-chip' + (active.expiresAt ? '' : ' empty')}
                    title="双击修改到期时间"
                    onDoubleClick={() => setExpireDraft(active.expiresAt || '')}
                  >
                    到期 {active.expiresAt || '未设置'}
                  </span>
                )}
              </div>
              <div className="plan-main-sub">
                共 <b>{active.skinIds.length}</b> 款皮肤
                {totalRp ? <span> · 合计 {fmtRp(totalRp)} 点券</span> : null}
                <span> · 生成于 {fmtDate(active.createdAt)}</span>
                {active.updatedAt && active.updatedAt !== active.createdAt ? (
                  <span> · 更新于 {fmtDate(active.updatedAt)}</span>
                ) : null}
              </div>

              <div className="plan-main-actions">
                <button
                  className={'btn' + (editMode ? ' primary' : '')}
                  onClick={() => {
                    setEditMode((v) => !v)
                    setRemoveSel(new Set())
                  }}
                >
                  {editMode ? <IconX size={14} /> : <IconList size={14} />} {editMode ? '退出编辑' : '编辑'}
                </button>
                <button className="btn primary" onClick={doShare}>
                  <IconShare size={14} /> 分享口令
                </button>
                <button className="btn" onClick={() => setDetailOpen(true)}>
                  <IconList size={14} /> 查看详情
                </button>
                <button className="btn" onClick={() => onOpenSkins && onOpenSkins(active.id)}>
                  <IconCheck size={14} /> 在皮肤列表查看
                </button>
                <button className="btn danger" onClick={() => setConfirmDel(active)}>
                  <IconTrash size={14} /> 删除方案
                </button>
              </div>
            </div>

            {editMode ? (
              <div className="plan-edit-bar">
                <span className="plan-edit-hint">点卡片勾选要移出的皮肤，再点「移出选中」。只改方案，不影响你的藏品。</span>
                <div className="spacer" />
                <button
                  className="btn ghost"
                  onClick={() => setRemoveSel(new Set(activeSkins.map((s) => Number(s.skinId != null ? s.skinId : s.id))))}
                >
                  全选
                </button>
                <button className="btn ghost" onClick={() => setRemoveSel(new Set())} disabled={!removeSel.size}>
                  清空
                </button>
                <button className="btn danger" onClick={doRemoveSelected} disabled={!removeSel.size}>
                  <IconTrash size={13} /> 移出选中{removeSel.size ? `（${removeSel.size}）` : ''}
                </button>
              </div>
            ) : null}

            {msg ? <div className="plan-msg">{msg}</div> : null}

            {confirmDel ? (
              <div className="cf-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmDel(null) }}>
                <div className="cf-panel" onClick={(e) => e.stopPropagation()}>
                  <div className="cf-icon">
                    <IconTrash size={22} />
                  </div>
                  <div className="cf-title">删除方案</div>
                  <div className="cf-text">
                    确定要删除「<b>{confirmDel.name}</b>」吗？
                    <br />
                    共 {confirmDel.skinIds.length} 款皮肤，删除后无法恢复。
                  </div>
                  <div className="cf-actions">
                    <button className="btn" onClick={() => setConfirmDel(null)}>
                      取消
                    </button>
                    <button className="btn danger" onClick={() => doDelete(confirmDel)}>
                      <IconTrash size={13} /> 确认删除
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {scoreTarget ? (
              <ScorePopover
                skin={scoreTarget}
                ctx={{
                  ownedByRarity: (ctxMap.byRarity[scoreTarget.championId] || {}),
                  chromaOwned: (ctxMap.byChroma[scoreTarget.id] || {}).chromaOwned || 0,
                  prestigeOwned: (ctxMap.byChroma[scoreTarget.id] || {}).prestigeOwned || 0,
                  champSkinOwned: (ctxMap.byChamp[scoreTarget.championId] || {}).skinOwned || 0,
                  masteryLevel: (ctxMap.byChamp[scoreTarget.championId] || {}).masteryLevel || 0,
                }}
                onClose={() => setScoreTarget(null)}
              />
            ) : null}

            {detailOpen ? (
              <AnalysisModal
                stage="result"
                analysis={planAnalysis}
                ctxMap={ctxMap}
                planId={active.id}
                onClose={() => setDetailOpen(false)}
                onOpenSkins={onOpenSkins}
              />
            ) : null}

            <div className="plan-main-body">
              {connected && !storeData ? (
                <div className="plan-empty-skins">
                  {storeError ? '读取商城失败：' + storeError : '正在读取商城数据…'}
                </div>
              ) : (
                <SkinGrid
                  skins={activeSkins}
                  champInfoMap={champInfoMap}
                  chromaMap={chromaMap}
                  ctxMap={ctxMap}
                  onScore={(s) => setScoreTarget(s)}
                  selectable={editMode}
                  selectedIds={removeSel}
                  onToggle={toggleRemove}
                  emptyText={
                    (active.skinIds || []).length
                      ? '这个方案的皮肤在藏品里没找到（客户端可能未连接）'
                      : '这个方案还没有皮肤，可在皮肤列表里重新比较生成，或直接删除这个方案。'
                  }
                />
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
