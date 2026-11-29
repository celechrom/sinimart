import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './PosApp.jsx'
import { startTranslator } from './i18n'

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
// Bahasa Melayu screens (chosen per device in Printer & display)
startTranslator(document.body)

// offline support when hosted (https)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {})
