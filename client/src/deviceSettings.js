export const deviceSettingsStorageKey = 'clinicnotes-device-settings-v1'

export const defaultDeviceSettings = {
  textSize: 'normal',
  reduceMotion: 'system',
  leftHanded: false,
  language: 'en',
  autoLockMinutes: 5,
}

const textSizes = ['normal', 'large', 'extra-large']
const motionOptions = ['system', 'on', 'off']
const languages = ['en', 'hi']
const autoLockOptions = [0, 1, 5, 10, 15]

function isValidSettings(value) {
  return value
    && typeof value === 'object'
    && textSizes.includes(value.textSize)
    && motionOptions.includes(value.reduceMotion)
    && typeof value.leftHanded === 'boolean'
    && languages.includes(value.language)
    && autoLockOptions.includes(value.autoLockMinutes)
}

export function readDeviceSettings() {
  try {
    const saved = window.localStorage.getItem(deviceSettingsStorageKey)
    if (!saved) return { settings: { ...defaultDeviceSettings }, error: '' }

    const parsed = JSON.parse(saved)
    if (!isValidSettings(parsed)) {
      return {
        settings: { ...defaultDeviceSettings },
        error: 'Saved device settings are invalid. Default settings are active until you save changes.',
      }
    }

    return { settings: { ...defaultDeviceSettings, ...parsed }, error: '' }
  } catch (error) {
    return {
      settings: { ...defaultDeviceSettings },
      error: `Could not read settings saved on this device: ${error.message}`,
    }
  }
}

export function saveDeviceSettings(settings) {
  if (!isValidSettings(settings)) {
    throw new Error('The device settings contain an unsupported value.')
  }
  window.localStorage.setItem(deviceSettingsStorageKey, JSON.stringify(settings))
}

