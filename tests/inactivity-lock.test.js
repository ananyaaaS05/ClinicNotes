import { afterEach, describe, expect, it, vi } from 'vitest'
import { startInactivityLock } from '../client/src/inactivityLock.js'

afterEach(() => {
  vi.useRealTimers()
})

function createVisibilityTarget(visibilityState) {
  const target = new EventTarget()
  target.visibilityState = visibilityState
  return target
}

describe('inactivity lock', () => {
  it('restarts its timer after activity and locks once the full timeout passes', () => {
    vi.useFakeTimers()
    const activityTarget = new EventTarget()
    const visibilityTarget = createVisibilityTarget('visible')
    const onLock = vi.fn()
    const stop = startInactivityLock({
      timeoutMs: 1000,
      onLock,
      activityTarget,
      visibilityTarget,
    })

    vi.advanceTimersByTime(900)
    activityTarget.dispatchEvent(new Event('pointerdown'))
    vi.advanceTimersByTime(999)
    expect(onLock).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onLock).toHaveBeenCalledOnce()
    stop()
  })

  it('locks immediately when a hidden page returns after the timeout', () => {
    vi.useFakeTimers()
    const activityTarget = new EventTarget()
    const visibilityTarget = createVisibilityTarget('hidden')
    const onLock = vi.fn()
    const stop = startInactivityLock({
      timeoutMs: 1000,
      onLock,
      activityTarget,
      visibilityTarget,
    })

    vi.setSystemTime(Date.now() + 1001)
    visibilityTarget.visibilityState = 'visible'
    visibilityTarget.dispatchEvent(new Event('visibilitychange'))

    expect(onLock).toHaveBeenCalledOnce()
    stop()
  })
})
