import '../akari.css'
import { createApp, defineComponent, h, reactive } from 'vue'
import axios from 'axios'
import i18nextVue from 'i18next-vue'
import {
  NButton, NCheckbox, NCheckboxGroup, NConfigProvider, NDataTable, NDropdown, NEllipsis, NEmpty, NFlex,
  NIcon, NInput, NMessageProvider, NPopover, NProgress, NRadio, NRadioButton, NRadioGroup, NScrollbar,
  NSelect, NSlider, NSpin, NTab, NTabs, NTimeline, NTimelineItem, NTooltip
} from 'naive-ui'
import { provideAkariResourceProvider } from '@renderer-shared/providers/akari-resource/context'
import { createOpggSnapshot } from '@shared/shards/champion-data'
import { OpggHttpApiAxiosHelper } from '@shared/http-api-axios-helper/opgg'
import { OpggChampionDataLoader } from '@secondary-window/shards/champion-data/opgg/data-loader'
import { OpggChampionDataController } from '@secondary-window/shards/champion-data/opgg/data-controller'
import { provideChampionData } from './shims/secondary-context.js'
import { useChampionDataStore } from './shims/champion-data-store.js'
import OpggHost from './OpggHost.vue'
import { ensureAkariI18n } from './i18n.js'
import { createAkariResourceProvider } from './resource.js'

const DEFAULT_PREFS = { mode: 'ranked', position: 'all', region: 'global', tier: 'all' }

function createIpcAxios() {
  const adapter = async (config) => {
    if (config.signal && config.signal.aborted) {
      const error = new Error('canceled')
      error.name = 'CanceledError'
      error.code = 'ERR_CANCELED'
      throw error
    }
    const res = await window.lol.opggRequest({
      baseURL: config.baseURL,
      url: config.url,
      params: config.params || undefined
    })
    if (!res || res.error) {
      const error = new Error((res && res.error) || 'OP.GG 请求失败')
      error.response = { status: (res && res.status) || 0, data: null }
      throw error
    }
    return {
      data: res.data,
      status: res.status || 200,
      statusText: 'OK',
      headers: {},
      config,
      request: null
    }
  }
  return axios.create({ adapter, baseURL: OpggHttpApiAxiosHelper.BASE_URL })
}

function buildAugmentRarities(assets) {
  const map = new Map()
  const augments = assets && assets.augments ? assets.augments : {}
  for (const [id, entry] of Object.entries(augments)) {
    const rarity = entry && entry.rarity
    if (rarity === 'kSilver' || rarity === 'kGold' || rarity === 'kPrismatic') {
      map.set(Number(id), rarity)
    }
  }
  return map
}

export function mountAkariOpgg(container, initialProps = {}) {
  const assets = { current: initialProps.assets || null }
  const prefs = { ...DEFAULT_PREFS, mode: initialProps.mode || 'ranked' }

  const http = createIpcAxios()
  const api = new OpggHttpApiAxiosHelper(http)
  const logger = { warn: (...args) => console.warn('[opgg]', ...args), info: () => {}, error: (...args) => console.error('[opgg]', ...args) }
  const loader = new OpggChampionDataLoader(api, logger)

  const resourceProvider = createAkariResourceProvider(() => assets.current)
  resourceProvider.augments.rarities = buildAugmentRarities(assets.current)

  const context = {
    canRequest: true,
    state: reactive({ snapshot: createOpggSnapshot(prefs) }),
    settings: reactive({ opggPreferences: prefs }),
    extraAssets: reactive({ opgg: { aramBalance: [] } }),
    resources: resourceProvider,
    leagueClient: reactive({ isConnected: false, gameflow: { phase: '' } }),
    ipc: { call: async () => ({}) },
    logger
  }

  const commands = {}
  const controller = new OpggChampionDataController(context, loader, commands)

  const Root = defineComponent({
    name: 'AkariOpggRoot',
    setup() {
      provideAkariResourceProvider(resourceProvider)
      provideChampionData({
        opgg: { state: context.state, controller },
        game: { automation: { status: 'idle', reason: null } },
        currentGame: { retryApplication: () => {} }
      })
      controller.setup()
      return () => h(OpggHost)
    }
  })

  const app = createApp(Root)
  const i18n = ensureAkariI18n()
  app.use(i18nextVue, { i18next: i18n })
  for (const [name, component] of Object.entries({
    NButton, NCheckbox, NCheckboxGroup, NConfigProvider, NDataTable, NDropdown, NEllipsis, NEmpty, NFlex,
    NIcon, NInput, NMessageProvider, NPopover, NProgress, NRadio, NRadioButton, NRadioGroup, NScrollbar,
    NSelect, NSlider, NSpin, NTab, NTabs, NTimeline, NTimelineItem, NTooltip
  })) {
    app.component(name, component)
  }
  app.mount(container)

  let lastMode = prefs.mode
  let lastChampion = null
  if (initialProps.championId) {
    lastChampion = Number(initialProps.championId)
    controller.open(lastChampion, null).catch(() => {})
  }

  return {
    update(nextProps = {}) {
      if (Object.prototype.hasOwnProperty.call(nextProps, 'assets') && nextProps.assets) {
        assets.current = nextProps.assets
        resourceProvider.augments.rarities = buildAugmentRarities(nextProps.assets)
      }
      const store = useChampionDataStore()
      const nextMode = nextProps.mode || lastMode
      const nextChampion = Number(nextProps.championId) || 0
      if (nextMode !== lastMode) {
        lastMode = nextMode
        store.settings.opggPreferences.mode = nextMode
        context.settings.opggPreferences.mode = nextMode
        controller.update({ mode: nextMode }, false, null).catch(() => {})
      }
      if (nextChampion !== lastChampion) {
        lastChampion = nextChampion
        if (nextChampion > 0) controller.open(nextChampion, null).catch(() => {})
        else controller.update({ championId: null }).catch(() => {})
      }
    },
    unmount() {
      controller.cancelAll(true)
      app.unmount()
    }
  }
}
