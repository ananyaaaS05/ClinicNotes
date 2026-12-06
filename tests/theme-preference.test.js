import { afterEach, describe, expect, it, vi } from 'vitest'
import { readSavedTheme, saveTheme, themeOptions, themeStorageKey } from '../client/src/theme.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('device theme preference', () => {
  it('reads and writes the theme under its own local storage key', () => {
    const values = new Map([[themeStorageKey, 'night']])
    const localStorage = {
      getItem: vi.fn((key) => values.get(key) ?? null),
      setItem: vi.fn((key, value) => values.set(key, value)),
    }
    vi.stubGlobal('window', { localStorage })

    expect(readSavedTheme()).toEqual({ theme: 'night', error: '' })
    saveTheme('sunlight')

    expect(localStorage.setItem).toHaveBeenCalledWith(themeStorageKey, 'sunlight')
    expect(readSavedTheme()).toEqual({ theme: 'sunlight', error: '' })
    expect(themeOptions).toEqual(['light', 'night', 'sunlight', 'auto'])
  })

  it('falls back to auto for invalid values and reports storage read failures', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: vi.fn()
          .mockReturnValueOnce('unknown')
          .mockImplementationOnce(() => { throw new Error('storage blocked') }),
      },
    })

    expect(readSavedTheme()).toEqual({ theme: 'auto', error: '' })
    expect(readSavedTheme()).toEqual({
      theme: 'auto',
      error: 'The saved theme preference was not read: storage blocked. Allow browser storage, then choose your theme again.',
    })
  })
})
