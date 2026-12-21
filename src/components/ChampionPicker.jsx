import { useMemo, useRef, useState } from 'react'
import { ChampImg } from '../float/CapsuleView.jsx'

export default function ChampionPicker({
  options = [],
  value = [],
  onChange,
  addLabel = '添加英雄',
  searchPlaceholder = '搜索英雄名字',
  emptyLabel = '还没有选择英雄',
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [overIndex, setOverIndex] = useState(-1)
  const dragIndex = useRef(-1)
  const selectedIds = useMemo(
    () => (Array.isArray(value) ? value.map(Number).filter(Boolean) : []),
    [value]
  )
  const byId = useMemo(() => new Map(options.map((item) => [Number(item.id), item])), [options])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((item) => String(item.name).toLowerCase().includes(q))
  }, [options, query])

  const emit = (list) => { if (typeof onChange === 'function') onChange(list) }

  const toggle = (id) => {
    const num = Number(id)
    if (!num) return
    if (selectedIds.includes(num)) emit(selectedIds.filter((item) => item !== num))
    else emit([...selectedIds, num])
  }

  const remove = (id) => emit(selectedIds.filter((item) => item !== Number(id)))

  const reorder = (from, to) => {
    if (from < 0 || to < 0 || from >= selectedIds.length || to >= selectedIds.length || from === to) return
    const next = selectedIds.slice()
    const moved = next.splice(from, 1)[0]
    next.splice(to, 0, moved)
    emit(next)
  }

  return (
    <div className="cp">
      <div className="cp-selected">
        {selectedIds.length ? selectedIds.map((id, index) => {
          const champ = byId.get(id)
          return (
            <span
              key={id}
              className={'cp-tag' + (overIndex === index ? ' is-over' : '')}
              draggable
              title="按住拖动，调整优先顺序"
              onDragStart={(e) => {
                dragIndex.current = index
                e.dataTransfer.effectAllowed = 'move'
                try { e.dataTransfer.setData('text/plain', String(id)) } catch { /* ignore */ }
              }}
              onDragEnd={() => { dragIndex.current = -1; setOverIndex(-1) }}
              onDragOver={(e) => {
                if (dragIndex.current < 0) return
                e.preventDefault()
                if (overIndex !== index) setOverIndex(index)
              }}
              onDrop={(e) => {
                e.preventDefault()
                reorder(dragIndex.current, index)
                dragIndex.current = -1
                setOverIndex(-1)
              }}
            >
              <i className="cp-grip" aria-hidden="true">⋮⋮</i>
              <ChampImg id={id} size={18} />
              <b>{champ ? champ.name : `英雄 ${id}`}</b>
              <em>{index + 1}</em>
              <button type="button" className="cp-remove" onClick={() => remove(id)} aria-label={`移除 ${champ ? champ.name : id}`}>×</button>
            </span>
          )
        }) : <span className="cp-empty">{emptyLabel}</span>}
      </div>
      <div className="cp-foot">
        <button type="button" className={'cp-add-btn' + (open ? ' is-open' : '')} onClick={() => setOpen((v) => !v)}>
          {open ? '收起选择' : `＋ ${addLabel}`}
        </button>
        {selectedIds.length ? <span className="cp-count">已选 {selectedIds.length} 个 · 拖动标签调整顺序</span> : null}
      </div>
      {open ? (
        <div className="cp-panel">
          <input
            className="cp-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
          <div className="cp-list" role="group" aria-label={addLabel}>
            {filtered.length ? filtered.map((champ) => {
              const id = Number(champ.id)
              const checked = selectedIds.includes(id)
              return (
                <label key={champ.id} className={'cp-option' + (checked ? ' is-checked' : '')}>
                  <input type="checkbox" checked={checked} onChange={() => toggle(id)} />
                  <ChampImg id={id} size={20} />
                  <span>{champ.name}</span>
                  {checked ? <em>第 {selectedIds.indexOf(id) + 1} 位</em> : null}
                </label>
              )
            }) : <div className="cp-noresult">没有找到这个英雄</div>}
          </div>
          <div className="cp-panel-foot">
            <span>勾选即添加，取消即移除 · 数量不限</span>
            <button type="button" className="cp-done" onClick={() => setOpen(false)}>完成</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
