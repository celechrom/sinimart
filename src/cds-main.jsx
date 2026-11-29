import './channel'
import { createRoot } from 'react-dom/client'
import './index.css'
import CdsApp from './CdsApp.jsx'
import { startTranslator } from './i18n'
createRoot(document.getElementById('root')).render(<CdsApp />)
startTranslator(document.body)
