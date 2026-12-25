import { useEffect, useRef, useState } from 'react'
import { CUSTOM_TEMPLATE_TEXT, PREVIEW_TEXT, PRESET_TARGETS } from '../akariI18n.js'
import { DEFAULT_CODE } from '../presetScripts.js'
import { CodeEditor, EmptyState, ExpandEditorModal, ShortcutSelector, SortableListItem } from './controls.jsx'
import { IconCopy, IconEdit, IconError, IconExpand, IconPlus } from './icons.jsx'
import { PresetSendControls, PreviewPanel } from './PresetWidgets.jsx'

const MAX_ITEMS = 20
const TITLE_MAX = 64
const CODE_MAX = 262144

function uid() {
  return (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : `ct-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

const STAGE_LABEL = { load: '代码加载 (load)', contract: '接口检查 (contract)', execute: '脚本执行 (execute)', result: '返回值检查 (result)' }

export default function CustomTemplatePane({
  items,
  onChangeItems,
  gamePhase,
  canSend,
  occupiedMap,
  onDryRunScript,
  onRunSendScript,
  onToast,
  lastErrors,
  setLastErrors,
  riskNoticeShown,
  onMarkRiskNoticeShown,
}) {
  const [selectedId, setSelectedId] = useState(items[0]?.id || null)
  const [draftTitle, setDraftTitle] = useState(items[0]?.title || '')
  const [draftCode, setDraftCode] = useState(items[0]?.code || '')
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [previewedLines, setPreviewedLines] = useState(null)
  const [showRiskModal, setShowRiskModal] = useState(false)
  const [errorOpen, setErrorOpen] = useState(false)
  const [dragId, setDragId] = useState(null)
  const titleRef = useRef(null)

  const selectedItem = items.find((it) => it.id === selectedId) || items[0] || null
  const isDirty = !!selectedItem && (draftTitle !== selectedItem.title || draftCode !== selectedItem.code)
  const currentError = selectedItem ? lastErrors[selectedItem.id] : null

  useEffect(() => {
    if (!selectedItem) {
      if (selectedId !== null) setSelectedId(items[0]?.id || null)
      return
    }
    if (selectedItem.id !== selectedId) setSelectedId(selectedItem.id)
  }, [items, selectedItem, selectedId])

  useEffect(() => {
    if (isEditingTitle && titleRef.current) titleRef.current.focus()
  }, [isEditingTitle])


  function loadDraft(item) {
    setDraftTitle(item ? item.title : '')
    setDraftCode(item ? item.code : '')
  }

  function handleSelect(id) {
    if (id === selectedId) return
    const next = items.find((it) => it.id === id)
    setSelectedId(id)
    loadDraft(next)
    setPreviewedLines(null)
    setIsExpanded(false)
    setIsEditingTitle(false)
    setErrorOpen(false)
  }

  function handleCreate() {
    if (items.length >= MAX_ITEMS) return
    if (!riskNoticeShown) {
      setShowRiskModal(true)
      onMarkRiskNoticeShown()
    }
    const item = { id: uid(), title: '', code: DEFAULT_CODE, targetShortcuts: { friendly: null, enemy: null, all: null } }
    onChangeItems([...items, item])
    setSelectedId(item.id)
    setDraftTitle('')
    setDraftCode(item.code)
    setPreviewedLines(null)
    setErrorOpen(false)
    setIsEditingTitle(true)
  }

  function handleCopyItem() {
    if (!selectedItem) return
    const item = {
      id: uid(),
      title: `${selectedItem.title.trim() || CUSTOM_TEMPLATE_TEXT.unnamed} 副本`,
      code: draftCode,
      targetShortcuts: { friendly: null, enemy: null, all: null },
    }
    const idx = items.findIndex((it) => it.id === selectedItem.id)
    const next = [...items]
    next.splice(idx + 1, 0, item)
    onChangeItems(next)
    setSelectedId(item.id)
    setDraftTitle(item.title)
    setDraftCode(item.code)
    setPreviewedLines(null)
    setErrorOpen(false)
    onToast('已复制模板')
  }

  function handleDelete(id) {
    const idx = items.findIndex((it) => it.id === id)
    const remaining = items.filter((it) => it.id !== id)
    const nextItem = remaining[Math.min(idx, remaining.length - 1)] || null
    onChangeItems(remaining)
    setSelectedId(nextItem ? nextItem.id : null)
    loadDraft(nextItem)
    setPreviewedLines(null)
    setErrorOpen(false)
    onToast(CUSTOM_TEMPLATE_TEXT.deleted)
  }

  function handleDrop(targetId) {
    if (!dragId || dragId === targetId) return
    const from = items.findIndex((it) => it.id === dragId)
    const to = items.findIndex((it) => it.id === targetId)
    if (from < 0 || to < 0) return
    const next = [...items]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    onChangeItems(next)
    setDragId(null)
  }

  function handleSave() {
    if (!selectedItem || !isDirty) return
    const codeChanged = draftCode !== selectedItem.code
    const cleanTitle = draftTitle.slice(0, TITLE_MAX)
    const cleanCode = draftCode.slice(0, CODE_MAX)
    onChangeItems(items.map((it) => (it.id === selectedItem.id ? { ...it, title: cleanTitle, code: cleanCode } : it)))
    setDraftTitle(cleanTitle)
    setDraftCode(cleanCode)
    setIsEditingTitle(false)
    if (codeChanged) {
      setLastErrors((m) => { const next = { ...m }; delete next[selectedItem.id]; return next })
    }
    onToast(CUSTOM_TEMPLATE_TEXT.saved)
  }

  function handleRevert() {
    if (!selectedItem) return
    loadDraft(selectedItem)
    setIsEditingTitle(false)
  }

  function handleSetShortcut(target, shortcutId) {
    if (!selectedItem) return
    onChangeItems(items.map((it) => (it.id === selectedItem.id ? { ...it, targetShortcuts: { ...it.targetShortcuts, [target]: shortcutId } } : it)))
  }

  async function handleDryRun(targetId) {
    if (!selectedItem || isDirty || !onDryRunScript) return
    const res = await onDryRunScript(selectedItem.id, targetId)
    if (res && res.ok) {
      setPreviewedLines({ targetId, createdAt: Date.now(), lines: Array.isArray(res.lines) ? res.lines : [] })
    } else {
      onToast(CUSTOM_TEMPLATE_TEXT.runFailed)
    }
  }

  async function handleSend(targetId) {
    if (!selectedItem || isDirty || !onRunSendScript) return false
    const ok = await onRunSendScript(selectedItem.id, targetId)
    return !!ok
  }

  function copyText(text, okMsg) {
    const done = () => onToast(okMsg || CUSTOM_TEMPLATE_TEXT.copied)
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, done)
    else done()
  }

  const displayTitle = (draftTitle || '').trim() || CUSTOM_TEMPLATE_TEXT.unnamed

  return (
    <div className="ak-two-col-pane ak-custom-pane">
      {items.length === 0 ? (
        <div className="ak-empty-center">
          <EmptyState
            description="还没有自定义模板。新增后编写并保存 JavaScript 代码。"
            actionLabel="新增自定义模板"
            icon="code"
            onAction={handleCreate}
          />
        </div>
      ) : (
        <>
          <aside className="ak-pane-sidebar">
            <div className="ak-list-head">
              <span>{CUSTOM_TEMPLATE_TEXT.listTitle}</span>
              <button
                type="button"
                className="ak-btn ak-btn-tiny ak-icon-only"
                aria-label="新增自定义模板"
                title={items.length >= MAX_ITEMS ? CUSTOM_TEMPLATE_TEXT.addLimitReached : '新增'}
                disabled={items.length >= MAX_ITEMS}
                onClick={handleCreate}
              ><IconPlus size={15} /></button>
            </div>
            <div className="ak-sort-list">
              {items.map((item) => {
                const err = lastErrors[item.id]
                return (
                  <SortableListItem
                    key={item.id}
                    id={item.id}
                    title={item.title}
                    unnamedLabel={CUSTOM_TEMPLATE_TEXT.unnamed}
                    deleteLabel={CUSTOM_TEMPLATE_TEXT.delete}
                    deleteConfirm={CUSTOM_TEMPLATE_TEXT.deleteConfirm}
                    active={item.id === selectedItem?.id}
                    dirty={item.id === selectedItem?.id && isDirty}
                    onSelect={handleSelect}
                    onDelete={handleDelete}
                    onDragStart={setDragId}
                    onDrop={handleDrop}
                    errorSlot={err ? (
                      <span
                        className="ak-error-badge"
                        title={CUSTOM_TEMPLATE_TEXT.lastErrorTitle}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (item.id !== selectedId) handleSelect(item.id)
                          setErrorOpen(true)
                        }}
                      ><IconError size={15} /></span>
                    ) : null}
                  />
                )
              })}
            </div>
          </aside>

          {selectedItem ? (
            <section className="ak-item-editor-col ak-script-editor-col">
              <div className="ak-editor-title-row">
                {isEditingTitle ? (
                  <div className="ak-title-input-wrap">
                    {isDirty ? <span className="ak-dirty-dot" /> : null}
                    <input
                      ref={titleRef}
                      className="ak-input ak-input-small"
                      value={draftTitle}
                      maxLength={TITLE_MAX}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onBlur={() => setIsEditingTitle(false)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) setIsEditingTitle(false) }}
                    />
                  </div>
                ) : (
                  <button type="button" className="ak-editor-title-btn" onClick={() => setIsEditingTitle(true)}>
                    {isDirty ? <span className="ak-dirty-dot" title={CUSTOM_TEMPLATE_TEXT.unsaved} /> : null}
                    <span className={draftTitle.trim() ? '' : 'is-empty'}>{displayTitle}</span>
                  </button>
                )}

                <div className="ak-inline-btns ak-title-tools">
                  {!isEditingTitle ? (
                    <button type="button" className="ak-icon-btn" title={CUSTOM_TEMPLATE_TEXT.editTitle} aria-label={CUSTOM_TEMPLATE_TEXT.editTitle} onClick={() => setIsEditingTitle(true)}><IconEdit size={15} /></button>
                  ) : null}
                  <button type="button" className="ak-icon-btn" title={CUSTOM_TEMPLATE_TEXT.copyItem} aria-label={CUSTOM_TEMPLATE_TEXT.copyItem} onClick={handleCopyItem}><IconCopy size={15} /></button>
                  <button type="button" className="ak-icon-btn" title={CUSTOM_TEMPLATE_TEXT.expand} aria-label={CUSTOM_TEMPLATE_TEXT.expand} onClick={() => setIsExpanded(true)}><IconExpand size={15} /></button>
                  {currentError ? (
                    <button type="button" className="ak-icon-btn ak-error-icon" title={CUSTOM_TEMPLATE_TEXT.lastErrorTitle} aria-label={CUSTOM_TEMPLATE_TEXT.lastErrorTitle} onClick={() => setErrorOpen((v) => !v)}><IconError size={15} /></button>
                  ) : null}
                </div>

                {errorOpen && currentError ? (
                  <div className="ak-error-popover" role="alert">
                    <div className="ak-error-pop-head"><b>{CUSTOM_TEMPLATE_TEXT.lastErrorTitle}</b></div>
                    <p>阶段：{STAGE_LABEL[currentError.stage] || currentError.stage}</p>
                    <p className="ak-error-msg">{currentError.message}</p>
                    {currentError.causeText ? <p className="ak-error-cause">{currentError.causeText}</p> : null}
                    <div className="ak-inline-btns">
                      <button
                        type="button"
                        className="ak-btn ak-btn-tiny"
                        onClick={() => copyText(`${currentError.message}${currentError.causeText ? `\n${currentError.causeText}` : ''}`, '错误信息已复制')}
                      >复制错误信息</button>
                      <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" onClick={() => setErrorOpen(false)}>关闭</button>
                    </div>
                  </div>
                ) : null}
              </div>

              <PresetSendControls
                shortcuts={selectedItem.targetShortcuts}
                onSetShortcut={handleSetShortcut}
                gamePhase={gamePhase}
                canSend={canSend}
                executionDisabledReason={isDirty ? CUSTOM_TEMPLATE_TEXT.saveFirst : ''}
                occupiedMap={occupiedMap}
                idPrefix={`custom-${selectedItem.id}`}
                onSend={handleSend}
                onDryRun={handleDryRun}
              />

              <div className="ak-script-code-block">
                <CodeEditor value={draftCode} onChange={setDraftCode} height={215} ariaLabel="模板代码编辑器" />
                <div className="ak-editor-bottom-bar">
                  <span className={'ak-char-count' + (draftCode.length >= CODE_MAX ? ' is-limit' : '')}>{draftCode.length} / {CODE_MAX}</span>
                  <div className="ak-inline-btns">
                    <button type="button" className="ak-btn ak-btn-small" disabled={!isDirty} onClick={handleRevert}>{CUSTOM_TEMPLATE_TEXT.revert}</button>
                    <button type="button" className="ak-btn ak-btn-small ak-btn-primary-secondary" disabled={!isDirty} onClick={handleSave}>{CUSTOM_TEMPLATE_TEXT.save}</button>
                  </div>
                </div>
                <PreviewPanel
                  previewedLines={previewedLines}
                  constrained
                  onClose={() => setPreviewedLines(null)}
                  onCopy={(text) => copyText(text, PREVIEW_TEXT.copied)}
                />
              </div>

              {isExpanded ? (
                <ExpandEditorModal title={`编辑模板：${displayTitle}`} value={draftCode} onChange={setDraftCode} height={480} onClose={() => setIsExpanded(false)}>
                  <div className="ak-modal-foot-inline">
                    <button type="button" className="ak-btn ak-btn-small" disabled={!isDirty} onClick={handleRevert}>{CUSTOM_TEMPLATE_TEXT.revert}</button>
                    <button type="button" className="ak-btn ak-btn-small ak-btn-primary-secondary" disabled={!isDirty} onClick={handleSave}>{CUSTOM_TEMPLATE_TEXT.save}</button>
                  </div>
                </ExpandEditorModal>
              ) : null}
            </section>
          ) : null}
        </>
      )}

      {showRiskModal ? (
        <div className="ak-modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowRiskModal(false) }}>
          <div className="ak-modal ak-risk-modal" role="dialog" aria-modal="true" aria-label={CUSTOM_TEMPLATE_TEXT.riskTitle}>
            <div className="ak-modal-head"><span>{CUSTOM_TEMPLATE_TEXT.riskTitle}</span></div>
            <div className="ak-modal-body"><p className="ak-risk-text">{CUSTOM_TEMPLATE_TEXT.riskDescription}</p></div>
            <div className="ak-modal-foot">
              <button type="button" className="ak-btn ak-btn-small ak-btn-primary" onClick={() => setShowRiskModal(false)}>{CUSTOM_TEMPLATE_TEXT.riskOk}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
