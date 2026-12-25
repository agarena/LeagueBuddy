import { useEffect, useRef, useState } from 'react'
import { FIXED_TEXT_TEXT } from '../akariI18n.js'
import { CodeEditor, EmptyState, ExpandEditorModal, SettingsRow, ShortcutSelector, SortableListItem } from './controls.jsx'
import { IconEdit, IconExpand, IconPlus } from './icons.jsx'
import { getSendButtonText } from './PresetWidgets.jsx'

const MAX_ITEMS = 50
const TITLE_MAX = 64
const CONTENT_MAX = 262144

function uid() {
  return (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : `ft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export default function FixedTextPane({
  items,
  onChangeItems,
  gamePhase,
  canSend,
  occupiedMap,
  onSendLines,
  onToast,
}) {
  const [selectedId, setSelectedId] = useState(items[0]?.id || null)
  const [draftTitle, setDraftTitle] = useState(items[0]?.title || '')
  const [draftContent, setDraftContent] = useState(items[0]?.content || '')
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [dragId, setDragId] = useState(null)
  const titleRef = useRef(null)
  const focusNextRef = useRef(false)

  const selectedItem = items.find((it) => it.id === selectedId) || items[0] || null
  const isDirty = !!selectedItem && (draftTitle !== selectedItem.title || draftContent !== selectedItem.content)

  useEffect(() => {
    if (!selectedItem) {
      setSelectedId(items[0]?.id || null)
      return
    }
    if (selectedItem.id !== selectedId) setSelectedId(selectedItem.id)
  }, [items, selectedItem, selectedId])

  useEffect(() => {
    if (isEditingTitle && titleRef.current) titleRef.current.focus()
  }, [isEditingTitle])

  function loadItem(item) {
    setDraftTitle(item ? item.title : '')
    setDraftContent(item ? item.content : '')
  }

  function handleSelect(id) {
    if (id === selectedId) return
    const next = items.find((it) => it.id === id)
    setSelectedId(id)
    loadItem(next)
    setIsEditingTitle(false)
    setIsExpanded(false)
  }

  function handleCreate() {
    if (items.length >= MAX_ITEMS) return
    const item = { id: uid(), title: '', content: '', shortcut: null }
    onChangeItems([...items, item])
    setSelectedId(item.id)
    setDraftTitle('')
    setDraftContent('')
    focusNextRef.current = true
    setIsEditingTitle(true)
    onToast('已新增固定文案')
  }

  function handleDelete(id) {
    const idx = items.findIndex((it) => it.id === id)
    const remaining = items.filter((it) => it.id !== id)
    const next = remaining[Math.min(idx, remaining.length - 1)] || null
    onChangeItems(remaining)
    setSelectedId(next ? next.id : null)
    loadItem(next)
    onToast(FIXED_TEXT_TEXT.deleted)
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
    const next = items.map((it) => (it.id === selectedItem.id ? { ...it, title: draftTitle.slice(0, TITLE_MAX), content: draftContent.slice(0, CONTENT_MAX) } : it))
    onChangeItems(next)
    onToast(FIXED_TEXT_TEXT.saved)
  }

  function handleRevert() {
    if (!selectedItem) return
    loadItem(selectedItem)
    setIsEditingTitle(false)
  }

  function handleShortcutUpdate(shortcut) {
    if (!selectedItem) return
    onChangeItems(items.map((it) => (it.id === selectedItem.id ? { ...it, shortcut } : it)))
  }

  const sendDisabledReason = !selectedItem
    ? FIXED_TEXT_TEXT.noSelection
    : isDirty
      ? FIXED_TEXT_TEXT.saveFirst
      : gamePhase === 'draft'
        ? FIXED_TEXT_TEXT.draftOnly
        : !canSend
          ? FIXED_TEXT_TEXT.unavailable
          : null

  function handleSend() {
    if (sendDisabledReason || !selectedItem) return
    const lines = selectedItem.content.split(/\r\n|\n|\r/).filter((line) => line.trim().length > 0)
    if (!lines.length) return
    onSendLines(lines, () => onToast(FIXED_TEXT_TEXT.sendSucceededWithTitle(selectedItem.title || FIXED_TEXT_TEXT.unnamed)), selectedItem.id)
  }

  const displayTitle = (selectedItem?.title || '').trim() || FIXED_TEXT_TEXT.unnamed

  return (
    <div className="ak-two-col-pane">
      {items.length === 0 ? (
        <EmptyState description={FIXED_TEXT_TEXT.emptyDescription} actionLabel={FIXED_TEXT_TEXT.emptyAction} onAction={handleCreate} />
      ) : (
        <>
          <aside className="ak-pane-sidebar">
            <div className="ak-list-head">
              <span>{FIXED_TEXT_TEXT.listTitle}</span>
              <button
                type="button"
                className="ak-btn ak-btn-tiny ak-icon-only"
                aria-label="新增固定文案"
                title={items.length >= MAX_ITEMS ? FIXED_TEXT_TEXT.addLimitReached : '新增'}
                disabled={items.length >= MAX_ITEMS}
                onClick={handleCreate}
              ><IconPlus size={15} /></button>
            </div>
            <div className="ak-sort-list">
              {items.map((item) => (
                <SortableListItem
                  key={item.id}
                  id={item.id}
                  title={item.title}
                  unnamedLabel={FIXED_TEXT_TEXT.unnamed}
                  deleteLabel={FIXED_TEXT_TEXT.delete}
                  deleteConfirm={FIXED_TEXT_TEXT.deleteConfirm}
                  active={item.id === selectedItem?.id}
                  dirty={item.id === selectedItem?.id && isDirty}
                  onSelect={handleSelect}
                  onDelete={handleDelete}
                  onDragStart={setDragId}
                  onDrop={handleDrop}
                />
              ))}
            </div>
          </aside>

          {selectedItem ? (
            <section className="ak-item-editor-col">
              <div className="ak-editor-title-row">
                {isEditingTitle ? (
                  <input
                    ref={titleRef}
                    className="ak-input ak-input-small"
                    value={draftTitle}
                    maxLength={TITLE_MAX}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={() => setIsEditingTitle(false)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) setIsEditingTitle(false) }}
                  />
                ) : (
                  <button type="button" className="ak-editor-title-btn" onClick={() => setIsEditingTitle(true)}>
                    {isDirty ? <span className="ak-dirty-dot" title={FIXED_TEXT_TEXT.unsaved} /> : null}
                    <span className={draftTitle.trim() ? '' : 'is-empty'}>{draftTitle.trim() || FIXED_TEXT_TEXT.unnamed}</span>
                  </button>
                )}
                <div className="ak-inline-btns">
                  {!isEditingTitle ? (
                    <button type="button" className="ak-icon-btn" title={FIXED_TEXT_TEXT.editTitle} aria-label={FIXED_TEXT_TEXT.editTitle} onClick={() => setIsEditingTitle(true)}><IconEdit size={15} /></button>
                  ) : null}
                  <button type="button" className="ak-icon-btn" title={FIXED_TEXT_TEXT.expand} aria-label={FIXED_TEXT_TEXT.expand} onClick={() => setIsExpanded(true)}><IconExpand size={15} /></button>
                </div>
              </div>

              <SettingsRow label={FIXED_TEXT_TEXT.shortcutLabel} labelDescription={FIXED_TEXT_TEXT.shortcutDescription} labelWidth={96} gap={16}>
                <ShortcutSelector
                  shortcutId={selectedItem.shortcut || null}
                  targetId={`fixed-${selectedItem.id}`}
                  occupiedMap={occupiedMap}
                  onChange={handleShortcutUpdate}
                />
              </SettingsRow>

              <CodeEditor value={draftContent} onChange={setDraftContent} height={230} ariaLabel="固定文案内容" />

              <div className="ak-editor-bottom-bar">
                <span className="ak-char-count">{draftContent.length} / {CONTENT_MAX}</span>
                <div className="ak-inline-btns">
                  <button type="button" className="ak-btn ak-btn-small" disabled={!isDirty} onClick={handleRevert}>{FIXED_TEXT_TEXT.revert}</button>
                  <span className="ak-tip-wrap" title={sendDisabledReason || undefined}><button type="button" className="ak-btn ak-btn-small ak-btn-primary" disabled={!!sendDisabledReason} onClick={handleSend}>{getSendButtonText(gamePhase)}</button></span>
                  <button type="button" className="ak-btn ak-btn-small ak-btn-primary-secondary" disabled={!isDirty} onClick={handleSave}>{FIXED_TEXT_TEXT.save}</button>
                </div>
              </div>

              {isExpanded ? (
                <ExpandEditorModal title={`编辑固定文案：${displayTitle}`} value={draftContent} onChange={setDraftContent} onClose={() => setIsExpanded(false)}>
                  <div className="ak-modal-foot-inline">
                    <button type="button" className="ak-btn ak-btn-small" disabled={!isDirty} onClick={handleRevert}>{FIXED_TEXT_TEXT.revert}</button>
                    <button type="button" className="ak-btn ak-btn-small ak-btn-primary-secondary" disabled={!isDirty} onClick={handleSave}>{FIXED_TEXT_TEXT.save}</button>
                  </div>
                </ExpandEditorModal>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
