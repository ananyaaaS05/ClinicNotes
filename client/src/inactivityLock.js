const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'input', 'scroll']

export function startInactivityLock({
  timeoutMs,
  onLock,
  activityTarget,
  visibilityTarget = activityTarget,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let active = true
  let lastActivity = now()
  let timer

  function scheduleCheck(delay) {
    clearTimer(timer)
    timer = setTimer(checkInactivity, delay)
  }

  function stop() {
    if (!active) return
    active = false
    clearTimer(timer)
    activityEvents.forEach((eventName) => {
      activityTarget.removeEventListener(eventName, recordActivity)
    })
    visibilityTarget.removeEventListener('visibilitychange', checkVisibility)
  }

  function checkInactivity() {
    if (!active) return
    const remaining = timeoutMs - (now() - lastActivity)
    if (remaining <= 0) {
      stop()
      onLock()
      return
    }
    scheduleCheck(remaining)
  }

  function recordActivity() {
    lastActivity = now()
    scheduleCheck(timeoutMs)
  }

  function checkVisibility() {
    if (visibilityTarget.visibilityState === 'visible') checkInactivity()
  }

  activityEvents.forEach((eventName) => {
    activityTarget.addEventListener(eventName, recordActivity, { passive: true })
  })
  visibilityTarget.addEventListener('visibilitychange', checkVisibility)
  scheduleCheck(timeoutMs)

  return stop
}
