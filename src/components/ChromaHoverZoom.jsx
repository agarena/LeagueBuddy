import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// 悬停炫彩贴图 → 窗口正中显示该炫彩的大图（只放大图，不带名称/按钮/说明）。
// 用文档级事件委托：直接取贴图 <img class="be-chroma-thumb"> 上已解析出的 src，
// 复用炫彩行原有的回退链（本地 LCU → CDragon → 原画），不额外发请求、不改动卡片结构。
const ROW_SELECTOR = '.be-chroma-row'
const THUMB_SELECTOR = 'img.be-chroma-thumb'
const SHOW_DELAY = 120 // 防抖：快速划过不弹出
const FADE_MS = 180 // 与 .chroma-zoom 的 transition 时长保持一致

function clearTimer(idRef) {
  if (idRef.current) {
    clearTimeout(idRef.current)
    idRef.current = 0
  }
}

export default function ChromaHoverZoom() {
  const [src, setSrc] = useState('')
  const [shown, setShown] = useState(false)
  const srcRef = useRef('')
  const shownRef = useRef(false)
  const wantRef = useRef(false)
  const showTimer = useRef(0)
  const hideTimer = useRef(0)
  const rafId = useRef(0)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    // 触摸 / 无悬停能力的设备不启用：那里 mouseover 由点按触发，会在屏幕中央挡住操作
    if (window.matchMedia && !window.matchMedia('(hover: hover)').matches) return

    const fadeOut = () => {
      clearTimer(showTimer)
      wantRef.current = false
      if (!srcRef.current) return
      shownRef.current = false
      setShown(false) // 先淡出
      clearTimer(hideTimer)
      hideTimer.current = window.setTimeout(() => {
        hideTimer.current = 0 // 淡出结束后再卸载
        srcRef.current = ''
        setSrc('')
      }, FADE_MS)
    }

    const onOver = (event) => {
      if (event.pointerType === 'touch') return
      const target = event.target
      const row = target && target.closest ? target.closest(ROW_SELECTOR) : null
      const thumb = row ? row.querySelector(THUMB_SELECTOR) : null
      const next = thumb ? thumb.currentSrc || thumb.getAttribute('src') || '' : ''
      // 移到非贴图位置（含抽屉被关掉后光标落到别处）→ 收起
      if (!next) {
        fadeOut()
        return
      }
      wantRef.current = true
      clearTimer(hideTimer)
      if (next === srcRef.current) {
        // 淡出途中又移回同一张：直接恢复
        if (!shownRef.current) {
          shownRef.current = true
          setShown(true)
        }
        return
      }
      clearTimer(showTimer)
      showTimer.current = window.setTimeout(() => {
        showTimer.current = 0
        srcRef.current = next
        shownRef.current = false
        setSrc(next)
        setShown(false)
        // 先让浏览器画出 opacity:0 的初始态，下一帧再加 .on 才能触发淡入
        cancelAnimationFrame(rafId.current)
        rafId.current = requestAnimationFrame(() => {
          rafId.current = requestAnimationFrame(() => {
            rafId.current = 0
            if (!wantRef.current || srcRef.current !== next) return
            shownRef.current = true
            setShown(true)
          })
        })
      }, SHOW_DELAY)
    }

    const onOut = (event) => {
      const target = event.target
      const row = target && target.closest ? target.closest(ROW_SELECTOR) : null
      if (!row) return
      const to = event.relatedTarget
      if (to && row.contains(to)) return
      fadeOut()
    }

    document.addEventListener('mouseover', onOver, true)
    document.addEventListener('mouseout', onOut, true)
    document.addEventListener('scroll', fadeOut, true)
    window.addEventListener('blur', fadeOut)
    return () => {
      document.removeEventListener('mouseover', onOver, true)
      document.removeEventListener('mouseout', onOut, true)
      document.removeEventListener('scroll', fadeOut, true)
      window.removeEventListener('blur', fadeOut)
      clearTimer(showTimer)
      clearTimer(hideTimer)
      cancelAnimationFrame(rafId.current)
    }
  }, [])

  if (!src) return null

  return createPortal(
    <div className={'chroma-zoom' + (shown ? ' on' : '')} aria-hidden="true">
      <img className="chroma-zoom-img" src={src} alt="" draggable={false} decoding="async" />
    </div>,
    document.body
  )
}
