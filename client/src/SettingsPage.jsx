import { useEffect, useMemo, useState } from 'react'
import ThemeSelect from './ThemeSelect.jsx'
import { createNotesBackup } from './notesBackup.js'
import { createTranslator } from './translations.js'

function formatBytes(bytes, language) {
  if (!Number.isFinite(bytes) || bytes < 0) return null
  if (bytes < 1024) return `${new Intl.NumberFormat(language).format(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let amount = bytes / 1024
  let unitIndex = 0
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024
    unitIndex += 1
  }
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(amount)} ${units[unitIndex]}`
}

export default function SettingsPage({
  language,
  notes,
  notesReady,
  onBack,
  onPreferenceChange,
  onThemeChange,
  settings,
  settingsError,
  theme,
  themeError,
}) {
  const t = useMemo(() => createTranslator(language), [language])
  const [storage, setStorage] = useState({ status: 'loading', usage: null, quota: null })
  const [exportMessage, setExportMessage] = useState('')

  useEffect(() => {
    let active = true
    async function readStorageEstimate() {
      try {
        if (!navigator.storage || typeof navigator.storage.estimate !== 'function') {
          throw new Error(t('storageEstimateUnavailable'))
        }
        const estimate = await navigator.storage.estimate()
        if (!active) return
        if (!Number.isFinite(estimate.usage) || !Number.isFinite(estimate.quota)) {
          setStorage({ status: 'unavailable', usage: null, quota: null })
          return
        }
        setStorage({ status: 'ready', usage: estimate.usage, quota: estimate.quota })
      } catch (error) {
        if (active) setStorage({ status: 'error', message: error.message, usage: null, quota: null })
      }
    }
    readStorageEstimate()
    return () => {
      active = false
    }
  }, [language, t])

  function exportBackup() {
    setExportMessage('')
    try {
      const blob = new Blob([createNotesBackup(notes)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `clinicnotes-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportMessage(t('exportSuccess'))
    } catch (error) {
      setExportMessage(t('exportError', { message: error.message }))
    }
  }

  const storageValue = storage.status === 'loading'
    ? t('storageLoading')
    : storage.status === 'ready'
      ? t('storageUsedOf', {
        used: formatBytes(storage.usage, language),
        quota: formatBytes(storage.quota, language),
      })
      : storage.status === 'error'
        ? t('storageUnavailable', { message: storage.message })
        : t('storageEstimateUnavailable')

  return (
    <div className="settings-app">
      <header className="notes-header settings-header">
        <div>
          <h1>{t('settings')}</h1>
          <p>{t('deviceSettingsInfo')}</p>
        </div>
        <button className="register-button secondary-button" onClick={onBack} type="button">
          {t('backToNotes')}
        </button>
      </header>

      <main className="notes-main settings-main">
        {settingsError && (
          <p className="register-error" role="alert">
            {t('localSettingsError', { message: settingsError })}
          </p>
        )}

        <section className="settings-group" aria-labelledby="settings-display-title">
          <h2 id="settings-display-title">{t('display')}</h2>
          <div className="settings-row settings-theme-row">
            <ThemeSelect
              error={themeError}
              language={language}
              onChange={onThemeChange}
              theme={theme}
            />
          </div>
          <label className="settings-row" htmlFor="settings-text-size">
            <span className="settings-label">{t('textSize')}</span>
            <select
              id="settings-text-size"
              onChange={(event) => onPreferenceChange('textSize', event.target.value)}
              value={settings.textSize}
            >
              <option value="normal">{t('textNormal')}</option>
              <option value="large">{t('textLarge')}</option>
              <option value="extra-large">{t('textExtraLarge')}</option>
            </select>
          </label>
          <label className="settings-row" htmlFor="settings-reduce-motion">
            <span className="settings-label">{t('reduceMotion')}</span>
            <select
              id="settings-reduce-motion"
              onChange={(event) => onPreferenceChange('reduceMotion', event.target.value)}
              value={settings.reduceMotion}
            >
              <option value="system">{t('motionSystem')}</option>
              <option value="on">{t('motionOn')}</option>
              <option value="off">{t('motionOff')}</option>
            </select>
          </label>
          <label className="settings-row" htmlFor="settings-left-handed">
            <span className="settings-label">{t('leftHanded')}</span>
            <input
              checked={settings.leftHanded}
              id="settings-left-handed"
              onChange={(event) => onPreferenceChange('leftHanded', event.target.checked)}
              type="checkbox"
            />
          </label>
        </section>

        <section className="settings-group" aria-labelledby="settings-language-title">
          <h2 id="settings-language-title">{t('language')}</h2>
          <label className="settings-row" htmlFor="settings-language">
            <span className="settings-label">{t('appLanguage')}</span>
            <select
              id="settings-language"
              onChange={(event) => onPreferenceChange('language', event.target.value)}
              value={language}
            >
              <option value="en">{t('english')}</option>
              <option value="hi">{t('hindi')}</option>
            </select>
          </label>
        </section>

        <section className="settings-group" aria-labelledby="settings-security-title">
          <h2 id="settings-security-title">{t('security')}</h2>
          <label className="settings-row" htmlFor="settings-auto-lock">
            <span className="settings-label">{t('autoLock')}</span>
            <select
              id="settings-auto-lock"
              onChange={(event) => onPreferenceChange('autoLockMinutes', Number(event.target.value))}
              value={settings.autoLockMinutes}
            >
              <option value="0">{t('noAutoLock')}</option>
              <option value="1">{t('minuteOne')}</option>
              <option value="5">{t('minuteFive')}</option>
              <option value="10">{t('minuteTen')}</option>
              <option value="15">{t('minuteFifteen')}</option>
            </select>
          </label>
        </section>

        <section className="settings-group" aria-labelledby="settings-data-title">
          <h2 id="settings-data-title">{t('data')}</h2>
          <div className="settings-row settings-storage-row">
            <div>
              <span className="settings-label">{t('storageUsed')}</span>
              <p className="settings-detail" aria-live="polite">{storageValue}</p>
            </div>
          </div>
          <p className="settings-detail settings-disclosure">{t('storageDisclosure')}</p>
          <div className="settings-row settings-export-row">
            <div>
              <span className="settings-label">{t('exportBackup')}</span>
              <p className="settings-detail">{t('exportDisclosure')}</p>
            </div>
            <button
              className="register-button secondary-button"
              disabled={!notesReady}
              onClick={exportBackup}
              type="button"
            >
              {t('exportBackup')}
            </button>
          </div>
          {exportMessage && <p className="settings-feedback" role="status">{exportMessage}</p>}
        </section>
      </main>
    </div>
  )
}
