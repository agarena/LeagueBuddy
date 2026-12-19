import { createContext, useContext } from 'react'

export const HIDDEN_SUMMONER_NAME = '●●●●●●'

// 默认显示（组件单独渲染或测试时使用）；App 内由右上角眼睛开关通过 Provider 统一控制。
export const ShowSummonerNameContext = createContext(true)

export function useShowSummonerName() {
  return useContext(ShowSummonerNameContext)
}

export function summonerNameText(showName, text, fallback = '') {
  if (!showName) return HIDDEN_SUMMONER_NAME
  return text || fallback
}
