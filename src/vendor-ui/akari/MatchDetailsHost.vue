<template>
  <div class="akari-island" data-theme="dark" data-theme-id="classic">
    <NConfigProvider abstract :theme="darkTheme" :theme-overrides="themeOverrides">
      <MatchCardDetails />
    </NConfigProvider>
  </div>
</template>

<script setup>
import { darkTheme } from 'naive-ui'
import MatchCardDetails from '@renderer-shared/components/match-card/MatchCardDetails.vue'
import { provideMatchCard } from '@renderer-shared/components/match-card/context'
import { dark } from '@renderer-shared/theme/presets/dark'

const props = defineProps({
  summary: { type: Object, required: true },
  details: { type: Object, default: null },
  puuid: { type: String, default: '' },
  hidePrivacy: { type: Boolean, default: false },
  loadingDetails: { type: Boolean, default: false },
  replayState: { type: Object, default: null },
  canDryRunOngoingGame: { type: Boolean, default: false }
})

const emit = defineEmits(['navigateToSummonerByPuuid', 'loadDetails'])

const themeOverrides = dark.overrides

// 与阿卡丽 MatchCard.vue 的 provideMatchCard 调用保持一致
provideMatchCard({
  isExpanded: () => true,
  summary: () => props.summary,
  puuid: () => props.puuid || undefined,
  details: () => props.details,
  hidePrivacy: () => props.hidePrivacy,
  loadingDetails: () => props.loadingDetails,
  replayState: () => props.replayState,
  canDryRunOngoingGame: () => props.canDryRunOngoingGame,

  navigateToSummonerByPuuid: (puuid, setCurrent) => {
    emit('navigateToSummonerByPuuid', puuid, setCurrent)
  },
  loadReplay: () => {},
  watchReplay: () => {},
  loadDetails: (gameId) => {
    emit('loadDetails', gameId)
  },
  dryRunOngoingGame: () => {}
})
</script>
