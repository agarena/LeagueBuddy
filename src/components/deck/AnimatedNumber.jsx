import { useEffect, useRef, useState } from 'react'

export default function AnimatedNumber({ value, format = (v) => String(v), duration = 520, className = '' }) {
  const numeric = Number(value)
  const animatable = Number.isFinite(numeric)
  const [shown, setShown] = useState(value)
  const fromRef = useRef(animatable ? 0 : null)
  const rafRef = useRef(0)

  useEffect(() => {
    if (!animatable || typeof window === 'undefined') {
      setShown(value)
      return undefined
    }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      setShown(value)
      fromRef.current = numeric
      return undefined
    }
    const from = Number.isFinite(fromRef.current) ? fromRef.current : 0
    const start = performance.now()
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setShown(from + (numeric - from) * eased)
      if (t < 1) rafRef.current = requestAnimationFrame(tick)
      else fromRef.current = numeric
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [numeric, animatable, duration, value])

  return <span className={className}>{animatable ? format(Number(shown)) : value ?? '—'}</span>
}
