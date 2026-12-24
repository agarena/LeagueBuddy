import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import tailwindcss from '@tailwindcss/vite'
import { parse as parseYaml } from 'yaml'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  base: './',
  plugins: [
    react(),
    vue(),
    vueJsx(),
    tailwindcss(),
    {
      name: 'akari-yaml',
      enforce: 'pre',
      transform(code, id) {
        if (!/\.ya?ml(\?|$)/.test(id)) return null
        const parsed = parseYaml(code)
        return { code: `export default ${JSON.stringify(parsed ?? {})}\n`, map: null }
      }
    },
    {
      name: 'akari-css-reference',
      enforce: 'pre',
      transform(code, id) {
        if (!id.includes('.vue') || !code.includes('@reference')) return null
        const target = path.resolve(ROOT, 'src/vendor-ui/akari.css').replace(/\\/g, '/')
        return {
          code: code.replace(/@reference\s+['"]@renderer-shared\/assets\/css\/tailwind\.css['"]/g, `@reference '${target}'`),
          map: null
        }
      }
    },
    {

      name: 'chat-voice-cjs-esm',
      apply: 'serve',
      transform(code, id) {
        if (/core[\\/]chat[\\/]voice\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const voiceExports = ') + '\nexport default voiceExports\n', map: null }
        }
        if (/core[\\/]lcu[\\/]loot-plan\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const lootPlanExports = ') + '\nexport default lootPlanExports\n', map: null }
        }
        if (/core[\\/]claim-text\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const claimTextExports = ') + '\nexport default claimTextExports\n', map: null }
        }
        if (/core[\\/]chat[\\/]hotkeys\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const hotkeyExports = ') + '\nexport default hotkeyExports\n', map: null }
        }
        if (/core[\\/]chat[\\/]template\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const templateExports = ') + '\nexport default templateExports\n', map: null }
        }
        if (/core[\\/]matches[\\/]mvp\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const mvpExports = ') + '\nexport default mvpExports\n', map: null }
        }
        return null
      },
    },
  ],

  resolve: {
    alias: [
      { find: /^@renderer-shared\/shards\/app-common\/store$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/app-common-store.js') },
      { find: /^@renderer-shared\/providers\/akari-resource$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/akari-resource-index.js') },
      { find: /^@renderer-shared\/shards\/league-client\/store$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/league-client-store.js') },
      { find: /^@renderer-shared\/shards\/extra-assets\/store$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/extra-assets-store.js') },
      { find: /^@renderer-shared\/shards\/akari-navigation$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/akari-navigation.js') },
      { find: /^@renderer-shared\/composables\/useNavigateToTarget$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/akari-navigation.js') },
      { find: /^@secondary-window\/shards\/champion-data\/store$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/champion-data-store.js') },
      { find: /^@secondary-window\/context$/, replacement: path.resolve(ROOT, 'src/vendor-ui/akari/shims/secondary-context.js') },
      { find: /^@main-window\//, replacement: path.resolve(ROOT, 'vendor/league-akari/src/renderer/src-main-window') + '/' },
      { find: /^@renderer-shared\//, replacement: path.resolve(ROOT, 'vendor/league-akari/src/renderer-shared') + '/' },
      { find: /^@secondary-window\/components\/query-filter\/select-presentation$/, replacement: path.resolve(ROOT, 'vendor/league-akari/src/renderer/src-secondary-window/components/query-filter/select-presentation.tsx') },
      { find: /^@secondary-window\/components\/champion-statistics\/table-presentation$/, replacement: path.resolve(ROOT, 'vendor/league-akari/src/renderer/src-secondary-window/components/champion-statistics/table-presentation.ts') },
      { find: /^@secondary-window\//, replacement: path.resolve(ROOT, 'vendor/league-akari/src/renderer/src-secondary-window') + '/' },
      { find: /^@shared\//, replacement: path.resolve(ROOT, 'vendor/league-akari/src/shared') + '/' }
    ]
  },

  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    commonjsOptions: { include: [/node_modules/, /core\/chat\/voice\.js/, /core\/chat\/template\.js/, /core\/chat\/hotkeys\.js/, /core\/lcu\/loot-plan\.js/, /core\/claim-text\.js/, /core\/matches\/mvp\.js/] },
    rollupOptions: {
      input: {
        main: path.resolve(ROOT, 'index.html'),
        float: path.resolve(ROOT, 'float.html'),
      },
    },
  },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
})
