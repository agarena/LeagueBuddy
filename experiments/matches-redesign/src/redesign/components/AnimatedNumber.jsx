import { useEffect, useRef, useState } from 'react'

// 数字滚动：首次从 0 滚到目标值，之后从当前显示值滚到新值；尊重 reduced-motion。
export default function AnimatedNumber({ value, format, duration = 700, delay = 0, className = '' }) {
  const target = Number.isFinite(value) ? value : 0
  const [display, setDisplay] = useState(0)
  const displayRef = useRef(0)
  const formatRef = useRef(format)
  formatRef.current = format

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || duration <= 0) {
      displayRef.current = target
      setDisplay(target)
      return undefined
    }
    const from = displayRef.current
    const to = target
    if (from === to) {
      setDisplay(to)
      return undefined
    }
    let raf = 0
    let startedAt = 0
    const timer = window.setTimeout(() => {
      const tick = (now) => {
        if (!startedAt) startedAt = now
        const progress = Math.min(1, (now - startedAt) / duration)
        const eased = 1 - Math.pow(1 - progress, 3)
        const current = from + (to - from) * eased
        displayRef.current = current
        setDisplay(current)
        if (progress < 1) raf = window.requestAnimationFrame(tick)
        else {
          displayRef.current = to
          setDisplay(to)
        }
      }
      raf = window.requestAnimationFrame(tick)
    }, delay)
    return () => {
      window.clearTimeout(timer)
      window.cancelAnimationFrame(raf)
    }
  }, [target, duration, delay])

  const formatted = formatRef.current ? formatRef.current(display) : String(Math.round(display))
  return <span className={`rd-animated-number ${className}`}>{formatted}</span>
}
