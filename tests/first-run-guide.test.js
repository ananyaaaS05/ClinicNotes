import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  completeFirstRunGuide,
  firstRunGuideStorageKey,
  hasCompletedFirstRunGuide,
} from '../client/src/firstRunGuide.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('first-run guide preference', () => {
  it('stores completion in per-device local storage', () => {
    const values = new Map()
    const localStorage = {
      getItem: vi.fn((key) => values.get(key) ?? null),
      setItem: vi.fn((key, value) => values.set(key, value)),
    }
    vi.stubGlobal('window', { localStorage })

    expect(hasCompletedFirstRunGuide()).toBe(false)
    completeFirstRunGuide()

    expect(localStorage.setItem).toHaveBeenCalledWith(firstRunGuideStorageKey, 'true')
    expect(hasCompletedFirstRunGuide()).toBe(true)
  })
})
