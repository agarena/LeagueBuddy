// 主题：默认夜间（深墨底），可切换日间（浅色）。主题保存在设置里，同时缓存到 localStorage 供启动首帧使用。

export const THEME_STORAGE_KEY = 'lb-theme'

export function normalizeTheme(value) {
  return value === 'light' ? 'light' : 'dark'
}

export function readQueryTheme() {
  try {
    if (typeof location === 'undefined') return ''
    const value = new URLSearchParams(location.search).get('theme')
    if (value === 'light' || value === 'dark') return value
  } catch {
    /* ignore */
  }
  return ''
}

export function readInitialTheme() {
  const fromQuery = readQueryTheme()
  if (fromQuery) return fromQuery
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_STORAGE_KEY)
      if (saved === 'light' || saved === 'dark') return saved
    }
  } catch {
    /* ignore */
  }
  return 'dark'
}

export function applyTheme(value, { persist = true } = {}) {
  const theme = normalizeTheme(value)
  if (typeof document !== 'undefined') {
    if (theme === 'light') document.documentElement.dataset.theme = 'light'
    else delete document.documentElement.dataset.theme
  }
  if (persist) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      /* ignore */
    }
  }
  return theme
}
