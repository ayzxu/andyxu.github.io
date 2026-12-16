import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

// Pixel fonts — "Press Start 2P" for chrome/headings, "VT323" for body text
import '@fontsource/press-start-2p'
import '@fontsource/vt323'
// The intro's title card
import '@fontsource-variable/geist'

import './index.css'
// Applies the saved theme to <html> before the first paint
import './lib/settings'
// Keeps the query the site opened with (the desktop soon rewrites the address)
import './lib/launchQuery'
import { installGlassLight } from './lib/glassLight'
import App from './App'
import ErrorBoundary, { SiteCrash } from './components/ErrorBoundary'
// The modern look, layered over the classic stylesheets (Settings → Appearance)
import './theme/modern-tokens.css'
import './theme/modern-chrome.css'
import './theme/modern-desktop.css'
import './theme/modern-content.css'
import './theme/modern-glass.css'
// The phone: status bar, home screen, Control Center (phone-sized screens)
import './theme/phone.css'

// The light on Liquid Glass follows the pointer (modern theme only)
installGlassLight()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* the last resort: if the desktop itself fails, say so and offer a reload */}
    <ErrorBoundary fallback={(crash) => <SiteCrash {...crash} />}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
