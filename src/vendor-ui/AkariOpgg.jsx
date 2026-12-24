import { useEffect, useRef } from 'react'

// React 侧宿主：懒加载阿卡丽 OP.GG 窗口组件（Vue 岛），嵌在选人页 OP.GG 页签里。
export default function AkariOpgg({ assets = null, mode = 'ranked', championId = 0 }) {
  const hostRef = useRef(null)
  const instanceRef = useRef(null)

  useEffect(() => {
    let alive = true
    import('./akari/mount-opgg.js')
      .then((mod) => {
        if (!alive || !hostRef.current) return
        instanceRef.current = mod.mountAkariOpgg(hostRef.current, { assets, mode, championId })
      })
      .catch((err) => {
        console.error('[akari] 加载 OP.GG 组件失败', err)
      })
    return () => {
      alive = false
      if (instanceRef.current) {
        instanceRef.current.unmount()
        instanceRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (instanceRef.current) instanceRef.current.update({ assets, mode, championId })
  }, [assets, mode, championId])

  return <div className="akari-opgg-host" ref={hostRef} />
}
