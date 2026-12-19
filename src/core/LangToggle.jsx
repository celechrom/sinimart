// English / Bahasa Melayu switch for this device (POS) — changes at once, no reload
import { Languages } from 'lucide-react'
import { switchLang, useLang } from './i18n'

export function LangToggle({ compact }) {
  const lang = useLang()
  return (
    <div className="seg lang-toggle" data-notr role="group" aria-label="Language / Bahasa">
      {compact && (
        <span className="lang-ic">
          <Languages size={16} />
        </span>
      )}
      {[
        ['en', compact ? 'EN' : 'English'],
        ['ms', compact ? 'BM' : 'Bahasa Melayu'],
      ].map(([k, l]) => (
        <button
          key={k}
          type="button"
          className={lang === k ? 'on' : ''}
          aria-pressed={lang === k}
          onClick={() => switchLang(k)}
        >
          {l}
        </button>
      ))}
    </div>
  )
}
