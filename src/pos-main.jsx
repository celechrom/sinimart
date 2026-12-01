import './channel'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CrashGuard } from './CrashGuard'
import { watchErrors } from './crash'
import './index.css'
import { IosHint, keepData } from './IosHint'
import { startFit } from './fit'
import App from './PosApp.jsx'
import { startTranslator } from './i18n'

watchErrors()
createRoot(document.getElementById('root')).render(<StrictMode><CrashGuard><App /><IosHint /></CrashGuard></StrictMode>)
// Bahasa Melayu screens (chosen per device in Printer & display)
startTranslator(document.body)

keepData()
// tables turn into cards on narrow screens: every screen fits its width
startFit(document.body)

// offline support when hosted (https)
// look for a newer version when the app starts and every 5 minutes (round 4, H1)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((r) => { r.update().catch(() => {}); setInterval(() => r.update().catch(() => {}), 5 * 60 * 1000) }).catch(() => {})
