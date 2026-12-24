<template>
  <div class="akari-island akari-opgg" data-theme="dark" data-theme-id="classic">
    <NConfigProvider abstract :theme="darkTheme" :theme-overrides="themeOverrides">
      <NMessageProvider placement="top">
        <OpggTabs />
      </NMessageProvider>
    </NConfigProvider>
  </div>
</template>

<script setup>
import { darkTheme } from 'naive-ui'
import OpggTabs from '@secondary-window/opgg/OpggTabs.vue'
import { dark } from '@renderer-shared/theme/presets/dark'

const themeOverrides = dark.overrides
</script>
