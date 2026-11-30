import './channel'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CrashGuard } from './CrashGuard'
import { watchErrors } from './crash'
import './index.css'
import { IosHint, keepData } from './IosHint'
import { startFit } from './fit'
import App from './BoApp.jsx'

watchErrors()
createRoot(document.getElementById('root')).render(<StrictMode><CrashGuard><App /><IosHint /></CrashGuard></StrictMode>)

keepData()
// tables turn into cards on narrow screens: every screen fits its width
startFit(document.body)

// offline support when hosted (https)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {})
