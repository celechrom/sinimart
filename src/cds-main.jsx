import { createRoot } from 'react-dom/client'
import { CrashGuard } from './core/CrashGuard'
import { watchErrors } from './core/crash'
import './index.css'
import CdsApp from './CdsApp'
import { startTranslator } from './core/i18n'
watchErrors()
createRoot(document.getElementById('root')).render(
  <CrashGuard>
    <CdsApp />
  </CrashGuard>,
)
startTranslator(document.body)
