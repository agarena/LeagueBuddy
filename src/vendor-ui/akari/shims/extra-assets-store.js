import { reactive } from 'vue'

const store = reactive({ opgg: { aramBalance: [] } })

export function useExtraAssetsStore() {
  return store
}
