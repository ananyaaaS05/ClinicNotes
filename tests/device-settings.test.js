import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  defaultDeviceSettings,
  deviceSettingsStorageKey,
  readDeviceSettings,
  saveDeviceSettings,
} from '../client/src/deviceSettings.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('per-device settings', () => {
  it('uses the defaults when no local preference has been saved', () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: vi.fn(() => null) },
    })

    expect(readDeviceSettings()).toEqual({ settings: defaultDeviceSettings, error: '' })
  })

  it('reads and writes preferences to a local-only storage key', () => {
    const values = new Map()
    const localStorage = {
      getItem: vi.fn((key) => values.get(key) ?? null),
      setItem: vi.fn((key, value) => values.set(key, value)),
    }
    vi.stubGlobal('window', { localStorage })
    const settings = { ...defaultDeviceSettings, textSize: 'large', language: 'hi' }

    saveDeviceSettings(settings)

    expect(localStorage.setItem).toHaveBeenCalledWith(deviceSettingsStorageKey, JSON.stringify(settings))
    expect(readDeviceSettings()).toEqual({ settings, error: '' })
  })

  it('rejects invalid saved settings and reports storage failures', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: vi.fn()
          .mockReturnValueOnce('{"language":"xx"}')
          .mockImplementationOnce(() => { throw new Error('storage blocked') }),
      },
    })

    expect(readDeviceSettings()).toEqual({
      settings: defaultDeviceSettings,
      error: 'Saved device settings are invalid. Default settings are active until you save changes.',
    })
    expect(readDeviceSettings()).toEqual({
      settings: defaultDeviceSettings,
      error: 'Could not read settings saved on this device: storage blocked',
    })
    expect(() => saveDeviceSettings({ ...defaultDeviceSettings, autoLockMinutes: 2 })).toThrow(
      'The device settings contain an unsupported value.',
    )
  })
})
