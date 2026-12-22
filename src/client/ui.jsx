// 客户端流程各屏共用的小件：头像、英雄图标、分路图标、原画背景。
// 所有图片都来自客户端本地素材（lcu://），加载失败时退回深色底，不留破图。
import { useEffect, useState } from 'react'
import { championIconUrl, championSplashUrl, normalizeRoleKey, profileIconUrl } from '../lib/clientRoom.js'

const POSITION_PATHS = {
  TOP: [
    { d: 'M19 3l-4 4H7v8l-4 4V3h16z', transform: 'translate(-72 -2030) translate(64 2022) translate(8 8)' },
    { d: 'M21 5l-4 4H9v8l-4 4V5h16z', opacity: '.2', transform: 'translate(-72 -2030) translate(64 2022) translate(8 8) rotate(-180 13 13)' },
    { d: 'M10 10H14V14H10z', opacity: '.2', transform: 'translate(-72 -2030) translate(64 2022) translate(8 8)' },
  ],
  MIDDLE: [
    { d: 'M15 3l-4 4H7v4l-4 4V3h12z', opacity: '.2', transform: 'translate(-506, -104) translate(0, 88) translate(420, 8) translate(86, 8)' },
    { d: 'M21 9l-4 4h-4v4l-4 4V9h12z', opacity: '.2', transform: 'translate(-506, -104) translate(0, 88) translate(420, 8) translate(86, 8) translate(15, 15) rotate(-180) translate(-15, -15)' },
    { d: 'M18 3L21 3 21 6 6 21 3 21 3 18z', transform: 'translate(-506, -104) translate(0, 88) translate(420, 8) translate(86, 8)' },
  ],
  BOTTOM: [
    { d: 'M19 3l-4 4H7v8l-4 4V3h16z', opacity: '.2', transform: 'translate(-545, -104) translate(0, 88) translate(420, 8) translate(125, 8)' },
    { d: 'M21 5l-4 4H9v8l-4 4V5h16z', transform: 'translate(-545, -104) translate(0, 88) translate(420, 8) translate(125, 8) translate(13, 13) rotate(-180) translate(-13, -13)' },
    { d: 'M10 10H14V14H10z', opacity: '.2', transform: 'translate(-545, -104) translate(0, 88) translate(420, 8) translate(125, 8)' },
  ],
  JUNGLE: [
    { d: 'M5.14 2c1.58 1.21 5.58 5.023 6.976 9.953s0 10.047 0 10.047c-2.749-3.164-5.893-5.2-6.18-5.382l-.02-.013C5.45 13.814 3 8.79 3 8.79c3.536.867 4.93 4.279 4.93 4.279C7.558 8.698 5.14 2 5.14 2zm14.976 5.907s-1.243 2.471-1.814 4.604c-.235.878-.285 2.2-.29 3.058v.282c.003.347.01.568.01.568s-1.738 2.397-3.38 3.678c.088-1.601.062-3.435-.208-5.334.928-2.023 2.846-5.454 5.682-6.856zm-2.124-5.331s-2.325 3.052-2.836 6.029c-.11.636-.201 1.194-.284 1.695-.379.584-.73 1.166-1.05 1.733-.033-.125-.06-.25-.095-.375-.302-1.07-.704-2.095-1.16-3.08.053-.146.103-.29.17-.438 0 0 1.814-3.78 5.255-5.564z', transform: 'translate(-467 -104) translate(0 88) translate(420 8) translate(47 8)' },
  ],
  UTILITY: [
    { d: 'M12.833 10.833L14.5 17.53v.804L12.833 20h-1.666L9.5 18.333v-.804l1.667-6.696h1.666zM7 7.5L9.5 10l-1.667 4.167-2.5-2.5L6.167 10h-2.5L2 7.5h5zm15 0L20.333 10h-2.5l.834 1.667-2.5 2.5L14.5 10 17 7.5h5zM13.743 5l.757.833v.834l-1.667 2.5h-1.666L9.5 6.667v-.834L10.257 5h3.486z', transform: 'translate(-584, -104) translate(0, 88) translate(420, 8) translate(164, 8)' },
  ],
}

const POSITION_KEY = { top: 'TOP', jungle: 'JUNGLE', mid: 'MIDDLE', bottom: 'BOTTOM', utility: 'UTILITY' }

export function PositionIcon({ role, className = 'lb-role' }) {
  const paths = POSITION_PATHS[POSITION_KEY[normalizeRoleKey(role)] || 'TOP']
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" fillRule="evenodd">
        <g fill="currentColor" fillRule="nonzero">
          {paths.map((p, index) => <path key={index} d={p.d} opacity={p.opacity} transform={p.transform} fill="currentColor" />)}
        </g>
      </g>
    </svg>
  )
}

