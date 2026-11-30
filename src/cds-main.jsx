import './channel'
import { createRoot } from 'react-dom/client'
import { CrashGuard } from './CrashGuard'
import { watchErrors } from './crash'
import './index.css'
import CdsApp from './CdsApp.jsx'
import { startTranslator } from './i18n'
watchErrors()
createRoot(document.getElementById('root')).render(<CrashGuard><CdsApp /></CrashGuard>)
startTranslator(document.body)
