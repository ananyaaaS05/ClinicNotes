import { Moon, Sun } from 'lucide-react'
import { createTranslator } from './translations.js'

const cycleThemes = ['light', 'night', 'auto']
const themeLabelKeys = {
  light: 'themeLight',
  night: 'themeNight',
  auto: 'themeAuto',
}

export default function ThemeCycleButton({ theme, error, onChange, language = 'en' }) {
  const t = createTranslator(language)
  const nextTheme = cycleThemes[(cycleThemes.indexOf(theme) + 1 + cycleThemes.length) % cycleThemes.length]
  const label = t('switchThemeTo', { theme: t(themeLabelKeys[nextTheme]) })

  return (
    <div className="theme-cycle-control">
      <button
        aria-describedby={error ? 'theme-cycle-error' : undefined}
        aria-label={label}
        className="theme-cycle-button"
        data-theme={theme}
        onClick={(event) => onChange(nextTheme, event)}
        title={label}
        type="button"
      >
        <span className="theme-cycle-glyphs" aria-hidden="true">
          <Sun className="theme-cycle-sun" size={21} strokeWidth={1.75} />
          <Moon className="theme-cycle-moon" size={21} strokeWidth={1.75} />
        </span>
      </button>
      {error && <span className="theme-error" id="theme-cycle-error" role="alert">{error}</span>}
    </div>
  )
}
