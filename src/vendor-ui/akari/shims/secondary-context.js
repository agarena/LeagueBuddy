import { inject, provide } from 'vue'

const KEY = Symbol('akari-champion-data')

export function provideChampionData(context) {
  provide(KEY, context)
  return context
}

export function useChampionData() {
  const context = inject(KEY)
  if (!context) throw new Error('ChampionDataContext is not provided')
  return context
}
