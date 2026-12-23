const HOT_CLASS = 'is-scrollbar-hover'

function px(value) {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

export function scrollbarMetrics(rect, style, offsetWidth, clientWidth, offsetHeight, clientHeight, scrollWidth, scrollHeight) {
  const borderRight = px(style.borderRightWidth)
  const borderLeft = px(style.borderLeftWidth)
  const borderBottom = px(style.borderBottomWidth)
  const borderTop = px(style.borderTopWidth)
  const canScrollY = (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflowY === 'overlay') && scrollHeight > clientHeight + 1
  const canScrollX = (style.overflowX === 'auto' || style.overflowX === 'scroll' || style.overflowX === 'overlay') && scrollWidth > clientWidth + 1
  const layoutBarWidth = Math.max(0, offsetWidth - clientWidth - borderLeft - borderRight)
  const layoutBarHeight = Math.max(0, offsetHeight - clientHeight - borderTop - borderBottom)
  // 覆盖式滚动条不占布局宽度（offsetWidth === clientWidth）时，按 CSS 滚动条宽度 12px 估算可悬停区域
  const barWidth = layoutBarWidth > 0 ? layoutBarWidth : 12
  const barHeight = layoutBarHeight > 0 ? layoutBarHeight : 12
  return {
    canScrollY,
    canScrollX,
    vertical: {
      x1: rect.right - borderRight - barWidth,
      x2: rect.right - borderRight,
      y1: rect.top + borderTop,
      y2: rect.bottom - borderBottom,
    },
    horizontal: {
      x1: rect.left + borderLeft,
      x2: rect.right - borderRight,
      y1: rect.bottom - borderBottom - barHeight,
      y2: rect.bottom - borderBottom,
    },
  }
}

export function isPointInScrollbarArea(rect, metrics, x, y) {
  if (!rect || !metrics) return false
  const { vertical, horizontal, canScrollY, canScrollX } = metrics
  const inVertical = canScrollY && vertical.x2 > vertical.x1 && x >= vertical.x1 && x <= vertical.x2 && y >= vertical.y1 && y <= vertical.y2
  if (inVertical) return true
  const inHorizontal = canScrollX && horizontal.y2 > horizontal.y1 && y >= horizontal.y1 && y <= horizontal.y2 && x >= horizontal.x1 && x <= horizontal.x2
  return inHorizontal
}

function elementScrollbarHit(el, x, y) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false
  let style
  try { style = window.getComputedStyle(el) } catch { return false }
  if (!style) return false
  if (style.overflowY === 'hidden' && style.overflowX === 'hidden') return false
  const rect = el.getBoundingClientRect()
  if (!rect || rect.width <= 0 || rect.height <= 0) return false
  if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false
  const metrics = scrollbarMetrics(rect, style, el.offsetWidth, el.clientWidth, el.offsetHeight, el.clientHeight, el.scrollWidth, el.scrollHeight)
  return isPointInScrollbarArea(rect, metrics, x, y)
}

export function installScrollbarHover(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || doc.__scrollbarHoverInstalled) return () => {}
  doc.__scrollbarHoverInstalled = true
  let current = null
  let frame = 0
  let lastX = -1
  let lastY = -1

  const clear = () => {
    if (current && current.classList) current.classList.remove(HOT_CLASS)
    current = null
  }

  const evaluate = () => {
    frame = 0
    const x = lastX
    const y = lastY
    if (x < 0 || y < 0) {
      clear()
      return
    }
    let target = null
    try {
      // 滚动条属于滚动容器本身：从命中元素向上找祖先即可，避免每帧遍历整棵命中栈
      let el = doc.elementFromPoint ? doc.elementFromPoint(x, y) : null
      let depth = 0
      while (el && depth < 40) {
        if (elementScrollbarHit(el, x, y)) {
          target = el
          break
        }
        el = el.parentElement
        depth += 1
      }
      if (!target && !doc.elementFromPoint) {
        const stack = doc.elementsFromPoint ? (doc.elementsFromPoint(x, y) || []) : []
        for (const item of stack) {
          if (elementScrollbarHit(item, x, y)) {
            target = item
            break
          }
        }
      }
    } catch {
      target = null
    }
    if (target !== current) {
      if (current && current.classList) current.classList.remove(HOT_CLASS)
      current = target
      if (current && current.classList) current.classList.add(HOT_CLASS)
    }
  }

  const schedule = (event) => {
    lastX = Number(event.clientX)
    lastY = Number(event.clientY)
    if (!frame) frame = window.requestAnimationFrame(evaluate)
  }

  const onLeave = () => {
    lastX = -1
    lastY = -1
    clear()
  }

  doc.addEventListener('pointermove', schedule, { passive: true })
  doc.addEventListener('mousedown', schedule, { passive: true })
  doc.addEventListener('mouseleave', onLeave, true)
  window.addEventListener('blur', onLeave)

  return () => {
    doc.removeEventListener('pointermove', schedule)
    doc.removeEventListener('mousedown', schedule)
    doc.removeEventListener('mouseleave', onLeave, true)
    window.removeEventListener('blur', onLeave)
    if (frame) window.cancelAnimationFrame(frame)
    clear()
    doc.__scrollbarHoverInstalled = false
  }
}