// size 传 null 时不写内联宽高，交给外层样式控制（如英雄池里铺满格子的图标）
export function ChampIcon({ id, size = 36, className = '', style }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [id])
  const n = Number(id) || 0
  const url = championIconUrl(n)
  const box = size == null ? style : { width: size, height: size, ...style }
  if (!n || !url || failed) {
    return <span className={'lb-champ-fallback ' + className} style={box} aria-hidden="true" />
  }
  return (
    <img
      className={'lb-champ-img ' + className}
      style={box}
      src={url}
      alt=""
      draggable={false}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

export function Avatar({ iconId, name, size = 34, className = '' }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [iconId])
  const url = profileIconUrl(iconId)
  if (!url || failed) {
    return (
      <span className={'lb-avatar lb-avatar-fallback ' + className} style={{ width: size, height: size }} aria-hidden="true">
        {String(name || '?').slice(0, 1)}
      </span>
    )
  }
  return <img className={'lb-avatar ' + className} style={{ width: size, height: size }} src={url} alt="" draggable={false} onError={() => setFailed(true)} />
}

export function splitDisplayName(full) {
  const text = String(full || '')
  const cut = text.lastIndexOf('#')
  if (cut > 0) return { base: text.slice(0, cut), tag: text.slice(cut + 1) }
  return { base: text, tag: '' }
}

export function championNameOf(assets, id) {
  const n = Number(id) || 0
  if (!n) return ''
  const hit = assets && assets.champions && assets.champions[n]
  return (hit && hit.name) || `英雄 ${n}`
}

// 原画候选地址：素材表里的地址 → 加载界面原画 → 客户端原画接口，依次尝试
export function splashCandidatesFor(championId, assets) {
  const n = Number(championId) || 0
  if (!n) return []
  const hit = assets && assets.champions && assets.champions[n]
  const list = []
  if (hit && hit.splash) list.push(String(hit.splash))
  if (hit && hit.alias) list.push(`lcu://lol-game-data/assets/ASSETS/Characters/${hit.alias}/Skins/Base/${hit.alias}LoadScreen.jpg`)
  list.push(championSplashUrl(n))
  return [...new Set(list.filter(Boolean))]
}

// 按英雄英文代号在素材表里找原画；候选都找不到时返回 0（由调用方退回默认原画）
export function championIdByAlias(assets, aliases) {
  const map = assets && assets.champions && typeof assets.champions === 'object' ? assets.champions : null
  if (!map) return 0
  for (const alias of Array.isArray(aliases) ? aliases : [aliases]) {
    const want = String(alias || '').toLowerCase()
    for (const [idKey, entry] of Object.entries(map)) {
      if (entry && String(entry.alias || '').toLowerCase() === want) return Number(idKey) || 0
    }
  }
  return 0
}

// 英雄原画：候选地址依次尝试，全部失败时不渲染（由容器的深色底兜底）
export function Splash({ championId = 0, assets = null, className = '' }) {
  const list = splashCandidatesFor(championId, assets)
  const key = list.join('|')
  const [index, setIndex] = useState(0)
  useEffect(() => { setIndex(0) }, [key])
  const src = list[index] || ''
  if (!src) return null
  return <img className={className} src={src} alt="" draggable={false} loading="lazy" onError={() => setIndex((value) => value + 1)} />
}

// 全屏压暗的原画背景
export function Backdrop({ championId = 0, assets = null, dim = false }) {
  return (
    <div className={'lb-bg' + (dim ? ' dim' : '')} aria-hidden="true">
      <Splash championId={championId} assets={assets} />
    </div>
  )
}

// 每个玩法用一张英雄原画做底；按英雄英文代号在素材表里找，找不到退回 0
const GROUP_ART = {
  sr: ['Leblanc', 'Ahri'],
  classic: ['Garen'],
  aram: ['Ashe', 'Braum'],
  arena: ['Sett'],
  tft: ['Taliyah', 'Gwen'],
  other: ['Jinx'],
  'ai-sr': ['Lux'],
  'ai-classic': ['Malphite'],
  'ai-aram': ['Ziggs'],
  'ai-other': ['Teemo'],
  training: ['Yasuo'],
}
const DEFAULT_ART = ['Ahri', 'Leblanc', 'Garen']

export function artChampionFor(groupKey, assets) {
  return championIdByAlias(assets, GROUP_ART[groupKey] || DEFAULT_ART) || championIdByAlias(assets, DEFAULT_ART)
}

// 小图标（装备 / 召唤师技能 / 符文）：候选地址依次尝试，全部失败时显示占位色块
export function AssetIcon({ srcs, size = 22, className = '', title = '' }) {
  const list = (Array.isArray(srcs) ? srcs : [srcs]).map((src) => String(src || '')).filter(Boolean)
  const key = list.join('|')
  const [index, setIndex] = useState(0)
  useEffect(() => { setIndex(0) }, [key])
  if (index >= list.length) {
    return <span className={'lb-asset-empty ' + className} style={{ width: size, height: size }} aria-hidden="true" />
  }
  return (
    <img
      className={'lb-asset ' + className}
      style={{ width: size, height: size }}
      src={list[index]}
      alt=""
      title={title || undefined}
      draggable={false}
      loading="lazy"
      onError={() => setIndex((value) => value + 1)}
    />
  )
}
