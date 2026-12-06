import { createTranslator } from './translations.js'

const themeChoices = [
  ['light', 'themeLight'],
  ['night', 'themeNight'],
  ['sunlight', 'themeSunlight'],
  ['auto', 'themeAuto'],
]

export default function ThemeSelect({ theme, error, onChange, language = 'en' }) {
  const t = createTranslator(language)
  const activeIndex = themeChoices.findIndex(([value]) => value === theme)

  return (
    <div className={`theme-control theme-control-segmented${error ? ' has-error' : ''}`}>
      <fieldset aria-describedby={error ? 'clinicnotes-theme-error' : undefined} className="theme-segmented-fieldset">
        <legend>{t('theme')}</legend>
        <div className="theme-segmented">
          <span
            aria-hidden="true"
            className="theme-segmented-thumb"
            data-index={activeIndex}
          />
          {themeChoices.map(([value, labelKey]) => (
            <label className="theme-segmented-option" key={value}>
              <input
                checked={theme === value}
                name="clinicnotes-theme"
                onChange={(event) => onChange(value, event)}
                type="radio"
                value={value}
              />
              <span>{t(labelKey)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <span className="theme-error" id="clinicnotes-theme-error" role="alert">{error}</span>}
    </div>
  )
}
