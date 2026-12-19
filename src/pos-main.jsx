import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CrashGuard } from './core/CrashGuard'
import { watchErrors } from './core/crash'
import './index.css'
import { IosHint, keepData } from './core/IosHint'
import { startFit } from './core/fit'
import App from './PosApp'
import { setTill } from './core/shifts'
import { deviceCode } from './core/cloud'
import { startTranslator } from './core/i18n'

watchErrors()
// this device is a till: its shift is its own, like a cash drawer
setTill(deviceCode())
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <CrashGuard>
      <App />
      <IosHint />
    </CrashGuard>
  </StrictMode>,
)
// Bahasa Melayu screens (chosen per device in Printer & display)
startTranslator(document.body)

keepData()
// tables turn into cards on narrow screens: every screen fits its width
startFit(document.body)

// offline support when hosted (https)
// look for a newer version when the app starts and every 5 minutes
if ('serviceWorker' in navigator && location.protocol === 'https:')
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((r) => {
      r.update().catch(() => {})
      setInterval(() => r.update().catch(() => {}), 5 * 60 * 1000)
    })
    .catch(() => {})
