export const firstRunGuideStorageKey = 'clinicnotes-offline-guide-complete-v1'

export function hasCompletedFirstRunGuide() {
  return window.localStorage.getItem(firstRunGuideStorageKey) === 'true'
}

export function completeFirstRunGuide() {
  window.localStorage.setItem(firstRunGuideStorageKey, 'true')
}
