export const themeStorageKey = 'clinicnotes-theme'

export const themeOptions = ['light', 'night', 'sunlight', 'auto']

export function readSavedTheme() {
  try {
    const savedTheme = window.localStorage.getItem(themeStorageKey)
    return {
      theme: themeOptions.includes(savedTheme) ? savedTheme : 'auto',
      error: '',
    }
  } catch (error) {
    return {
      theme: 'auto',
      error: `The saved theme preference was not read: ${error.message}. Allow browser storage, then choose your theme again.`,
    }
  }
}

export function saveTheme(theme) {
  window.localStorage.setItem(themeStorageKey, theme)
}
