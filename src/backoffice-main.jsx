import './channel'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { IosHint, keepData } from './IosHint'
import App from './BoApp.jsx'

createRoot(document.getElementById('root')).render(<StrictMode><App /><IosHint /></StrictMode>)

keepData()

// offline support when hosted (https)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {})
