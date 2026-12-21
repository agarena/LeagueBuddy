import { createContext, useContext } from 'react'

export const ClientLinkContext = createContext({
  gameInfo: null,
  gameBusy: false,
  onLaunchWeGame: async () => {},
  onChooseWeGamePath: async () => {},
  onRefreshGameInfo: async () => {},
})

export function useClientLink() {
  return useContext(ClientLinkContext)
}
