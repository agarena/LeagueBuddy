import { reactive } from 'vue'

const store = reactive({
  isConnected: false,
  gameflow: { phase: '' }
})

export function useLeagueClientStore() {
  return store
}
