import { reactive } from 'vue'

const store = {
  applying: reactive({ runes: false, spells: false, items: false }),
  settings: reactive({
    opggPreferences: { mode: 'ranked', position: 'all', region: 'global', tier: 'all' }
  }),
  effectiveDefaultSource: 'opgg'
}

export function useChampionDataStore() {
  return store
}
