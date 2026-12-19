import { createRoot } from 'react-dom/client'
import { setLanguage } from './i18n'
import './ui/app.css'
import './ui/motion.css'
import './ui/scrollbars.css'
import './editor/lists.css'
import './ui/night-mode.css'
setLanguage(window.desktop.interfaceLanguage)
document.documentElement.lang = window.desktop.interfaceLanguage
const { App } = await import('./ui/App')

// The editor caches marker widths on first use. Load the bundled face before
// opening the first page so a restart measures the same gutters.
await Promise.allSettled([
  document.fonts.load('600 16px Inter'),
  document.fonts.load('600 16px "Folio Bullets"', '♦'),
])
createRoot(document.getElementById('root')!).render(<App api={window.desktop} />)
