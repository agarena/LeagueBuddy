import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './styles.css'
import './styles/deck/index.css'
import './styles/scrollbar.css'
import { applyTheme, readInitialTheme } from './lib/theme.js'
import { installScrollbarHover } from './lib/scrollbarHover.js'

applyTheme(readInitialTheme(), { persist: false })
installScrollbarHover()

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </React.StrictMode>
)
