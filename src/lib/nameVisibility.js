import { createContext, useContext } from 'react'

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const hiddenCodeCache = new Map()

function randomCode() {
  let code = ''
  for (let i = 0; i < 4; i += 1) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
  return code
}

// 隐藏昵称时用随机短码代替真名；同一个 key（puuid / 名字）在本次会话里保持稳定，重复不处理。
export function hiddenNameCode(seed = '') {
  const key = String(seed || '')
  if (!key) return `玩家${randomCode()}`
  if (!hiddenCodeCache.has(key)) hiddenCodeCache.set(key, `玩家${randomCode()}`)
  return hiddenCodeCache.get(key)
}

export const HIDDEN_SUMMONER_NAME = hiddenNameCode('__default__')

// 默认显示（组件单独渲染或测试时使用）；App 内由右上角眼睛开关通过 Provider 统一控制。
export const ShowSummonerNameContext = createContext(true)

export function useShowSummonerName() {
  return useContext(ShowSummonerNameContext)
}

export function summonerNameText(showName, text, fallback = '', seed = '') {
  if (!showName) return seed ? hiddenNameCode(seed) : HIDDEN_SUMMONER_NAME
  return text || fallback
}
