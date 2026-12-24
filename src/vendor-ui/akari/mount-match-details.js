import '../akari.css'
import { createApp, defineComponent, h, reactive } from 'vue'
import i18nextVue from 'i18next-vue'
import {
  NButton, NCheckbox, NCheckboxGroup, NConfigProvider, NDataTable, NDropdown, NEllipsis, NEmpty, NFlex,
  NIcon, NInput, NPopover, NProgress, NRadio, NRadioButton, NRadioGroup, NScrollbar, NSelect, NSlider,
  NSpin, NTab, NTabs, NTimeline, NTimelineItem, NTooltip
} from 'naive-ui'
import { provideAkariResourceProvider } from '@renderer-shared/providers/akari-resource/context'
import MatchDetailsHost from './MatchDetailsHost.vue'
import { ensureAkariI18n } from './i18n.js'
import { createAkariResourceProvider } from './resource.js'

export function mountAkariMatchDetails(container, initialProps, handlers = {}) {
  const state = reactive({ ...initialProps })
  const assets = { current: handlers.assets || null }

  const Root = defineComponent({
    name: 'AkariMatchDetailsRoot',
    setup() {
      provideAkariResourceProvider(createAkariResourceProvider(() => assets.current))
      return () => h(MatchDetailsHost, {
        ...state,
        onNavigateToSummonerByPuuid: (puuid, setCurrent) => {
          if (typeof handlers.onPlayerClick === 'function') handlers.onPlayerClick(puuid, setCurrent)
        },
        onLoadDetails: (gameId) => {
          if (typeof handlers.onLoadDetails === 'function') handlers.onLoadDetails(gameId)
        }
      })
    }
  })

  const app = createApp(Root)
  const i18n = ensureAkariI18n()
  app.use(i18nextVue, { i18next: i18n })
  for (const [name, component] of Object.entries({
    NButton, NCheckbox, NCheckboxGroup, NConfigProvider, NDataTable, NDropdown, NEllipsis, NEmpty, NFlex,
    NIcon, NInput, NPopover, NProgress, NRadio, NRadioButton, NRadioGroup, NScrollbar, NSelect, NSlider,
    NSpin, NTab, NTabs, NTimeline, NTimelineItem, NTooltip
  })) {
    app.component(name, component)
  }
  app.mount(container)

  return {
    update(nextProps, nextHandlers = {}) {
      Object.assign(state, nextProps || {})
      if (Object.prototype.hasOwnProperty.call(nextHandlers, 'assets')) assets.current = nextHandlers.assets
      if (typeof nextHandlers.onPlayerClick === 'function') handlers.onPlayerClick = nextHandlers.onPlayerClick
      if (typeof nextHandlers.onLoadDetails === 'function') handlers.onLoadDetails = nextHandlers.onLoadDetails
    },
    unmount() {
      app.unmount()
    }
  }
}
